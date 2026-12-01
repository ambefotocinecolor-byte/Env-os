# Especificación de Seguridad Firestore (`security_spec.md`)

## 1. Invariantes de Datos y Control de Acceso
1. **Autenticación obligatoria**: Ninguna colección ni documento es accesible sin `request.auth != null`.
2. **Sin registro público**: La creación de documentos en `users/{userId}` está estrictamente restringida a usuarios con `rol == 'admin'` y `activo == true` en su propio documento `users/{request.auth.uid}`.
3. **Verificación de rol en `users/{uid}`**: El acceso a `pedidos/{pedidoId}` requiere que exista `users/{request.auth.uid}` con `activo == true` y `rol in ['admin', 'operador']`.
4. **Aislamiento de PII de usuarios**: Un `operador` solo puede leer (`get`) su propio perfil `users/{request.auth.uid}` y no puede listar (`list`) ni modificar perfiles de terceros. Solo `admin` puede listar, crear o actualizar usuarios.
5. **Validación estricta de esquemas y tamaños**:
   - Todo ID de documento cumple `^[a-zA-Z0-9_\-]+$` y longitud `<= 128`.
   - Toda cadena tiene límite `.size()` explícito.
   - Todas las listas (`lineas`, `historialEstados`, `avisosImportacion`) tienen tope de tamaño (`<= 50` / `<= 10`).
   - Los timestamps `creadoEn` y `actualizadoEn` se validan contra `request.time`.
   - `creadoPor` y `creadoEn` son inmutables tras la creación.
   - Los pedidos en estado terminal `'Entregado'` solo pueden ser modificados o eliminados por un `admin`.

## 2. Payloads de Prueba ("Dirty Dozen")
1. **Usuario no autenticado**: Lectura o escritura en `/pedidos/1` con `request.auth == null` -> `PERMISSION_DENIED`.
2. **Auto-registro público**: Creación de `/users/{uid}` por usuario sin perfil admin -> `PERMISSION_DENIED`.
3. **Escalada de privilegios propia**: Un `operador` intenta cambiar su `rol` a `'admin'` en `/users/{uid}` -> `PERMISSION_DENIED`.
4. **Operador listando usuarios**: Un `operador` ejecuta `list` sobre `/users` -> `PERMISSION_DENIED`.
5. **Usuario desactivado**: Usuario con `activo == false` en `users/{uid}` intenta leer `/pedidos/1` -> `PERMISSION_DENIED`.
6. **Campo fantasma ("Shadow Update")**: Escritura en `/pedidos/1` añadiendo campo no permitido `isApproved: true` -> `PERMISSION_DENIED`.
7. **ID envenenado**: Creación de documento en `/pedidos/invalid$id..` -> `PERMISSION_DENIED`.
8. **Desbordamiento de texto**: `notas` en `/pedidos/1` con > 1000 caracteres -> `PERMISSION_DENIED`.
9. **Array sin límite**: `lineas` en `/pedidos/1` con 51 elementos -> `PERMISSION_DENIED`.
10. **Falsificación de autor**: Creación de `/pedidos/1` con `creadoPor != request.auth.uid` -> `PERMISSION_DENIED`.
11. **Timestamp manipulado**: Creación con `creadoEn != request.time` -> `PERMISSION_DENIED`.
12. **Modificación de pedido entregado por operador**: Un `operador` intenta alterar un pedido cuyo estado existente es `'Entregado'` -> `PERMISSION_DENIED`.
