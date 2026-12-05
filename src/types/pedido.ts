/**
 * Modelos de datos principales para la gestión de envíos de FotoCine.
 */

export type EstadoPedido =
  | 'Pendiente'
  | 'Preparado'
  | 'Enviado'
  | 'Entregado'
  | 'Incidencia';

export const ESTADOS_PEDIDO: EstadoPedido[] = [
  'Pendiente',
  'Enviado',
  'Entregado',
];

export type EstadoEnvio =
  | 'Pendiente'
  | 'Preparado'
  | 'Enviado'
  | 'Entregado'
  | 'Incidencia';

export const ESTADOS_ENVIO: EstadoEnvio[] = [
  'Pendiente',
  'Preparado',
  'Enviado',
  'Entregado',
  'Incidencia',
];

export interface LineaPedido {
  id: string;
  producto: string;
  cantidad: number;
  numeroBultoPedido?: number;
  envioId?: number;
  entregado?: boolean;
  entregadoEn?: unknown;
}

export interface Destinatario {
  nombre: string;
  apellidos: string;
  email: string;
  telefono: string;
  direccion: string;
  codigoPostal: string;
  ciudad: string;
  pais: string; // Código ISO de 2 letras, ej. "ES", "FR"
}

export interface HistorialEstado {
  estado: EstadoPedido;
  fecha: string | unknown; // String YYYY-MM-DD HH:mm o Firestore Timestamp
  nota?: string;
  usuario?: string;
}

export interface ProductoTrasladado {
  nombre: string;
  cantidad: number;
}

export interface HistorialTraslado {
  fecha: string | unknown; // String YYYY-MM-DD HH:mm o Firestore Timestamp
  usuario: string;
  tipo: 'salida' | 'entrada';
  productos: ProductoTrasladado[];
  pedidoRelacionadoId: number;
  pedidoRelacionadoReferencia: string;
}

export interface ImputacionEnvioBulto {
  numeroBulto: number;
  producto: string;
  cantidad: number;
  importe?: number;
}

export interface ImputacionEnvio {
  envioId: number;
  envioReferencia: string;
  persona: string;
  importe: number;
  fecha: string;
  estado: EstadoEnvio;
  bultos: ImputacionEnvioBulto[];
}

export interface ImputacionManual {
  id: string;
  persona: string;
  importe: number;
  concepto?: string;
}

export interface Pedido {
  id: number;
  referencia: string; // 9 letras mayúsculas únicas, ej. "AHBGKSUZO"
  fecha?: string; // YYYY-MM-DD
  importeTotal?: number; // en €
  personaEnvio?: string;
  imputacionesEnvio?: ImputacionEnvio[];
  imputacionesManuales?: ImputacionManual[];
  estado: EstadoPedido;
  transportista?: string;
  numeroSeguimiento?: string;
  notas: string;
  destinatario: Destinatario;
  lineas: LineaPedido[];
  historialEstados: HistorialEstado[];
  historialTraslados?: HistorialTraslado[];
  avisosImportacion?: string[]; // Avisos detectados durante la importación (ej. multi-destinatario)
  creadoPor?: string;
  creadoEn?: unknown;
  actualizadoEn?: unknown;
}

export type RolUsuario = 'admin' | 'operador' | 'nacex' | 'persona_envio';

export interface UserProfile {
  uid: string;
  usuario: string;
  email: string;
  nombre: string;
  rol: RolUsuario;
  personaEnvio?: string;
  personaClave?: string;
  activo: boolean;
  creadoEn?: unknown;
  actualizadoEn?: unknown;
}

export type TipoAviso =
  | 'multi_destinatario'
  | 'sin_telefono'
  | 'email_invalido'
  | 'cp_invalido'
  | 'referencia_duplicada'
  | 'sin_productos';

export interface AvisoCalidad {
  pedidoId: number;
  referencia: string;
  destinatarioNombre: string;
  tipo: TipoAviso;
  mensaje: string;
}

export interface FiltrosPedidos {
  busqueda: string;
  estado: EstadoPedido | 'Todos';
  pais: string; // 'Todos' | ISO
  provincia: string; // 'Todas' | código/nombre provincia
  soloConAvisos: boolean;
}

export interface BultoEnvio {
  numeroBulto: number;
  pedidoId: number;
  pedidoReferencia: string;
  producto: string;
  cantidad: number;
  lineaId?: string;
  numeroBultoPedido?: number;
  totalBultosPedido?: number;
  importe?: number;
  personaEnvio?: string;
  entregado?: boolean;
  entregadoEn?: unknown;
  entregadoANacex?: boolean;
  entregadoANacexEn?: unknown;
  entregadoANacexPor?: string;
  entregadoANacexUid?: string;
  registradoPor?: string;
}

export interface FaltantePedidoEnvio {
  producto: string;
  envioId: number | null;
}

export interface ResumenPedidoEnvio {
  pedidoId: number;
  pedidoReferencia: string;
  total: number;
  enEsteEnvio: number;
  faltan: number;
  faltantes: FaltantePedidoEnvio[];
  completo?: boolean;
}

export interface HistorialEstadoEnvio {
  estado: EstadoEnvio;
  fecha: string | unknown;
  usuario: string;
  nota?: string;
}

export interface Envio {
  id: number;
  referencia: string;
  fecha: string; // AAAA-MM-DD
  importe: number;
  personaEnvio: string;
  personasEnvio?: string[];
  estado: EstadoEnvio;
  bultos: BultoEnvio[];
  resumenPedidos?: ResumenPedidoEnvio[];
  calcularImporteDesdeBultos?: boolean;
  historialEstados: HistorialEstadoEnvio[];
  creadoPor?: string;
  creadoEn?: unknown;
  actualizadoEn?: unknown;
}

export type EstadoEntregaNacex = 'Pendiente' | 'Entregado' | 'Anulado';

export interface BultoEntregaNacex {
  numeroBultoPedido: number;
  totalBultosPedido: number;
  producto: string;
  cantidad: number;
}

export interface EntregaNacex {
  id: string;
  envioId: number;
  envioReferencia: string;
  personaEnvio: string;
  personaClave: string;
  pedidoId: number;
  pedidoReferencia: string;
  bultos: BultoEntregaNacex[];
  estado: EstadoEntregaNacex;
  modificadoTrasEntrega: boolean;
  entregadoANacexEn?: unknown;
  entregadoANacexPor?: string;
  entregadoANacexUid?: string;
  registradoPor?: string;
  envioEliminado?: boolean;
  creadoEn?: unknown;
  actualizadoEn?: unknown;
}

export interface SeleccionBultoItem {
  pedidoId: number;
  pedidoReferencia: string;
  lineaId: string;
  producto: string;
  cantidad: number;
  numeroBultoPedido?: number;
  totalBultosPedido?: number;
  importe?: number;
  personaEnvio?: string;
}

export type VistaActiva =
  | 'dashboard'
  | 'envios'
  | 'persona_entrega'
  | 'persona_entregados'
  | 'pedidos'
  | 'detalle'
  | 'nuevo'
  | 'importar'
  | 'exportar'
  | 'usuarios'
  | 'nacex'
  | 'config_ticket';

export type AnchoPapelTicket = 80 | 58;

export type ReglaRedondeoTicket = '0.10' | '0.05' | '1.00' | 'ninguno';

export const REGLAS_REDONDEO_TICKET: Array<{ valor: ReglaRedondeoTicket; etiqueta: string }> = [
  { valor: '0.10', etiqueta: 'A 0,10 €' },
  { valor: '0.05', etiqueta: 'A 0,05 €' },
  { valor: '1.00', etiqueta: 'A euros enteros' },
  { valor: 'ninguno', etiqueta: 'Sin redondeo' },
];

export interface ConfigTicket {
  empresaNombre: string;
  empresaNrt: string;
  empresaDireccion: string;
  empresaCp: string;
  empresaPais: string;
  empresaTelefono: string;
  pdv: string;
  serie: string;
  tiposIgi: number[];
  preciosConIgi: boolean;
  reglaRedondeo: ReglaRedondeoTicket;
  mostrarDesgloseIgi: boolean;
  anchoPapelDefecto: AnchoPapelTicket;
  anchoImprimible80: number;
  anchoImprimible58: number;
  mostrarOP: boolean;
  mostrarPedidoEnLinea: boolean;
  mostrarDocumentoNoFiscal: boolean;
  textoDocumentoNoFiscal: string;
  mostrarEtiquetaCopia: boolean;
  textoCopia: string;
  textoPie: string;
  logoDataUrl?: string;
  actualizadoEn?: unknown;
  actualizadoPor?: string;
}

export const TIPOS_IGI_DEFECTO: number[] = [0, 1, 2.5, 4.5, 9.5];

export const FORMAS_PAGO_TICKET: Array<{ valor: string; etiqueta: string }> = [
  { valor: '', etiqueta: 'No mostrar' },
  { valor: 'Efectivo', etiqueta: 'Efectivo' },
  { valor: 'Tarjeta', etiqueta: 'Tarjeta' },
  { valor: 'Transferencia', etiqueta: 'Transferencia' },
  { valor: 'Pendiente de cobro', etiqueta: 'Pendiente de cobro' },
];

export const CONFIG_TICKET_DEFECTO: ConfigTicket = {
  empresaNombre: 'FOTO CINE COLOR 2015 S.L.',
  empresaNrt: 'L712751G',
  empresaDireccion: 'MERITXELL',
  empresaCp: 'AD500',
  empresaPais: 'ANDORRA',
  empresaTelefono: '+376 349343',
  pdv: 'PUESTO 1 - FOTO CINE COLOR',
  serie: 'ENV',
  tiposIgi: [0, 1, 2.5, 4.5, 9.5],
  preciosConIgi: false,
  reglaRedondeo: '0.10',
  mostrarDesgloseIgi: true,
  anchoPapelDefecto: 80,
  anchoImprimible80: 72,
  anchoImprimible58: 52.5,
  mostrarOP: true,
  mostrarPedidoEnLinea: true,
  mostrarDocumentoNoFiscal: true,
  textoDocumentoNoFiscal: 'Documento no fiscal',
  mostrarEtiquetaCopia: true,
  textoCopia: '*** COPIA ***',
  textoPie: '****Gracias por su visita****',
};

export interface LineaTicketEnvio {
  descripcion: string;
  pedidoId?: number;
  numeroBultoPedido?: number;
  totalBultosPedido?: number;
  unidades: number;
  precioCent: number;
  descuento: number;
  tipoIgi: number;
  importeCent: number;
  manual: boolean;
}

export interface DesgloseIgiTicket {
  tipoIgi: number;
  baseCent: number;
  cuotaCent: number;
}

export interface ImpresionTicket {
  fecha: unknown;
  usuario: string;
  anchoPapel: number;
  copia: boolean;
}

export interface TicketEnvio {
  envioId: number;
  envioReferencia: string;
  numero: string;
  serie: string;
  anio: number;
  correlativo: number;
  fecha: unknown;
  lineas: LineaTicketEnvio[];
  formaPago: string;
  anchoPapel: AnchoPapelTicket;
  preciosConIgi: boolean;
  reglaRedondeo: ReglaRedondeoTicket;
  baseTotalCent: number;
  igiTotalCent: number;
  totalAntesRedondeoCent: number;
  redondeoCent: number;
  totalCent: number;
  desgloseIgi: DesgloseIgiTicket[];
  atendidoPor: string;
  creadoPor: string;
  creadoEn: unknown;
  actualizadoEn: unknown;
  impresiones: ImpresionTicket[];
}

export interface SolicitudTicketEnvio {
  lineas: LineaTicketEnvio[];
  formaPago: string;
  anchoPapel: AnchoPapelTicket;
  preciosConIgi: boolean;
}

export interface RegistroEliminacionEnvios {
  id: string;
  fecha: unknown;
  usuario: string;
  uid: string;
  cantidadEliminada: number;
  envioIds: number[];
  incluyeEntregados: boolean;
  copiaDescargada: boolean;
  omitidos: number;
  fallidos: number;
}

export interface ToastMensaje {
  id: string;
  tipo: 'exito' | 'aviso' | 'error' | 'info';
  titulo: string;
  descripcion?: string;
  accionTexto?: string;
  onAccion?: () => void;
}
