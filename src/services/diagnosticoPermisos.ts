import {
  Timestamp,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, extraerCodigoErrorFirestore } from '../firebase';
import { UserProfile } from '../types/pedido';
import {
  CAMPOS_CANONICOS_TICKET_ENVIO,
  calcularDesgloseYTotalTicket,
  construirPayloadTicketEnvio,
  crearLineaTicketDesdeEntrada,
} from './tickets';

export interface PasoDiagnosticoPermiso {
  id: string;
  orden: number;
  titulo: string;
  operacion: string;
  ruta: string;
  ok: boolean;
  codigoError?: string;
  detalle: string;
}

export interface ResultadoDiagnosticoPermisos {
  ejecutadoEnIso: string;
  uid: string;
  todasOk: boolean;
  limpiezaOk: boolean;
  limpiezaDetalle: string;
  pasos: PasoDiagnosticoPermiso[];
}

function describirErrorDiagnostico(error: unknown): { codigo: string; mensaje: string } {
  const codigo = extraerCodigoErrorFirestore(error) || 'unknown';
  const rawMsg = error instanceof Error ? error.message : String(error);
  return {
    codigo,
    mensaje: rawMsg.slice(0, 240),
  };
}

/**
 * Ejecuta de forma aislada las 6 escrituras del flujo de creación de envíos (y ticket/entrega)
 * usando documentos temporales `__diag__` sin alterar pedidos, envíos ni contadores reales.
 * Uso exclusivo para administradores activos.
 */
export async function ejecutarDiagnosticoPermisosAdmin(
  userProfile: UserProfile | null | undefined
): Promise<ResultadoDiagnosticoPermisos> {
  const uid = auth.currentUser?.uid || userProfile?.uid;
  if (!uid || !userProfile || userProfile.rol !== 'admin' || userProfile.activo !== true) {
    throw new Error('Solo un administrador activo puede ejecutar el diagnóstico de permisos.');
  }

  const sufijo = Date.now().toString(36).toUpperCase().slice(-6);
  const rutaContadorEnvios = 'config/__diag_contadorEnvios';
  const docIdEnvio = `__diag_envio_${sufijo}`;
  const rutaEnvio = `envios/${docIdEnvio}`;
  const periodoDiag = `2099-DIAG_${sufijo}`;
  const rutaContadorTickets = `contadoresTickets/${periodoDiag}`;
  const docIdTicket = `__diag_ticket_${sufijo}`;
  const rutaTicket = `ticketsEnvio/${docIdTicket}`;
  const docIdPedido = `__diag_pedido_${sufijo}`;
  const rutaPedido = `pedidos/${docIdPedido}`;
  const docIdEntrega = `__diag_entrega_${sufijo}`;
  const rutaEntrega = `entregasNacex/${docIdEntrega}`;

  const refsParaLimpiar: Array<{ ruta: string; ref: ReturnType<typeof doc> }> = [];
  const pasos: PasoDiagnosticoPermiso[] = [];
  const ahoraTs = Timestamp.now();

  const erroresLimpieza: string[] = [];
  try {
    // 0. Comprobación previa del perfil activo en Firestore
    try {
      const userSnap = await getDoc(doc(db, 'users', uid));
      if (!userSnap.exists()) {
        pasos.push({
          id: 'perfil',
          orden: 0,
          titulo: 'Perfil de administrador',
          operacion: 'get',
          ruta: `users/${uid}`,
          ok: false,
          codigoError: 'not-found',
          detalle: 'El documento users/{uid} no existe en Firestore.',
        });
      } else {
        const data = userSnap.data() as { rol?: unknown; activo?: unknown };
        const valido = data.rol === 'admin' && data.activo === true;
        pasos.push({
          id: 'perfil',
          orden: 0,
          titulo: 'Perfil de administrador',
          operacion: 'get',
          ruta: `users/${uid}`,
          ok: valido,
          ...(valido ? {} : { codigoError: 'invalid-profile' }),
          detalle: valido
            ? 'Documento users/{uid} verificado (rol=admin, activo=true).'
            : `Estado incompatible en users/{uid} (rol=${String(data.rol)}, activo=${String(data.activo)}).`,
        });
      }
    } catch (err) {
      const info = describirErrorDiagnostico(err);
      pasos.push({
        id: 'perfil',
        orden: 0,
        titulo: 'Perfil de administrador',
        operacion: 'get',
        ruta: `users/${uid}`,
        ok: false,
        codigoError: info.codigo,
        detalle: info.mensaje,
      });
    }

    // 1. Prueba aislada de contador de envíos (create + update en config/__diag_contadorEnvios)
    const contadorDiagRef = doc(db, 'config', '__diag_contadorEnvios');
    try {
      await deleteDoc(contadorDiagRef).catch(() => undefined);
      await setDoc(contadorDiagRef, {
        ultimoId: 1,
        actualizadoEn: serverTimestamp(),
      });
      refsParaLimpiar.push({ ruta: rutaContadorEnvios, ref: contadorDiagRef });
      await updateDoc(contadorDiagRef, {
        ultimoId: 2,
        actualizadoEn: serverTimestamp(),
      });
      pasos.push({
        id: 'contadorEnvios',
        orden: 1,
        titulo: '1. Contador de envíos (aislado)',
        operacion: 'create + update',
        ruta: rutaContadorEnvios,
        ok: true,
        detalle: 'Permite crear y actualizar contador de envíos.',
      });
    } catch (err) {
      const info = describirErrorDiagnostico(err);
      pasos.push({
        id: 'contadorEnvios',
        orden: 1,
        titulo: '1. Contador de envíos (aislado)',
        operacion: 'create + update',
        ruta: rutaContadorEnvios,
        ok: false,
        codigoError: info.codigo,
        detalle: info.mensaje,
      });
    }

    // 2. Prueba aislada de creación en envios
    const envioDiagRef = doc(db, 'envios', docIdEnvio);
    try {
      await setDoc(envioDiagRef, {
        id: 999999,
        referencia: 'DIAG-ENV-1',
        fecha: '2026-01-01',
        importe: 0,
        personaEnvio: 'Diag',
        estado: 'Enviado',
        bultos: [
          {
            numeroBulto: 1,
            pedidoId: 999999,
            pedidoReferencia: 'DIAGPED1',
            producto: 'Artículo diagnóstico',
            cantidad: 1,
            lineaId: 'diag-l1',
            numeroBultoPedido: 1,
            totalBultosPedido: 1,
          },
        ],
        resumenPedidos: [
          {
            pedidoId: 999999,
            pedidoReferencia: 'DIAGPED1',
            total: 1,
            enEsteEnvio: 1,
            faltan: 0,
            faltantes: [],
            completo: true,
          },
        ],
        calcularImporteDesdeBultos: false,
        historialEstados: [
          {
            estado: 'Enviado',
            fecha: ahoraTs,
            usuario: 'DiagAdmin',
          },
        ],
        creadoPor: uid,
        creadoEn: serverTimestamp(),
        actualizadoEn: serverTimestamp(),
      });
      refsParaLimpiar.push({ ruta: rutaEnvio, ref: envioDiagRef });
      pasos.push({
        id: 'envio',
        orden: 2,
        titulo: '2. Creación de envío',
        operacion: 'create',
        ruta: rutaEnvio,
        ok: true,
        detalle: 'Permite crear documento válido en envios.',
      });
    } catch (err) {
      const info = describirErrorDiagnostico(err);
      pasos.push({
        id: 'envio',
        orden: 2,
        titulo: '2. Creación de envío',
        operacion: 'create',
        ruta: rutaEnvio,
        ok: false,
        codigoError: info.codigo,
        detalle: info.mensaje,
      });
    }

    // 3. Prueba aislada de contador de tickets (create con 1 + update con 2)
    const contadorTicketDiagRef = doc(db, 'contadoresTickets', periodoDiag);
    try {
      await setDoc(contadorTicketDiagRef, {
        ultimoCorrelativo: 1,
        actualizadoEn: serverTimestamp(),
      });
      refsParaLimpiar.push({ ruta: rutaContadorTickets, ref: contadorTicketDiagRef });
      await updateDoc(contadorTicketDiagRef, {
        ultimoCorrelativo: 2,
        actualizadoEn: serverTimestamp(),
      });
      pasos.push({
        id: 'contadorTickets',
        orden: 3,
        titulo: '3. Contador de tickets',
        operacion: 'create + update',
        ruta: rutaContadorTickets,
        ok: true,
        detalle: 'Permite create con ultimoCorrelativo == 1 y update +1.',
      });
    } catch (err) {
      const info = describirErrorDiagnostico(err);
      pasos.push({
        id: 'contadorTickets',
        orden: 3,
        titulo: '3. Contador de tickets',
        operacion: 'create + update',
        ruta: rutaContadorTickets,
        ok: false,
        codigoError: info.codigo,
        detalle: info.mensaje,
      });
    }

    // 4. Prueba aislada de creación (4a) e impresión/update (4b) en ticketsEnvio
    const ticketDiagRef = doc(db, 'ticketsEnvio', docIdTicket);
    let ticketDiagCreado = false;
    try {
      const calcDiag = calcularDesgloseYTotalTicket(
        [
          crearLineaTicketDesdeEntrada({
            descripcion: 'Artículo diagnóstico bulto',
            pedidoId: 999999,
            numeroBultoPedido: 1,
            totalBultosPedido: 1,
            unidades: 1,
            precioUnitarioEuros: 10,
            descuento: 0,
            tipoIgi: 4.5,
            manual: false,
          }),
          crearLineaTicketDesdeEntrada({
            descripcion: 'Artículo diagnóstico manual',
            unidades: 1,
            precioUnitarioEuros: 5,
            descuento: 0,
            tipoIgi: 4.5,
            manual: true,
          }),
        ],
        false,
        '0.10'
      );
      const payloadTicket = construirPayloadTicketEnvio({
        envioId: 999999,
        envioReferencia: 'DIAG-ENV-1',
        numero: `2099-DIAG-${sufijo}`,
        serie: 'DIAG',
        anio: 2099,
        correlativo: 1,
        fecha: ahoraTs,
        calc: calcDiag,
        formaPago: '',
        anchoPapel: 80,
        atendidoPor: 'DiagAdmin',
        creadoPor: uid,
        creadoEn: serverTimestamp(),
        actualizadoEn: serverTimestamp(),
        impresiones: [],
      });
      await setDoc(ticketDiagRef, payloadTicket);
      refsParaLimpiar.push({ ruta: rutaTicket, ref: ticketDiagRef });
      ticketDiagCreado = true;
      pasos.push({
        id: 'ticketEnvioCreate',
        orden: 4,
        titulo: '4a. Creación de ticket de envío',
        operacion: 'create',
        ruta: rutaTicket,
        ok: true,
        detalle: 'Permite crear documento válido en ticketsEnvio.',
      });
    } catch (err) {
      const info = describirErrorDiagnostico(err);
      pasos.push({
        id: 'ticketEnvioCreate',
        orden: 4,
        titulo: '4a. Creación de ticket de envío',
        operacion: 'create',
        ruta: rutaTicket,
        ok: false,
        codigoError: info.codigo,
        detalle: info.mensaje,
      });
    }

    if (ticketDiagCreado) {
      try {
        const primeraImp = {
          fecha: ahoraTs,
          usuario: 'DiagAdmin',
          anchoPapel: 80,
          copia: false,
        };
        await updateDoc(ticketDiagRef, {
          impresiones: [primeraImp],
          anchoPapel: 80,
          actualizadoEn: serverTimestamp(),
        });
        await updateDoc(ticketDiagRef, {
          impresiones: [
            primeraImp,
            {
              fecha: Timestamp.now(),
              usuario: 'DiagAdmin',
              anchoPapel: 58,
              copia: true,
            },
          ],
          anchoPapel: 58,
          actualizadoEn: serverTimestamp(),
        });
        pasos.push({
          id: 'ticketEnvioUpdate',
          orden: 4,
          titulo: '4b. Impresión de ticket de envío',
          operacion: 'update',
          ruta: rutaTicket,
          ok: true,
          detalle: 'Permite registrar impresión original y reimpresión COPIA (update) en ticketsEnvio.',
        });
      } catch (err) {
        const info = describirErrorDiagnostico(err);
        pasos.push({
          id: 'ticketEnvioUpdate',
          orden: 4,
          titulo: '4b. Impresión de ticket de envío',
          operacion: 'update',
          ruta: rutaTicket,
          ok: false,
          codigoError: info.codigo,
          detalle: info.mensaje,
        });
      }
    }

    // 5. Prueba aislada de escritura/actualización en pedidos
    const pedidoDiagRef = doc(db, 'pedidos', docIdPedido);
    try {
      await setDoc(pedidoDiagRef, {
        id: 999999,
        referencia: 'DIAGPED1',
        fecha: '2026-01-01',
        importeTotal: 0,
        personaEnvio: '',
        imputacionesEnvio: [],
        estado: 'Pendiente',
        notas: '',
        destinatario: {
          nombre: 'Diag',
          apellidos: 'Test',
          email: '',
          telefono: '',
          direccion: '',
          codigoPostal: '',
          ciudad: '',
          pais: 'ES',
        },
        lineas: [
          {
            id: 'diag-l1',
            producto: 'Artículo diagnóstico',
            cantidad: 1,
            numeroBultoPedido: 1,
          },
        ],
        historialEstados: [
          {
            estado: 'Pendiente',
            fecha: ahoraTs,
            usuario: 'DiagAdmin',
          },
        ],
        creadoPor: uid,
        creadoEn: serverTimestamp(),
        actualizadoEn: serverTimestamp(),
      });
      refsParaLimpiar.push({ ruta: rutaPedido, ref: pedidoDiagRef });
      await updateDoc(pedidoDiagRef, {
        lineas: [
          {
            id: 'diag-l1',
            producto: 'Artículo diagnóstico',
            cantidad: 1,
            numeroBultoPedido: 1,
            envioId: 999999,
          },
        ],
        imputacionesEnvio: [
          {
            envioId: 999999,
            envioReferencia: 'DIAG-ENV-1',
            persona: 'Diag',
            importe: 0,
            fecha: '2026-01-01',
            estado: 'Enviado',
            bultos: [
              {
                numeroBulto: 1,
                producto: 'Artículo diagnóstico',
                cantidad: 1,
                importe: 0,
              },
            ],
          },
        ],
        importeTotal: 0,
        personaEnvio: 'Diag',
        actualizadoEn: serverTimestamp(),
      });
      pasos.push({
        id: 'pedido',
        orden: 5,
        titulo: '5. Actualización de pedido',
        operacion: 'create + update',
        ruta: rutaPedido,
        ok: true,
        detalle: 'Permite crear y actualizar líneas/imputaciones en pedidos.',
      });
    } catch (err) {
      const info = describirErrorDiagnostico(err);
      pasos.push({
        id: 'pedido',
        orden: 5,
        titulo: '5. Actualización de pedido',
        operacion: 'create + update',
        ruta: rutaPedido,
        ok: false,
        codigoError: info.codigo,
        detalle: info.mensaje,
      });
    }

    // 6. Prueba aislada de creación en entregasNacex
    const entregaDiagRef = doc(db, 'entregasNacex', docIdEntrega);
    try {
      await setDoc(entregaDiagRef, {
        envioId: 999999,
        envioReferencia: 'DIAG-ENV-1',
        personaEnvio: 'Diag',
        personaClave: 'diag',
        pedidoId: 999999,
        pedidoReferencia: 'DIAGPED1',
        bultos: [
          {
            numeroBultoPedido: 1,
            totalBultosPedido: 1,
            producto: 'Artículo diagnóstico',
            cantidad: 1,
          },
        ],
        estado: 'Pendiente',
        modificadoTrasEntrega: false,
        creadoEn: serverTimestamp(),
        actualizadoEn: serverTimestamp(),
      });
      refsParaLimpiar.push({ ruta: rutaEntrega, ref: entregaDiagRef });
      pasos.push({
        id: 'entregaNacex',
        orden: 6,
        titulo: '6. Creación de entrega Nacex',
        operacion: 'create',
        ruta: rutaEntrega,
        ok: true,
        detalle: 'Permite crear documento válido en entregasNacex.',
      });
    } catch (err) {
      const info = describirErrorDiagnostico(err);
      pasos.push({
        id: 'entregaNacex',
        orden: 6,
        titulo: '6. Creación de entrega Nacex',
        operacion: 'create',
        ruta: rutaEntrega,
        ok: false,
        codigoError: info.codigo,
        detalle: info.mensaje,
      });
    }
  } finally {
    // Limpieza garantizada de todos los documentos temporales __diag__
    for (const item of refsParaLimpiar) {
      try {
        await deleteDoc(item.ref);
      } catch (cleanErr) {
        const info = describirErrorDiagnostico(cleanErr);
        erroresLimpieza.push(`${item.ruta} (${info.codigo})`);
      }
    }
  }

  const todasOk = pasos.every((p) => p.ok);
  const limpiezaOk = erroresLimpieza.length === 0;
  const limpiezaDetalle =
    refsParaLimpiar.length === 0
      ? 'No se crearon documentos temporales que eliminar.'
      : limpiezaOk
        ? `${refsParaLimpiar.length} documentos temporales __diag__ eliminados.`
        : `No se pudieron eliminar: ${erroresLimpieza.join(', ')}`;

  return {
    ejecutadoEnIso: new Date().toISOString(),
    uid,
    todasOk,
    limpiezaOk,
    limpiezaDetalle,
    pasos,
  };
}

function esTimestampRealClient(v: unknown): boolean {
  return (
    v instanceof Timestamp ||
    (typeof v === 'object' &&
      v !== null &&
      'toDate' in v &&
      typeof (v as { toDate?: unknown }).toDate === 'function')
  );
}

/**
 * Inspecciona (solo lectura) el estado estructural de los documentos reales implicados
 * en crearEnvioDesdeSeleccion y, si el usuario es admin, ejecuta las pruebas aisladas __diag__.
 * No expone PII ni importes.
 */
export async function diagnosticarFalloPermisosCreacionEnvio(params: {
  userProfile: UserProfile | null | undefined;
  uid: string;
  envioId: number;
  periodoTicket?: string;
  pedidoIds: number[];
  entregaDocIds: string[];
}): Promise<string> {
  const { userProfile, uid, envioId, periodoTicket, pedidoIds, entregaDocIds } = params;
  const hallazgos: string[] = [];

  const leerEstado = async (
    etiqueta: string,
    ruta: string,
    inspeccionar: (existe: boolean, data: Record<string, unknown> | undefined) => void
  ) => {
    try {
      const partes = ruta.split('/');
      const snap = await getDoc(doc(db, partes[0], partes.slice(1).join('/')));
      inspeccionar(
        snap.exists(),
        snap.exists() ? (snap.data() as Record<string, unknown>) : undefined
      );
    } catch (err) {
      const info = describirErrorDiagnostico(err);
      hallazgos.push(`- ${etiqueta} (${ruta}): error al leer [${info.codigo}]`);
    }
  };

  const tareas: Promise<void>[] = [
    leerEstado('Perfil activo', `users/${uid}`, (existe, data) => {
      if (!existe || !data) {
        hallazgos.push(`- users/${uid}: NO existe en Firestore`);
      } else {
        hallazgos.push(
          `- users/${uid}: rol=${String(data.rol)}, activo=${String(data.activo)}`
        );
      }
    }),
    leerEstado('Contador envíos', 'config/contadorEnvios', (existe, data) => {
      if (!existe || !data) {
        hallazgos.push('- config/contadorEnvios: no existe');
      } else {
        hallazgos.push(
          `- config/contadorEnvios: ultimoId=${String(data.ultimoId)} (tipo=${typeof data.ultimoId}) vs objetivo=${envioId}`
        );
      }
    }),
    leerEstado('Envío destino', `envios/${envioId}`, (existe) => {
      if (existe) {
        hallazgos.push(
          `- envios/${envioId}: YA EXISTE en Firestore (transaction.set ejecutó UPDATE en vez de CREATE)`
        );
      } else {
        hallazgos.push(`- envios/${envioId}: libre (no existe)`);
      }
    }),
    ...pedidoIds.map((pid) =>
      leerEstado(`Pedido #${pid}`, `pedidos/${pid}`, (existe, data) => {
        if (!existe || !data) {
          hallazgos.push(`- pedidos/${pid}: no existe`);
          return;
        }
        const cp = data.creadoPor;
        const ceOk = esTimestampRealClient(data.creadoEn);
        const cpOk = typeof cp === 'string' && cp.length >= 1 && cp.length <= 128;
        const dest = data.destinatario as Record<string, unknown> | undefined;
        const pais = dest && typeof dest.pais === 'string' ? dest.pais : 'N/A';
        hallazgos.push(
          `- pedidos/${pid}: estado=${String(data.estado)}, creadoPorOk=${cpOk}, creadoEnTs=${ceOk}, pais=${pais}`
        );
      })
    ),
    ...entregaDocIds.map((docId) =>
      leerEstado('Entrega Nacex', `entregasNacex/${docId}`, (existe, data) => {
        if (existe) {
          hallazgos.push(
            `- entregasNacex/${docId}: YA EXISTE (estado=${String(data?.estado)})`
          );
        } else {
          hallazgos.push(`- entregasNacex/${docId}: libre (no existe)`);
        }
      })
    ),
  ];

  if (periodoTicket) {
    tareas.push(
      leerEstado('Contador ticket', `contadoresTickets/${periodoTicket}`, (existe, data) => {
        if (!existe || !data) {
          hallazgos.push(`- contadoresTickets/${periodoTicket}: libre (no existe)`);
        } else {
          hallazgos.push(
            `- contadoresTickets/${periodoTicket}: YA EXISTE (ultimoCorrelativo=${String(data.ultimoCorrelativo)})`
          );
        }
      }),
      leerEstado('Ticket destino', `ticketsEnvio/${envioId}`, (existe) => {
        if (existe) {
          hallazgos.push(
            `- ticketsEnvio/${envioId}: YA EXISTE en Firestore (transaction.set ejecutó UPDATE en vez de CREATE)`
          );
        } else {
          hallazgos.push(`- ticketsEnvio/${envioId}: libre (no existe)`);
        }
      })
    );
  }

  await Promise.all(tareas);

  const secciones: string[] = ['Comprobación de documentos reales:', ...hallazgos];

  if (userProfile && userProfile.rol === 'admin' && userProfile.activo === true) {
    try {
      const diag = await ejecutarDiagnosticoPermisosAdmin(userProfile);
      secciones.push(
        `Pruebas aisladas (__diag__) [${diag.todasOk ? '6/6 OK' : 'CON FALLOS'} | ${diag.limpiezaDetalle}]:`,
        ...diag.pasos.map(
          (p) =>
            `- [${p.ok ? 'OK' : `FALLO ${p.codigoError || ''}`}] ${p.titulo} (${p.operacion} ${p.ruta})${p.ok ? '' : `: ${p.detalle}`}`
        )
      );
    } catch (diagErr) {
      const info = describirErrorDiagnostico(diagErr);
      secciones.push(`Pruebas aisladas (__diag__): no se pudieron ejecutar (${info.codigo}).`);
    }
  }

  return secciones.join('\n');
}

/**
 * Inspecciona (solo lectura) el documento ticketsEnvio/{envioId} y la sesión activa
 * cuando falla update de impresión, sin exponer PII ni importes.
 */
export async function diagnosticarFalloPermisosUpdateTicket(params: {
  userProfile: UserProfile | null | undefined;
  uid: string;
  envioId: number;
}): Promise<string> {
  const { userProfile, uid, envioId } = params;
  const hallazgos: string[] = [];

  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) {
      hallazgos.push(`- users/${uid}: NO existe en Firestore`);
    } else {
      const ud = userSnap.data() as Record<string, unknown>;
      hallazgos.push(`- users/${uid}: rol=${String(ud.rol)}, activo=${String(ud.activo)}`);
    }
  } catch (err) {
    const info = describirErrorDiagnostico(err);
    hallazgos.push(`- users/${uid}: error al leer [${info.codigo}]`);
  }

  try {
    const ticketSnap = await getDoc(doc(db, 'ticketsEnvio', String(envioId)));
    if (!ticketSnap.exists()) {
      hallazgos.push(`- ticketsEnvio/${envioId}: NO existe en Firestore`);
    } else {
      const td = ticketSnap.data() as Record<string, unknown>;
      const keys = Object.keys(td);
      const canonSet = new Set<string>(CAMPOS_CANONICOS_TICKET_ENVIO);
      const faltantes = CAMPOS_CANONICOS_TICKET_ENVIO.filter((k) => !keys.includes(k));
      const extras = keys.filter((k) => !canonSet.has(k));
      const imp = Array.isArray(td.impresiones) ? td.impresiones : null;
      const impFechasOk = imp
        ? imp.every(
            (item) =>
              typeof item === 'object' &&
              item !== null &&
              esTimestampRealClient((item as Record<string, unknown>).fecha)
          )
        : false;
      const totalEq =
        Number(td.totalCent) === Number(td.totalAntesRedondeoCent) + Number(td.redondeoCent);
      const lineasLen = Array.isArray(td.lineas) ? td.lineas.length : -1;
      const desgloseLen = Array.isArray(td.desgloseIgi) ? td.desgloseIgi.length : -1;
      hallazgos.push(
        `- ticketsEnvio/${envioId}: existe=true, canonico=${faltantes.length === 0 && extras.length === 0}, faltantes=[${faltantes.join(',')}], extras=[${extras.join(',')}], envioId=${String(td.envioId)} (${typeof td.envioId}), serie=${String(td.serie)}, anio=${String(td.anio)}, corr=${String(td.correlativo)}, fechaTs=${esTimestampRealClient(td.fecha)}, creadoEnTs=${esTimestampRealClient(td.creadoEn)}, actualizadoEnTs=${esTimestampRealClient(td.actualizadoEn)}, creadoPorOk=${typeof td.creadoPor === 'string' && td.creadoPor.length > 0}, lineas=${lineasLen}, desglose=${desgloseLen}, totalEq=${totalEq}, ancho=${String(td.anchoPapel)} (${typeof td.anchoPapel}), impresiones=${imp ? imp.length : typeof td.impresiones}, impFechasTs=${impFechasOk}`
      );
    }
  } catch (err) {
    const info = describirErrorDiagnostico(err);
    hallazgos.push(`- ticketsEnvio/${envioId}: error al leer [${info.codigo}]`);
  }

  try {
    const envioSnap = await getDoc(doc(db, 'envios', String(envioId)));
    if (!envioSnap.exists()) {
      hallazgos.push(`- envios/${envioId}: no existe`);
    } else {
      const ed = envioSnap.data() as Record<string, unknown>;
      hallazgos.push(`- envios/${envioId}: estado=${String(ed.estado)}`);
    }
  } catch (err) {
    const info = describirErrorDiagnostico(err);
    hallazgos.push(`- envios/${envioId}: error al leer [${info.codigo}]`);
  }

  const secciones: string[] = ['Diagnóstico de actualización de ticket:', ...hallazgos];

  if (userProfile && userProfile.rol === 'admin' && userProfile.activo === true) {
    try {
      const diag = await ejecutarDiagnosticoPermisosAdmin(userProfile);
      secciones.push(
        `Pruebas aisladas (__diag__) [${diag.todasOk ? '6/6 OK' : 'CON FALLOS'} | ${diag.limpiezaDetalle}]:`,
        ...diag.pasos.map(
          (p) =>
            `- [${p.ok ? 'OK' : `FALLO ${p.codigoError || ''}`}] ${p.titulo} (${p.operacion} ${p.ruta})${p.ok ? '' : `: ${p.detalle}`}`
        )
      );
    } catch (diagErr) {
      const info = describirErrorDiagnostico(diagErr);
      secciones.push(`Pruebas aisladas (__diag__): no se pudieron ejecutar (${info.codigo}).`);
    }
  }

  return secciones.join('\n');
}

