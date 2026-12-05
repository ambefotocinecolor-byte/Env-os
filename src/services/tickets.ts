import {
  AnchoPapelTicket,
  CONFIG_TICKET_DEFECTO,
  ConfigTicket,
  DesgloseIgiTicket,
  ImpresionTicket,
  LineaTicketEnvio,
  ReglaRedondeoTicket,
  TIPOS_IGI_DEFECTO,
  TicketEnvio,
} from '../types/pedido';

export const MAX_LINEAS_TICKET = 40;
export const MAX_GRUPOS_IGI_TICKET = 10;
export const MAX_IMPRESIONES_TICKET = 50;
export const MAX_LOGO_BYTES_DATA_URL = 120 * 1024;
export const MAX_LOGO_ANCHO_PX = 576;

export interface EntradaLineaTicket {
  descripcion: string;
  pedidoId?: number;
  numeroBultoPedido?: number;
  totalBultosPedido?: number;
  unidades: number;
  precioUnitarioEuros: number;
  descuento?: number;
  tipoIgi: number;
  manual: boolean;
}

export interface ResultadoCalculoTicket {
  lineas: LineaTicketEnvio[];
  desgloseIgi: DesgloseIgiTicket[];
  preciosConIgi: boolean;
  reglaRedondeo: ReglaRedondeoTicket;
  baseTotalCent: number;
  igiTotalCent: number;
  totalAntesRedondeoCent: number;
  redondeoCent: number;
  totalCent: number;
}

export function eurosACentimos(euros: number): number {
  if (!Number.isFinite(euros) || euros < 0) return 0;
  return Math.round(euros * 100);
}

export function centimosAEuros(centimos: number): number {
  if (!Number.isFinite(centimos)) return 0;
  return Math.round(centimos) / 100;
}

export function normalizarDescuento(descuento: number | undefined): number {
  if (typeof descuento !== 'number' || !Number.isFinite(descuento)) return 0;
  const acotado = Math.min(100, Math.max(0, descuento));
  return Math.round(acotado * 100) / 100;
}

/**
 * Convierte un porcentaje de IGI a décimas enteras (4,5 % -> 45).
 */
export function tipoIgiADecimas(tipoIgi: number | undefined): number {
  if (typeof tipoIgi !== 'number' || !Number.isFinite(tipoIgi) || tipoIgi < 0) return 0;
  return Math.round(Math.min(100, tipoIgi) * 10);
}

export function normalizarTipoIgi(tipoIgi: number | undefined): number {
  return tipoIgiADecimas(tipoIgi) / 10;
}

export function normalizarReglaRedondeo(regla: unknown): ReglaRedondeoTicket {
  if (regla === '0.10' || regla === '0.05' || regla === '1.00' || regla === 'ninguno') {
    return regla;
  }
  return CONFIG_TICKET_DEFECTO.reglaRedondeo;
}

export function normalizarUnidadesTicket(unidades: number): number {
  if (!Number.isFinite(unidades) || unidades <= 0) return 1;
  return Math.round(unidades * 100) / 100;
}

/**
 * Redondeo mitad hacia arriba de unidades × precioCent × (1 - descuento/100)
 * usando exclusivamente aritmética entera.
 */
export function calcularImporteLineaCentimos(
  unidades: number,
  precioCent: number,
  descuento: number
): number {
  const udsCent = Math.round(normalizarUnidadesTicket(unidades) * 100);
  const precio = Math.max(0, Math.round(precioCent));
  const dtoCentimosPorciento = Math.round(normalizarDescuento(descuento) * 100); // 0..10000
  const num = BigInt(udsCent) * BigInt(precio) * BigInt(10000 - dtoCentimosPorciento);
  return Number((num + 500000n) / 1000000n);
}

export function crearLineaTicketDesdeEntrada(entrada: EntradaLineaTicket): LineaTicketEnvio {
  const unidades = normalizarUnidadesTicket(entrada.unidades);
  const precioCent = eurosACentimos(entrada.precioUnitarioEuros);
  const descuento = normalizarDescuento(entrada.descuento);
  const tipoIgi = normalizarTipoIgi(entrada.tipoIgi);
  const importeCent = calcularImporteLineaCentimos(unidades, precioCent, descuento);

  const linea: LineaTicketEnvio = {
    descripcion: String(entrada.descripcion || '').trim().slice(0, 200) || 'Artículo',
    unidades,
    precioCent,
    descuento,
    tipoIgi,
    importeCent,
    manual: Boolean(entrada.manual),
  };

  if (
    !linea.manual &&
    typeof entrada.pedidoId === 'number' &&
    Number.isFinite(entrada.pedidoId) &&
    Math.trunc(entrada.pedidoId) > 0
  ) {
    linea.pedidoId = Math.trunc(entrada.pedidoId);
    if (
      typeof entrada.numeroBultoPedido === 'number' &&
      Number.isFinite(entrada.numeroBultoPedido) &&
      Math.trunc(entrada.numeroBultoPedido) >= 1
    ) {
      linea.numeroBultoPedido = Math.trunc(entrada.numeroBultoPedido);
    }
    if (
      typeof entrada.totalBultosPedido === 'number' &&
      Number.isFinite(entrada.totalBultosPedido) &&
      Math.trunc(entrada.totalBultosPedido) >= 1
    ) {
      linea.totalBultosPedido = Math.trunc(entrada.totalBultosPedido);
    }
  }

  return linea;
}

export function sanitizarLineaTicket(linea: LineaTicketEnvio): LineaTicketEnvio {
  const unidades = normalizarUnidadesTicket(linea.unidades);
  const precioCent = Math.max(0, Math.round(Number(linea.precioCent) || 0));
  const descuento = normalizarDescuento(linea.descuento);
  const tipoIgi = normalizarTipoIgi(linea.tipoIgi);
  const importeCent = calcularImporteLineaCentimos(unidades, precioCent, descuento);
  const manual = Boolean(linea.manual);

  const limpia: LineaTicketEnvio = {
    descripcion: String(linea.descripcion || '').trim().slice(0, 200) || 'Artículo',
    unidades,
    precioCent,
    descuento,
    tipoIgi,
    importeCent,
    manual,
  };

  if (
    !manual &&
    typeof linea.pedidoId === 'number' &&
    Number.isFinite(linea.pedidoId) &&
    Math.trunc(linea.pedidoId) > 0
  ) {
    limpia.pedidoId = Math.trunc(linea.pedidoId);
    if (
      typeof linea.numeroBultoPedido === 'number' &&
      Number.isFinite(linea.numeroBultoPedido) &&
      Math.trunc(linea.numeroBultoPedido) >= 1
    ) {
      limpia.numeroBultoPedido = Math.trunc(linea.numeroBultoPedido);
    }
    if (
      typeof linea.totalBultosPedido === 'number' &&
      Number.isFinite(linea.totalBultosPedido) &&
      Math.trunc(linea.totalBultosPedido) >= 1
    ) {
      limpia.totalBultosPedido = Math.trunc(linea.totalBultosPedido);
    }
  }

  return limpia;
}

export function aplicarReglaRedondeoCentimos(
  totalAntesCent: number,
  regla: ReglaRedondeoTicket
): number {
  const t = Math.max(0, Math.trunc(totalAntesCent));
  switch (regla) {
    case '0.05':
      return Math.floor((t + 2) / 5) * 5;
    case '0.10':
      return Math.floor((t + 5) / 10) * 10;
    case '1.00':
      return Math.floor((t + 50) / 100) * 100;
    case 'ninguno':
    default:
      return t;
  }
}

export function calcularDesgloseYTotalTicket(
  lineasRaw: LineaTicketEnvio[],
  preciosConIgi = false,
  reglaRedondeo: ReglaRedondeoTicket = '0.10'
): ResultadoCalculoTicket {
  const regla = normalizarReglaRedondeo(reglaRedondeo);
  const lineas = lineasRaw.slice(0, MAX_LINEAS_TICKET).map(sanitizarLineaTicket);
  const acumuladoPorDecimas = new Map<number, number>();

  for (const l of lineas) {
    const decimas = tipoIgiADecimas(l.tipoIgi);
    acumuladoPorDecimas.set(decimas, (acumuladoPorDecimas.get(decimas) || 0) + l.importeCent);
  }

  const decimasOrdenadas = Array.from(acumuladoPorDecimas.keys())
    .sort((a, b) => a - b)
    .slice(0, MAX_GRUPOS_IGI_TICKET);

  const desgloseIgi: DesgloseIgiTicket[] = [];
  let baseTotalCent = 0;
  let igiTotalCent = 0;

  for (const decimas of decimasOrdenadas) {
    const tipoIgi = decimas / 10;
    const subtotalGrupoCent = acumuladoPorDecimas.get(decimas) || 0;
    let baseCent: number;
    let cuotaCent: number;

    if (preciosConIgi) {
      if (decimas === 0) {
        baseCent = subtotalGrupoCent;
      } else {
        const denom = 1000 + decimas;
        baseCent = Number(
          (BigInt(subtotalGrupoCent) * 2000n + BigInt(denom)) / (2n * BigInt(denom))
        );
      }
      cuotaCent = subtotalGrupoCent - baseCent;
    } else {
      baseCent = subtotalGrupoCent;
      cuotaCent = decimas === 0 ? 0 : Math.floor((baseCent * decimas + 500) / 1000);
    }

    desgloseIgi.push({ tipoIgi, baseCent, cuotaCent });
    baseTotalCent += baseCent;
    igiTotalCent += cuotaCent;
  }

  const totalAntesRedondeoCent = baseTotalCent + igiTotalCent;
  const totalCent = aplicarReglaRedondeoCentimos(totalAntesRedondeoCent, regla);
  const redondeoCent = totalCent - totalAntesRedondeoCent;

  return {
    lineas,
    desgloseIgi,
    preciosConIgi,
    reglaRedondeo: regla,
    baseTotalCent,
    igiTotalCent,
    totalAntesRedondeoCent,
    redondeoCent,
    totalCent,
  };
}

/**
 * Normaliza entradas del desglose IGI (compatibilidad con tickets antiguos con campo `tipo`).
 */
export function normalizarDesgloseIgiLista(
  desglose: Array<{ tipoIgi?: number; tipo?: number; baseCent: number; cuotaCent: number }>
): DesgloseIgiTicket[] {
  return (desglose || []).map((g) => ({
    tipoIgi: normalizarTipoIgi(g.tipoIgi ?? g.tipo ?? 0),
    baseCent: Math.max(0, Math.round(Number(g.baseCent) || 0)),
    cuotaCent: Math.max(0, Math.round(Number(g.cuotaCent) || 0)),
  }));
}

export function formatearPorcentajeIgiTicket(tipoIgi: number): string {
  const norm = normalizarTipoIgi(tipoIgi);
  return Number.isInteger(norm) ? String(norm) : String(norm).replace('.', ',');
}

/**
 * Formato español con coma decimal y SIN separador de miles (p. ej. "645,00" o "-0,03").
 */
export function formatearImporteTicket(centimos: number): string {
  const signo = centimos < 0 ? '-' : '';
  const abs = Math.abs(Math.round(centimos));
  const euros = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, '0');
  return `${signo}${euros},${cents}`;
}

export function formatearRedondeoTicket(centimos: number): string {
  const val = Math.round(centimos);
  if (val > 0) return `+${formatearImporteTicket(val)}`;
  return formatearImporteTicket(val);
}

export function formatearNumeroDecimalTicket(valor: number, decimales = 2): string {
  const seguro = Number.isFinite(valor) ? valor : 0;
  return seguro.toFixed(decimales).replace('.', ',');
}

export function formatearFechaHoraAndorra(valor?: unknown): {
  fecha: string;
  hora: string;
  anio: number;
} {
  const date = convertirAFecha(valor) || new Date();
  const partesFecha = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Andorra',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const getParte = (parts: Intl.DateTimeFormatPart[], tipo: string) =>
    parts.find((p) => p.type === tipo)?.value || '';

  const dia = getParte(partesFecha, 'day');
  const mes = getParte(partesFecha, 'month');
  const anioStr = getParte(partesFecha, 'year');

  const partesHora = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Andorra',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hhRaw = getParte(partesHora, 'hour');
  const hh = hhRaw === '24' ? '00' : hhRaw;
  const mm = getParte(partesHora, 'minute');
  const ss = getParte(partesHora, 'second');

  return {
    fecha: `${dia}-${mes}-${anioStr}`,
    hora: `${hh}:${mm}:${ss}`,
    anio: Number(anioStr) || date.getUTCFullYear(),
  };
}

export function convertirAFecha(valor: unknown): Date | null {
  if (!valor) return null;
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : valor;
  }
  if (typeof valor === 'object' && valor !== null) {
    if ('toDate' in valor && typeof (valor as { toDate?: unknown }).toDate === 'function') {
      const d = (valor as { toDate: () => Date }).toDate();
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if ('seconds' in valor && typeof (valor as { seconds?: unknown }).seconds === 'number') {
      const d = new Date((valor as { seconds: number }).seconds * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  if (typeof valor === 'string' || typeof valor === 'number') {
    const d = new Date(valor);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function sanitizarSerieTicket(serie: string | undefined): string {
  const limpia = String(serie || 'ENV')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 16);
  return limpia || 'ENV';
}

export function clavePeriodoTicket(anio: number, serie: string): string {
  const anioEntero = Math.max(2000, Math.min(2999, Math.trunc(anio)));
  return `${anioEntero}-${sanitizarSerieTicket(serie)}`;
}

export function formatearNumeroTicket(anio: number, serie: string, correlativo: number): string {
  const serieLimpia = sanitizarSerieTicket(serie);
  const anioEntero = Math.max(2000, Math.min(2999, Math.trunc(anio)));
  const corr = Math.max(1, Math.trunc(correlativo));
  return `${anioEntero}-${serieLimpia}-${corr}`;
}

export function sanitizarConfigTicket(raw?: Partial<ConfigTicket> | null): ConfigTicket {
  const base = CONFIG_TICKET_DEFECTO;
  const src = raw || {};

  const tiposRaw = Array.isArray(src.tiposIgi) ? src.tiposIgi : base.tiposIgi;
  const tiposLimpios = Array.from(
    new Set(
      tiposRaw
        .map((n) => normalizarTipoIgi(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100)
    )
  )
    .sort((a, b) => a - b)
    .slice(0, 10);

  const anchoDefecto: AnchoPapelTicket = src.anchoPapelDefecto === 58 ? 58 : 80;
  const imp80 = Number(src.anchoImprimible80);
  const imp58 = Number(src.anchoImprimible58);

  const resultado: ConfigTicket = {
    empresaNombre:
      String(src.empresaNombre ?? base.empresaNombre).trim().slice(0, 160) || base.empresaNombre,
    empresaNrt: String(src.empresaNrt ?? base.empresaNrt).trim().slice(0, 40),
    empresaDireccion: String(src.empresaDireccion ?? base.empresaDireccion).trim().slice(0, 160),
    empresaCp: String(src.empresaCp ?? base.empresaCp).trim().slice(0, 24),
    empresaPais: String(src.empresaPais ?? base.empresaPais).trim().slice(0, 80),
    empresaTelefono: String(src.empresaTelefono ?? base.empresaTelefono).trim().slice(0, 40),
    pdv: String(src.pdv ?? base.pdv).trim().slice(0, 120),
    serie: sanitizarSerieTicket(src.serie ?? base.serie),
    tiposIgi: tiposLimpios.length > 0 ? tiposLimpios : [...TIPOS_IGI_DEFECTO],
    preciosConIgi:
      typeof src.preciosConIgi === 'boolean' ? src.preciosConIgi : base.preciosConIgi,
    reglaRedondeo: normalizarReglaRedondeo(src.reglaRedondeo),
    mostrarDesgloseIgi:
      typeof src.mostrarDesgloseIgi === 'boolean'
        ? src.mostrarDesgloseIgi
        : base.mostrarDesgloseIgi,
    anchoPapelDefecto: anchoDefecto,
    anchoImprimible80:
      Number.isFinite(imp80) && imp80 >= 40 && imp80 <= 80
        ? Math.round(imp80 * 10) / 10
        : base.anchoImprimible80,
    anchoImprimible58:
      Number.isFinite(imp58) && imp58 >= 30 && imp58 <= 58
        ? Math.round(imp58 * 10) / 10
        : base.anchoImprimible58,
    mostrarOP: typeof src.mostrarOP === 'boolean' ? src.mostrarOP : base.mostrarOP,
    mostrarPedidoEnLinea:
      typeof src.mostrarPedidoEnLinea === 'boolean'
        ? src.mostrarPedidoEnLinea
        : base.mostrarPedidoEnLinea,
    mostrarDocumentoNoFiscal:
      typeof src.mostrarDocumentoNoFiscal === 'boolean'
        ? src.mostrarDocumentoNoFiscal
        : base.mostrarDocumentoNoFiscal,
    textoDocumentoNoFiscal: String(src.textoDocumentoNoFiscal ?? base.textoDocumentoNoFiscal)
      .trim()
      .slice(0, 120),
    mostrarEtiquetaCopia:
      typeof src.mostrarEtiquetaCopia === 'boolean'
        ? src.mostrarEtiquetaCopia
        : base.mostrarEtiquetaCopia,
    textoCopia:
      String(src.textoCopia ?? base.textoCopia).trim().slice(0, 80) || base.textoCopia,
    textoPie: String(src.textoPie ?? base.textoPie).trim().slice(0, 120),
  };

  if (
    typeof src.logoDataUrl === 'string' &&
    src.logoDataUrl.startsWith('data:image/') &&
    src.logoDataUrl.length <= 165000
  ) {
    resultado.logoDataUrl = src.logoDataUrl;
  }

  return resultado;
}

export function serializarImpresionesTicket(impresiones: ImpresionTicket[]): ImpresionTicket[] {
  return (impresiones || []).slice(-MAX_IMPRESIONES_TICKET).map((imp) => ({
    fecha: imp.fecha,
    usuario: String(imp.usuario || 'Usuario').trim().slice(0, 120) || 'Usuario',
    anchoPapel: imp.anchoPapel === 58 ? 58 : 80,
    copia: Boolean(imp.copia),
  }));
}

export const CAMPOS_CANONICOS_TICKET_ENVIO = [
  'envioId',
  'envioReferencia',
  'numero',
  'serie',
  'anio',
  'correlativo',
  'fecha',
  'lineas',
  'formaPago',
  'anchoPapel',
  'preciosConIgi',
  'reglaRedondeo',
  'baseTotalCent',
  'igiTotalCent',
  'totalAntesRedondeoCent',
  'redondeoCent',
  'totalCent',
  'desgloseIgi',
  'atendidoPor',
  'creadoPor',
  'creadoEn',
  'actualizadoEn',
  'impresiones',
] as const;

export function ticketRequiereMigracionEsquema(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return true;
  const keys = Object.keys(raw as Record<string, unknown>);
  const canonSet = new Set<string>(CAMPOS_CANONICOS_TICKET_ENVIO);
  for (const reqKey of CAMPOS_CANONICOS_TICKET_ENVIO) {
    if (!keys.includes(reqKey)) return true;
  }
  for (const k of keys) {
    if (!canonSet.has(k)) return true;
  }
  return false;
}

export function construirPayloadTicketEnvio(params: {
  envioId: number;
  envioReferencia: string;
  numero: string;
  serie: string;
  anio: number;
  correlativo: number;
  fecha: unknown;
  calc: ResultadoCalculoTicket;
  formaPago: string;
  anchoPapel: AnchoPapelTicket;
  atendidoPor: string;
  creadoPor: string;
  creadoEn: unknown;
  actualizadoEn: unknown;
  impresiones?: ImpresionTicket[];
}): TicketEnvio {
  const envioIdEntero = Math.max(1, Math.trunc(Number(params.envioId) || 1));
  const envioRefSegura =
    String(params.envioReferencia || '').trim().slice(0, 32) || `ENV-${envioIdEntero}`;
  const serieSegura = sanitizarSerieTicket(params.serie);
  const anioSeguro = Math.max(2000, Math.min(2999, Math.trunc(Number(params.anio) || 2026)));
  const correlativoSeguro = Math.max(1, Math.trunc(Number(params.correlativo) || 1));
  const numeroSeguro =
    String(params.numero || '').trim().slice(0, 40) ||
    formatearNumeroTicket(anioSeguro, serieSegura, correlativoSeguro);
  const atendidoSeguro = String(params.atendidoPor || '').trim().slice(0, 120) || 'Usuario';
  const creadoPorSeguro = String(params.creadoPor || '').trim().slice(0, 128) || 'sistema';

  return {
    envioId: envioIdEntero,
    envioReferencia: envioRefSegura,
    numero: numeroSeguro,
    serie: serieSegura,
    anio: anioSeguro,
    correlativo: correlativoSeguro,
    fecha: params.fecha,
    lineas: params.calc.lineas,
    formaPago: String(params.formaPago || '').trim().slice(0, 60),
    anchoPapel: params.anchoPapel === 58 ? 58 : 80,
    preciosConIgi: Boolean(params.calc.preciosConIgi),
    reglaRedondeo: normalizarReglaRedondeo(params.calc.reglaRedondeo),
    baseTotalCent: Math.max(0, Math.trunc(params.calc.baseTotalCent)),
    igiTotalCent: Math.max(0, Math.trunc(params.calc.igiTotalCent)),
    totalAntesRedondeoCent: Math.max(0, Math.trunc(params.calc.totalAntesRedondeoCent)),
    redondeoCent: Math.trunc(params.calc.redondeoCent),
    totalCent: Math.max(0, Math.trunc(params.calc.totalCent)),
    desgloseIgi: params.calc.desgloseIgi,
    atendidoPor: atendidoSeguro,
    creadoPor: creadoPorSeguro,
    creadoEn: params.creadoEn,
    actualizadoEn: params.actualizadoEn,
    impresiones: Array.isArray(params.impresiones)
      ? serializarImpresionesTicket(params.impresiones)
      : [],
  };
}

export function construirActualizacionTicketEnvio(params: {
  calc: ResultadoCalculoTicket;
  formaPago: string;
  anchoPapel: AnchoPapelTicket;
  actualizadoEn: unknown;
}) {
  const anchoLimpio: AnchoPapelTicket = params.anchoPapel === 58 ? 58 : 80;
  return {
    lineas: params.calc.lineas,
    formaPago: String(params.formaPago || '').trim().slice(0, 60),
    anchoPapel: anchoLimpio,
    preciosConIgi: Boolean(params.calc.preciosConIgi),
    reglaRedondeo: normalizarReglaRedondeo(params.calc.reglaRedondeo),
    baseTotalCent: Math.max(0, Math.trunc(params.calc.baseTotalCent)),
    igiTotalCent: Math.max(0, Math.trunc(params.calc.igiTotalCent)),
    totalAntesRedondeoCent: Math.max(0, Math.trunc(params.calc.totalAntesRedondeoCent)),
    redondeoCent: Math.trunc(params.calc.redondeoCent),
    totalCent: Math.max(0, Math.trunc(params.calc.totalCent)),
    desgloseIgi: params.calc.desgloseIgi,
    actualizadoEn: params.actualizadoEn,
  };
}

/**
 * Convierte una imagen (PNG, JPG o SVG) en un PNG 1-bit blanco y negro
 * optimizado para impresora térmica Epson TM-T20IV (<= 576 px ancho, <= 120 KB).
 */
export async function procesarLogoBlancoNegro(
  archivo: File,
  umbral = 145
): Promise<{ dataUrl: string; width: number; height: number; bytes: number }> {
  const mime = (archivo.type || '').toLowerCase();
  const nombre = (archivo.name || '').toLowerCase();
  const esValido =
    mime.includes('png') ||
    mime.includes('jpeg') ||
    mime.includes('jpg') ||
    mime.includes('svg') ||
    nombre.endsWith('.png') ||
    nombre.endsWith('.jpg') ||
    nombre.endsWith('.jpeg') ||
    nombre.endsWith('.svg');

  if (!esValido) {
    throw new Error('El logotipo debe ser un archivo PNG, JPG o SVG.');
  }

  const lecturaUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(archivo);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('No se pudo decodificar la imagen del logotipo.'));
    el.src = lecturaUrl;
  });

  const origW = img.naturalWidth || img.width || 400;
  const origH = img.naturalHeight || img.height || 120;

  let targetW = Math.min(MAX_LOGO_ANCHO_PX, origW);
  let targetH = Math.max(1, Math.round((origH * targetW) / origW));

  const generarDesdeDimensiones = (w: number, h: number): string => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('El navegador no soporta Canvas 2D para procesar el logotipo.');
    }

    // Fondo blanco puro para manejar transparencias de PNG/SVG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const corte = Math.max(0, Math.min(255, Math.round(umbral)));

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const val = lum < corte ? 0 : 255;
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = 255;
    }

    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL('image/png');
  };

  let dataUrl = generarDesdeDimensiones(targetW, targetH);
  // Si supera 120 KB, reducir progresivamente la resolución manteniendo B/N puro
  while (dataUrl.length > MAX_LOGO_BYTES_DATA_URL && targetW > 180) {
    targetW = Math.round(targetW * 0.8);
    targetH = Math.max(1, Math.round((origH * targetW) / origW));
    dataUrl = generarDesdeDimensiones(targetW, targetH);
  }

  if (dataUrl.length > MAX_LOGO_BYTES_DATA_URL) {
    throw new Error(
      'El logotipo procesado supera el tamaño máximo de 120 KB. Prueba una imagen más simple o con mayor contraste.'
    );
  }

  return {
    dataUrl,
    width: targetW,
    height: targetH,
    bytes: dataUrl.length,
  };
}
