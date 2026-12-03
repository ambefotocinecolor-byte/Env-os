import {
  Transaction,
  WriteBatch,
  collection,
  deleteField,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  BultoEntregaNacex,
  BultoEnvio,
  EntregaNacex,
  Envio,
  EstadoEnvio,
  FaltantePedidoEnvio,
  ImputacionEnvio,
  ImputacionEnvioBulto,
  ImputacionManual,
  LineaPedido,
  Pedido,
  ResumenPedidoEnvio,
} from '../types/pedido';

const MAX_PEDIDOS_POR_TRANSACCION = 300;
const MAX_OPERACIONES_LOTE = 400;

export function redondearImporte(valor: number): number {
  if (!Number.isFinite(valor) || valor < 0) return 0;
  return Math.round(valor * 100) / 100;
}

export function formatearImporteEUR(valor: number | undefined | null): string {
  const num = typeof valor === 'number' && Number.isFinite(valor) ? valor : 0;
  return `${num.toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

export function tieneImportePropioBulto(bulto: Pick<BultoEnvio, 'importe'>): boolean {
  return (
    typeof bulto.importe === 'number' &&
    Number.isFinite(bulto.importe) &&
    bulto.importe >= 0
  );
}

export function normalizarNombrePersona(nombre: string | undefined | null): string {
  return String(nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 120);
}

export function personasCoinciden(
  a: string | undefined | null,
  b: string | undefined | null
): boolean {
  const na = normalizarNombrePersona(a);
  const nb = normalizarNombrePersona(b);
  return Boolean(na && nb && na === nb);
}

export function obtenerPersonaEfectivaBulto(
  bulto: Pick<BultoEnvio, 'personaEnvio'>,
  envio: Pick<Envio, 'personaEnvio'>
): string {
  const propia = typeof bulto.personaEnvio === 'string' ? bulto.personaEnvio.trim() : '';
  if (propia) return propia.slice(0, 120);
  const delEnvio = typeof envio.personaEnvio === 'string' ? envio.personaEnvio.trim() : '';
  return delEnvio.slice(0, 120);
}

export function calcularPersonasEnvio(
  envio: Pick<Envio, 'personaEnvio' | 'bultos'>
): string[] {
  const unicas = new Set<string>();
  const bultos = envio.bultos || [];
  if (bultos.length === 0) {
    const p = normalizarNombrePersona(envio.personaEnvio);
    if (p) unicas.add(p);
    return Array.from(unicas).slice(0, 20);
  }
  for (const b of bultos) {
    const efectiva = obtenerPersonaEfectivaBulto(b, envio);
    const norm = normalizarNombrePersona(efectiva);
    if (norm) unicas.add(norm);
  }
  return Array.from(unicas).slice(0, 20);
}

export function slugificarPersonaClave(clave: string): string {
  const slug = String(clave || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return slug || 'persona';
}

export function generarIdEntregaNacex(
  envioId: number,
  personaClave: string,
  pedidoId: number
): string {
  const eid = Math.max(1, Math.trunc(Number(envioId) || 1));
  const pid = Math.max(1, Math.trunc(Number(pedidoId) || 1));
  const slug = slugificarPersonaClave(personaClave);
  return `${eid}__${slug}__${pid}`.slice(0, 128);
}

export interface ObjetivoEntregaNacex {
  docId: string;
  envioId: number;
  envioReferencia: string;
  personaEnvio: string;
  personaClave: string;
  pedidoId: number;
  pedidoReferencia: string;
  bultos: BultoEntregaNacex[];
}

export function construirObjetivosEntregaNacexParaEnvio(
  envio: Pick<Envio, 'id' | 'referencia' | 'personaEnvio' | 'estado' | 'bultos'>,
  pedidosMap: Map<number, Pedido>
): Map<string, ObjetivoEntregaNacex> {
  const mapa = new Map<string, ObjetivoEntregaNacex>();
  if (envio.estado !== 'Enviado') return mapa;

  const envioIdNum = Math.max(1, Math.trunc(Number(envio.id) || 1));
  const envioRef =
    String(envio.referencia || `ENV-${envioIdNum}`)
      .trim()
      .slice(0, 32) || `ENV-${envioIdNum}`;

  for (const bulto of envio.bultos || []) {
    const personaVisible = obtenerPersonaEfectivaBulto(bulto, envio);
    const personaClave = normalizarNombrePersona(personaVisible);
    if (!personaVisible || !personaClave) continue;

    const pedidoIdNum = Math.max(1, Math.trunc(Number(bulto.pedidoId) || 1));
    const pedido = pedidosMap.get(pedidoIdNum);
    const pedidoRef =
      String(pedido?.referencia || bulto.pedidoReferencia || `PED${pedidoIdNum}`)
        .trim()
        .slice(0, 32) || `PED${pedidoIdNum}`;

    let numeroBultoPedido =
      typeof bulto.numeroBultoPedido === 'number' &&
      Number.isInteger(bulto.numeroBultoPedido) &&
      bulto.numeroBultoPedido >= 1
        ? bulto.numeroBultoPedido
        : 1;
    let totalBultosPedido =
      typeof bulto.totalBultosPedido === 'number' &&
      Number.isInteger(bulto.totalBultosPedido) &&
      bulto.totalBultosPedido >= 1
        ? bulto.totalBultosPedido
        : 1;

    if (pedido && Array.isArray(pedido.lineas) && pedido.lineas.length > 0) {
      totalBultosPedido = pedido.lineas.length;
      const idxLinea = bulto.lineaId
        ? pedido.lineas.findIndex((l) => l.id === bulto.lineaId)
        : pedido.lineas.findIndex((l) => l.producto.trim() === bulto.producto.trim());
      if (idxLinea >= 0) {
        const linea = pedido.lineas[idxLinea];
        numeroBultoPedido =
          typeof linea.numeroBultoPedido === 'number' &&
          Number.isInteger(linea.numeroBultoPedido) &&
          linea.numeroBultoPedido >= 1 &&
          linea.numeroBultoPedido <= totalBultosPedido
            ? linea.numeroBultoPedido
            : idxLinea + 1;
      }
    }

    const docId = generarIdEntregaNacex(envioIdNum, personaClave, pedidoIdNum);
    let objetivo = mapa.get(docId);
    if (!objetivo) {
      objetivo = {
        docId,
        envioId: envioIdNum,
        envioReferencia: envioRef,
        personaEnvio: personaVisible.slice(0, 120),
        personaClave: personaClave.slice(0, 120),
        pedidoId: pedidoIdNum,
        pedidoReferencia: pedidoRef,
        bultos: [],
      };
      mapa.set(docId, objetivo);
    }

    if (objetivo.bultos.length < 50) {
      objetivo.bultos.push({
        numeroBultoPedido: Math.max(1, Math.trunc(numeroBultoPedido)),
        totalBultosPedido: Math.max(1, Math.trunc(totalBultosPedido)),
        producto: String(bulto.producto || '').trim().slice(0, 200),
        cantidad: Math.max(1, Math.trunc(Number(bulto.cantidad) || 1)),
      });
    }
  }

  for (const objetivo of mapa.values()) {
    objetivo.bultos.sort((a, b) => {
      if (a.numeroBultoPedido !== b.numeroBultoPedido) {
        return a.numeroBultoPedido - b.numeroBultoPedido;
      }
      return a.producto.localeCompare(b.producto, 'es');
    });
  }

  return mapa;
}

export function sonBultosEntregaNacexIguales(
  a?: BultoEntregaNacex[],
  b?: BultoEntregaNacex[]
): boolean {
  return JSON.stringify(a || []) === JSON.stringify(b || []);
}

export async function buscarEntregasNacexPorEnvioIds(
  envioIds: number[]
): Promise<Map<string, EntregaNacex>> {
  const mapa = new Map<string, EntregaNacex>();
  const unicos = Array.from(
    new Set(
      (envioIds || [])
        .map((id) => Math.trunc(Number(id)))
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  if (unicos.length === 0) return mapa;

  for (let i = 0; i < unicos.length; i += 30) {
    const chunk = unicos.slice(i, i + 30);
    const snap = await getDocs(
      query(collection(db, 'entregasNacex'), where('envioId', 'in', chunk))
    );
    for (const d of snap.docs) {
      mapa.set(d.id, { ...(d.data() as EntregaNacex), id: d.id });
    }
  }

  return mapa;
}

export function recopilarDocIdsEntregaNacex(
  envios: Array<Pick<Envio, 'id' | 'referencia' | 'personaEnvio' | 'estado' | 'bultos'>>,
  pedidosMap: Map<number, Pedido>,
  preexistentes?: Map<string, EntregaNacex>
): string[] {
  const ids = new Set<string>();
  if (preexistentes) {
    for (const docId of preexistentes.keys()) {
      ids.add(docId);
    }
  }
  for (const envio of envios) {
    const objetivos = construirObjetivosEntregaNacexParaEnvio(envio, pedidosMap);
    for (const docId of objetivos.keys()) {
      ids.add(docId);
    }
  }
  return Array.from(ids);
}

export type EscrituraEntregaNacex =
  | { tipo: 'set'; docId: string; data: Record<string, unknown> }
  | { tipo: 'update'; docId: string; data: Record<string, unknown> }
  | { tipo: 'delete'; docId: string };

export function planificarSincronizacionEntregasNacex(params: {
  envios: Array<Pick<Envio, 'id' | 'referencia' | 'personaEnvio' | 'estado' | 'bultos'>>;
  pedidosMap: Map<number, Pedido>;
  existentesPorDocId: Map<string, EntregaNacex>;
  envioIdsEliminados?: number[];
  anularSiNoEnviado?: boolean;
}): EscrituraEntregaNacex[] {
  const {
    envios,
    pedidosMap,
    existentesPorDocId,
    envioIdsEliminados = [],
    anularSiNoEnviado = true,
  } = params;

  const escrituras: EscrituraEntregaNacex[] = [];
  const existentesPorEnvio = new Map<number, Map<string, EntregaNacex>>();

  for (const [docId, docData] of existentesPorDocId.entries()) {
    let porEnvio = existentesPorEnvio.get(docData.envioId);
    if (!porEnvio) {
      porEnvio = new Map<string, EntregaNacex>();
      existentesPorEnvio.set(docData.envioId, porEnvio);
    }
    porEnvio.set(docId, docData);
  }

  const eliminadosSet = new Set(envioIdsEliminados);

  for (const eid of eliminadosSet) {
    const docsPrevios = existentesPorEnvio.get(eid);
    if (!docsPrevios) continue;
    for (const [docId, previo] of docsPrevios.entries()) {
      if (previo.estado === 'Pendiente') {
        escrituras.push({
          tipo: 'update',
          docId,
          data: {
            estado: 'Anulado',
            actualizadoEn: serverTimestamp(),
          },
        });
      }
    }
  }

  for (const envio of envios) {
    if (eliminadosSet.has(envio.id)) continue;
    const docsPrevios = existentesPorEnvio.get(envio.id) || new Map<string, EntregaNacex>();

    if (envio.estado !== 'Enviado') {
      if (anularSiNoEnviado) {
        for (const [docId, previo] of docsPrevios.entries()) {
          if (previo.estado === 'Pendiente') {
            escrituras.push({
              tipo: 'update',
              docId,
              data: {
                estado: 'Anulado',
                actualizadoEn: serverTimestamp(),
              },
            });
          }
        }
      }
      continue;
    }

    const objetivos = construirObjetivosEntregaNacexParaEnvio(envio, pedidosMap);

    for (const [docId, objetivo] of objetivos.entries()) {
      const previo = docsPrevios.get(docId);

      if (!previo) {
        escrituras.push({
          tipo: 'set',
          docId,
          data: {
            envioId: objetivo.envioId,
            envioReferencia: objetivo.envioReferencia,
            personaEnvio: objetivo.personaEnvio,
            personaClave: objetivo.personaClave,
            pedidoId: objetivo.pedidoId,
            pedidoReferencia: objetivo.pedidoReferencia,
            bultos: objetivo.bultos,
            estado: 'Pendiente',
            modificadoTrasEntrega: false,
            creadoEn: serverTimestamp(),
            actualizadoEn: serverTimestamp(),
          },
        });
        continue;
      }

      const bultosCambiaron = !sonBultosEntregaNacexIguales(previo.bultos, objetivo.bultos);
      const refsCambiaron =
        previo.envioReferencia !== objetivo.envioReferencia ||
        previo.pedidoReferencia !== objetivo.pedidoReferencia ||
        previo.personaEnvio !== objetivo.personaEnvio;

      if (previo.estado === 'Entregado') {
        if (bultosCambiaron) {
          escrituras.push({
            tipo: 'update',
            docId,
            data: {
              envioReferencia: objetivo.envioReferencia,
              pedidoReferencia: objetivo.pedidoReferencia,
              personaEnvio: objetivo.personaEnvio,
              bultos: objetivo.bultos,
              estado: 'Pendiente',
              modificadoTrasEntrega: true,
              entregadoANacexEn: deleteField(),
              entregadoANacexPor: deleteField(),
              entregadoANacexUid: deleteField(),
              registradoPor: deleteField(),
              actualizadoEn: serverTimestamp(),
            },
          });
        } else if (refsCambiaron) {
          escrituras.push({
            tipo: 'update',
            docId,
            data: {
              envioReferencia: objetivo.envioReferencia,
              pedidoReferencia: objetivo.pedidoReferencia,
              personaEnvio: objetivo.personaEnvio,
              actualizadoEn: serverTimestamp(),
            },
          });
        }
      } else if (previo.estado === 'Anulado') {
        escrituras.push({
          tipo: 'update',
          docId,
          data: {
            envioReferencia: objetivo.envioReferencia,
            pedidoReferencia: objetivo.pedidoReferencia,
            personaEnvio: objetivo.personaEnvio,
            bultos: objetivo.bultos,
            estado: 'Pendiente',
            modificadoTrasEntrega: false,
            entregadoANacexEn: deleteField(),
            entregadoANacexPor: deleteField(),
            entregadoANacexUid: deleteField(),
            registradoPor: deleteField(),
            actualizadoEn: serverTimestamp(),
          },
        });
      } else if (bultosCambiaron || refsCambiaron) {
        escrituras.push({
          tipo: 'update',
          docId,
          data: {
            envioReferencia: objetivo.envioReferencia,
            pedidoReferencia: objetivo.pedidoReferencia,
            personaEnvio: objetivo.personaEnvio,
            bultos: objetivo.bultos,
            actualizadoEn: serverTimestamp(),
          },
        });
      }
    }

    for (const [docId, previo] of docsPrevios.entries()) {
      if (objetivos.has(docId)) continue;
      if (previo.estado === 'Pendiente') {
        escrituras.push({ tipo: 'delete', docId });
      } else if (previo.estado === 'Entregado') {
        escrituras.push({
          tipo: 'update',
          docId,
          data: {
            estado: 'Anulado',
            actualizadoEn: serverTimestamp(),
          },
        });
      }
    }
  }

  return escrituras;
}

export function aplicarEscriturasEntregasNacexEnTransaccion(
  transaction: Transaction,
  escrituras: EscrituraEntregaNacex[]
): void {
  for (const op of escrituras) {
    const ref = doc(db, 'entregasNacex', op.docId);
    if (op.tipo === 'set') {
      transaction.set(ref, op.data);
    } else if (op.tipo === 'update') {
      transaction.update(ref, op.data);
    } else {
      transaction.delete(ref);
    }
  }
}

export function aplicarEscrituraEntregaNacexEnBatch(
  batch: WriteBatch,
  op: EscrituraEntregaNacex
): void {
  const ref = doc(db, 'entregasNacex', op.docId);
  if (op.tipo === 'set') {
    batch.set(ref, op.data);
  } else if (op.tipo === 'update') {
    batch.update(ref, op.data);
  } else {
    batch.delete(ref);
  }
}

export function esEnvioPendienteEntregaANacex(
  envio: Pick<Envio, 'id' | 'estado'> | undefined | null,
  entregasNacex: EntregaNacex[]
): boolean {
  if (!envio || envio.estado !== 'Enviado') return false;
  return entregasNacex.some(
    (d) => d.envioId === envio.id && d.estado === 'Pendiente'
  );
}

export interface ResumenEntregaANacexEnvio {
  totalDocs: number;
  pendientes: number;
  entregados: number;
  pendiente: boolean;
  entregadoCompleto: boolean;
  entregadoParcial: boolean;
  sinAsignar: boolean;
  docsActivos: EntregaNacex[];
  entregas: Array<{
    por: string;
    fecha?: unknown;
    registradoPor?: string;
  }>;
}

export function resumenEntregaANacexEnvio(
  envioId: number,
  entregasNacex: EntregaNacex[],
  envioEstado?: EstadoEnvio
): ResumenEntregaANacexEnvio {
  const docsActivos = entregasNacex.filter(
    (d) => d.envioId === envioId && d.estado !== 'Anulado'
  );
  const docsPendientes = docsActivos.filter((d) => d.estado === 'Pendiente');
  const docsEntregados = docsActivos.filter((d) => d.estado === 'Entregado');

  const entregasPorClave = new Map<
    string,
    { por: string; fecha?: unknown; registradoPor?: string }
  >();

  for (const d of docsEntregados) {
    const por =
      (typeof d.entregadoANacexPor === 'string' && d.entregadoANacexPor.trim()) ||
      (typeof d.personaEnvio === 'string' && d.personaEnvio.trim()) ||
      'Persona';
    const clave = normalizarNombrePersona(por) || por.toLowerCase();
    const previa = entregasPorClave.get(clave);
    if (!previa) {
      entregasPorClave.set(clave, {
        por,
        fecha: d.entregadoANacexEn,
        ...(d.registradoPor?.trim() ? { registradoPor: d.registradoPor.trim() } : {}),
      });
    }
  }

  const totalDocs = docsActivos.length;
  const sinAsignar = totalDocs === 0;
  const pendiente =
    (envioEstado === undefined || envioEstado === 'Enviado') && docsPendientes.length > 0;
  const entregadoCompleto = totalDocs > 0 && docsPendientes.length === 0 && docsEntregados.length > 0;
  const entregadoParcial = docsEntregados.length > 0 && docsPendientes.length > 0;

  return {
    totalDocs,
    pendientes: docsPendientes.length,
    entregados: docsEntregados.length,
    pendiente,
    entregadoCompleto,
    entregadoParcial,
    sinAsignar,
    docsActivos,
    entregas: Array.from(entregasPorClave.values()),
  };
}

export function buscarBultoEnvioParaLinea(
  envios: Envio[],
  linea: Pick<LineaPedido, 'id' | 'producto' | 'envioId'>,
  pedidoId: number
): { envio: Envio; bulto?: BultoEnvio } | null {
  if (!linea.envioId) return null;
  const envio = envios.find((e) => e.id === linea.envioId);
  if (!envio) return null;
  const bulto = (envio.bultos || []).find(
    (b) =>
      b.pedidoId === pedidoId &&
      (b.lineaId ? b.lineaId === linea.id : b.producto.trim() === linea.producto.trim())
  );
  return { envio, bulto };
}

export function calcularSumaBultosEnvio(bultos: Array<Pick<BultoEnvio, 'importe'>>): number {
  const sumaCents = bultos.reduce((acc, b) => {
    if (!tieneImportePropioBulto(b)) return acc;
    return acc + Math.round((b.importe as number) * 100);
  }, 0);
  return Math.max(0, Math.round(sumaCents) / 100);
}

export function calcularImportesPorBulto(
  envio: Pick<Envio, 'importe' | 'bultos' | 'calcularImporteDesdeBultos'>
): Map<number, number> {
  const resultado = new Map<number, number>();
  const bultos = envio.bultos || [];
  if (bultos.length === 0) return resultado;

  if (envio.calcularImporteDesdeBultos) {
    for (const b of bultos) {
      resultado.set(
        b.numeroBulto,
        tieneImportePropioBulto(b) ? redondearImporte(b.importe as number) : 0
      );
    }
    return resultado;
  }

  let sumaCustomCents = 0;
  const bultosHeredados: BultoEnvio[] = [];

  for (const b of bultos) {
    if (tieneImportePropioBulto(b)) {
      const imp = redondearImporte(b.importe as number);
      resultado.set(b.numeroBulto, imp);
      sumaCustomCents += Math.round(imp * 100);
    } else {
      bultosHeredados.push(b);
    }
  }

  if (bultosHeredados.length > 0) {
    const totalEnvioCents = Math.max(0, Math.round((Number(envio.importe) || 0) * 100));
    const restanteCents = Math.max(0, totalEnvioCents - sumaCustomCents);
    const n = bultosHeredados.length;
    const baseCents = Math.floor(restanteCents / n);
    const restoCents = restanteCents % n;

    bultosHeredados.forEach((b, idx) => {
      const cents = baseCents + (idx < restoCents ? 1 : 0);
      resultado.set(b.numeroBulto, cents / 100);
    });
  }

  return resultado;
}

export function obtenerPersonasUnicasEnvio(
  envio: Pick<Envio, 'personaEnvio' | 'bultos'>
): string[] {
  const vistas = new Map<string, string>();
  const bultos = envio.bultos || [];
  if (bultos.length === 0) {
    const p = (envio.personaEnvio || '').trim().slice(0, 120);
    return p ? [p] : [];
  }
  for (const b of bultos) {
    const p = obtenerPersonaEfectivaBulto(b, envio);
    if (!p) continue;
    const key = p.toLowerCase();
    if (!vistas.has(key)) {
      vistas.set(key, p);
    }
  }
  return Array.from(vistas.values());
}

export function normalizarNumeracionLineasPedido(lineas: LineaPedido[]): LineaPedido[] {
  return (lineas || []).map((l, idx) => ({
    ...l,
    numeroBultoPedido: idx + 1,
  }));
}

export function obtenerPosicionBultoEnPedido(
  pedido: Pick<Pedido, 'lineas'>,
  lineaId?: string,
  producto?: string
): { numero: number; total: number } | null {
  const lineas = pedido.lineas || [];
  const total = lineas.length;
  if (total === 0) return null;

  let idx = -1;
  if (lineaId) {
    idx = lineas.findIndex((l) => l.id === lineaId);
  }
  if (idx < 0 && producto) {
    idx = lineas.findIndex((l) => l.producto === producto);
  }
  if (idx < 0) return null;

  const linea = lineas[idx];
  const numero =
    typeof linea.numeroBultoPedido === 'number' &&
    Number.isInteger(linea.numeroBultoPedido) &&
    linea.numeroBultoPedido >= 1 &&
    linea.numeroBultoPedido <= total
      ? linea.numeroBultoPedido
      : idx + 1;

  return { numero, total };
}

export function sanitizarBultoEnvio(b: BultoEnvio, numeroBulto: number): BultoEnvio {
  const pid = Math.max(1, Math.trunc(Number(b.pedidoId) || 1));
  const refLimpia = String(b.pedidoReferencia || '').trim().slice(0, 32) || `PED${pid}`;
  const limpio: BultoEnvio = {
    numeroBulto,
    pedidoId: pid,
    pedidoReferencia: refLimpia,
    producto: String(b.producto || '').trim().slice(0, 240),
    cantidad: Math.max(1, Math.trunc(Number(b.cantidad) || 1)),
  };

  if (b.lineaId && String(b.lineaId).trim()) {
    limpio.lineaId = String(b.lineaId).trim().slice(0, 64);
  }
  if (
    typeof b.numeroBultoPedido === 'number' &&
    Number.isInteger(b.numeroBultoPedido) &&
    b.numeroBultoPedido >= 1
  ) {
    limpio.numeroBultoPedido = Math.trunc(b.numeroBultoPedido);
  }
  if (
    typeof b.totalBultosPedido === 'number' &&
    Number.isInteger(b.totalBultosPedido) &&
    b.totalBultosPedido >= 1
  ) {
    limpio.totalBultosPedido = Math.trunc(b.totalBultosPedido);
  }
  if (tieneImportePropioBulto(b)) {
    limpio.importe = redondearImporte(b.importe as number);
  }
  if (typeof b.personaEnvio === 'string' && b.personaEnvio.trim()) {
    limpio.personaEnvio = b.personaEnvio.trim().slice(0, 120);
  }
  if (typeof b.entregado === 'boolean') {
    limpio.entregado = b.entregado;
  }
  if (b.entregado === true && b.entregadoEn !== undefined && b.entregadoEn !== null) {
    limpio.entregadoEn = b.entregadoEn;
  }
  if (typeof b.entregadoANacex === 'boolean') {
    limpio.entregadoANacex = b.entregadoANacex;
  }
  if (
    b.entregadoANacex === true &&
    b.entregadoANacexEn !== undefined &&
    b.entregadoANacexEn !== null
  ) {
    limpio.entregadoANacexEn = b.entregadoANacexEn;
  }
  if (
    b.entregadoANacex === true &&
    typeof b.entregadoANacexPor === 'string' &&
    b.entregadoANacexPor.trim()
  ) {
    limpio.entregadoANacexPor = b.entregadoANacexPor.trim().slice(0, 120);
  }
  if (
    b.entregadoANacex === true &&
    typeof b.entregadoANacexUid === 'string' &&
    b.entregadoANacexUid.trim()
  ) {
    limpio.entregadoANacexUid = b.entregadoANacexUid.trim().slice(0, 128);
  }
  if (
    b.entregadoANacex === true &&
    typeof b.registradoPor === 'string' &&
    b.registradoPor.trim()
  ) {
    limpio.registradoPor = b.registradoPor.trim().slice(0, 120);
  }

  return limpio;
}

export function sanitizarFaltantePedidoEnvio(
  f: FaltantePedidoEnvio
): FaltantePedidoEnvio {
  const envioIdLimpio =
    typeof f.envioId === 'number' && Number.isInteger(f.envioId) && f.envioId > 0
      ? Math.trunc(f.envioId)
      : null;
  return {
    producto: String(f.producto || '').trim().slice(0, 240),
    envioId: envioIdLimpio,
  };
}

export function sanitizarResumenPedidoEnvio(
  r: ResumenPedidoEnvio
): ResumenPedidoEnvio {
  const pid = Math.max(1, Math.trunc(Number(r.pedidoId) || 1));
  const ref = String(r.pedidoReferencia || '').trim().slice(0, 32) || `PED${pid}`;
  const faltanLimpio = Math.max(0, Math.trunc(Number(r.faltan) || 0));
  const faltantes = Array.isArray(r.faltantes)
    ? r.faltantes.slice(0, 50).map(sanitizarFaltantePedidoEnvio)
    : [];
  return {
    pedidoId: pid,
    pedidoReferencia: ref,
    total: Math.max(0, Math.trunc(Number(r.total) || 0)),
    enEsteEnvio: Math.max(0, Math.trunc(Number(r.enEsteEnvio) || 0)),
    faltan: faltanLimpio,
    faltantes,
    completo: typeof r.completo === 'boolean' ? r.completo : faltanLimpio === 0,
  };
}

export function construirResumenYEnriquecerEnvio(
  envio: Pick<Envio, 'id' | 'bultos'>,
  pedidosMap: Map<number, Pedido>
): {
  bultos: BultoEnvio[];
  resumenPedidos: ResumenPedidoEnvio[];
} {
  const bultosEntrada = envio.bultos || [];
  const ordenPedidos: number[] = [];
  const bultosPorPedido = new Map<number, BultoEnvio[]>();
  const indicesLineasEnEsteEnvio = new Map<number, Set<number>>();

  for (const b of bultosEntrada) {
    if (!bultosPorPedido.has(b.pedidoId)) {
      ordenPedidos.push(b.pedidoId);
      bultosPorPedido.set(b.pedidoId, []);
      indicesLineasEnEsteEnvio.set(b.pedidoId, new Set<number>());
    }
    bultosPorPedido.get(b.pedidoId)!.push(b);
  }

  const bultosEnriquecidos: BultoEnvio[] = bultosEntrada
    .slice(0, 100)
    .map((b, idx) => {
      const pedido = pedidosMap.get(b.pedidoId);
      if (!pedido) {
        return sanitizarBultoEnvio(b, idx + 1);
      }

      const usados = indicesLineasEnEsteEnvio.get(b.pedidoId)!;
      const lineasPed = pedido.lineas || [];
      let lineaIdx = -1;
      if (b.lineaId) {
        lineaIdx = lineasPed.findIndex((l, lIdx) => l.id === b.lineaId && !usados.has(lIdx));
        if (lineaIdx < 0) {
          lineaIdx = lineasPed.findIndex((l) => l.id === b.lineaId);
        }
      }
      if (lineaIdx < 0) {
        lineaIdx = lineasPed.findIndex(
          (l, lIdx) =>
            !usados.has(lIdx) &&
            (l.envioId === envio.id || !l.envioId) &&
            l.producto.trim() === b.producto.trim()
        );
      }
      if (lineaIdx < 0) {
        lineaIdx = lineasPed.findIndex(
          (l, lIdx) => !usados.has(lIdx) && l.producto.trim() === b.producto.trim()
        );
      }
      if (lineaIdx >= 0) {
        usados.add(lineaIdx);
      }

      const totalBultosPedido = lineasPed.length;
      const lineaEncontrada = lineaIdx >= 0 ? lineasPed[lineaIdx] : undefined;
      const numeroBultoPedido =
        lineaEncontrada &&
        typeof lineaEncontrada.numeroBultoPedido === 'number' &&
        Number.isInteger(lineaEncontrada.numeroBultoPedido) &&
        lineaEncontrada.numeroBultoPedido >= 1 &&
        lineaEncontrada.numeroBultoPedido <= totalBultosPedido
          ? lineaEncontrada.numeroBultoPedido
          : lineaIdx >= 0
            ? lineaIdx + 1
            : b.numeroBultoPedido;

      return sanitizarBultoEnvio(
        {
          ...b,
          pedidoReferencia: (pedido.referencia || b.pedidoReferencia || `PED${pedido.id}`)
            .trim()
            .slice(0, 32),
          ...(numeroBultoPedido ? { numeroBultoPedido } : {}),
          ...(totalBultosPedido > 0 ? { totalBultosPedido } : {}),
        },
        idx + 1
      );
    });

  const resumenPedidos: ResumenPedidoEnvio[] = [];
  for (const pid of ordenPedidos.slice(0, 100)) {
    const pedido = pedidosMap.get(pid);
    const bultosPid = bultosPorPedido.get(pid) || [];

    if (!pedido) {
      const enEste = bultosPid.length;
      const totalEst = Math.max(
        enEste,
        ...bultosPid.map((x) => x.totalBultosPedido || 0)
      );
      resumenPedidos.push(
        sanitizarResumenPedidoEnvio({
          pedidoId: pid,
          pedidoReferencia: bultosPid[0]?.pedidoReferencia || `PED${pid}`,
          total: totalEst,
          enEsteEnvio: enEste,
          faltan: Math.max(0, totalEst - enEste),
          faltantes: [],
        })
      );
      continue;
    }

    const lineasPed = pedido.lineas || [];
    const usados = indicesLineasEnEsteEnvio.get(pid) || new Set<number>();
    const faltantes: FaltantePedidoEnvio[] = [];

    lineasPed.forEach((linea, lIdx) => {
      if (!usados.has(lIdx) && linea.entregado !== true) {
        faltantes.push({
          producto: String(linea.producto || '').trim().slice(0, 240),
          envioId:
            typeof linea.envioId === 'number' && linea.envioId > 0
              ? Math.trunc(linea.envioId)
              : null,
        });
      }
    });

    const total = lineasPed.length;
    const enEsteEnvio = Math.min(total, usados.size > 0 ? usados.size : bultosPid.length);
    const faltan = faltantes.length;

    resumenPedidos.push(
      sanitizarResumenPedidoEnvio({
        pedidoId: pedido.id,
        pedidoReferencia: pedido.referencia || `PED${pedido.id}`,
        total,
        enEsteEnvio,
        faltan,
        faltantes: faltantes.slice(0, 50),
        completo: faltan === 0,
      })
    );
  }

  return {
    bultos: bultosEnriquecidos,
    resumenPedidos,
  };
}

export function esEnvioIncompleto(
  envio: Pick<Envio, 'resumenPedidos'> | undefined | null
): boolean {
  if (!envio || !Array.isArray(envio.resumenPedidos)) return false;
  return envio.resumenPedidos.some((r) => r.faltan > 0);
}

export function esEnvioEntregadoParcialmente(
  envio: Pick<Envio, 'estado' | 'bultos' | 'resumenPedidos'> | undefined | null
): boolean {
  if (!envio) return false;
  const tieneAlgunBultoEntregado = (envio.bultos || []).some((b) => b.entregado === true);
  const incompleto = esEnvioIncompleto(envio);
  if (envio.estado === 'Entregado') {
    return incompleto;
  }
  return tieneAlgunBultoEntregado;
}

export function obtenerResumenesIncompletosEnvio(
  envio: Pick<Envio, 'resumenPedidos'> | undefined | null
): ResumenPedidoEnvio[] {
  if (!envio || !Array.isArray(envio.resumenPedidos)) return [];
  return envio.resumenPedidos.filter((r) => r.faltan > 0);
}

export function formatearEstadoIncompletoPedido(pedido: Pick<Pedido, 'lineas'>): {
  esIncompleto: boolean;
  entregados: number;
  total: number;
  faltan: number;
  textoBadge: string;
} {
  const lineas = pedido.lineas || [];
  const total = lineas.length;
  let entregados = 0;

  lineas.forEach((l) => {
    if (l.entregado === true) {
      entregados++;
    }
  });

  const faltan = Math.max(0, total - entregados);
  const esIncompleto = entregados > 0 && faltan > 0;

  if (!esIncompleto) {
    return { esIncompleto: false, entregados, total, faltan, textoBadge: '' };
  }

  const textoBadge = `INCOMPLETO · ${entregados} de ${total} bultos entregados`;

  return {
    esIncompleto: true,
    entregados,
    total,
    faltan,
    textoBadge,
  };
}

export function sonBultosIguales(a?: BultoEnvio[], b?: BultoEnvio[]): boolean {
  return JSON.stringify(a || []) === JSON.stringify(b || []);
}

export function sonResumenesIguales(
  a?: ResumenPedidoEnvio[],
  b?: ResumenPedidoEnvio[]
): boolean {
  return JSON.stringify(a || []) === JSON.stringify(b || []);
}

export function sanitizarImputacionManual(
  imp: ImputacionManual,
  fallbackIdx: number = 0
): ImputacionManual {
  const resultado: ImputacionManual = {
    id:
      String(imp.id || `manual-${Date.now()}-${fallbackIdx}`)
        .trim()
        .slice(0, 64) || `manual-${fallbackIdx}`,
    persona: String(imp.persona || '').trim().slice(0, 120),
    importe: redondearImporte(Number(imp.importe) || 0),
  };
  if (typeof imp.concepto === 'string' && imp.concepto.trim()) {
    resultado.concepto = imp.concepto.trim().slice(0, 160);
  }
  return resultado;
}

export function sanitizarListaImputacionesManuales(
  lista?: ImputacionManual[]
): ImputacionManual[] {
  if (!Array.isArray(lista) || lista.length === 0) return [];
  return lista.slice(0, 20).map((imp, idx) => sanitizarImputacionManual(imp, idx));
}

export function construirImputacionesEnvioPedido(
  pedidoId: number,
  envios: Envio[]
): ImputacionEnvio[] {
  const resultado: ImputacionEnvio[] = [];
  const enviosOrdenados = [...envios].sort((a, b) => a.id - b.id);

  for (const envio of enviosOrdenados) {
    const bultosPedido = (envio.bultos || []).filter((b) => b.pedidoId === pedidoId);
    if (bultosPedido.length === 0) continue;

    const importesPorBulto = calcularImportesPorBulto(envio);
    const gruposPorPersona = new Map<
      string,
      {
        persona: string;
        sumaCents: number;
        bultos: ImputacionEnvioBulto[];
      }
    >();

    for (const bulto of bultosPedido) {
      const persona = obtenerPersonaEfectivaBulto(bulto, envio);
      const clave = persona.toLowerCase();
      const impBulto = redondearImporte(importesPorBulto.get(bulto.numeroBulto) || 0);
      const centsBulto = Math.round(impBulto * 100);

      let grupo = gruposPorPersona.get(clave);
      if (!grupo) {
        grupo = {
          persona,
          sumaCents: 0,
          bultos: [],
        };
        gruposPorPersona.set(clave, grupo);
      }

      grupo.sumaCents += centsBulto;
      grupo.bultos.push({
        numeroBulto: bulto.numeroBulto,
        producto: String(bulto.producto || '').trim().slice(0, 240),
        cantidad: Math.max(1, Math.trunc(Number(bulto.cantidad) || 1)),
        importe: impBulto,
      });
    }

    const gruposOrdenados = Array.from(gruposPorPersona.values()).sort((a, b) =>
      a.persona.localeCompare(b.persona, 'es')
    );

    for (const grupo of gruposOrdenados) {
      resultado.push({
        envioId: Math.max(1, Math.trunc(Number(envio.id) || 1)),
        envioReferencia: String(envio.referencia || '').trim().slice(0, 32),
        persona: grupo.persona.slice(0, 120),
        importe: Math.max(0, Math.round(grupo.sumaCents) / 100),
        fecha: String(envio.fecha || '').trim().slice(0, 20),
        estado: envio.estado,
        bultos: grupo.bultos.slice(0, 100),
      });
    }
  }

  return resultado.slice(0, 50);
}

export function unirPersonasUnicas(personasRaw: Array<string | undefined>): string {
  const mapa = new Map<string, string>();
  for (const raw of personasRaw) {
    if (!raw) continue;
    for (const parte of raw.split(',')) {
      const limpia = parte.trim();
      if (!limpia) continue;
      const key = limpia.toLowerCase();
      if (!mapa.has(key)) {
        mapa.set(key, limpia);
      }
    }
  }
  return Array.from(mapa.values()).join(', ').slice(0, 120);
}

export function calcularTotalesPedido(
  imputacionesEnvio: ImputacionEnvio[],
  imputacionesManuales: ImputacionManual[] = []
): { importeTotal: number; personaEnvio: string } {
  let centsTotal = 0;
  const personas: string[] = [];

  for (const imp of imputacionesEnvio) {
    centsTotal += Math.round(redondearImporte(imp.importe) * 100);
    if (imp.persona && imp.persona.trim()) {
      personas.push(imp.persona.trim());
    }
  }

  for (const man of imputacionesManuales) {
    centsTotal += Math.round(redondearImporte(man.importe) * 100);
    if (man.persona && man.persona.trim()) {
      personas.push(man.persona.trim());
    }
  }

  return {
    importeTotal: Math.max(0, Math.round(centsTotal) / 100),
    personaEnvio: unirPersonasUnicas(personas),
  };
}

export function prepararActualizacionImputacionesPedido(
  pedido: Pick<Pedido, 'id' | 'imputacionesManuales'>,
  envios: Envio[]
): {
  imputacionesEnvio: ImputacionEnvio[];
  importeTotal: number;
  personaEnvio: string;
} {
  const imputacionesEnvio = construirImputacionesEnvioPedido(pedido.id, envios);
  const manuales = sanitizarListaImputacionesManuales(pedido.imputacionesManuales);
  const { importeTotal, personaEnvio } = calcularTotalesPedido(imputacionesEnvio, manuales);

  return {
    imputacionesEnvio,
    importeTotal,
    personaEnvio,
  };
}

export function traducirErrorSincronizacion(error: unknown): string {
  const codigo =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code).toLowerCase()
      : '';

  switch (codigo) {
    case 'permission-denied':
      return 'No tienes permisos suficientes para actualizar alguno de los pedidos o envíos afectados.';
    case 'unavailable':
    case 'deadline-exceeded':
      return 'Error de conexión con Firestore al sincronizar importes y personas. No se han guardado cambios parciales.';
    case 'aborted':
      return 'Conflicto de edición simultánea en Firestore. Inténtalo de nuevo.';
    case 'not-found':
      return 'Alguno de los pedidos o envíos afectados ya no existe en Firestore.';
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'No se pudo completar la sincronización de importes y personas entre envíos y pedidos.';
  }
}

/**
 * Obtiene los IDs de todos los envíos existentes en Firestore que contienen algún bulto
 * perteneciente a cualquiera de los `pedidoIds` indicados.
 */
export async function buscarEnvioIdsParaPedidos(pedidoIds: number[]): Promise<number[]> {
  const objetivos = new Set(
    pedidoIds.filter((id) => Number.isInteger(id) && id > 0)
  );
  if (objetivos.size === 0) return [];

  const snap = await getDocs(collection(db, 'envios'));
  const envioIds = new Set<number>();
  for (const docSnap of snap.docs) {
    const envio = docSnap.data() as Envio;
    if ((envio.bultos || []).some((b) => objetivos.has(b.pedidoId))) {
      envioIds.add(envio.id);
    }
  }
  return Array.from(envioIds);
}

/**
 * Recalcula `imputacionesEnvio`, `importeTotal` y `personaEnvio` de todos los pedidos indicados
 * leyendo siempre el estado actual de sus envíos en transacciones atómicas (lotes <= 400).
 * Si ocurre un error en un lote, no se aplican escrituras parciales en ese lote y se lanza un error claro.
 */
export async function recalcularPedidos(pedidoIds: number[]): Promise<number> {
  const idsUnicos = Array.from(
    new Set(
      pedidoIds
        .map((id) => Math.trunc(Number(id)))
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  if (idsUnicos.length === 0) return 0;

  try {
    const envioIdsRelacionados = await buscarEnvioIdsParaPedidos(idsUnicos);
    const tamanoLote = Math.min(
      MAX_OPERACIONES_LOTE,
      Math.max(50, MAX_PEDIDOS_POR_TRANSACCION)
    );

    let totalActualizados = 0;

    for (let i = 0; i < idsUnicos.length; i += tamanoLote) {
      const trozoIds = idsUnicos.slice(i, i + tamanoLote);

      await runTransaction(db, async (transaction) => {
        const pedidoRefs = trozoIds.map((pid) => doc(db, 'pedidos', String(pid)));
        const envioRefs = envioIdsRelacionados.map((eid) => doc(db, 'envios', String(eid)));

        const [pedidoSnaps, envioSnaps] = await Promise.all([
          Promise.all(pedidoRefs.map((ref) => transaction.get(ref))),
          Promise.all(envioRefs.map((ref) => transaction.get(ref))),
        ]);

        const enviosActuales: Envio[] = envioSnaps
          .filter((s) => s.exists())
          .map((s) => s.data() as Envio);

        for (let idx = 0; idx < trozoIds.length; idx++) {
          const snap = pedidoSnaps[idx];
          if (!snap.exists()) continue;

          const pedidoData = snap.data() as Pedido;
          const { imputacionesEnvio, importeTotal, personaEnvio } =
            prepararActualizacionImputacionesPedido(pedidoData, enviosActuales);

          transaction.update(pedidoRefs[idx], {
            imputacionesEnvio,
            importeTotal,
            personaEnvio,
            actualizadoEn: serverTimestamp(),
          });
          totalActualizados++;
        }
      });
    }

    return totalActualizados;
  } catch (error) {
    throw new Error(traducirErrorSincronizacion(error));
  }
}
