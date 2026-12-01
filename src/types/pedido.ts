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

export type RolUsuario = 'admin' | 'operador' | 'nacex';

export interface UserProfile {
  uid: string;
  usuario: string;
  email: string;
  nombre: string;
  rol: RolUsuario;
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
  estado: EstadoEnvio;
  bultos: BultoEnvio[];
  resumenPedidos?: ResumenPedidoEnvio[];
  calcularImporteDesdeBultos?: boolean;
  historialEstados: HistorialEstadoEnvio[];
  creadoPor?: string;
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
  | 'pedidos'
  | 'detalle'
  | 'nuevo'
  | 'importar'
  | 'exportar'
  | 'usuarios'
  | 'nacex';

export interface ToastMensaje {
  id: string;
  tipo: 'exito' | 'aviso' | 'error' | 'info';
  titulo: string;
  descripcion?: string;
  accionTexto?: string;
  onAccion?: () => void;
}
