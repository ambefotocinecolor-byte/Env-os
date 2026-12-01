import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  Shield,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { usePedidos } from '../context/PedidosContext';
import {
  OperationType,
  crearCuentaAuthDesdeAdmin,
  db,
  esUsuarioValido,
  handleFirestoreError,
  normalizarNombreUsuario,
  usuarioAEmailFicticio,
} from '../firebase';
import { RolUsuario, UserProfile } from '../types/pedido';

const FIRESTORE_RULES_TEXTO = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Red de seguridad global: denegar todo por defecto
    match /{document=**} {
      allow read, write: if false;
    }

    // --- Primitivas globales ---
    function incoming() {
      return request.resource.data;
    }

    function existing() {
      return resource.data;
    }

    function isSignedIn() {
      return request.auth != null;
    }

    function isValidId(id) {
      return id is string && id.size() >= 1 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\\\-]+$');
    }

    function isOwner(userId) {
      return isSignedIn() && request.auth.uid == userId;
    }

    function userDocExists() {
      return isSignedIn() && exists(/databases/$(database)/documents/users/$(request.auth.uid));
    }

    function currentUserData() {
      return get(/databases/$(database)/documents/users/$(request.auth.uid)).data;
    }

    function isActiveUser() {
      return userDocExists() && currentUserData().activo == true;
    }

    function isAdmin() {
      return isActiveUser() && currentUserData().rol == 'admin';
    }

    function hasOperadorOrAdminRole() {
      return isActiveUser() && (currentUserData().rol == 'admin' || currentUserData().rol == 'operador');
    }

    function isNacex() {
      return isActiveUser() && currentUserData().rol == 'nacex';
    }

    // --- Validación de UserProfile ---
    function isValidUserProfile(data, targetUid) {
      return data.keys().hasAll(['uid', 'usuario', 'email', 'nombre', 'rol', 'activo', 'creadoEn', 'actualizadoEn'])
        && data.keys().hasOnly(['uid', 'usuario', 'email', 'nombre', 'rol', 'activo', 'creadoEn', 'actualizadoEn'])
        && data.uid is string && data.uid == targetUid && isValidId(data.uid)
        && data.usuario is string && data.usuario.size() >= 2 && data.usuario.size() <= 64
        && data.usuario.matches('^[a-zA-Z0-9._-]+$')
        && data.email is string && data.email.size() >= 5 && data.email.size() <= 160
        && data.nombre is string && data.nombre.size() >= 1 && data.nombre.size() <= 120
        && data.rol is string && data.rol in ['admin', 'operador', 'nacex']
        && data.activo is bool
        && data.creadoEn is timestamp
        && data.actualizadoEn is timestamp;
    }

    // --- Validación de Destinatario y Pedido ---
    function isValidDestinatario(dest) {
      return dest is map
        && dest.keys().hasAll(['nombre', 'apellidos', 'email', 'telefono', 'direccion', 'codigoPostal', 'ciudad', 'pais'])
        && dest.keys().hasOnly(['nombre', 'apellidos', 'email', 'telefono', 'direccion', 'codigoPostal', 'ciudad', 'pais'])
        && dest.nombre is string && dest.nombre.size() <= 120
        && dest.apellidos is string && dest.apellidos.size() <= 160
        && dest.email is string && dest.email.size() <= 160
        && dest.telefono is string && dest.telefono.size() <= 40
        && dest.direccion is string && dest.direccion.size() <= 240
        && dest.codigoPostal is string && dest.codigoPostal.size() <= 20
        && dest.ciudad is string && dest.ciudad.size() <= 120
        && dest.pais is string && dest.pais.size() >= 2 && dest.pais.size() <= 3;
    }

    function isValidLineaPedido(linea) {
      return linea is map
        && linea.keys().hasAll(['id', 'producto', 'cantidad'])
        && linea.keys().hasOnly(['id', 'producto', 'cantidad', 'numeroBultoPedido', 'envioId', 'entregado', 'entregadoEn'])
        && linea.id is string && linea.id.size() >= 1 && linea.id.size() <= 64
        && linea.producto is string && linea.producto.size() <= 240
        && linea.cantidad is number && linea.cantidad >= 1
        && (!('numeroBultoPedido' in linea) || (linea.numeroBultoPedido is int && linea.numeroBultoPedido >= 1))
        && (!('envioId' in linea) || (linea.envioId is int && linea.envioId > 0))
        && (!('entregado' in linea) || linea.entregado is bool)
        && (!('entregadoEn' in linea) || linea.entregadoEn is timestamp);
    }

    function isValidImputacionEnvio(imp) {
      return imp is map
        && imp.keys().hasAll(['envioId', 'envioReferencia', 'persona', 'importe', 'fecha', 'estado', 'bultos'])
        && imp.keys().hasOnly(['envioId', 'envioReferencia', 'persona', 'importe', 'fecha', 'estado', 'bultos'])
        && imp.envioId is int && imp.envioId > 0
        && imp.envioReferencia is string && imp.envioReferencia.size() <= 32
        && imp.persona is string && imp.persona.size() <= 120
        && imp.importe is number && imp.importe >= 0
        && imp.fecha is string && imp.fecha.size() <= 20
        && imp.estado is string && imp.estado in ['Pendiente', 'Preparado', 'Enviado', 'Entregado', 'Incidencia']
        && imp.bultos is list && imp.bultos.size() <= 100
        && (imp.bultos.size() == 0 || imp.bultos[0] is map);
    }

    function isValidImputacionManual(imp) {
      return imp is map
        && imp.keys().hasAll(['id', 'persona', 'importe'])
        && imp.keys().hasOnly(['id', 'persona', 'importe', 'concepto'])
        && imp.id is string && imp.id.size() >= 1 && imp.id.size() <= 64
        && imp.persona is string && imp.persona.size() <= 120
        && imp.importe is number && imp.importe >= 0
        && (!('concepto' in imp) || (imp.concepto is string && imp.concepto.size() <= 160));
    }

    function isValidPedido(data) {
      return data.keys().hasAll([
          'id', 'referencia', 'estado', 'notas', 'destinatario',
          'lineas', 'historialEstados', 'creadoPor', 'creadoEn', 'actualizadoEn'
        ])
        && data.keys().hasOnly([
          'id', 'referencia', 'fecha', 'importeTotal', 'personaEnvio',
          'imputacionesEnvio', 'imputacionesManuales', 'estado',
          'transportista', 'numeroSeguimiento', 'notas', 'destinatario',
          'lineas', 'historialEstados', 'historialTraslados', 'avisosImportacion',
          'creadoPor', 'creadoEn', 'actualizadoEn'
        ])
        && data.id is int && data.id > 0
        && data.referencia is string && data.referencia.size() >= 1 && data.referencia.size() <= 32 && data.referencia.matches('^[A-Z0-9_\\\\-]+$')
        && (!('fecha' in data) || (data.fecha is string && data.fecha.size() <= 20))
        && (!('importeTotal' in data) || (data.importeTotal is number && data.importeTotal >= 0))
        && (!('personaEnvio' in data) || (data.personaEnvio is string && data.personaEnvio.size() <= 120))
        && (!('imputacionesEnvio' in data) || (
          data.imputacionesEnvio is list && data.imputacionesEnvio.size() <= 50
          && (data.imputacionesEnvio.size() == 0 || isValidImputacionEnvio(data.imputacionesEnvio[0]))
        ))
        && (!('imputacionesManuales' in data) || (
          data.imputacionesManuales is list && data.imputacionesManuales.size() <= 20
          && (data.imputacionesManuales.size() == 0 || isValidImputacionManual(data.imputacionesManuales[0]))
        ))
        && data.estado is string && data.estado in ['Pendiente', 'Preparado', 'Enviado', 'Entregado', 'Incidencia']
        && (!('transportista' in data) || (data.transportista is string && data.transportista.size() <= 80))
        && (!('numeroSeguimiento' in data) || (data.numeroSeguimiento is string && data.numeroSeguimiento.size() <= 100))
        && data.notas is string && data.notas.size() <= 1000
        && isValidDestinatario(data.destinatario)
        && data.lineas is list && data.lineas.size() <= 50
        && (data.lineas.size() == 0 || isValidLineaPedido(data.lineas[0]))
        && data.historialEstados is list && data.historialEstados.size() >= 1 && data.historialEstados.size() <= 50
        && data.historialEstados[0] is map
        && (!('historialTraslados' in data) || (
          data.historialTraslados is list && data.historialTraslados.size() <= 50
          && (data.historialTraslados.size() == 0 || data.historialTraslados[0] is map)
        ))
        && (!('avisosImportacion' in data) || (
          data.avisosImportacion is list && data.avisosImportacion.size() <= 10
          && (data.avisosImportacion.size() == 0 || data.avisosImportacion[0] is string)
        ))
        && data.creadoPor is string && data.creadoPor.size() >= 1 && data.creadoPor.size() <= 128
        && data.creadoEn is timestamp
        && data.actualizadoEn is timestamp;
    }

    // --- Validación de Envio ---
    function isValidBultoEnvio(bulto) {
      return bulto is map
        && bulto.keys().hasAll(['numeroBulto', 'pedidoId', 'pedidoReferencia', 'producto', 'cantidad'])
        && bulto.keys().hasOnly([
          'numeroBulto', 'pedidoId', 'pedidoReferencia', 'producto', 'cantidad',
          'lineaId', 'numeroBultoPedido', 'totalBultosPedido', 'importe', 'personaEnvio',
          'entregado', 'entregadoEn'
        ])
        && bulto.numeroBulto is int && bulto.numeroBulto > 0
        && bulto.pedidoId is int && bulto.pedidoId > 0
        && bulto.pedidoReferencia is string && bulto.pedidoReferencia.size() >= 1 && bulto.pedidoReferencia.size() <= 32
        && bulto.producto is string && bulto.producto.size() <= 240
        && bulto.cantidad is number && bulto.cantidad >= 1
        && (!('lineaId' in bulto) || (bulto.lineaId is string && bulto.lineaId.size() <= 64))
        && (!('numeroBultoPedido' in bulto) || (bulto.numeroBultoPedido is int && bulto.numeroBultoPedido >= 1))
        && (!('totalBultosPedido' in bulto) || (bulto.totalBultosPedido is int && bulto.totalBultosPedido >= 1))
        && (!('importe' in bulto) || (bulto.importe is number && bulto.importe >= 0))
        && (!('personaEnvio' in bulto) || (bulto.personaEnvio is string && bulto.personaEnvio.size() <= 120))
        && (!('entregado' in bulto) || bulto.entregado is bool)
        && (!('entregadoEn' in bulto) || bulto.entregadoEn is timestamp);
    }

    function isValidFaltantePedidoEnvio(faltante) {
      return faltante is map
        && faltante.keys().hasAll(['producto', 'envioId'])
        && faltante.keys().hasOnly(['producto', 'envioId'])
        && faltante.producto is string && faltante.producto.size() <= 240
        && (faltante.envioId == null || (faltante.envioId is int && faltante.envioId > 0));
    }

    function isValidResumenPedidoEnvio(resumen) {
      return resumen is map
        && resumen.keys().hasAll(['pedidoId', 'pedidoReferencia', 'total', 'enEsteEnvio', 'faltan', 'faltantes'])
        && resumen.keys().hasOnly(['pedidoId', 'pedidoReferencia', 'total', 'enEsteEnvio', 'faltan', 'faltantes', 'completo'])
        && resumen.pedidoId is int && resumen.pedidoId > 0
        && resumen.pedidoReferencia is string && resumen.pedidoReferencia.size() >= 1 && resumen.pedidoReferencia.size() <= 32
        && resumen.total is int && resumen.total >= 0
        && resumen.enEsteEnvio is int && resumen.enEsteEnvio >= 0
        && resumen.faltan is int && resumen.faltan >= 0
        && resumen.faltantes is list && resumen.faltantes.size() <= 50
        && (resumen.faltantes.size() == 0 || isValidFaltantePedidoEnvio(resumen.faltantes[0]))
        && (!('completo' in resumen) || resumen.completo is bool);
    }

    function isValidEnvio(data) {
      return data.keys().hasAll([
          'id', 'referencia', 'fecha', 'importe', 'personaEnvio',
          'estado', 'bultos', 'historialEstados', 'creadoPor', 'creadoEn', 'actualizadoEn'
        ])
        && data.keys().hasOnly([
          'id', 'referencia', 'fecha', 'importe', 'personaEnvio',
          'estado', 'bultos', 'resumenPedidos', 'calcularImporteDesdeBultos',
          'historialEstados', 'creadoPor', 'creadoEn', 'actualizadoEn'
        ])
        && data.id is int && data.id > 0
        && data.referencia is string && data.referencia.size() >= 1 && data.referencia.size() <= 32 && data.referencia.matches('^[A-Z0-9_\\\\-]+$')
        && data.fecha is string && data.fecha.size() >= 8 && data.fecha.size() <= 20
        && data.importe is number && data.importe >= 0
        && data.personaEnvio is string && data.personaEnvio.size() <= 120
        && data.estado is string && data.estado in ['Pendiente', 'Preparado', 'Enviado', 'Entregado', 'Incidencia']
        && data.bultos is list && data.bultos.size() <= 100
        && (data.bultos.size() == 0 || isValidBultoEnvio(data.bultos[0]))
        && (!('resumenPedidos' in data) || (
          data.resumenPedidos is list && data.resumenPedidos.size() <= 100
          && (data.resumenPedidos.size() == 0 || isValidResumenPedidoEnvio(data.resumenPedidos[0]))
        ))
        && (!('calcularImporteDesdeBultos' in data) || data.calcularImporteDesdeBultos is bool)
        && data.historialEstados is list && data.historialEstados.size() >= 1 && data.historialEstados.size() <= 50
        && data.historialEstados[0] is map
        && data.creadoPor is string && data.creadoPor.size() >= 1 && data.creadoPor.size() <= 128
        && data.creadoEn is timestamp
        && data.actualizadoEn is timestamp;
    }

    // --- Documento centinela único de inicialización (sin PII) ---
    match /config/bootstrap {
      allow get: if true;
      allow list: if false;
      allow update, delete: if false;

      allow create: if isSignedIn()
        && !exists(/databases/$(database)/documents/config/bootstrap)
        && incoming().keys().hasAll(['inicializado', 'creadoEn'])
        && incoming().keys().hasOnly(['inicializado', 'creadoEn'])
        && incoming().inicializado == true
        && incoming().creadoEn == request.time
        && existsAfter(/databases/$(database)/documents/users/$(request.auth.uid))
        && getAfter(/databases/$(database)/documents/users/$(request.auth.uid)).data.rol == 'admin'
        && getAfter(/databases/$(database)/documents/users/$(request.auth.uid)).data.activo == true;
    }

    // --- Contador correlativo para envíos ---
    match /config/contadorEnvios {
      allow get: if isSignedIn() && hasOperadorOrAdminRole();
      allow list: if false;
      allow create: if isSignedIn()
        && hasOperadorOrAdminRole()
        && incoming().keys().hasAll(['ultimoId', 'actualizadoEn'])
        && incoming().keys().hasOnly(['ultimoId', 'actualizadoEn'])
        && incoming().ultimoId is int && incoming().ultimoId >= 1
        && incoming().actualizadoEn == request.time;
      allow update: if isSignedIn()
        && hasOperadorOrAdminRole()
        && incoming().keys().hasAll(['ultimoId', 'actualizadoEn'])
        && incoming().keys().hasOnly(['ultimoId', 'actualizadoEn'])
        && incoming().ultimoId is int
        && incoming().ultimoId > existing().ultimoId
        && incoming().actualizadoEn == request.time;
      allow delete: if false;
    }

    // --- Colección users/{userId} ---
    match /users/{userId} {
      allow get: if isSignedIn() && isValidId(userId) && (isOwner(userId) || isAdmin());
      allow list: if isAdmin();

      allow create: if isSignedIn()
        && isValidId(userId)
        && isValidUserProfile(incoming(), userId)
        && incoming().creadoEn == request.time
        && incoming().actualizadoEn == request.time
        && (
          isAdmin() || (
            isOwner(userId)
            && !exists(/databases/$(database)/documents/config/bootstrap)
            && existsAfter(/databases/$(database)/documents/config/bootstrap)
            && incoming().rol == 'admin'
            && incoming().activo == true
          )
        );

      allow update: if isSignedIn()
        && isValidId(userId)
        && isValidUserProfile(incoming(), userId)
        && incoming().uid == existing().uid
        && incoming().creadoEn == existing().creadoEn
        && incoming().actualizadoEn == request.time
        && incoming().diff(existing()).affectedKeys().hasOnly(['nombre', 'rol', 'activo', 'actualizadoEn'])
        && (userId != request.auth.uid || (incoming().activo == true && incoming().rol == 'admin'))
        && isAdmin();

      allow delete: if isSignedIn() && isValidId(userId) && userId != request.auth.uid && isAdmin();
    }

    // --- Colección pedidos/{pedidoId} ---
    match /pedidos/{pedidoId} {
      // Operador/Admin pueden leer y listar pedidos; Nacex solo puede hacer get puntual (para transacción de entrega)
      allow get: if isSignedIn() && isValidId(pedidoId) && (hasOperadorOrAdminRole() || isNacex());
      allow list: if isSignedIn() && hasOperadorOrAdminRole();

      allow create: if isSignedIn()
        && isValidId(pedidoId)
        && isValidPedido(incoming())
        && incoming().creadoPor == request.auth.uid
        && incoming().creadoEn == request.time
        && incoming().actualizadoEn == request.time
        && hasOperadorOrAdminRole();

      allow update: if isSignedIn()
        && isValidId(pedidoId)
        && isValidPedido(incoming())
        && incoming().id == existing().id
        && incoming().creadoPor == existing().creadoPor
        && incoming().creadoEn == existing().creadoEn
        && incoming().actualizadoEn == request.time
        && (
          isAdmin() ||
          (
            hasOperadorOrAdminRole()
            && existing().estado != 'Entregado'
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'referencia', 'fecha', 'importeTotal', 'personaEnvio',
              'imputacionesEnvio', 'imputacionesManuales', 'estado',
              'transportista', 'numeroSeguimiento', 'notas', 'destinatario',
              'lineas', 'historialEstados', 'historialTraslados', 'avisosImportacion', 'actualizadoEn'
            ])
          ) ||
          (
            isNacex()
            && existing().estado != 'Entregado'
            && (incoming().estado == 'Entregado' || incoming().estado == existing().estado)
            && incoming().historialEstados.size() >= existing().historialEstados.size()
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'estado', 'historialEstados', 'lineas', 'actualizadoEn'
            ])
          )
        );

      allow delete: if isSignedIn() && isValidId(pedidoId) && isAdmin();
    }

    // --- Colección envios/{envioId} ---
    match /envios/{envioId} {
      // Operador/Admin pueden consultar todos; Nacex solo puede leer envíos con estado 'Enviado'
      allow get: if isSignedIn() && isValidId(envioId) && (
        hasOperadorOrAdminRole() ||
        (isNacex() && existing().estado == 'Enviado')
      );
      allow list: if isSignedIn() && (
        hasOperadorOrAdminRole() ||
        (isNacex() && existing().estado == 'Enviado')
      );

      allow create: if isSignedIn()
        && isValidId(envioId)
        && isValidEnvio(incoming())
        && incoming().creadoPor == request.auth.uid
        && incoming().creadoEn == request.time
        && incoming().actualizadoEn == request.time
        && hasOperadorOrAdminRole();

      allow update: if isSignedIn()
        && isValidId(envioId)
        && isValidEnvio(incoming())
        && incoming().id == existing().id
        && incoming().creadoPor == existing().creadoPor
        && incoming().creadoEn == existing().creadoEn
        && incoming().actualizadoEn == request.time
        && (
          isAdmin() ||
          (
            hasOperadorOrAdminRole()
            && existing().estado != 'Entregado'
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'referencia', 'fecha', 'importe', 'personaEnvio',
              'estado', 'bultos', 'resumenPedidos', 'calcularImporteDesdeBultos', 'historialEstados', 'actualizadoEn'
            ])
          ) ||
          (
            isNacex()
            && existing().estado == 'Enviado'
            && incoming().estado in ['Enviado', 'Entregado']
            && incoming().bultos.size() == existing().bultos.size()
            && incoming().historialEstados.size() >= existing().historialEstados.size()
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'estado', 'historialEstados', 'bultos', 'resumenPedidos', 'actualizadoEn'
            ])
          )
        );

      allow delete: if isSignedIn() && isValidId(envioId) && isAdmin();
    }
  }
}`;

function etiquetaRol(rol: RolUsuario): string {
  switch (rol) {
    case 'admin':
      return 'Administrador';
    case 'nacex':
      return 'Nacex';
    default:
      return 'Operador';
  }
}

function traducirErrorCreacionAuth(error: unknown): string {
  const codigo =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';

  switch (codigo) {
    case 'auth/email-already-in-use':
      return 'Ese nombre de usuario ya existe en Firebase Authentication.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/invalid-email':
      return 'El nombre de usuario genera un correo interno inválido.';
    case 'auth/operation-not-allowed':
      return 'El proveedor Email/Contraseña no está activado en Firebase Console.';
    default:
      return error instanceof Error ? error.message : 'No se pudo crear el usuario.';
  }
}

export const UsuariosView: React.FC = () => {
  const { userProfile } = useAuth();
  const { agregarToast } = usePedidos();

  const [usuarios, setUsuarios] = useState<UserProfile[]>([]);
  const [cargandoLista, setCargandoLista] = useState(true);
  const [errorSnapshot, setErrorSnapshot] = useState<Error | null>(null);

  const [nuevoUsuario, setNuevoUsuario] = useState('');
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevaPassword, setNuevaPassword] = useState('');
  const [nuevoRol, setNuevoRol] = useState<RolUsuario>('operador');
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [creando, setCreando] = useState(false);
  const [errorForm, setErrorForm] = useState('');
  const [reglasVisibles, setReglasVisibles] = useState(false);
  const [reglasCopiadas, setReglasCopiadas] = useState(false);

  const esAdmin = userProfile?.rol === 'admin';

  useEffect(() => {
    if (!esAdmin) {
      setCargandoLista(false);
      return;
    }

    const q = query(collection(db, 'users'), orderBy('usuario', 'asc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const lista = snapshot.docs.map((d) => d.data() as UserProfile);
        setUsuarios(lista);
        setCargandoLista(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, 'users');
        } catch (wrapped) {
          setErrorSnapshot(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    return () => unsubscribe();
  }, [esAdmin]);

  if (errorSnapshot) {
    throw errorSnapshot;
  }

  if (!esAdmin) {
    return (
      <div className="rounded-xl border border-red-200 bg-white p-8 text-center dark:border-red-900 dark:bg-slate-900">
        <Shield className="mx-auto h-8 w-8 text-red-500" aria-hidden="true" />
        <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
          Acceso restringido a administradores
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Solo los usuarios con rol Administrador pueden gestionar cuentas y permisos.
        </p>
      </div>
    );
  }

  const handleCrearUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorForm('');

    const usuarioNorm = normalizarNombreUsuario(nuevoUsuario);
    const nombreLimpio = nuevoNombre.trim();

    if (!esUsuarioValido(usuarioNorm)) {
      setErrorForm(
        'El usuario debe tener entre 2 y 64 caracteres (letras, números, punto, guion o guion bajo).'
      );
      return;
    }
    if (usuarios.some((u) => u.usuario.toLowerCase() === usuarioNorm)) {
      setErrorForm(`Ya existe un perfil registrado con el usuario "@${usuarioNorm}".`);
      return;
    }
    if (!nombreLimpio) {
      setErrorForm('Introduce el nombre visible del trabajador.');
      return;
    }
    if (nuevaPassword.length < 6) {
      setErrorForm('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    const emailFicticio = usuarioAEmailFicticio(usuarioNorm);
    setCreando(true);

    let uidCreado = '';
    try {
      uidCreado = await crearCuentaAuthDesdeAdmin(emailFicticio, nuevaPassword);
    } catch (error) {
      setErrorForm(traducirErrorCreacionAuth(error));
      setCreando(false);
      return;
    }

    try {
      await setDoc(doc(db, 'users', uidCreado), {
        uid: uidCreado,
        usuario: usuarioNorm,
        email: emailFicticio,
        nombre: nombreLimpio,
        rol: nuevoRol,
        activo: true,
        creadoEn: serverTimestamp(),
        actualizadoEn: serverTimestamp(),
      });

      setNuevoUsuario('');
      setNuevoNombre('');
      setNuevaPassword('');
      setNuevoRol('operador');

      agregarToast({
        tipo: 'exito',
        titulo: `Usuario @${usuarioNorm} creado`,
        descripcion: `Rol: ${etiquetaRol(nuevoRol)} · Acceso inmediato`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uidCreado}`);
    } finally {
      setCreando(false);
    }
  };

  const cambiarRolUsuario = async (target: UserProfile, rolNuevo: RolUsuario) => {
    if (target.uid === userProfile?.uid || target.rol === rolNuevo) return;
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        rol: rolNuevo,
        actualizadoEn: serverTimestamp(),
      });
      agregarToast({
        tipo: 'exito',
        titulo: `Rol actualizado para @${target.usuario}`,
        descripcion: `Ahora es ${etiquetaRol(rolNuevo)}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${target.uid}`);
    }
  };

  const alternarActivoUsuario = async (target: UserProfile) => {
    if (target.uid === userProfile?.uid) return;
    const nuevoEstado = !target.activo;
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        activo: nuevoEstado,
        actualizadoEn: serverTimestamp(),
      });
      agregarToast({
        tipo: nuevoEstado ? 'exito' : 'info',
        titulo: nuevoEstado
          ? `Usuario @${target.usuario} reactivado`
          : `Usuario @${target.usuario} desactivado`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${target.uid}`);
    }
  };

  const copiarReglas = async () => {
    try {
      await navigator.clipboard.writeText(FIRESTORE_RULES_TEXTO);
      setReglasCopiadas(true);
      setTimeout(() => setReglasCopiadas(false), 2000);
      agregarToast({
        tipo: 'exito',
        titulo: 'Reglas de Firestore copiadas',
      });
    } catch {
      agregarToast({
        tipo: 'aviso',
        titulo: 'No se pudo acceder al portapapeles',
      });
    }
  };

  const emailPreview = nuevoUsuario.trim() ? usuarioAEmailFicticio(nuevoUsuario) : 'usuario@envios.local';

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Gestión de usuarios y permisos
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Solo los administradores pueden dar de alta operadores, cambiar roles o desactivar
            accesos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setReglasVisibles((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span>{reglasVisibles ? 'Ocultar reglas Firestore' : 'Ver reglas Firestore'}</span>
        </button>
      </div>

      {/* Formulario de alta y listado */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Crear usuario */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Nuevo usuario
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Se creará la credencial en Firebase Auth y su perfil en Firestore sin cerrar tu sesión.
          </p>

          <form onSubmit={handleCrearUsuario} className="mt-4 space-y-3.5" noValidate>
            {errorForm && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorForm}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="nuevo-usuario"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Usuario *
              </label>
              <input
                id="nuevo-usuario"
                type="text"
                value={nuevoUsuario}
                onChange={(e) => setNuevoUsuario(e.target.value)}
                placeholder="ej. laura.almacen"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Email interno: <span className="font-mono">{emailPreview}</span>
              </p>
            </div>

            <div>
              <label
                htmlFor="nuevo-nombre"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Nombre completo *
              </label>
              <input
                id="nuevo-nombre"
                type="text"
                value={nuevoNombre}
                onChange={(e) => setNuevoNombre(e.target.value)}
                placeholder="ej. Laura Martínez"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="nueva-password"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Contraseña inicial *
              </label>
              <div className="relative mt-1">
                <input
                  id="nueva-password"
                  type={mostrarPassword ? 'text' : 'password'}
                  value={nuevaPassword}
                  onChange={(e) => setNuevaPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-10 pl-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setMostrarPassword((v) => !v)}
                  aria-label={mostrarPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {mostrarPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="nuevo-rol"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Rol asignado
              </label>
              <select
                id="nuevo-rol"
                value={nuevoRol}
                onChange={(e) => setNuevoRol(e.target.value as RolUsuario)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="operador">Operador (gestiona pedidos y envíos)</option>
                <option value="nacex">Nacex (solo entregas: marcar como Entregado)</option>
                <option value="admin">Administrador (acceso total y usuarios)</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={creando}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{creando ? 'Creando usuario...' : 'Crear usuario'}</span>
            </button>
          </form>
        </section>

        {/* Listado de usuarios */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Cuentas internas ({usuarios.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Operadores gestionan pedidos y envíos no entregados; Nacex solo consulta envíos en
              estado Enviado y confirma entregas; solo administradores borran o gestionan usuarios.
            </p>
          </div>

          {cargandoLista ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Cargando usuarios desde Firestore...
            </div>
          ) : usuarios.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No hay usuarios registrados todavía.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-slate-800">
                <thead className="bg-slate-50 font-semibold text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3">Usuario</th>
                    <th className="px-4 py-3">Nombre</th>
                    <th className="px-4 py-3">Rol</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {usuarios.map((u) => {
                    const esPropio = u.uid === userProfile?.uid;
                    return (
                      <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            @{u.usuario}
                            {esPropio && (
                              <span className="ml-1.5 text-[11px] font-normal text-blue-600 dark:text-blue-400">
                                (tú)
                              </span>
                            )}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {u.email}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">
                          {u.nombre}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`Rol de ${u.usuario}`}
                            disabled={esPropio}
                            value={u.rol}
                            onChange={(e) => void cambiarRolUsuario(u, e.target.value as RolUsuario)}
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:disabled:bg-slate-800/40"
                          >
                            <option value="operador">Operador</option>
                            <option value="nacex">Nacex</option>
                            <option value="admin">Administrador</option>
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              u.activo
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {u.activo ? 'Activo' : 'Desactivado'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={esPropio}
                            onClick={() => void alternarActivoUsuario(u)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
                              u.activo
                                ? 'border-red-200 bg-white text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40'
                                : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900/60 dark:bg-slate-800 dark:text-emerald-400 dark:hover:bg-emerald-950/40'
                            }`}
                          >
                            {u.activo ? (
                              <>
                                <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Desactivar</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Reactivar</span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Visor de reglas de Firestore para copiar y pegar */}
      {reglasVisibles && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Reglas de seguridad de Firestore (firestore.rules)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Exigen usuario autenticado y comprueban el rol activo en{' '}
                <span className="font-mono">users/{'{uid}'}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copiarReglas()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {reglasCopiadas ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{reglasCopiadas ? 'Copiado' : 'Copiar reglas'}</span>
            </button>
          </div>

          <pre className="mt-4 max-h-96 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-[11px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            {FIRESTORE_RULES_TEXTO}
          </pre>
        </section>
      )}
    </div>
  );
};
