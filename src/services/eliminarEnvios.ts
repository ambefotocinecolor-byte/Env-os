import * as XLSX from 'xlsx';
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  construirResumenYEnriquecerEnvio,
  normalizarNombrePersona,
  normalizarNumeracionLineasPedido,
  obtenerPersonaEfectivaBulto,
  obtenerPersonasUnicasEnvio,
  prepararActualizacionImputacionesPedido,
  redondearImporte,
  sonBultosIguales,
  sonResumenesIguales,
} from './sincronizacion';
import { centimosAEuros } from './tickets';
import {
  EntregaNacex,
  Envio,
  EstadoEnvio,
  HistorialEstado,
  LineaPedido,
  Pedido,
  RolUsuario,
  TicketEnvio,
  UserProfile,
} from '../types/pedido';

export const MAX_OPERACIONES_LOTE_ELIMINACION = 450;
export const MAX_IDS_POR_REGISTRO_ELIMINACION = 1000;

export interface ResumenEliminacionEnvios {
  totalSeleccionados: number;
  desgloseSeleccionados: Record<EstadoEnvio, number>;
  cantidadEntregadosSeleccionados: number;
  enviosAEliminar: Envio[];
  enviosOmitidos: Envio[];
  desgloseAEliminar: Record<EstadoEnvio, number>;
  bultosLiberados: number;
  pedidosAfectados: number;
  ticketsAEliminar: number;
  comprobantesNacexConservados: number;
  comprobantesNacexEliminados: number;
}

export interface FilaBackupEliminacionEnvio {
  ID_Envio: number;
  Referencia_Envio: string;
  Estado: EstadoEnvio;
  Fecha: string;
  Persona_Envio: string;
  Importe_EUR: number;
  Numero_Ticket: string;
  Total_Ticket_EUR: number | string;
  ID_Pedido: number | string;
  Referencia_Pedido: string;
  Producto: string;
  Cantidad: number | string;
  Entregado_A_Nacex_Por: string;
  Entregado_A_Nacex_En: string;
}

export type OperacionLoteEliminacion =
  | {
      coleccion: 'pedidos';
      docId: string;
      tipo: 'update';
      data: Record<string, unknown>;
    }
  | {
      coleccion: 'envios';
      docId: string;
      tipo: 'update';
      data: Record<string, unknown>;
    }
  | {
      coleccion: 'envios';
      docId: string;
      tipo: 'delete';
    }
  | {
      coleccion: 'ticketsEnvio';
      docId: string;
      tipo: 'delete';
    }
  | {
      coleccion: 'entregasNacex';
      docId: string;
      tipo: 'update';
      data: Record<string, unknown>;
    }
  | {
      coleccion: 'entregasNacex';
      docId: string;
      tipo: 'delete';
    };

export interface EstadoSimulacionEliminacion {
  enviosMap: Map<number, Envio>;
  pedidosMap: Map<number, Pedido>;
  ticketsMap: Map<number, TicketEnvio>;
  entregasNacexMap: Map<string, EntregaNacex>;
}

export interface LotePlanificadoEliminacion {
  indiceLote: number;
  envioIds: number[];
  operaciones: OperacionLoteEliminacion[];
  estadoSiguiente: EstadoSimulacionEliminacion;
}

export interface PlanEliminacionEnvios {
  enviosAEliminarIds: number[];
  enviosOmitidosIds: number[];
  lotes: LotePlanificadoEliminacion[];
}

export interface FalloEliminacionEnvio {
  envioId: number;
  referencia: string;
  motivo: string;
}

export interface ProgresoEliminacionEnvios {
  eliminados: number;
  totalAEliminar: number;
  loteActual: number;
  totalLotes: number;
  deteniendo: boolean;
}

export interface ResultadoEliminacionMasivaEnvios {
  totalSolicitados: number;
  eliminados: number;
  envioIdsEliminados: number[];
  omitidos: number;
  envioIdsOmitidos: number[];
  fallidos: FalloEliminacionEnvio[];
  detenido: boolean;
  copiaDescargada: boolean;
  incluyeEntregados: boolean;
  registrosAuditoriaCreados: number;
}

export function verificarPermisoAdminEliminacion(rol?: RolUsuario | string): void {
  if (rol !== 'admin') {
    throw new Error('Solo un administrador puede eliminar envíos.');
  }
}

function crearConteoVacioPorEstado(): Record<EstadoEnvio, number> {
  return {
    Pendiente: 0,
    Preparado: 0,
    Enviado: 0,
    Entregado: 0,
    Incidencia: 0,
  };
}

function formatearFechaHoraSegura(valor: unknown): string {
  if (!valor) return '';
  let dateObj: Date | null = null;
  if (valor instanceof Date) {
    dateObj = valor;
  } else if (typeof valor === 'string' || typeof valor === 'number') {
    const parsed = new Date(valor);
    if (!Number.isNaN(parsed.getTime())) dateObj = parsed;
    else if (typeof valor === 'string') return valor.trim();
  } else if (typeof valor === 'object') {
    const obj = valor as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') {
      dateObj = obj.toDate();
    } else if (typeof obj.seconds === 'number') {
      dateObj = new Date(obj.seconds * 1000);
    }
  }
  if (!dateObj || Number.isNaN(dateObj.getTime())) return '';
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function dividirIdsParaRegistroEliminacion(
  ids: number[],
  maxPorDocumento: number = MAX_IDS_POR_REGISTRO_ELIMINACION
): number[][] {
  const unicos = Array.from(
    new Set(
      (ids || [])
        .map((id) => Math.trunc(Number(id)))
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  if (unicos.length === 0) return [[]];

  const limite = Math.max(1, Math.trunc(maxPorDocumento));
  const chunks: number[][] = [];
  for (let i = 0; i < unicos.length; i += limite) {
    chunks.push(unicos.slice(i, i + limite));
  }
  return chunks;
}

export function calcularResumenEliminacionEnvios(params: {
  enviosSeleccionados: Envio[];
  pedidosMap: Map<number, Pedido>;
  ticketsPorEnvioId: Map<number, TicketEnvio>;
  entregasNacex: EntregaNacex[];
  incluirEntregados: boolean;
}): ResumenEliminacionEnvios {
  const {
    enviosSeleccionados,
    pedidosMap,
    ticketsPorEnvioId,
    entregasNacex,
    incluirEntregados,
  } = params;

  const desgloseSeleccionados = crearConteoVacioPorEstado();
  const desgloseAEliminar = crearConteoVacioPorEstado();
  const enviosAEliminar: Envio[] = [];
  const enviosOmitidos: Envio[] = [];

  for (const e of enviosSeleccionados) {
    if (e.estado in desgloseSeleccionados) {
      desgloseSeleccionados[e.estado]++;
    }
    if (!incluirEntregados && e.estado === 'Entregado') {
      enviosOmitidos.push(e);
    } else {
      enviosAEliminar.push(e);
      if (e.estado in desgloseAEliminar) {
        desgloseAEliminar[e.estado]++;
      }
    }
  }

  const eliminarIdsSet = new Set(enviosAEliminar.map((e) => e.id));
  const pedidosAfectadosSet = new Set<number>();
  let bultosLiberados = 0;
  let ticketsAEliminar = 0;

  for (const e of enviosAEliminar) {
    const bultos = e.bultos || [];
    bultosLiberados += bultos.length;
    for (const b of bultos) {
      if (b.pedidoId > 0) pedidosAfectadosSet.add(b.pedidoId);
    }
    if (ticketsPorEnvioId.has(e.id)) {
      ticketsAEliminar++;
    }
  }

  for (const ped of pedidosMap.values()) {
    const tieneLinea = (ped.lineas || []).some(
      (l) => typeof l.envioId === 'number' && eliminarIdsSet.has(l.envioId)
    );
    const tieneImp = (ped.imputacionesEnvio || []).some((imp) =>
      eliminarIdsSet.has(imp.envioId)
    );
    if (tieneLinea || tieneImp) {
      pedidosAfectadosSet.add(ped.id);
    }
  }

  let comprobantesNacexConservados = 0;
  let comprobantesNacexEliminados = 0;
  for (const docEntrega of entregasNacex) {
    if (!eliminarIdsSet.has(docEntrega.envioId)) continue;
    if (docEntrega.estado === 'Entregado') {
      comprobantesNacexConservados++;
    } else {
      comprobantesNacexEliminados++;
    }
  }

  return {
    totalSeleccionados: enviosSeleccionados.length,
    desgloseSeleccionados,
    cantidadEntregadosSeleccionados: desgloseSeleccionados.Entregado,
    enviosAEliminar,
    enviosOmitidos,
    desgloseAEliminar,
    bultosLiberados,
    pedidosAfectados: pedidosAfectadosSet.size,
    ticketsAEliminar,
    comprobantesNacexConservados,
    comprobantesNacexEliminados,
  };
}

export function construirFilasBackupEnviosExcel(params: {
  envios: Envio[];
  ticketsPorEnvioId: Map<number, TicketEnvio>;
  entregasNacex: EntregaNacex[];
}): FilaBackupEliminacionEnvio[] {
  const { envios, ticketsPorEnvioId, entregasNacex } = params;

  const entregasPorClaveExacta = new Map<string, EntregaNacex>();
  const entregasPorEnvioPedido = new Map<string, EntregaNacex>();

  for (const d of entregasNacex) {
    if (d.estado !== 'Entregado') continue;
    entregasPorClaveExacta.set(`${d.envioId}::${d.personaClave}::${d.pedidoId}`, d);
    if (!entregasPorEnvioPedido.has(`${d.envioId}::${d.pedidoId}`)) {
      entregasPorEnvioPedido.set(`${d.envioId}::${d.pedidoId}`, d);
    }
  }

  const filas: FilaBackupEliminacionEnvio[] = [];

  for (const envio of envios) {
    const ticket = ticketsPorEnvioId.get(envio.id);
    const numTicket = ticket?.numero || '';
    const totalTicket: number | string =
      ticket && typeof ticket.totalCent === 'number'
        ? centimosAEuros(ticket.totalCent)
        : '';
    const personasEnvioTexto =
      obtenerPersonasUnicasEnvio(envio).join(', ') || envio.personaEnvio || '';
    const importeEnvio = redondearImporte(envio.importe ?? 0);
    const bultos = envio.bultos || [];

    if (bultos.length === 0) {
      filas.push({
        ID_Envio: envio.id,
        Referencia_Envio: envio.referencia || '',
        Estado: envio.estado,
        Fecha: envio.fecha || '',
        Persona_Envio: personasEnvioTexto,
        Importe_EUR: importeEnvio,
        Numero_Ticket: numTicket,
        Total_Ticket_EUR: totalTicket,
        ID_Pedido: '',
        Referencia_Pedido: '',
        Producto: '',
        Cantidad: '',
        Entregado_A_Nacex_Por: '',
        Entregado_A_Nacex_En: '',
      });
      continue;
    }

    for (const b of bultos) {
      const personaBulto = obtenerPersonaEfectivaBulto(b, envio);
      const personaClave = normalizarNombrePersona(personaBulto);
      const entregaDoc =
        (personaClave
          ? entregasPorClaveExacta.get(`${envio.id}::${personaClave}::${b.pedidoId}`)
          : undefined) || entregasPorEnvioPedido.get(`${envio.id}::${b.pedidoId}`);

      const entregadoPor =
        entregaDoc?.entregadoANacexPor ||
        b.entregadoANacexPor ||
        (entregaDoc?.estado === 'Entregado' ? entregaDoc.personaEnvio : '') ||
        '';
      const entregadoEn = formatearFechaHoraSegura(
        entregaDoc?.entregadoANacexEn ?? b.entregadoANacexEn
      );

      filas.push({
        ID_Envio: envio.id,
        Referencia_Envio: envio.referencia || '',
        Estado: envio.estado,
        Fecha: envio.fecha || '',
        Persona_Envio: personaBulto || personasEnvioTexto,
        Importe_EUR: importeEnvio,
        Numero_Ticket: numTicket,
        Total_Ticket_EUR: totalTicket,
        ID_Pedido: b.pedidoId,
        Referencia_Pedido: b.pedidoReferencia || '',
        Producto: b.producto || '',
        Cantidad: b.cantidad,
        Entregado_A_Nacex_Por: entregadoPor,
        Entregado_A_Nacex_En: entregadoEn,
      });
    }
  }

  return filas;
}

export function descargarCopiaSeguridadEnviosExcel(params: {
  envios: Envio[];
  ticketsPorEnvioId: Map<number, TicketEnvio>;
  entregasNacex: EntregaNacex[];
}): void {
  const filas = construirFilasBackupEnviosExcel(params);
  if (filas.length === 0) {
    throw new Error('No hay filas de envío para generar la copia de seguridad en Excel.');
  }

  const fechaHoy = new Date().toISOString().slice(0, 10);
  const ws = XLSX.utils.json_to_sheet(filas);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'CopiaSeguridadEnvios');
  const nombreArchivo = `copia_seguridad_envios_${fechaHoy}_${Date.now()}.xlsx`;
  XLSX.writeFile(wb, nombreArchivo);
}

function clonarLineaPedidoLimpia(linea: LineaPedido, liberar: boolean): LineaPedido {
  if (liberar) {
    const limpia: LineaPedido = {
      id: String(linea.id || '').slice(0, 64),
      producto: String(linea.producto || '').trim().slice(0, 240),
      cantidad: Math.max(1, Math.trunc(Number(linea.cantidad) || 1)),
    };
    if (
      typeof linea.numeroBultoPedido === 'number' &&
      Number.isInteger(linea.numeroBultoPedido) &&
      linea.numeroBultoPedido >= 1
    ) {
      limpia.numeroBultoPedido = Math.trunc(linea.numeroBultoPedido);
    }
    return limpia;
  }

  const conservada: LineaPedido = {
    id: String(linea.id || '').slice(0, 64),
    producto: String(linea.producto || '').trim().slice(0, 240),
    cantidad: Math.max(1, Math.trunc(Number(linea.cantidad) || 1)),
  };
  if (
    typeof linea.numeroBultoPedido === 'number' &&
    Number.isInteger(linea.numeroBultoPedido) &&
    linea.numeroBultoPedido >= 1
  ) {
    conservada.numeroBultoPedido = Math.trunc(linea.numeroBultoPedido);
  }
  if (typeof linea.envioId === 'number' && linea.envioId > 0) {
    conservada.envioId = Math.trunc(linea.envioId);
  }
  if (typeof linea.entregado === 'boolean') {
    conservada.entregado = linea.entregado;
  }
  if (
    linea.entregado === true &&
    linea.entregadoEn !== undefined &&
    linea.entregadoEn !== null
  ) {
    conservada.entregadoEn = linea.entregadoEn;
  }
  return conservada;
}

function serializarLineasParaFirestore(lineas: LineaPedido[]): Record<string, unknown>[] {
  return lineas.slice(0, 50).map((l, idx) => {
    const out: Record<string, unknown> = {
      id: String(l.id || `linea-${idx + 1}`).slice(0, 64),
      producto: String(l.producto || '').trim().slice(0, 240),
      cantidad: Math.max(1, Math.trunc(Number(l.cantidad) || 1)),
      numeroBultoPedido: idx + 1,
    };
    if (typeof l.envioId === 'number' && l.envioId > 0) {
      out.envioId = Math.trunc(l.envioId);
    }
    if (typeof l.entregado === 'boolean') {
      out.entregado = l.entregado;
    }
    if (l.entregado === true && l.entregadoEn !== undefined && l.entregadoEn !== null) {
      out.entregadoEn = l.entregadoEn;
    }
    return out;
  });
}

function serializarHistorialPedidoParaFirestore(
  historial: HistorialEstado[]
): Record<string, unknown>[] {
  return historial.slice(-50).map((h) => {
    const esTimestamp =
      typeof h.fecha === 'object' &&
      h.fecha !== null &&
      ('toDate' in h.fecha || 'seconds' in h.fecha || h.fecha instanceof Date);
    return {
      estado: h.estado,
      fecha: esTimestamp ? h.fecha : String(h.fecha || '').slice(0, 32),
      ...(h.nota && String(h.nota).trim()
        ? { nota: String(h.nota).trim().slice(0, 200) }
        : {}),
      ...(h.usuario && String(h.usuario).trim()
        ? { usuario: String(h.usuario).trim().slice(0, 120) }
        : {}),
    };
  });
}

export function construirLoteDesdeEstado(params: {
  estado: EstadoSimulacionEliminacion;
  envioIdsEnLote: number[];
  actorNombre: string;
  ahoraTimestamp: unknown;
  serverTimestampValor: unknown;
  indiceLote?: number;
}): LotePlanificadoEliminacion {
  const {
    estado,
    envioIdsEnLote,
    actorNombre,
    ahoraTimestamp,
    serverTimestampValor,
    indiceLote = 0,
  } = params;

  const nombreActor = (actorNombre || 'Administrador').trim().slice(0, 120) || 'Administrador';
  const eliminadosSet = new Set(envioIdsEnLote);

  const nuevoEnviosMap = new Map<number, Envio>(estado.enviosMap);
  const nuevoPedidosMap = new Map<number, Pedido>(estado.pedidosMap);
  const nuevoTicketsMap = new Map<number, TicketEnvio>(estado.ticketsMap);
  const nuevoEntregasMap = new Map<string, EntregaNacex>(estado.entregasNacexMap);

  const operaciones: OperacionLoteEliminacion[] = [];

  const enviosRestantes = Array.from(nuevoEnviosMap.values()).filter(
    (e) => !eliminadosSet.has(e.id)
  );

  // Recopilar pedidos afectados por los envíos eliminados en este lote
  const bultoLineaIdsPorEnvioPedido = new Map<number, Map<number, Set<string>>>();
  const pedidoIdsAfectados = new Set<number>();

  for (const eid of envioIdsEnLote) {
    const envio = nuevoEnviosMap.get(eid);
    if (!envio) continue;
    const mapPorPedido = new Map<number, Set<string>>();
    for (const b of envio.bultos || []) {
      if (b.pedidoId > 0) {
        pedidoIdsAfectados.add(b.pedidoId);
        let setIds = mapPorPedido.get(b.pedidoId);
        if (!setIds) {
          setIds = new Set<string>();
          mapPorPedido.set(b.pedidoId, setIds);
        }
        if (b.lineaId) setIds.add(b.lineaId);
      }
    }
    bultoLineaIdsPorEnvioPedido.set(eid, mapPorPedido);
  }

  for (const ped of nuevoPedidosMap.values()) {
    const refEnLineas = (ped.lineas || []).some(
      (l) => typeof l.envioId === 'number' && eliminadosSet.has(l.envioId)
    );
    const refEnImps = (ped.imputacionesEnvio || []).some((imp) =>
      eliminadosSet.has(imp.envioId)
    );
    if (refEnLineas || refEnImps) {
      pedidoIdsAfectados.add(ped.id);
    }
  }

  // 1. Actualizar cada pedido afectado UNA sola vez en el lote
  const pedidoIdsOrdenados = Array.from(pedidoIdsAfectados).sort((a, b) => a - b);

  for (const pid of pedidoIdsOrdenados) {
    const pedido = nuevoPedidosMap.get(pid);
    if (!pedido) continue;

    let lineasModificadas = false;
    const enviosQueCausaronReversion = new Set<number>();

    const nuevasLineasBase = (pedido.lineas || []).map((l) => {
      let matchedEnvioId: number | undefined;
      if (typeof l.envioId === 'number' && eliminadosSet.has(l.envioId)) {
        matchedEnvioId = l.envioId;
      } else if (!l.envioId && l.id) {
        for (const eid of envioIdsEnLote) {
          const idsDePed = bultoLineaIdsPorEnvioPedido.get(eid)?.get(pid);
          if (idsDePed && idsDePed.has(l.id)) {
            matchedEnvioId = eid;
            break;
          }
        }
      }

      if (matchedEnvioId !== undefined) {
        lineasModificadas = true;
        const envioOrigen = nuevoEnviosMap.get(matchedEnvioId);
        if (
          pedido.estado === 'Entregado' &&
          (l.entregado === true || envioOrigen?.estado === 'Entregado')
        ) {
          enviosQueCausaronReversion.add(matchedEnvioId);
        }
        return clonarLineaPedidoLimpia(l, true);
      }

      return clonarLineaPedidoLimpia(l, false);
    });

    const nuevasLineas = normalizarNumeracionLineasPedido(nuevasLineasBase);

    if (pedido.estado === 'Entregado') {
      for (const eid of envioIdsEnLote) {
        const envioOrigen = nuevoEnviosMap.get(eid);
        const tieneImp = (pedido.imputacionesEnvio || []).some((imp) => imp.envioId === eid);
        const tieneBulto = (envioOrigen?.bultos || []).some((b) => b.pedidoId === pid);
        if (envioOrigen?.estado === 'Entregado' && (tieneImp || tieneBulto)) {
          enviosQueCausaronReversion.add(eid);
        }
      }
    }

    const revertirAEnviado =
      pedido.estado === 'Entregado' && enviosQueCausaronReversion.size > 0;

    let historialActualizado: HistorialEstado[] = [...(pedido.historialEstados || [])];
    if (revertirAEnviado) {
      const idsRevOrdenados = Array.from(enviosQueCausaronReversion).sort((a, b) => a - b);
      for (const eidRev of idsRevOrdenados) {
        historialActualizado.push({
          estado: 'Enviado',
          fecha: ahoraTimestamp,
          usuario: nombreActor,
          nota: `Envío #${eidRev} eliminado por ${nombreActor}`,
        });
      }
      historialActualizado = historialActualizado.slice(-50);
    }

    const recalc = prepararActualizacionImputacionesPedido(
      { id: pedido.id, imputacionesManuales: pedido.imputacionesManuales },
      enviosRestantes
    );

    const estadoFinal = revertirAEnviado ? 'Enviado' : pedido.estado;

    const pedidoActualizado: Pedido = {
      ...pedido,
      estado: estadoFinal,
      lineas: nuevasLineas,
      historialEstados: historialActualizado,
      imputacionesEnvio: recalc.imputacionesEnvio,
      importeTotal: recalc.importeTotal,
      personaEnvio: recalc.personaEnvio,
    };
    nuevoPedidosMap.set(pid, pedidoActualizado);

    const payloadPedido: Record<string, unknown> = {
      imputacionesEnvio: recalc.imputacionesEnvio,
      importeTotal: recalc.importeTotal,
      personaEnvio: recalc.personaEnvio,
      actualizadoEn: serverTimestampValor,
    };

    if (lineasModificadas) {
      payloadPedido.lineas = serializarLineasParaFirestore(nuevasLineas);
    }
    if (revertirAEnviado) {
      payloadPedido.estado = 'Enviado';
      payloadPedido.historialEstados =
        serializarHistorialPedidoParaFirestore(historialActualizado);
    }

    operaciones.push({
      coleccion: 'pedidos',
      docId: String(pid),
      tipo: 'update',
      data: payloadPedido,
    });
  }

  // 2. Recalcular bultos (N de M / pedido) y resumenPedidos (faltan/faltantes) en envíos restantes que compartan pedidos
  for (const otroEnvio of enviosRestantes) {
    const compartePedido = (otroEnvio.bultos || []).some((b) =>
      pedidoIdsAfectados.has(b.pedidoId)
    );
    if (!compartePedido) continue;

    const resOtro = construirResumenYEnriquecerEnvio(otroEnvio, nuevoPedidosMap);
    if (
      !sonBultosIguales(otroEnvio.bultos, resOtro.bultos) ||
      !sonResumenesIguales(otroEnvio.resumenPedidos, resOtro.resumenPedidos)
    ) {
      nuevoEnviosMap.set(otroEnvio.id, {
        ...otroEnvio,
        bultos: resOtro.bultos,
        resumenPedidos: resOtro.resumenPedidos,
      });
      operaciones.push({
        coleccion: 'envios',
        docId: String(otroEnvio.id),
        tipo: 'update',
        data: {
          bultos: resOtro.bultos,
          resumenPedidos: resOtro.resumenPedidos,
          actualizadoEn: serverTimestampValor,
        },
      });
    }
  }

  // 3. Por cada envío del lote: borrar ticket (si existe), limpiar/marcar entregasNacex y borrar el envío
  for (const eid of envioIdsEnLote) {
    if (nuevoTicketsMap.has(eid)) {
      nuevoTicketsMap.delete(eid);
      operaciones.push({
        coleccion: 'ticketsEnvio',
        docId: String(eid),
        tipo: 'delete',
      });
    }

    for (const [docId, docEntrega] of Array.from(nuevoEntregasMap.entries())) {
      if (docEntrega.envioId !== eid) continue;
      if (docEntrega.estado === 'Pendiente' || docEntrega.estado === 'Anulado') {
        nuevoEntregasMap.delete(docId);
        operaciones.push({
          coleccion: 'entregasNacex',
          docId,
          tipo: 'delete',
        });
      } else if (docEntrega.estado === 'Entregado' && docEntrega.envioEliminado !== true) {
        nuevoEntregasMap.set(docId, {
          ...docEntrega,
          envioEliminado: true,
        });
        operaciones.push({
          coleccion: 'entregasNacex',
          docId,
          tipo: 'update',
          data: {
            envioEliminado: true,
            actualizadoEn: serverTimestampValor,
          },
        });
      }
    }

    if (nuevoEnviosMap.has(eid)) {
      nuevoEnviosMap.delete(eid);
      operaciones.push({
        coleccion: 'envios',
        docId: String(eid),
        tipo: 'delete',
      });
    }
  }

  return {
    indiceLote,
    envioIds: [...envioIdsEnLote],
    operaciones,
    estadoSiguiente: {
      enviosMap: nuevoEnviosMap,
      pedidosMap: nuevoPedidosMap,
      ticketsMap: nuevoTicketsMap,
      entregasNacexMap: nuevoEntregasMap,
    },
  };
}

/**
 * Planifica de forma determinista la eliminación masiva de envíos en lotes atómicos
 * de máximo `maxOpsPorLote` escrituras (por defecto 450).
 */
export function planificarEliminacionEnvios(params: {
  enviosSeleccionados: Envio[];
  enviosMap: Map<number, Envio>;
  pedidosMap: Map<number, Pedido>;
  ticketsMap: Map<number, TicketEnvio>;
  entregasNacexMap: Map<string, EntregaNacex>;
  incluirEntregados: boolean;
  actorNombre: string;
  maxOpsPorLote?: number;
  ahoraTimestamp?: unknown;
  serverTimestampValor?: unknown;
}): PlanEliminacionEnvios {
  const {
    enviosSeleccionados,
    enviosMap,
    pedidosMap,
    ticketsMap,
    entregasNacexMap,
    incluirEntregados,
    actorNombre,
    maxOpsPorLote = MAX_OPERACIONES_LOTE_ELIMINACION,
    ahoraTimestamp = new Date().toISOString().slice(0, 16).replace('T', ' '),
    serverTimestampValor = '__SERVER_TIMESTAMP__',
  } = params;

  const limite = Math.max(1, Math.min(450, Math.trunc(maxOpsPorLote)));

  const enviosAEliminarIds: number[] = [];
  const enviosOmitidosIds: number[] = [];

  for (const e of enviosSeleccionados) {
    if (!incluirEntregados && e.estado === 'Entregado') {
      enviosOmitidosIds.push(e.id);
    } else {
      enviosAEliminarIds.push(e.id);
    }
  }

  const entregasPorEnvio = new Map<number, number>();
  for (const d of entregasNacexMap.values()) {
    entregasPorEnvio.set(d.envioId, (entregasPorEnvio.get(d.envioId) || 0) + 1);
  }

  const enviosPorPedido = new Map<number, Set<number>>();
  for (const e of enviosMap.values()) {
    for (const b of e.bultos || []) {
      if (b.pedidoId <= 0) continue;
      let setEids = enviosPorPedido.get(b.pedidoId);
      if (!setEids) {
        setEids = new Set<number>();
        enviosPorPedido.set(b.pedidoId, setEids);
      }
      setEids.add(e.id);
    }
  }

  const pedidosDeEnvio = (eid: number, estado: EstadoSimulacionEliminacion): number[] => {
    const envio = estado.enviosMap.get(eid);
    const set = new Set<number>();
    for (const b of envio?.bultos || []) {
      if (b.pedidoId > 0) set.add(b.pedidoId);
    }
    return Array.from(set);
  };

  let estadoActual: EstadoSimulacionEliminacion = {
    enviosMap: new Map(enviosMap),
    pedidosMap: new Map(pedidosMap),
    ticketsMap: new Map(ticketsMap),
    entregasNacexMap: new Map(entregasNacexMap),
  };

  const lotes: LotePlanificadoEliminacion[] = [];
  let chunkActual: number[] = [];
  let pedidosEnChunk = new Set<number>();
  let enviosRestantesEnChunk = new Set<number>();
  let opsDirectasEnChunk = 0;

  const totalOpsEstimadasCon = (eid: number): number => {
    const nuevasOpsDirectas =
      1 +
      (estadoActual.ticketsMap.has(eid) ? 1 : 0) +
      (entregasPorEnvio.get(eid) || 0);

    const peds = pedidosDeEnvio(eid, estadoActual);
    const nuevosPeds = new Set(pedidosEnChunk);
    const nuevosRestantes = new Set(enviosRestantesEnChunk);
    const chunkConEid = new Set([...chunkActual, eid]);

    for (const pid of peds) {
      nuevosPeds.add(pid);
      const relacionados = enviosPorPedido.get(pid);
      if (relacionados) {
        for (const relEid of relacionados) {
          if (!chunkConEid.has(relEid) && estadoActual.enviosMap.has(relEid)) {
            nuevosRestantes.add(relEid);
          }
        }
      }
    }
    nuevosRestantes.delete(eid);

    return opsDirectasEnChunk + nuevasOpsDirectas + nuevosPeds.size + nuevosRestantes.size;
  };

  const cerrarChunk = () => {
    if (chunkActual.length === 0) return;
    const lote = construirLoteDesdeEstado({
      estado: estadoActual,
      envioIdsEnLote: chunkActual,
      actorNombre,
      ahoraTimestamp,
      serverTimestampValor,
      indiceLote: lotes.length + 1,
    });
    lotes.push(lote);
    estadoActual = lote.estadoSiguiente;
    chunkActual = [];
    pedidosEnChunk = new Set<number>();
    enviosRestantesEnChunk = new Set<number>();
    opsDirectasEnChunk = 0;
  };

  for (const eid of enviosAEliminarIds) {
    if (!estadoActual.enviosMap.has(eid)) continue;

    if (chunkActual.length > 0 && totalOpsEstimadasCon(eid) > limite) {
      cerrarChunk();
    }

    chunkActual.push(eid);
    opsDirectasEnChunk +=
      1 +
      (estadoActual.ticketsMap.has(eid) ? 1 : 0) +
      (entregasPorEnvio.get(eid) || 0);
    enviosRestantesEnChunk.delete(eid);
    for (const pid of pedidosDeEnvio(eid, estadoActual)) {
      pedidosEnChunk.add(pid);
      const rel = enviosPorPedido.get(pid);
      if (rel) {
        for (const relEid of rel) {
          if (!chunkActual.includes(relEid) && estadoActual.enviosMap.has(relEid)) {
            enviosRestantesEnChunk.add(relEid);
          }
        }
      }
    }
  }

  cerrarChunk();

  return {
    enviosAEliminarIds,
    enviosOmitidosIds,
    lotes,
  };
}

function traducirMotivoErrorLote(error: unknown): string {
  const codigo =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code).toLowerCase()
      : '';
  switch (codigo) {
    case 'permission-denied':
      return 'Permisos insuficientes en Firestore para completar la eliminación.';
    case 'unavailable':
    case 'deadline-exceeded':
      return 'Sin conexión o tiempo de espera agotado con Firestore.';
    case 'aborted':
      return 'Conflicto simultáneo al actualizar registros. Puedes reintentar.';
    default:
      return error instanceof Error && error.message
        ? error.message
        : 'Error inesperado al ejecutar el lote en Firestore.';
  }
}

function aplicarOperacionEnBatch(
  batch: ReturnType<typeof writeBatch>,
  op: OperacionLoteEliminacion
): void {
  const ref = doc(db, op.coleccion, op.docId);
  if (op.tipo === 'delete') {
    batch.delete(ref);
  } else {
    batch.update(ref, op.data);
  }
}

export async function ejecutarLotesPlanificados(params: {
  rol?: RolUsuario | string;
  estadoInicial: EstadoSimulacionEliminacion;
  lotesPlanificados: LotePlanificadoEliminacion[];
  enviosOmitidosIds: number[];
  totalSolicitados: number;
  incluirEntregados: boolean;
  copiaDescargada: boolean;
  actorNombre: string;
  ahoraTimestamp: unknown;
  serverTimestampValor: unknown;
  onProgreso?: (progreso: ProgresoEliminacionEnvios) => void;
  debeDetener?: () => boolean;
  commitLoteFn: (lote: LotePlanificadoEliminacion) => Promise<void>;
  registrarAuditoriaFn?: (res: {
    envioIdsEliminados: number[];
    omitidos: number;
    fallidos: number;
  }) => Promise<number>;
}): Promise<{
  resultado: ResultadoEliminacionMasivaEnvios;
  estadoFinal: EstadoSimulacionEliminacion;
}> {
  verificarPermisoAdminEliminacion(params.rol);

  const {
    estadoInicial,
    lotesPlanificados,
    enviosOmitidosIds,
    totalSolicitados,
    incluirEntregados,
    copiaDescargada,
    actorNombre,
    ahoraTimestamp,
    serverTimestampValor,
    onProgreso,
    debeDetener,
    commitLoteFn,
    registrarAuditoriaFn,
  } = params;

  const totalAEliminar = lotesPlanificados.reduce((acc, l) => acc + l.envioIds.length, 0);
  const totalLotes = lotesPlanificados.length;
  const envioIdsEliminados: number[] = [];
  const fallidos: FalloEliminacionEnvio[] = [];
  let detenido = false;

  let estadoConfirmado: EstadoSimulacionEliminacion = {
    enviosMap: new Map(estadoInicial.enviosMap),
    pedidosMap: new Map(estadoInicial.pedidosMap),
    ticketsMap: new Map(estadoInicial.ticketsMap),
    entregasNacexMap: new Map(estadoInicial.entregasNacexMap),
  };

  onProgreso?.({
    eliminados: 0,
    totalAEliminar,
    loteActual: totalLotes > 0 ? 1 : 0,
    totalLotes,
    deteniendo: false,
  });

  for (let idx = 0; idx < lotesPlanificados.length; idx++) {
    if (debeDetener?.()) {
      detenido = true;
      break;
    }

    const chunkIds = lotesPlanificados[idx].envioIds;
    onProgreso?.({
      eliminados: envioIdsEliminados.length,
      totalAEliminar,
      loteActual: idx + 1,
      totalLotes,
      deteniendo: Boolean(debeDetener?.()),
    });

    const loteActual = construirLoteDesdeEstado({
      estado: estadoConfirmado,
      envioIdsEnLote: chunkIds,
      actorNombre,
      ahoraTimestamp,
      serverTimestampValor,
      indiceLote: idx + 1,
    });

    try {
      await commitLoteFn(loteActual);
      estadoConfirmado = loteActual.estadoSiguiente;
      envioIdsEliminados.push(...chunkIds);

      onProgreso?.({
        eliminados: envioIdsEliminados.length,
        totalAEliminar,
        loteActual: idx + 1,
        totalLotes,
        deteniendo: Boolean(debeDetener?.()),
      });
    } catch (error) {
      const motivo = traducirMotivoErrorLote(error);
      for (const eid of chunkIds) {
        const ref = estadoConfirmado.enviosMap.get(eid)?.referencia || `ENV-${eid}`;
        fallidos.push({
          envioId: eid,
          referencia: ref,
          motivo,
        });
      }

      const codigo =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code: unknown }).code).toLowerCase()
          : '';
      if (codigo === 'permission-denied') {
        for (let j = idx + 1; j < lotesPlanificados.length; j++) {
          for (const eid of lotesPlanificados[j].envioIds) {
            const ref = estadoConfirmado.enviosMap.get(eid)?.referencia || `ENV-${eid}`;
            fallidos.push({
              envioId: eid,
              referencia: ref,
              motivo,
            });
          }
        }
        break;
      }
    }

    if (debeDetener?.()) {
      detenido = true;
      break;
    }
  }

  let registrosAuditoriaCreados = 0;
  if (registrarAuditoriaFn && (envioIdsEliminados.length > 0 || fallidos.length > 0)) {
    try {
      registrosAuditoriaCreados = await registrarAuditoriaFn({
        envioIdsEliminados,
        omitidos: enviosOmitidosIds.length,
        fallidos: fallidos.length,
      });
    } catch {
      // No ocultar el resultado de la eliminación si fallase el registro de auditoría
    }
  }

  return {
    estadoFinal: estadoConfirmado,
    resultado: {
      totalSolicitados,
      eliminados: envioIdsEliminados.length,
      envioIdsEliminados,
      omitidos: enviosOmitidosIds.length,
      envioIdsOmitidos: enviosOmitidosIds,
      fallidos,
      detenido,
      copiaDescargada,
      incluyeEntregados: incluirEntregados,
      registrosAuditoriaCreados,
    },
  };
}

export async function registrarAuditoriaEliminaciones(params: {
  userProfile: Pick<UserProfile, 'uid' | 'nombre' | 'usuario' | 'rol'>;
  envioIdsEliminados: number[];
  incluyeEntregados: boolean;
  copiaDescargada: boolean;
  omitidos: number;
  fallidos: number;
}): Promise<number> {
  verificarPermisoAdminEliminacion(params.userProfile.rol);

  const chunks = dividirIdsParaRegistroEliminacion(
    params.envioIdsEliminados,
    MAX_IDS_POR_REGISTRO_ELIMINACION
  );
  const usuarioNombre = (
    params.userProfile.nombre ||
    params.userProfile.usuario ||
    'Administrador'
  )
    .trim()
    .slice(0, 120);
  const uid = params.userProfile.uid.trim().slice(0, 128);
  const baseId = `elim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  let creados = 0;
  for (let i = 0; i < chunks.length; i += MAX_OPERACIONES_LOTE_ELIMINACION) {
    const grupo = chunks.slice(i, i + MAX_OPERACIONES_LOTE_ELIMINACION);
    const batch = writeBatch(db);
    for (let j = 0; j < grupo.length; j++) {
      const idxGlobal = i + j;
      const chunkIds = grupo[j];
      const regId = chunks.length === 1 ? baseId : `${baseId}_p${idxGlobal + 1}`;
      batch.set(doc(db, 'registroEliminaciones', regId), {
        fecha: serverTimestamp(),
        usuario: usuarioNombre,
        uid,
        cantidadEliminada: chunkIds.length,
        envioIds: chunkIds,
        incluyeEntregados: Boolean(params.incluyeEntregados),
        copiaDescargada: Boolean(params.copiaDescargada),
        omitidos: idxGlobal === 0 ? Math.max(0, Math.trunc(params.omitidos)) : 0,
        fallidos: idxGlobal === 0 ? Math.max(0, Math.trunc(params.fallidos)) : 0,
      });
      creados++;
    }
    await batch.commit();
  }

  return creados;
}

async function cargarEstadoFrescoParaEliminacion(params: {
  enviosSeleccionados: Envio[];
  pedidosMemoria: Pedido[];
  enviosMemoria: Envio[];
}): Promise<EstadoSimulacionEliminacion> {
  const { enviosSeleccionados } = params;
  const idsSeleccionados = Array.from(new Set(enviosSeleccionados.map((e) => e.id)));

  const enviosSnap = await getDocs(collection(db, 'envios'));
  const enviosMap = new Map<number, Envio>();
  for (const s of enviosSnap.docs) {
    const e = s.data() as Envio;
    enviosMap.set(e.id, e);
  }
  for (const e of params.enviosMemoria) {
    if (!enviosMap.has(e.id)) enviosMap.set(e.id, e);
  }

  const pedidoIdsObjetivo = new Set<number>();
  for (const eid of idsSeleccionados) {
    const e = enviosMap.get(eid);
    for (const b of e?.bultos || []) {
      if (b.pedidoId > 0) pedidoIdsObjetivo.add(b.pedidoId);
    }
  }
  for (const p of params.pedidosMemoria) {
    const refEnPedido =
      (p.lineas || []).some((l) => l.envioId && idsSeleccionados.includes(l.envioId)) ||
      (p.imputacionesEnvio || []).some((imp) => idsSeleccionados.includes(imp.envioId));
    if (refEnPedido) pedidoIdsObjetivo.add(p.id);
  }

  for (const e of enviosMap.values()) {
    const comparte = (e.bultos || []).some((b) => pedidoIdsObjetivo.has(b.pedidoId));
    if (comparte) {
      for (const b of e.bultos || []) {
        if (b.pedidoId > 0) pedidoIdsObjetivo.add(b.pedidoId);
      }
    }
  }

  const pedidosMap = new Map<number, Pedido>();
  const listaPedidoIds = Array.from(pedidoIdsObjetivo);
  if (listaPedidoIds.length > 120) {
    const pedsSnap = await getDocs(collection(db, 'pedidos'));
    for (const s of pedsSnap.docs) {
      const p = s.data() as Pedido;
      if (pedidoIdsObjetivo.has(p.id)) {
        pedidosMap.set(p.id, p);
      }
    }
  } else {
    for (let i = 0; i < listaPedidoIds.length; i += 30) {
      const chunk = listaPedidoIds.slice(i, i + 30);
      const snaps = await Promise.all(
        chunk.map((pid) => getDoc(doc(db, 'pedidos', String(pid))))
      );
      for (const snap of snaps) {
        if (snap.exists()) {
          const p = snap.data() as Pedido;
          pedidosMap.set(p.id, p);
        }
      }
    }
  }

  const ticketsMap = new Map<number, TicketEnvio>();
  if (idsSeleccionados.length > 120) {
    const ticketsSnap = await getDocs(collection(db, 'ticketsEnvio'));
    for (const s of ticketsSnap.docs) {
      const t = s.data() as TicketEnvio;
      ticketsMap.set(t.envioId, t);
    }
  } else {
    for (let i = 0; i < idsSeleccionados.length; i += 30) {
      const chunk = idsSeleccionados.slice(i, i + 30);
      const snap = await getDocs(
        query(collection(db, 'ticketsEnvio'), where('envioId', 'in', chunk))
      );
      for (const d of snap.docs) {
        const t = d.data() as TicketEnvio;
        ticketsMap.set(t.envioId, t);
      }
    }
  }

  const entregasNacexMap = new Map<string, EntregaNacex>();
  if (idsSeleccionados.length > 120) {
    const entregasSnap = await getDocs(collection(db, 'entregasNacex'));
    const selSet = new Set(idsSeleccionados);
    for (const d of entregasSnap.docs) {
      const ent = { ...(d.data() as EntregaNacex), id: d.id };
      if (selSet.has(ent.envioId)) {
        entregasNacexMap.set(d.id, ent);
      }
    }
  } else {
    for (let i = 0; i < idsSeleccionados.length; i += 30) {
      const chunk = idsSeleccionados.slice(i, i + 30);
      const snap = await getDocs(
        query(collection(db, 'entregasNacex'), where('envioId', 'in', chunk))
      );
      for (const d of snap.docs) {
        entregasNacexMap.set(d.id, { ...(d.data() as EntregaNacex), id: d.id });
      }
    }
  }

  return {
    enviosMap,
    pedidosMap,
    ticketsMap,
    entregasNacexMap,
  };
}

export async function ejecutarEliminacionMasivaEnvios(params: {
  userProfile: UserProfile | null | undefined;
  enviosSeleccionados: Envio[];
  pedidosMemoria: Pedido[];
  enviosMemoria: Envio[];
  ticketsPorEnvioId: Map<number, TicketEnvio>;
  entregasNacex: EntregaNacex[];
  incluirEntregados: boolean;
  descargarCopia: boolean;
  onProgreso?: (progreso: ProgresoEliminacionEnvios) => void;
  debeDetener?: () => boolean;
}): Promise<ResultadoEliminacionMasivaEnvios> {
  const {
    userProfile,
    enviosSeleccionados,
    pedidosMemoria,
    enviosMemoria,
    ticketsPorEnvioId,
    entregasNacex,
    incluirEntregados,
    descargarCopia,
    onProgreso,
    debeDetener,
  } = params;

  verificarPermisoAdminEliminacion(userProfile?.rol);
  const perfilAdmin = userProfile!;

  const enviosOmitidosIds = enviosSeleccionados
    .filter((e) => !incluirEntregados && e.estado === 'Entregado')
    .map((e) => e.id);
  const enviosObjetivoIniciales = enviosSeleccionados.filter(
    (e) => incluirEntregados || e.estado !== 'Entregado'
  );

  // 1. Descargar copia de seguridad PRIMERO; si falla, no elimina nada
  let copiaDescargada = false;
  if (descargarCopia && enviosObjetivoIniciales.length > 0) {
    descargarCopiaSeguridadEnviosExcel({
      envios: enviosObjetivoIniciales,
      ticketsPorEnvioId,
      entregasNacex,
    });
    copiaDescargada = true;
  }

  if (enviosObjetivoIniciales.length === 0) {
    return {
      totalSolicitados: enviosSeleccionados.length,
      eliminados: 0,
      envioIdsEliminados: [],
      omitidos: enviosOmitidosIds.length,
      envioIdsOmitidos: enviosOmitidosIds,
      fallidos: [],
      detenido: false,
      copiaDescargada,
      incluyeEntregados: Boolean(incluirEntregados),
      registrosAuditoriaCreados: 0,
    };
  }

  // 2. Leer estado fresco en Firestore y planificar lotes <= 450 operaciones
  const estadoFresco = await cargarEstadoFrescoParaEliminacion({
    enviosSeleccionados: enviosObjetivoIniciales,
    pedidosMemoria,
    enviosMemoria,
  });

  const actorNombre = (perfilAdmin.nombre || perfilAdmin.usuario || 'Administrador')
    .trim()
    .slice(0, 120);
  const ahoraTs = Timestamp.now();

  const plan = planificarEliminacionEnvios({
    enviosSeleccionados: enviosObjetivoIniciales,
    enviosMap: estadoFresco.enviosMap,
    pedidosMap: estadoFresco.pedidosMap,
    ticketsMap: estadoFresco.ticketsMap,
    entregasNacexMap: estadoFresco.entregasNacexMap,
    incluirEntregados: true,
    actorNombre,
    maxOpsPorLote: MAX_OPERACIONES_LOTE_ELIMINACION,
    ahoraTimestamp: ahoraTs,
    serverTimestampValor: serverTimestamp(),
  });

  const { resultado } = await ejecutarLotesPlanificados({
    rol: perfilAdmin.rol,
    estadoInicial: estadoFresco,
    lotesPlanificados: plan.lotes,
    enviosOmitidosIds,
    totalSolicitados: enviosSeleccionados.length,
    incluirEntregados: Boolean(incluirEntregados),
    copiaDescargada,
    actorNombre,
    ahoraTimestamp: ahoraTs,
    serverTimestampValor: serverTimestamp(),
    onProgreso,
    debeDetener,
    commitLoteFn: async (loteActual) => {
      if (loteActual.operaciones.length <= MAX_OPERACIONES_LOTE_ELIMINACION) {
        const batch = writeBatch(db);
        for (const op of loteActual.operaciones) {
          aplicarOperacionEnBatch(batch, op);
        }
        await batch.commit();
      } else {
        for (
          let k = 0;
          k < loteActual.operaciones.length;
          k += MAX_OPERACIONES_LOTE_ELIMINACION
        ) {
          const subOps = loteActual.operaciones.slice(
            k,
            k + MAX_OPERACIONES_LOTE_ELIMINACION
          );
          const subBatch = writeBatch(db);
          for (const op of subOps) {
            aplicarOperacionEnBatch(subBatch, op);
          }
          await subBatch.commit();
        }
      }
    },
    registrarAuditoriaFn: ({ envioIdsEliminados, omitidos, fallidos }) =>
      registrarAuditoriaEliminaciones({
        userProfile: perfilAdmin,
        envioIdsEliminados,
        incluyeEntregados: Boolean(incluirEntregados),
        copiaDescargada,
        omitidos,
        fallidos,
      }),
  });

  return resultado;
}
