import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileDown,
  FileSpreadsheet,
  History,
  Loader2,
  Package,
  Plus,
  Printer,
  Receipt,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { EstadoBadge } from '../components/EstadoBadge';
import { EstadoVacio } from '../components/EstadoVacio';
import { ModalConfirmacion } from '../components/ModalConfirmacion';
import { ModalEliminarEnviosMasivo } from '../components/ModalEliminarEnviosMasivo';
import { ModalEtiquetasBultos } from '../components/ModalEtiquetasBultos';
import { ModalTicketEnvio } from '../components/ModalTicketEnvio';
import { useAuth } from '../context/AuthContext';
import { obtenerFechaLocalHoy, usePedidos } from '../context/PedidosContext';
import {
  calcularImportesPorBulto,
  calcularSumaBultosEnvio,
  esEnvioEntregadoParcialmente,
  esEnvioIncompleto,
  esEnvioPendienteEntregaANacex,
  formatearImporteEUR,
  normalizarNombrePersona,
  obtenerPersonaEfectivaBulto,
  obtenerPersonasUnicasEnvio,
  obtenerResumenesIncompletosEnvio,
  redondearImporte,
  resumenEntregaANacexEnvio,
  tieneImportePropioBulto,
} from '../services/sincronizacion';
import {
  MAX_LINEAS_TICKET,
  calcularDesgloseYTotalTicket,
  centimosAEuros,
  crearLineaTicketDesdeEntrada,
  formatearImporteTicket,
} from '../services/tickets';
import {
  AnchoPapelTicket,
  BultoEnvio,
  ESTADOS_ENVIO,
  EntregaNacex,
  Envio,
  EstadoEnvio,
  FORMAS_PAGO_TICKET,
  LineaTicketEnvio,
} from '../types/pedido';
import { exportarEnviosExcel } from '../utils/excel';
import { formatearFechaHoraHistorial } from '../utils/fechas';
import { generarReporteEnviosPDF } from '../utils/pdf';
import { ticketEnvioADatosVista } from '../utils/ticketImpresion';

type ColumnaOrdenEnvio =
  | 'id'
  | 'referencia'
  | 'fecha'
  | 'personaEnvio'
  | 'importe'
  | 'bultos'
  | 'estado';

const ESTILOS_KPI_ESTADO: Record<
  EstadoEnvio,
  { bordeActivo: string; bgActivo: string; texto: string }
> = {
  Pendiente: {
    bordeActivo: 'border-slate-500 ring-1 ring-slate-500/30',
    bgActivo: 'bg-slate-100/80 dark:bg-slate-800/80',
    texto: 'text-slate-700 dark:text-slate-200',
  },
  Preparado: {
    bordeActivo: 'border-blue-500 ring-1 ring-blue-500/30',
    bgActivo: 'bg-blue-50/80 dark:bg-blue-950/50',
    texto: 'text-blue-700 dark:text-blue-300',
  },
  Enviado: {
    bordeActivo: 'border-violet-500 ring-1 ring-violet-500/30',
    bgActivo: 'bg-violet-50/80 dark:bg-violet-950/50',
    texto: 'text-violet-700 dark:text-violet-300',
  },
  Entregado: {
    bordeActivo: 'border-emerald-500 ring-1 ring-emerald-500/30',
    bgActivo: 'bg-emerald-50/80 dark:bg-emerald-950/50',
    texto: 'text-emerald-700 dark:text-emerald-300',
  },
  Incidencia: {
    bordeActivo: 'border-red-500 ring-1 ring-red-500/30',
    bgActivo: 'bg-red-50/80 dark:bg-red-950/50',
    texto: 'text-red-700 dark:text-red-300',
  },
};

export const EnviosView: React.FC = () => {
  const { userProfile } = useAuth();
  const {
    pedidos,
    envios,
    entregasNacex,
    cargandoEnvios,
    envioSeleccionadoId,
    setEnvioSeleccionadoId,
    setVista,
    filtroPendienteNacexEnvios,
    setFiltroPendienteNacexEnvios,
    abrirDetallePedido,
    iniciarAnadirBultosAEnvio,
    actualizarEnvio,
    quitarBultoDeEnvio,
    cambiarEstadoMasivoEnvios,
    eliminarEnvio,
    eliminarEnviosMasivo,
    registrosEliminacion,
    cargandoRegistrosEliminacion,
    configTicket,
    ticketsPorEnvioId,
    guardarTicketEnvio,
    registrarImpresionTicket,
    agregarToast,
  } = usePedidos();

  const esAdmin = userProfile?.rol === 'admin';

  // Pestaña activa en la sección Envíos (Historial solo visible para admin)
  const [subVista, setSubVista] = useState<'listado' | 'historial'>('listado');
  const [registroIdsExpandido, setRegistroIdsExpandido] = useState<Set<string>>(new Set());

  // Filtros de lista
  const [busqueda, setBusqueda] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<EstadoEnvio | 'Todos'>('Todos');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [ordenCol, setOrdenCol] = useState<ColumnaOrdenEnvio>('id');
  const [ordenDir, setOrdenDir] = useState<'asc' | 'desc'>('desc');
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);
  const [seleccionados, setSeleccionados] = useState<Set<number>>(new Set());
  const [expandidos, setExpandidos] = useState<Set<number>>(new Set());
  const [estadoMasivo, setEstadoMasivo] = useState<EstadoEnvio>('Enviado');
  const [etiquetasEnvios, setEtiquetasEnvios] = useState<Envio[] | null>(null);
  const [modalEliminarMasivoAbierto, setModalEliminarMasivoAbierto] = useState(false);
  const [enviosParaEliminarModal, setEnviosParaEliminarModal] = useState<Envio[]>([]);

  // Estado de edición cuando hay un envío seleccionado
  const envioActual = useMemo(
    () =>
      envioSeleccionadoId !== null
        ? envios.find((e) => e.id === envioSeleccionadoId) || null
        : null,
    [envios, envioSeleccionadoId]
  );

  const [formRef, setFormRef] = useState('');
  const [formPersona, setFormPersona] = useState('');
  const [formImporte, setFormImporte] = useState('');
  const [formCalcularDesdeBultos, setFormCalcularDesdeBultos] = useState(false);
  const [formFecha, setFormFecha] = useState('');
  const [formEstado, setFormEstado] = useState<EstadoEnvio>('Pendiente');
  const [formBultos, setFormBultos] = useState<BultoEnvio[]>([]);
  const [bultosPersonalizadosAbiertos, setBultosPersonalizadosAbiertos] = useState<Set<number>>(
    new Set()
  );
  const [guardandoDetalle, setGuardandoDetalle] = useState(false);
  const [confirmarEliminarEnvio, setConfirmarEliminarEnvio] = useState(false);
  const [bultoAQuitar, setBultoAQuitar] = useState<BultoEnvio | null>(null);
  const [quitandoBulto, setQuitandoBulto] = useState(false);

  // Estado de ticket del envío actual
  const ticketActual = envioActual ? ticketsPorEnvioId.get(envioActual.id) || null : null;
  const [modalTicketAbierto, setModalTicketAbierto] = useState(false);
  const [editandoTicket, setEditandoTicket] = useState(false);
  const [guardandoTicket, setGuardandoTicket] = useState(false);
  const [ticketFormaPagoEdit, setTicketFormaPagoEdit] = useState('');
  const [ticketPreciosConIgiEdit, setTicketPreciosConIgiEdit] = useState<boolean>(
    configTicket.preciosConIgi
  );
  const [ticketAnchoEdit, setTicketAnchoEdit] = useState<AnchoPapelTicket>(
    configTicket.anchoPapelDefecto
  );
  const [ticketFilasEdit, setTicketFilasEdit] = useState<
    Array<{
      key: string;
      manual: boolean;
      pedidoId?: number;
      numeroBultoPedido?: number;
      totalBultosPedido?: number;
      descripcion: string;
      unidades: string;
      precio: string;
      descuento: string;
      tipoIgi: number;
    }>
  >([]);

  useEffect(() => {
    setBultosPersonalizadosAbiertos(new Set());
    setEditandoTicket(false);
    setModalTicketAbierto(false);
  }, [envioSeleccionadoId]);

  useEffect(() => {
    if (!esAdmin && subVista === 'historial') {
      setSubVista('listado');
    }
  }, [esAdmin, subVista]);

  // Limpiar selección cuando cambian filtros/búsqueda para evitar acciones sobre filas ocultas
  useEffect(() => {
    setSeleccionados(new Set());
  }, [busqueda, filtroEstado, filtroPendienteNacexEnvios, fechaDesde, fechaHasta]);

  // Depurar IDs eliminados de la selección activa
  useEffect(() => {
    setSeleccionados((prev) => {
      if (prev.size === 0) return prev;
      const existentes = new Set(envios.map((e) => e.id));
      let cambio = false;
      const next = new Set<number>();
      prev.forEach((id) => {
        if (existentes.has(id)) next.add(id);
        else cambio = true;
      });
      return cambio ? next : prev;
    });
  }, [envios]);

  useEffect(() => {
    if (!envioActual) return;
    setFormRef(envioActual.referencia || '');
    setFormPersona(envioActual.personaEnvio || '');
    setFormImporte(String(envioActual.importe ?? 0));
    setFormCalcularDesdeBultos(Boolean(envioActual.calcularImporteDesdeBultos));
    setFormFecha(envioActual.fecha || obtenerFechaLocalHoy());
    setFormEstado(envioActual.estado || 'Pendiente');
    setFormBultos((envioActual.bultos || []).map((b) => ({ ...b })));
  }, [envioActual]);

  const sumaFormBultos = useMemo(() => calcularSumaBultosEnvio(formBultos), [formBultos]);

  const importesFormPorBulto = useMemo(() => {
    const total = formCalcularDesdeBultos
      ? sumaFormBultos
      : formImporte.trim() === ''
        ? 0
        : redondearImporte(Number(formImporte) || 0);
    return calcularImportesPorBulto({
      importe: total,
      bultos: formBultos,
      calcularImporteDesdeBultos: formCalcularDesdeBultos,
    });
  }, [formBultos, formCalcularDesdeBultos, sumaFormBultos, formImporte]);

  const pedidosPorId = useMemo(
    () => new Map(pedidos.map((p) => [p.id, p])),
    [pedidos]
  );

  const mapaEntregasNacex = useMemo(() => {
    const mapa = new Map<string, EntregaNacex>();
    for (const d of entregasNacex) {
      if (d.estado === 'Anulado') continue;
      mapa.set(`${d.envioId}::${d.personaClave}::${d.pedidoId}`, d);
    }
    return mapa;
  }, [entregasNacex]);

  // KPIs globales sobre todos los envíos
  const kpis = useMemo(() => {
    const conteoPorEstado: Record<EstadoEnvio, number> = {
      Pendiente: 0,
      Preparado: 0,
      Enviado: 0,
      Entregado: 0,
      Incidencia: 0,
    };
    let totalBultos = 0;
    let totalUnidades = 0;
    for (const e of envios) {
      if (e.estado in conteoPorEstado) {
        conteoPorEstado[e.estado]++;
      }
      totalBultos += e.bultos?.length || 0;
      totalUnidades += (e.bultos || []).reduce((acc, b) => acc + (b.cantidad || 0), 0);
    }
    return { conteoPorEstado, totalBultos, totalUnidades };
  }, [envios]);

  // Filtrado y ordenación de envíos
  const enviosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return envios.filter((e) => {
      if (filtroEstado !== 'Todos' && e.estado !== filtroEstado) return false;
      if (filtroPendienteNacexEnvios && !esEnvioPendienteEntregaANacex(e, entregasNacex)) return false;
      if (fechaDesde && (e.fecha || '') < fechaDesde) return false;
      if (fechaHasta && (e.fecha || '') > fechaHasta) return false;

      if (q) {
        const matchId = String(e.id).includes(q);
        const matchRef = (e.referencia || '').toLowerCase().includes(q);
        const matchPersona =
          (e.personaEnvio || '').toLowerCase().includes(q) ||
          obtenerPersonasUnicasEnvio(e).some((p) => p.toLowerCase().includes(q));
        const matchBultos = (e.bultos || []).some(
          (b) =>
            String(b.pedidoId).includes(q) ||
            (b.pedidoReferencia || '').toLowerCase().includes(q) ||
            (b.producto || '').toLowerCase().includes(q) ||
            (b.personaEnvio || '').toLowerCase().includes(q)
        );
        if (!matchId && !matchRef && !matchPersona && !matchBultos) return false;
      }
      return true;
    });
  }, [
    envios,
    entregasNacex,
    busqueda,
    filtroEstado,
    filtroPendienteNacexEnvios,
    fechaDesde,
    fechaHasta,
  ]);

  const enviosOrdenados = useMemo(() => {
    const copia = [...enviosFiltrados];
    copia.sort((a, b) => {
      let cmp = 0;
      switch (ordenCol) {
        case 'id':
          cmp = a.id - b.id;
          break;
        case 'referencia':
          cmp = (a.referencia || '').localeCompare(b.referencia || '');
          break;
        case 'fecha':
          cmp = (a.fecha || '').localeCompare(b.fecha || '');
          break;
        case 'personaEnvio':
          cmp = obtenerPersonasUnicasEnvio(a)
            .join(', ')
            .localeCompare(obtenerPersonasUnicasEnvio(b).join(', '), 'es');
          break;
        case 'importe':
          cmp = (a.importe || 0) - (b.importe || 0);
          break;
        case 'bultos':
          cmp = (a.bultos?.length || 0) - (b.bultos?.length || 0);
          break;
        case 'estado':
          cmp = (a.estado || '').localeCompare(b.estado || '', 'es');
          break;
      }
      return ordenDir === 'asc' ? cmp : -cmp;
    });
    return copia;
  }, [enviosFiltrados, ordenCol, ordenDir]);

  const totalPaginas = Math.max(1, Math.ceil(enviosOrdenados.length / porPagina));
  const paginaSegura = Math.min(pagina, totalPaginas);
  const enviosPagina = enviosOrdenados.slice(
    (paginaSegura - 1) * porPagina,
    paginaSegura * porPagina
  );

  const toggleOrden = (col: ColumnaOrdenEnvio) => {
    if (ordenCol === col) {
      setOrdenDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setOrdenCol(col);
      setOrdenDir('asc');
    }
    setPagina(1);
  };

  const renderIconoOrden = (col: ColumnaOrdenEnvio) => {
    if (ordenCol !== col) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />;
    }
    return ordenDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
    );
  };

  const todosPaginaSeleccionados =
    enviosPagina.length > 0 && enviosPagina.every((e) => seleccionados.has(e.id));

  const todosFiltradosSeleccionados =
    enviosOrdenados.length > 0 && enviosOrdenados.every((e) => seleccionados.has(e.id));

  const toggleSeleccionarTodosPagina = () => {
    setSeleccionados((prev) => {
      if (todosPaginaSeleccionados && todosFiltradosSeleccionados) {
        return new Set();
      }
      const next = new Set(prev);
      if (todosPaginaSeleccionados) {
        enviosPagina.forEach((e) => next.delete(e.id));
      } else {
        enviosPagina.forEach((e) => next.add(e.id));
      }
      return next;
    });
  };

  const seleccionarTodosDelFiltro = () => {
    setSeleccionados(new Set(enviosOrdenados.map((e) => e.id)));
  };

  const borrarSeleccion = () => {
    setSeleccionados(new Set());
  };

  const abrirModalEliminarMasivo = () => {
    if (!esAdmin || seleccionados.size === 0) return;
    const elegidos = enviosOrdenados.filter((e) => seleccionados.has(e.id));
    if (elegidos.length === 0) return;
    setEnviosParaEliminarModal(elegidos);
    setModalEliminarMasivoAbierto(true);
  };

  const toggleSeleccion = (id: number) => {
    setSeleccionados((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpandir = (id: number) => {
    setExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const limpiarFiltros = () => {
    setBusqueda('');
    setFiltroEstado('Todos');
    setFiltroPendienteNacexEnvios(false);
    setFechaDesde('');
    setFechaHasta('');
    setPagina(1);
  };

  const hayFiltrosActivos =
    busqueda !== '' ||
    filtroEstado !== 'Todos' ||
    filtroPendienteNacexEnvios ||
    fechaDesde !== '' ||
    fechaHasta !== '';

  const subtituloExportacion = useMemo(() => {
    const partes: string[] = [];
    if (busqueda.trim()) partes.push(`Búsqueda: "${busqueda.trim()}"`);
    if (filtroEstado !== 'Todos') partes.push(`Estado: ${filtroEstado}`);
    if (filtroPendienteNacexEnvios) partes.push('Pendientes de entregar a Nacex');
    if (fechaDesde) partes.push(`Desde: ${fechaDesde}`);
    if (fechaHasta) partes.push(`Hasta: ${fechaHasta}`);
    return partes.length > 0
      ? `Filtros: ${partes.join(' · ')}`
      : 'Sin filtros activos (todos los envíos)';
  }, [busqueda, filtroEstado, filtroPendienteNacexEnvios, fechaDesde, fechaHasta]);

  // =====================================================================
  // SUBVISTA: DETALLE Y EDICIÓN DE UN ENVÍO
  // =====================================================================
  if (envioSeleccionadoId !== null) {
    if (!envioActual) {
      return (
        <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No se encontró el envío #{envioSeleccionadoId}.
          </p>
          <button
            type="button"
            onClick={() => setEnvioSeleccionadoId(null)}
            className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Volver a envíos
          </button>
        </div>
      );
    }

    const soloLecturaOperador = !esAdmin && envioActual.estado === 'Entregado';

    const togglePersonalizarBultoDetalle = (numeroBulto: number) => {
      setBultosPersonalizadosAbiertos((prev) => {
        const next = new Set(prev);
        if (next.has(numeroBulto)) next.delete(numeroBulto);
        else next.add(numeroBulto);
        return next;
      });
    };

    const actualizarImporteBultoDetalle = (numeroBulto: number, valor: string) => {
      setFormBultos((prev) =>
        prev.map((b) => {
          if (b.numeroBulto !== numeroBulto) return b;
          if (valor.trim() === '') {
            const copia = { ...b };
            delete copia.importe;
            return copia;
          }
          const num = Number(valor);
          return {
            ...b,
            importe: Number.isNaN(num) || num < 0 ? 0 : redondearImporte(num),
          };
        })
      );
    };

    const actualizarPersonaBultoDetalle = (numeroBulto: number, valor: string) => {
      setFormBultos((prev) =>
        prev.map((b) => {
          if (b.numeroBulto !== numeroBulto) return b;
          if (!valor.trim()) {
            const copia = { ...b };
            delete copia.personaEnvio;
            return copia;
          }
          return {
            ...b,
            personaEnvio: valor,
          };
        })
      );
    };

    const ejecutarGuardadoDetalle = async () => {
      if (soloLecturaOperador || guardandoDetalle) return;
      let impFinal = sumaFormBultos;
      if (!formCalcularDesdeBultos) {
        const imp = formImporte.trim() === '' ? 0 : Number(formImporte);
        if (Number.isNaN(imp) || imp < 0) {
          agregarToast({
            tipo: 'error',
            titulo: 'Importe no válido',
            descripcion: 'El importe debe ser un número mayor o igual que 0.',
          });
          return;
        }
        impFinal = redondearImporte(imp);
      }

      const bultosLimpios = formBultos.map((b) => ({
        ...b,
        ...(b.personaEnvio?.trim() ? { personaEnvio: b.personaEnvio.trim().slice(0, 120) } : {}),
      }));

      setGuardandoDetalle(true);
      try {
        await actualizarEnvio({
          ...envioActual,
          referencia: formRef.trim().toUpperCase(),
          personaEnvio: formPersona.trim(),
          importe: impFinal,
          calcularImporteDesdeBultos: formCalcularDesdeBultos,
          fecha: formFecha.trim() || obtenerFechaLocalHoy(),
          estado: formEstado,
          bultos: bultosLimpios,
        });
      } catch {
        // El error ya fue mostrado en toast por actualizarEnvio
      } finally {
        setGuardandoDetalle(false);
      }
    };

    const handleGuardarDetalle = async (e: React.FormEvent) => {
      e.preventDefault();
      await ejecutarGuardadoDetalle();
    };

    const confirmarQuitarBulto = async () => {
      if (!bultoAQuitar || quitandoBulto) return;
      setQuitandoBulto(true);
      try {
        await quitarBultoDeEnvio(envioActual.id, bultoAQuitar.numeroBulto);
        setBultoAQuitar(null);
      } catch {
        // El error ya fue mostrado en toast por quitarBultoDeEnvio
      } finally {
        setQuitandoBulto(false);
      }
    };

    return (
      <div className="mx-auto w-full max-w-4xl space-y-6">
        {/* Cabecera */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setEnvioSeleccionadoId(null)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Volver a envíos</span>
            </button>

            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Envío #{envioActual.id}
                </h2>
                <EstadoBadge estado={envioActual.estado} compacto />
                {(() => {
                  const resNacexDetalle = resumenEntregaANacexEnvio(
                    envioActual.id,
                    entregasNacex,
                    envioActual.estado
                  );
                  if (resNacexDetalle.entregadoCompleto) {
                    const unica =
                      resNacexDetalle.entregas.length === 1 ? resNacexDetalle.entregas[0] : null;
                    return (
                      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {unica
                            ? `Entregado a Nacex por ${unica.por}${
                                unica.fecha
                                  ? ` el ${formatearFechaHoraHistorial(unica.fecha)}`
                                  : ''
                              }`
                            : `Entregado a Nacex (${resNacexDetalle.entregados}/${resNacexDetalle.totalDocs})`}
                        </span>
                      </span>
                    );
                  }
                  if (resNacexDetalle.entregadoParcial) {
                    return (
                      <span className="inline-flex items-center gap-1 rounded-md border border-orange-300 bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/60 dark:text-orange-300">
                        <span>
                          Entrega a Nacex parcial ({resNacexDetalle.entregados}/
                          {resNacexDetalle.totalDocs})
                        </span>
                      </span>
                    );
                  }
                  if (resNacexDetalle.pendiente) {
                    return (
                      <span className="inline-flex items-center gap-1 rounded-md border border-orange-300 bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/60 dark:text-orange-300">
                        <span>Pendiente de entregar a Nacex</span>
                      </span>
                    );
                  }
                  return null;
                })()}
                {esEnvioEntregadoParcialmente(envioActual) && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-orange-300 bg-orange-50 px-2.5 py-0.5 text-xs font-bold text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/60 dark:text-orange-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Entregado parcialmente</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Referencia{' '}
                <span className="font-mono font-bold text-red-700 dark:text-red-400">
                  {envioActual.referencia}
                </span>{' '}
                · {envioActual.bultos?.length || 0}{' '}
                {(envioActual.bultos?.length || 0) === 1 ? 'bulto' : 'bultos'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={(envioActual.bultos?.length || 0) === 0}
              onClick={() => setEtiquetasEnvios([envioActual])}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Imprimir etiquetas de bultos</span>
            </button>

            <button
              type="button"
              onClick={() => {
                generarReporteEnviosPDF(
                  [envioActual],
                  `FotoCine Envíos — Envío #${envioActual.id} (${envioActual.referencia})`,
                  `Estado: ${envioActual.estado} · Fecha: ${envioActual.fecha}`
                );
                agregarToast({
                  tipo: 'exito',
                  titulo: `PDF del envío #${envioActual.id} descargado`,
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FileDown className="h-3.5 w-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
              <span>Descargar PDF</span>
            </button>

            <button
              type="button"
              onClick={() => {
                exportarEnviosExcel([envioActual]);
                agregarToast({
                  tipo: 'exito',
                  titulo: `Excel del envío #${envioActual.id} descargado`,
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FileSpreadsheet
                className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <span>Excel</span>
            </button>
          </div>
        </div>

        {soloLecturaOperador && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200">
            Este envío ya está en estado <strong>Entregado</strong>. Los operadores pueden
            consultarlo e imprimir sus etiquetas o PDF, pero solo un administrador puede modificarlo o
            eliminarlo.
          </div>
        )}

        {/* Formulario de datos del envío */}
        <form
          onSubmit={handleGuardarDetalle}
          noValidate
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Datos del envío
            </h3>
            <div className="flex flex-wrap items-center gap-3">
              {!soloLecturaOperador && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={formCalcularDesdeBultos}
                    onChange={(e) => setFormCalcularDesdeBultos(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                  />
                  <span>Calcular como suma de bultos</span>
                </label>
              )}
              {!soloLecturaOperador && (
                <button
                  type="submit"
                  disabled={guardandoDetalle}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {guardandoDetalle ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{guardandoDetalle ? 'Guardando...' : 'Guardar cambios'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="det-envio-ref"
                className="block text-xs font-bold text-red-700 dark:text-red-400"
              >
                Referencia del envío
              </label>
              <input
                id="det-envio-ref"
                type="text"
                maxLength={32}
                disabled={soloLecturaOperador}
                value={formRef}
                onChange={(e) =>
                  setFormRef(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
                }
                className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 font-mono text-sm font-bold tracking-wider text-red-700 uppercase focus:border-red-500 focus:outline-none disabled:opacity-60 dark:border-red-800/80 dark:bg-slate-800 dark:text-red-400"
              />
            </div>

            <div>
              <label
                htmlFor="det-envio-persona"
                className="block text-xs font-bold text-red-700 dark:text-red-400"
              >
                Persona de envío
              </label>
              <input
                id="det-envio-persona"
                type="text"
                maxLength={120}
                disabled={soloLecturaOperador}
                value={formPersona}
                onChange={(e) => setFormPersona(e.target.value)}
                className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-bold text-red-700 focus:border-red-500 focus:outline-none disabled:opacity-60 dark:border-red-800/80 dark:bg-slate-800 dark:text-red-400"
              />
              {formBultos.some(
                (b) => !obtenerPersonaEfectivaBulto(b, { personaEnvio: formPersona })
              ) && (
                <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Sin Persona de envío, nadie podrá confirmar la entrega a Nacex.</span>
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="det-envio-importe"
                className="block text-xs font-bold text-red-700 dark:text-red-400"
              >
                Importe (€)
              </label>
              <input
                id="det-envio-importe"
                type="number"
                step="0.01"
                min="0"
                disabled={soloLecturaOperador || formCalcularDesdeBultos}
                value={formCalcularDesdeBultos ? sumaFormBultos.toFixed(2) : formImporte}
                onChange={(e) => setFormImporte(e.target.value)}
                className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 font-mono text-sm font-bold text-red-700 tabular-nums focus:border-red-500 focus:outline-none disabled:bg-slate-100 disabled:opacity-75 dark:border-red-800/80 dark:bg-slate-800 dark:text-red-400 dark:disabled:bg-slate-800/60"
              />
              {formCalcularDesdeBultos && (
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Suma automática de los importes por bulto.
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="det-envio-fecha"
                  className="block text-xs font-bold text-red-700 dark:text-red-400"
                >
                  Fecha
                </label>
                {!soloLecturaOperador && (
                  <button
                    type="button"
                    onClick={() => setFormFecha(obtenerFechaLocalHoy())}
                    className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                  >
                    Fecha de hoy
                  </button>
                )}
              </div>
              <input
                id="det-envio-fecha"
                type="date"
                disabled={soloLecturaOperador}
                value={formFecha}
                onChange={(e) => setFormFecha(e.target.value)}
                className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-bold text-red-700 focus:border-red-500 focus:outline-none disabled:opacity-60 dark:border-red-800/80 dark:bg-slate-800 dark:text-red-400"
              />
            </div>

            <div>
              <label
                htmlFor="det-envio-estado"
                className="block text-xs font-bold text-red-700 dark:text-red-400"
              >
                Estado del envío
              </label>
              <select
                id="det-envio-estado"
                disabled={soloLecturaOperador}
                value={formEstado}
                onChange={(e) => setFormEstado(e.target.value as EstadoEnvio)}
                className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-bold text-red-700 focus:border-red-500 focus:outline-none disabled:opacity-60 dark:border-red-800/80 dark:bg-slate-800 dark:text-red-400"
              >
                {ESTADOS_ENVIO.map((est) => (
                  <option key={est} value={est}>
                    {est}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </form>

        {/* Bultos incluidos */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <Package className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span>Bultos incluidos ({formBultos.length})</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cada bulto conserva su pedido de origen y puede personalizar importe o persona
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!soloLecturaOperador && (
                <button
                  type="button"
                  disabled={guardandoDetalle}
                  onClick={() => void ejecutarGuardadoDetalle()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Guardar bultos y envío</span>
                </button>
              )}
              {!soloLecturaOperador && (
                <button
                  type="button"
                  onClick={() => iniciarAnadirBultosAEnvio(envioActual.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Añadir más bultos desde Listado de pedidos</span>
                </button>
              )}
            </div>
          </div>

          {esEnvioIncompleto(envioActual) && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-orange-300 bg-orange-50 p-3.5 text-xs text-orange-950 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-200"
            >
              <div className="flex items-center gap-2 font-bold text-orange-800 dark:text-orange-300">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Este envío contiene pedidos incompletos</span>
              </div>
              <ul className="mt-2 space-y-1.5 pl-6">
                {obtenerResumenesIncompletosEnvio(envioActual).map((res) => (
                  <li key={res.pedidoId}>
                    <span className="font-mono font-bold">
                      Pedido #{res.pedidoId} ({res.pedidoReferencia})
                    </span>
                    : lleva {res.enEsteEnvio} de {res.total} bultos (falta{res.faltan === 1 ? '' : 'n'}{' '}
                    {res.faltan}).
                    {res.faltantes.length > 0 && (
                      <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-[11px] text-orange-900 dark:text-orange-300">
                        {res.faltantes.map((f, fIdx) => (
                          <li key={fIdx}>
                            Falta: <span className="font-medium">{f.producto}</span> (
                            {f.envioId ? `va en el envío #${f.envioId}` : 'aún sin preparar'})
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {formBultos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
              Este envío no tiene ningún bulto asignado actualmente.
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {formBultos.map((bulto) => {
                const pedidoOrigen = pedidosPorId.get(bulto.pedidoId);
                const pedidoBloqueadoOperador =
                  !esAdmin && pedidoOrigen?.estado === 'Entregado';
                const puedeQuitar = !soloLecturaOperador && !pedidoBloqueadoOperador;
                const abiertoPersonalizar = bultosPersonalizadosAbiertos.has(bulto.numeroBulto);
                const personaEfectiva = obtenerPersonaEfectivaBulto(bulto, {
                  personaEnvio: formPersona,
                });
                const importeEfectivo = importesFormPorBulto.get(bulto.numeroBulto) ?? 0;
                const tienePersonalizado =
                  tieneImportePropioBulto(bulto) || Boolean(bulto.personaEnvio?.trim());

                return (
                  <li
                    key={`${bulto.numeroBulto}-${bulto.pedidoId}-${bulto.producto}`}
                    className="px-4 py-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white dark:bg-slate-700">
                            Bulto {bulto.numeroBulto} de {formBultos.length}
                          </span>
                          <button
                            type="button"
                            onClick={() => abrirDetallePedido(bulto.pedidoId)}
                            className="font-mono font-bold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            Pedido #{bulto.pedidoId}
                          </button>
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            ({bulto.pedidoReferencia})
                          </span>
                          {bulto.numeroBultoPedido && bulto.totalBultosPedido && (
                            <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200">
                              Bulto {bulto.numeroBultoPedido} de {bulto.totalBultosPedido} del pedido
                            </span>
                          )}
                          {bulto.entregado === true && (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                              <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>
                                Entregado
                                {bulto.entregadoEn
                                  ? ` · ${formatearFechaHoraHistorial(bulto.entregadoEn)}`
                                  : ''}
                              </span>
                            </span>
                          )}
                          {(() => {
                            const clavePersona = personaEfectiva
                              ? normalizarNombrePersona(personaEfectiva)
                              : '';
                            const docEntregaNacex = clavePersona
                              ? mapaEntregasNacex.get(
                                  `${envioActual.id}::${clavePersona}::${bulto.pedidoId}`
                                )
                              : undefined;
                            if (docEntregaNacex?.estado === 'Entregado') {
                              return (
                                <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                  <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span>
                                    Entregado a Nacex por{' '}
                                    {docEntregaNacex.entregadoANacexPor ||
                                      personaEfectiva ||
                                      'Persona'}
                                    {docEntregaNacex.entregadoANacexEn
                                      ? ` · ${formatearFechaHoraHistorial(
                                          docEntregaNacex.entregadoANacexEn
                                        )}`
                                      : ''}
                                  </span>
                                </span>
                              );
                            }
                            if (
                              docEntregaNacex?.estado === 'Pendiente' ||
                              (envioActual.estado === 'Enviado' && personaEfectiva)
                            ) {
                              return (
                                <>
                                  <span className="inline-flex items-center rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-800 dark:bg-orange-950/60 dark:text-orange-300">
                                    Pendiente de entregar a Nacex
                                  </span>
                                  {docEntregaNacex?.modificadoTrasEntrega && (
                                    <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300">
                                      Actualizado
                                    </span>
                                  )}
                                </>
                              );
                            }
                            return null;
                          })()}
                          {tienePersonalizado && (
                            <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">
                              Personalizado
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                          {bulto.producto}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>
                            Persona:{' '}
                            <strong className="font-bold text-red-700 dark:text-red-400">
                              {personaEfectiva || '—'}
                            </strong>
                          </span>
                          <span>
                            Importe:{' '}
                            <strong className="font-mono font-bold text-red-700 tabular-nums dark:text-red-400">
                              {formatearImporteEUR(importeEfectivo)}
                            </strong>
                          </span>
                          {!soloLecturaOperador && (
                            <button
                              type="button"
                              onClick={() => togglePersonalizarBultoDetalle(bulto.numeroBulto)}
                              aria-expanded={abiertoPersonalizar}
                              className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                            >
                              <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                              <span>Personalizar este bulto</span>
                              {abiertoPersonalizar ? (
                                <ChevronDown className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="h-3 w-3" aria-hidden="true" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono font-bold text-slate-800 tabular-nums dark:bg-slate-800 dark:text-slate-200">
                          {bulto.cantidad} ud{bulto.cantidad === 1 ? '' : 's'}.
                        </span>
                        {!soloLecturaOperador && (
                          <button
                            type="button"
                            disabled={!puedeQuitar}
                            onClick={() => setBultoAQuitar(bulto)}
                            title={
                              pedidoBloqueadoOperador
                                ? 'El pedido origen está Entregado (solo admin)'
                                : 'Quitar bulto y devolver producto libre a su pedido'
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Quitar bulto</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {abiertoPersonalizar && !soloLecturaOperador && (
                      <div className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-800/50">
                        <div>
                          <label
                            htmlFor={`det-bulto-imp-${bulto.numeroBulto}`}
                            className="block text-[11px] font-bold text-red-700 dark:text-red-400"
                          >
                            Importe propio (€)
                          </label>
                          <input
                            id={`det-bulto-imp-${bulto.numeroBulto}`}
                            type="number"
                            step="0.01"
                            min="0"
                            value={tieneImportePropioBulto(bulto) ? bulto.importe : ''}
                            onChange={(e) =>
                              actualizarImporteBultoDetalle(bulto.numeroBulto, e.target.value)
                            }
                            placeholder="Heredar del envío"
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900 tabular-nums placeholder:font-normal placeholder:text-slate-400 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`det-bulto-per-${bulto.numeroBulto}`}
                            className="block text-[11px] font-bold text-red-700 dark:text-red-400"
                          >
                            Persona propia
                          </label>
                          <input
                            id={`det-bulto-per-${bulto.numeroBulto}`}
                            type="text"
                            maxLength={120}
                            value={bulto.personaEnvio || ''}
                            onChange={(e) =>
                              actualizarPersonaBultoDetalle(bulto.numeroBulto, e.target.value)
                            }
                            placeholder={
                              formPersona.trim()
                                ? `Hereda: ${formPersona.trim()}`
                                : 'Heredar del envío'
                            }
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Ticket de envío */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <Receipt className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span>Ticket</span>
              </h3>
              {ticketActual ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ticket Nº <span className="font-mono font-bold">{ticketActual.numero}</span> ·
                  Total{' '}
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                    {formatearImporteTicket(ticketActual.totalCent)} €
                  </span>{' '}
                  ·{' '}
                  {ticketActual.impresiones.length === 0
                    ? 'Sin imprimir aún'
                    : `${ticketActual.impresiones.length} ${
                        ticketActual.impresiones.length === 1 ? 'impresión' : 'impresiones'
                      }`}
                </p>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Este envío no tiene ticket térmico generado todavía.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {ticketActual && (
                <button
                  type="button"
                  onClick={() => setModalTicketAbierto(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ver / imprimir ticket</span>
                </button>
              )}
              {!soloLecturaOperador && !editandoTicket && (
                <button
                  type="button"
                  onClick={() => {
                    const igiDef = configTicket.tiposIgi.includes(4.5)
                      ? 4.5
                      : configTicket.tiposIgi[0] ?? 4.5;
                    if (ticketActual) {
                      setTicketFormaPagoEdit(ticketActual.formaPago || '');
                      setTicketPreciosConIgiEdit(
                        typeof ticketActual.preciosConIgi === 'boolean'
                          ? ticketActual.preciosConIgi
                          : configTicket.preciosConIgi
                      );
                      setTicketAnchoEdit(ticketActual.anchoPapel === 58 ? 58 : 80);
                      setTicketFilasEdit(
                        ticketActual.lineas.map((l, idx) => ({
                          key: `t-${idx}-${l.pedidoId || 'm'}`,
                          manual: l.manual,
                          pedidoId: l.pedidoId,
                          numeroBultoPedido: l.numeroBultoPedido,
                          totalBultosPedido: l.totalBultosPedido,
                          descripcion: l.descripcion,
                          unidades: String(l.unidades),
                          precio: centimosAEuros(l.precioCent).toFixed(2),
                          descuento: l.descuento ? String(l.descuento) : '',
                          tipoIgi: l.tipoIgi,
                        }))
                      );
                    } else {
                      setTicketFormaPagoEdit('');
                      setTicketPreciosConIgiEdit(Boolean(configTicket.preciosConIgi));
                      setTicketAnchoEdit(configTicket.anchoPapelDefecto);
                      setTicketFilasEdit(
                        (envioActual.bultos || []).slice(0, MAX_LINEAS_TICKET).map((b, idx) => ({
                          key: `b-${idx}-${b.pedidoId}`,
                          manual: false,
                          pedidoId: b.pedidoId,
                          numeroBultoPedido: b.numeroBultoPedido,
                          totalBultosPedido: b.totalBultosPedido,
                          descripcion: b.producto,
                          unidades: String(b.cantidad),
                          precio: tieneImportePropioBulto(b) ? String(b.importe) : '',
                          descuento: '',
                          tipoIgi: igiDef,
                        }))
                      );
                    }
                    setEditandoTicket(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{ticketActual ? 'Editar importes / líneas' : 'Crear ticket'}</span>
                </button>
              )}
            </div>
          </div>

          {editandoTicket && !soloLecturaOperador ? (
            <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Edición de artículos del ticket ({ticketFilasEdit.length}/{MAX_LINEAS_TICKET})
                </span>
                <button
                  type="button"
                  disabled={ticketFilasEdit.length >= MAX_LINEAS_TICKET}
                  onClick={() => {
                    const igiDef = configTicket.tiposIgi.includes(4.5)
                      ? 4.5
                      : configTicket.tiposIgi[0] ?? 4.5;
                    setTicketFilasEdit((prev) => [
                      ...prev,
                      {
                        key: `m-${Date.now()}`,
                        manual: true,
                        descripcion: '',
                        unidades: '1',
                        precio: '',
                        descuento: '',
                        tipoIgi: igiDef,
                      },
                    ]);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Añadir línea manual</span>
                </button>
              </div>

              <div className="space-y-2">
                {ticketFilasEdit.map((fila) => (
                  <div
                    key={fila.key}
                    className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs sm:grid-cols-12 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <div className="sm:col-span-5">
                      <input
                        type="text"
                        maxLength={200}
                        value={fila.descripcion}
                        onChange={(e) =>
                          setTicketFilasEdit((prev) =>
                            prev.map((f) =>
                              f.key === fila.key ? { ...f, descripcion: e.target.value } : f
                            )
                          )
                        }
                        placeholder="Descripción"
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={fila.unidades}
                        onChange={(e) =>
                          setTicketFilasEdit((prev) =>
                            prev.map((f) =>
                              f.key === fila.key ? { ...f, unidades: e.target.value } : f
                            )
                          )
                        }
                        placeholder="Ud."
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={fila.precio}
                        onChange={(e) =>
                          setTicketFilasEdit((prev) =>
                            prev.map((f) =>
                              f.key === fila.key ? { ...f, precio: e.target.value } : f
                            )
                          )
                        }
                        placeholder="Precio *"
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={fila.descuento}
                        onChange={(e) =>
                          setTicketFilasEdit((prev) =>
                            prev.map((f) =>
                              f.key === fila.key ? { ...f, descuento: e.target.value } : f
                            )
                          )
                        }
                        placeholder="%D"
                        className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 sm:col-span-2">
                      <select
                        value={fila.tipoIgi}
                        onChange={(e) =>
                          setTicketFilasEdit((prev) =>
                            prev.map((f) =>
                              f.key === fila.key
                                ? { ...f, tipoIgi: Number(e.target.value) }
                                : f
                            )
                          )
                        }
                        className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        {configTicket.tiposIgi.map((t) => (
                          <option key={t} value={t}>
                            {String(t).replace('.', ',')}%
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setTicketFilasEdit((prev) => prev.filter((f) => f.key !== fila.key))
                        }
                        aria-label="Quitar fila del ticket"
                        className="rounded p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Los precios son
                  </label>
                  <select
                    value={ticketPreciosConIgiEdit ? 'con' : 'sin'}
                    onChange={(e) => setTicketPreciosConIgiEdit(e.target.value === 'con')}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="sin">Sin IGI (por defecto)</option>
                    <option value="con">Con IGI incluido</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Forma de pago
                  </label>
                  <select
                    value={ticketFormaPagoEdit}
                    onChange={(e) => setTicketFormaPagoEdit(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {FORMAS_PAGO_TICKET.map((fp) => (
                      <option key={fp.valor} value={fp.valor}>
                        {fp.etiqueta}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Ancho del papel
                  </label>
                  <select
                    value={ticketAnchoEdit}
                    onChange={(e) =>
                      setTicketAnchoEdit(Number(e.target.value) === 58 ? 58 : 80)
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value={80}>80 mm</option>
                    <option value={58}>58 mm</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={guardandoTicket}
                  onClick={() => setEditandoTicket(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={guardandoTicket || ticketFilasEdit.length === 0}
                  onClick={() => {
                    void (async () => {
                      const lineasFinales: LineaTicketEnvio[] = [];
                      for (const fila of ticketFilasEdit) {
                        const uds = Number(fila.unidades.replace(',', '.'));
                        const precioTxt = fila.precio.trim().replace(',', '.');
                        const precio = precioTxt === '' ? Number.NaN : Number(precioTxt);
                        const dto = fila.descuento.trim()
                          ? Number(fila.descuento.replace(',', '.'))
                          : 0;
                        if (
                          !fila.descripcion.trim() ||
                          !Number.isFinite(uds) ||
                          uds <= 0 ||
                          precioTxt === '' ||
                          !Number.isFinite(precio) ||
                          precio < 0 ||
                          !Number.isFinite(dto) ||
                          dto < 0 ||
                          dto > 100
                        ) {
                          agregarToast({
                            tipo: 'error',
                            titulo: 'Datos incompletos en el ticket',
                            descripcion:
                              'Verifica descripción, unidades > 0 y precio obligatorio (>= 0) en todas las filas.',
                          });
                          return;
                        }
                        lineasFinales.push(
                          crearLineaTicketDesdeEntrada({
                            descripcion: fila.descripcion,
                            pedidoId: fila.pedidoId,
                            numeroBultoPedido: fila.numeroBultoPedido,
                            totalBultosPedido: fila.totalBultosPedido,
                            unidades: uds,
                            precioUnitarioEuros: precio,
                            descuento: dto,
                            tipoIgi: fila.tipoIgi,
                            manual: fila.manual,
                          })
                        );
                      }
                      const calc = calcularDesgloseYTotalTicket(
                        lineasFinales,
                        ticketPreciosConIgiEdit,
                        configTicket.reglaRedondeo
                      );
                      setGuardandoTicket(true);
                      try {
                        await guardarTicketEnvio({
                          envioId: envioActual.id,
                          envioReferencia: envioActual.referencia,
                          lineas: calc.lineas,
                          formaPago: ticketFormaPagoEdit,
                          anchoPapel: ticketAnchoEdit,
                          preciosConIgi: ticketPreciosConIgiEdit,
                        });
                        setEditandoTicket(false);
                      } catch {
                        // El error ya se notifica con toast desde guardarTicketEnvio
                      } finally {
                        setGuardandoTicket(false);
                      }
                    })();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {guardandoTicket ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Guardar ticket</span>
                </button>
              </div>
            </div>
          ) : (
            ticketActual && (
              <div className="mt-3 space-y-3">
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                  {ticketActual.lineas.map((l, i) => (
                    <li
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {l.descripcion}
                        </span>
                        {!l.manual && l.pedidoId && (
                          <span className="ml-2 font-mono text-[11px] text-slate-500">
                            (Ped. #{l.pedidoId}
                            {l.numeroBultoPedido && l.totalBultosPedido
                              ? ` · Bulto ${l.numeroBultoPedido}/${l.totalBultosPedido}`
                              : ''}
                            )
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 font-mono tabular-nums">
                        <span className="text-slate-500">
                          {l.unidades} × {formatearImporteTicket(l.precioCent)} €
                          {l.descuento > 0 ? ` (-${l.descuento}%)` : ''} · IGI {l.tipoIgi}%
                        </span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {formatearImporteTicket(l.importeCent)} €
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                {ticketActual.impresiones.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Historial de impresiones ({ticketActual.impresiones.length})
                    </p>
                    <ul className="space-y-1 text-xs">
                      {ticketActual.impresiones.map((imp, idx) => (
                        <li
                          key={idx}
                          className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2.5 py-1.5 dark:bg-slate-800/50"
                        >
                          <span className="text-slate-700 dark:text-slate-300">
                            {imp.usuario} · {imp.anchoPapel} mm{' '}
                            <span
                              className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                imp.copia
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                              }`}
                            >
                              {imp.copia ? 'Copia' : 'Original'}
                            </span>
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {formatearFechaHoraHistorial(imp.fecha)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )
          )}
        </section>

        {/* Historial de estados */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            Historial de estados del envío
          </h3>
          <ol className="space-y-2.5 border-l border-slate-200 pl-4 dark:border-slate-700">
            {(envioActual.historialEstados || []).map((item, idx) => (
              <li key={idx} className="text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <EstadoBadge estado={item.estado} compacto />
                  <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
                    {formatearFechaHoraHistorial(item.fecha)}
                  </span>
                </div>
                {item.usuario && (
                  <p className="mt-1 font-medium text-slate-600 dark:text-slate-300">
                    Usuario: {item.usuario}
                  </p>
                )}
                {item.nota && (
                  <p className="mt-1 font-medium text-orange-700 dark:text-orange-400">
                    {item.nota}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>

        {esAdmin && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setConfirmarEliminarEnvio(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Eliminar envío</span>
            </button>
          </div>
        )}

        <ModalEtiquetasBultos
          envios={etiquetasEnvios}
          onCerrar={() => setEtiquetasEnvios(null)}
        />

        <ModalTicketEnvio
          abierto={modalTicketAbierto && ticketActual !== null}
          datos={ticketActual ? ticketEnvioADatosVista(ticketActual) : null}
          configTicket={configTicket}
          onCerrar={() => setModalTicketAbierto(false)}
          onRegistrarImpresion={
            ticketActual
              ? (anchoPapel) => registrarImpresionTicket(ticketActual.envioId, anchoPapel)
              : undefined
          }
        />

        <ModalConfirmacion
          abierto={bultoAQuitar !== null}
          titulo={
            bultoAQuitar
              ? `¿Quitar Bulto ${bultoAQuitar.numeroBulto} del envío #${envioActual.id}?`
              : ''
          }
          mensaje={
            bultoAQuitar
              ? `El producto "${bultoAQuitar.producto}" (Pedido #${bultoAQuitar.pedidoId}) quedará libre en su pedido de origen para poder asignarlo a otro envío.`
              : ''
          }
          textoConfirmar={quitandoBulto ? 'Quitando...' : 'Quitar bulto'}
          variante="aviso"
          onConfirmar={() => void confirmarQuitarBulto()}
          onCancelar={() => {
            if (!quitandoBulto) setBultoAQuitar(null);
          }}
        />

        <ModalConfirmacion
          abierto={confirmarEliminarEnvio}
          titulo={`¿Eliminar envío #${envioActual.id}?`}
          mensaje="Se eliminará el envío y todos sus productos quedarán libres en sus pedidos de origen. Esta acción no se puede deshacer."
          textoConfirmar="Eliminar envío"
          variante="peligro"
          onConfirmar={() => {
            setConfirmarEliminarEnvio(false);
            void eliminarEnvio(envioActual.id);
          }}
          onCancelar={() => setConfirmarEliminarEnvio(false)}
        />
      </div>
    );
  }

  // =====================================================================
  // VISTA PRINCIPAL: LISTADO DE ENVÍOS / HISTORIAL DE ELIMINACIONES
  // =====================================================================
  const mostrarHistorialAdmin = esAdmin && subVista === 'historial';

  return (
    <div className="space-y-4">
      {/* Pestañas superiores (Historial de eliminaciones solo visible para administrador) */}
      {esAdmin && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSubVista('listado')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              !mostrarHistorialAdmin
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Listado de envíos</span>
            <span className="ml-0.5 rounded bg-black/15 px-1.5 py-0.5 font-mono text-[11px] tabular-nums dark:bg-white/15">
              {envios.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubVista('historial')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              mostrarHistorialAdmin
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Historial de eliminaciones</span>
            <span className="ml-0.5 rounded bg-black/15 px-1.5 py-0.5 font-mono text-[11px] tabular-nums dark:bg-white/15">
              {registrosEliminacion.length}
            </span>
          </button>
        </div>
      )}

      {mostrarHistorialAdmin ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Historial de eliminaciones de envíos
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Registro de auditoría inmutable con cada eliminación masiva ejecutada por un
              administrador.
            </p>
          </div>

          {cargandoRegistrosEliminacion ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-14 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              <span>Cargando historial de eliminaciones...</span>
            </div>
          ) : registrosEliminacion.length === 0 ? (
            <EstadoVacio
              titulo="Todavía no hay eliminaciones registradas"
              descripcion="Cuando un administrador ejecute una eliminación masiva de envíos, quedará registrada aquí con la fecha, usuario, cantidad e IDs eliminados."
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-slate-800">
                  <thead className="bg-slate-50 font-semibold text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                    <tr>
                      <th scope="col" className="px-4 py-3 whitespace-nowrap">
                        Fecha
                      </th>
                      <th scope="col" className="px-4 py-3 whitespace-nowrap">
                        Usuario
                      </th>
                      <th scope="col" className="px-4 py-3 text-right whitespace-nowrap">
                        Eliminados
                      </th>
                      <th scope="col" className="px-4 py-3">
                        IDs eliminados
                      </th>
                      <th scope="col" className="px-4 py-3 whitespace-nowrap">
                        Entregados
                      </th>
                      <th scope="col" className="px-4 py-3 whitespace-nowrap">
                        Copia Excel
                      </th>
                      <th scope="col" className="px-4 py-3 text-right whitespace-nowrap">
                        Omitidos / Fallidos
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {registrosEliminacion.map((reg) => {
                      const ids = reg.envioIds || [];
                      const expandido = registroIdsExpandido.has(reg.id);
                      const idsVisibles = expandido ? ids : ids.slice(0, 12);
                      return (
                        <tr
                          key={reg.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        >
                          <td className="px-4 py-3 font-mono text-slate-700 tabular-nums whitespace-nowrap dark:text-slate-300">
                            {reg.fecha ? formatearFechaHoraHistorial(reg.fecha) : '—'}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap dark:text-slate-100">
                            {reg.usuario || 'Administrador'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-sm font-bold text-red-700 tabular-nums whitespace-nowrap dark:text-red-400">
                            {reg.cantidadEliminada}
                          </td>
                          <td className="max-w-md px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                            {ids.length === 0 ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>{idsVisibles.map((id) => `#${id}`).join(', ')}</span>
                                {ids.length > 12 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRegistroIdsExpandido((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(reg.id)) next.delete(reg.id);
                                        else next.add(reg.id);
                                        return next;
                                      })
                                    }
                                    className="font-sans font-semibold text-blue-600 hover:underline dark:text-blue-400"
                                  >
                                    {expandido ? 'Ocultar' : `Ver todos (${ids.length})`}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {reg.incluyeEntregados ? (
                              <span className="rounded border border-orange-300 bg-orange-50 px-2 py-0.5 font-semibold text-orange-800 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-300">
                                Incluidos
                              </span>
                            ) : (
                              <span className="text-slate-500 dark:text-slate-400">Excluidos</span>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {reg.copiaDescargada ? (
                              <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                                Descargada
                              </span>
                            ) : (
                              <span className="text-slate-500 dark:text-slate-400">No</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {reg.omitidos} /{' '}
                            <span
                              className={
                                reg.fallidos > 0
                                  ? 'font-bold text-red-600 dark:text-red-400'
                                  : ''
                              }
                            >
                              {reg.fallidos}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* KPIs clicables por estado + bultos totales */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {ESTADOS_ENVIO.map((est) => {
          const activo = filtroEstado === est;
          const estilo = ESTILOS_KPI_ESTADO[est];
          return (
            <button
              key={est}
              type="button"
              onClick={() => {
                setFiltroEstado((prev) => (prev === est ? 'Todos' : est));
                setPagina(1);
              }}
              className={`rounded-xl border p-3.5 text-left transition-all hover:shadow-xs ${
                activo
                  ? `${estilo.bordeActivo} ${estilo.bgActivo}`
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <EstadoBadge estado={est} compacto />
              </div>
              <p className={`mt-2.5 font-mono text-2xl font-bold tabular-nums ${estilo.texto}`}>
                {kpis.conteoPorEstado[est]}
              </p>
            </button>
          );
        })}

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Total bultos</span>
          </div>
          <p className="mt-2.5 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {kpis.totalBultos}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {kpis.totalUnidades} ud{kpis.totalUnidades === 1 ? '' : 's'}. en {envios.length} envíos
          </p>
        </div>
      </div>

      {/* Barra de búsqueda, filtros y acciones */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <label htmlFor="buscador-envios" className="sr-only">
              Buscar envíos
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="buscador-envios"
              type="search"
              value={busqueda}
              onChange={(e) => {
                setBusqueda(e.target.value);
                setPagina(1);
              }}
              placeholder="Buscar por ID/ref envío, pedido, persona o producto..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="filtro-estado-envios" className="sr-only">
              Filtrar por estado
            </label>
            <select
              id="filtro-estado-envios"
              value={filtroEstado}
              onChange={(e) => {
                setFiltroEstado(e.target.value as EstadoEnvio | 'Todos');
                setPagina(1);
              }}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="Todos">Todos los estados</option>
              {ESTADOS_ENVIO.map((est) => (
                <option key={est} value={est}>
                  {est}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 md:col-span-2">
            <Calendar className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <input
              type="date"
              aria-label="Fecha desde"
              title="Fecha desde"
              value={fechaDesde}
              onChange={(e) => {
                setFechaDesde(e.target.value);
                setPagina(1);
              }}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>

          <div className="flex items-center gap-2 md:col-span-2">
            <span className="text-xs text-slate-400">a</span>
            <input
              type="date"
              aria-label="Fecha hasta"
              title="Fecha hasta"
              value={fechaHasta}
              onChange={(e) => {
                setFechaHasta(e.target.value);
                setPagina(1);
              }}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setFiltroPendienteNacexEnvios((prev) => !prev);
                setPagina(1);
              }}
              aria-pressed={filtroPendienteNacexEnvios}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                filtroPendienteNacexEnvios
                  ? 'border-orange-400 bg-orange-50 text-orange-800 dark:border-orange-700 dark:bg-orange-950/70 dark:text-orange-200'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Truck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pendientes de entregar a Nacex</span>
            </button>

            {hayFiltrosActivos && (
              <button
                type="button"
                onClick={limpiarFiltros}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Limpiar filtros</span>
              </button>
            )}
            <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
              Mostrando <strong className="text-slate-800 dark:text-slate-200">{enviosOrdenados.length}</strong> de{' '}
              {envios.length} envíos
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={enviosOrdenados.length === 0}
              onClick={() => setEtiquetasEnvios(enviosOrdenados)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Printer className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Imprimir etiquetas</span>
            </button>

            <button
              type="button"
              disabled={enviosOrdenados.length === 0}
              onClick={() => {
                generarReporteEnviosPDF(
                  enviosOrdenados,
                  'FotoCine Envíos — Reporte de Envíos y Bultos',
                  subtituloExportacion
                );
                agregarToast({
                  tipo: 'exito',
                  titulo: 'Reporte PDF de envíos generado',
                  descripcion: `${enviosOrdenados.length} envío${enviosOrdenados.length === 1 ? '' : 's'} exportado${enviosOrdenados.length === 1 ? '' : 's'}`,
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FileDown className="h-3.5 w-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
              <span>Descargar PDF</span>
            </button>

            <button
              type="button"
              disabled={enviosOrdenados.length === 0}
              onClick={() => {
                exportarEnviosExcel(enviosOrdenados);
                agregarToast({
                  tipo: 'exito',
                  titulo: 'Excel de bultos descargado',
                  descripcion: `${enviosOrdenados.length} envío${enviosOrdenados.length === 1 ? '' : 's'} exportado${enviosOrdenados.length === 1 ? '' : 's'} (1 fila por bulto)`,
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FileSpreadsheet
                className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <span>Exportar Excel</span>
            </button>
          </div>
        </div>
      </div>

      {/* Barra de acción masiva */}
      {seleccionados.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 dark:border-blue-900 dark:bg-blue-950/40">
          <div className="flex items-center gap-2 text-sm font-medium text-blue-900 dark:text-blue-200">
            <span className="tabular-nums">{seleccionados.size}</span>
            <span>
              envío{seleccionados.size === 1 ? '' : 's'} seleccionado
              {seleccionados.size === 1 ? '' : 's'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="select-estado-masivo-envios"
              className="text-xs text-blue-800 dark:text-blue-300"
            >
              Cambiar estado a:
            </label>
            <select
              id="select-estado-masivo-envios"
              value={estadoMasivo}
              onChange={(e) => setEstadoMasivo(e.target.value as EstadoEnvio)}
              className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:outline-none dark:border-blue-800 dark:bg-slate-900 dark:text-slate-100"
            >
              {ESTADOS_ENVIO.map((est) => (
                <option key={est} value={est}>
                  {est}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                void cambiarEstadoMasivoEnvios(Array.from(seleccionados), estadoMasivo);
                setSeleccionados(new Set());
              }}
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
            >
              Aplicar
            </button>
            <button
              type="button"
              onClick={() => {
                const elegidos = envios.filter((e) => seleccionados.has(e.id));
                setEtiquetasEnvios(elegidos);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-slate-900 dark:text-blue-200 dark:hover:bg-blue-950"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Etiquetas</span>
            </button>
            {esAdmin && (
              <button
                type="button"
                onClick={abrirModalEliminarMasivo}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:bg-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {todosFiltradosSeleccionados
                    ? `Eliminar todos (${enviosOrdenados.length})`
                    : `Eliminar seleccionados (${seleccionados.size})`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={borrarSeleccion}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-900/50"
            >
              Deseleccionar
            </button>
          </div>
        </div>
      )}

      {/* Banda de selección de página / filtro completo */}
      {todosPaginaSeleccionados && enviosOrdenados.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
        >
          {!todosFiltradosSeleccionados ? (
            <>
              <span>
                Se han seleccionado los <strong className="tabular-nums">{enviosPagina.length}</strong>{' '}
                envíos de esta página.
              </span>
              <button
                type="button"
                onClick={seleccionarTodosDelFiltro}
                className="font-semibold text-blue-600 underline decoration-blue-400 underline-offset-2 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
              >
                Seleccionar los {enviosOrdenados.length} envíos que coinciden con el filtro actual
              </button>
            </>
          ) : (
            <>
              <span>
                Seleccionados los <strong className="tabular-nums">{enviosOrdenados.length}</strong>{' '}
                envíos.
              </span>
              <button
                type="button"
                onClick={borrarSeleccion}
                className="font-semibold text-blue-600 underline decoration-blue-400 underline-offset-2 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
              >
                Borrar selección
              </button>
            </>
          )}
        </div>
      )}

      {/* Tabla principal o estado vacío */}
      {cargandoEnvios ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-14 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          <span>Cargando envíos...</span>
        </div>
      ) : enviosOrdenados.length === 0 ? (
        <EstadoVacio
          titulo={
            envios.length === 0
              ? 'Todavía no hay ningún envío creado'
              : 'No hay envíos que coincidan con los filtros'
          }
          descripcion={
            envios.length === 0
              ? 'Ve al Listado de pedidos, expande uno o varios pedidos, marca los productos que salen y pulsa "Generar envío".'
              : 'Prueba a cambiar los criterios de búsqueda o restablece los filtros activos.'
          }
          textoAccion={hayFiltrosActivos ? 'Limpiar filtros' : 'Ir a Listado de pedidos'}
          onAccion={hayFiltrosActivos ? limpiarFiltros : () => setVista('pedidos')}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-800">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                <tr>
                  <th scope="col" className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label="Seleccionar todos los envíos de esta página"
                      checked={todosPaginaSeleccionados}
                      onChange={toggleSeleccionarTodosPagina}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                  </th>
                  <th scope="col" className="w-9 px-1 py-3">
                    <span className="sr-only">Expandir</span>
                  </th>
                  <th scope="col" className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => toggleOrden('id')}
                      className="inline-flex items-center gap-1 whitespace-nowrap hover:text-slate-900 dark:hover:text-white"
                    >
                      <span>ID</span>
                      {renderIconoOrden('id')}
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => toggleOrden('referencia')}
                      className="inline-flex items-center gap-1 font-bold text-red-700 whitespace-nowrap dark:text-red-400"
                    >
                      <span>Referencia</span>
                      {renderIconoOrden('referencia')}
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => toggleOrden('fecha')}
                      className="inline-flex items-center gap-1 whitespace-nowrap hover:text-slate-900 dark:hover:text-white"
                    >
                      <span>Fecha</span>
                      {renderIconoOrden('fecha')}
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-3">
                    <span className="whitespace-nowrap">A Nacex</span>
                  </th>
                  <th scope="col" className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => toggleOrden('personaEnvio')}
                      className="inline-flex items-center gap-1 font-bold text-red-700 whitespace-nowrap dark:text-red-400"
                    >
                      <span>Persona de envío</span>
                      {renderIconoOrden('personaEnvio')}
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleOrden('importe')}
                      className="inline-flex items-center justify-end gap-1 font-bold text-red-700 whitespace-nowrap dark:text-red-400"
                    >
                      <span>Importe</span>
                      {renderIconoOrden('importe')}
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleOrden('bultos')}
                      className="inline-flex items-center justify-end gap-1 whitespace-nowrap hover:text-slate-900 dark:hover:text-white"
                    >
                      <span>Nº de bultos</span>
                      {renderIconoOrden('bultos')}
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => toggleOrden('estado')}
                      className="inline-flex items-center gap-1 font-bold text-red-700 whitespace-nowrap dark:text-red-400"
                    >
                      <span>Estado</span>
                      {renderIconoOrden('estado')}
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {enviosPagina.map((envio) => {
                  const estaSeleccionado = seleccionados.has(envio.id);
                  const estaExpandido = expandidos.has(envio.id);
                  const numBultos = envio.bultos?.length || 0;
                  const personasUnicasTexto = obtenerPersonasUnicasEnvio(envio).join(', ') || '—';
                  const importesBulto = calcularImportesPorBulto(envio);

                  return (
                    <React.Fragment key={envio.id}>
                      <tr
                        className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                          estaSeleccionado ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                        }`}
                      >
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            aria-label={`Seleccionar envío ${envio.id}`}
                            checked={estaSeleccionado}
                            onChange={() => toggleSeleccion(envio.id)}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                        </td>
                        <td className="px-1 py-3">
                          <button
                            type="button"
                            onClick={() => toggleExpandir(envio.id)}
                            aria-expanded={estaExpandido}
                            aria-label={
                              estaExpandido
                                ? `Ocultar bultos del envío ${envio.id}`
                                : `Ver bultos del envío ${envio.id}`
                            }
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            {estaExpandido ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-3 font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                          #{envio.id}
                        </td>
                        <td className="px-3 py-3 font-mono text-xs font-bold text-red-700 whitespace-nowrap dark:text-red-400">
                          {envio.referencia}
                        </td>
                        <td className="px-3 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap dark:text-slate-300">
                          {envio.fecha || '—'}
                        </td>
                        <td className="px-3 py-3">
                          {(() => {
                            const resNacex = resumenEntregaANacexEnvio(
                              envio.id,
                              entregasNacex,
                              envio.estado
                            );
                            if (resNacex.entregadoCompleto) {
                              const unica =
                                resNacex.entregas.length === 1 ? resNacex.entregas[0] : null;
                              return (
                                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300">
                                  <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span>
                                    {unica
                                      ? `Entregado a Nacex por ${unica.por}${
                                          unica.fecha
                                            ? ` el ${formatearFechaHoraHistorial(unica.fecha)}`
                                            : ''
                                        }`
                                      : `Entregado a Nacex (${resNacex.entregados}/${resNacex.totalDocs})`}
                                  </span>
                                </span>
                              );
                            }
                            if (resNacex.entregadoParcial) {
                              return (
                                <span className="inline-flex items-center rounded-md border border-orange-300 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/60 dark:text-orange-300">
                                  Entrega a Nacex parcial ({resNacex.entregados}/
                                  {resNacex.totalDocs})
                                </span>
                              );
                            }
                            if (resNacex.pendiente) {
                              return (
                                <span className="inline-flex items-center rounded-md border border-orange-300 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/60 dark:text-orange-300">
                                  Pendiente de entregar a Nacex
                                </span>
                              );
                            }
                            return (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                —
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-3 text-xs font-bold text-red-700 whitespace-nowrap dark:text-red-400">
                          {personasUnicasTexto}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs font-bold text-red-700 tabular-nums whitespace-nowrap dark:text-red-400">
                          {formatearImporteEUR(envio.importe ?? 0)}
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-800 tabular-nums dark:bg-slate-800 dark:text-slate-200">
                            <Truck className="h-3 w-3 text-slate-500" aria-hidden="true" />
                            {numBultos}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <div className="inline-block rounded-lg border border-red-200/80 p-0.5 dark:border-red-900/60">
                              <EstadoBadge estado={envio.estado} compacto />
                            </div>
                            {esEnvioEntregadoParcialmente(envio) && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-orange-300 bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/60 dark:text-orange-300">
                                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>Entregado parcialmente</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={numBultos === 0}
                              onClick={() => setEtiquetasEnvios([envio])}
                              title="Imprimir etiquetas de bultos"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEnvioSeleccionadoId(envio.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Ver / Editar</span>
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Fila expandida: lista de bultos con pedido, persona e importe efectivos */}
                      {estaExpandido && (
                        <tr className="bg-slate-50/70 dark:bg-slate-800/30">
                          <td colSpan={11} className="px-6 py-4">
                            <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                              Bultos del envío #{envio.id} ({numBultos})
                            </p>
                            {numBultos === 0 ? (
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                Este envío no tiene bultos asignados.
                              </p>
                            ) : (
                              <ul className="divide-y divide-slate-200/70 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                                {envio.bultos.map((b) => {
                                  const personaBulto = obtenerPersonaEfectivaBulto(b, envio);
                                  const importeBulto = importesBulto.get(b.numeroBulto) ?? 0;

                                  return (
                                    <li
                                      key={`${b.numeroBulto}-${b.pedidoId}-${b.producto}`}
                                      className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                                    >
                                      <div className="flex flex-wrap items-center gap-2.5">
                                        <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white dark:bg-slate-700">
                                          Bulto {b.numeroBulto}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => abrirDetallePedido(b.pedidoId)}
                                          className="font-mono font-bold text-blue-600 hover:underline dark:text-blue-400"
                                        >
                                          Pedido #{b.pedidoId}
                                        </button>
                                        <span className="font-mono text-slate-500 dark:text-slate-400">
                                          ({b.pedidoReferencia})
                                        </span>
                                        {b.numeroBultoPedido && b.totalBultosPedido && (
                                          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200">
                                            Bulto {b.numeroBultoPedido} de {b.totalBultosPedido}
                                          </span>
                                        )}
                                        {b.entregado === true && (
                                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                            <span>
                                              Entregado
                                              {b.entregadoEn
                                                ? ` · ${formatearFechaHoraHistorial(b.entregadoEn)}`
                                                : ''}
                                            </span>
                                          </span>
                                        )}
                                        {(() => {
                                          const clavePersonaBulto = personaBulto
                                            ? normalizarNombrePersona(personaBulto)
                                            : '';
                                          const docEntregaNacexBulto = clavePersonaBulto
                                            ? mapaEntregasNacex.get(
                                                `${envio.id}::${clavePersonaBulto}::${b.pedidoId}`
                                              )
                                            : undefined;
                                          if (docEntregaNacexBulto?.estado === 'Entregado') {
                                            return (
                                              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                                <CheckCircle2
                                                  className="h-3 w-3 shrink-0"
                                                  aria-hidden="true"
                                                />
                                                <span>
                                                  Entregado a Nacex por{' '}
                                                  {docEntregaNacexBulto.entregadoANacexPor ||
                                                    personaBulto ||
                                                    'Persona'}
                                                  {docEntregaNacexBulto.entregadoANacexEn
                                                    ? ` · ${formatearFechaHoraHistorial(
                                                        docEntregaNacexBulto.entregadoANacexEn
                                                      )}`
                                                    : ''}
                                                </span>
                                              </span>
                                            );
                                          }
                                          if (
                                            docEntregaNacexBulto?.estado === 'Pendiente' ||
                                            (envio.estado === 'Enviado' && personaBulto)
                                          ) {
                                            return (
                                              <>
                                                <span className="inline-flex items-center rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-800 dark:bg-orange-950/60 dark:text-orange-300">
                                                  Pendiente de entregar a Nacex
                                                </span>
                                                {docEntregaNacexBulto?.modificadoTrasEntrega && (
                                                  <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300">
                                                    Actualizado
                                                  </span>
                                                )}
                                              </>
                                            );
                                          }
                                          return null;
                                        })()}
                                        <span className="font-medium text-slate-800 dark:text-slate-200">
                                          {b.producto}
                                        </span>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-3">
                                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-slate-800 dark:text-red-400">
                                          {personaBulto || 'Sin persona'}
                                        </span>
                                        <span className="font-mono font-bold text-red-700 tabular-nums dark:text-red-400">
                                          {formatearImporteEUR(importeBulto)}
                                        </span>
                                        <span className="font-mono font-semibold text-slate-700 tabular-nums dark:text-slate-300">
                                          {b.cantidad} ud{b.cantidad === 1 ? '' : 's'}.
                                        </span>
                                      </div>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}

                            {esEnvioIncompleto(envio) && (
                              <div className="mt-2.5 rounded-lg border border-orange-300 bg-orange-50 px-3.5 py-2.5 text-xs text-orange-950 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-200">
                                <p className="flex items-center gap-1.5 font-bold text-orange-800 dark:text-orange-300">
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>Pedidos incompletos en este envío:</span>
                                </p>
                                <ul className="mt-1 space-y-1 pl-5">
                                  {obtenerResumenesIncompletosEnvio(envio).map((res) => (
                                    <li key={res.pedidoId}>
                                      <span className="font-mono font-bold">
                                        Pedido #{res.pedidoId} ({res.pedidoReferencia})
                                      </span>{' '}
                                      ({res.enEsteEnvio}/{res.total}): falta{' '}
                                      {res.faltantes
                                        .map(
                                          (f) =>
                                            `${f.producto} (${
                                              f.envioId
                                                ? `va en el envío #${f.envioId}`
                                                : 'aún sin preparar'
                                            })`
                                        )
                                        .join(', ')}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Paginación */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <label htmlFor="filas-por-pagina-envios">Filas por página:</label>
              <select
                id="filas-por-pagina-envios"
                value={porPagina}
                onChange={(e) => {
                  setPorPagina(Number(e.target.value));
                  setPagina(1);
                }}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </div>

            <div className="flex items-center gap-3">
              <span className="tabular-nums">
                Página {paginaSegura} de {totalPaginas}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={paginaSegura <= 1}
                  onClick={() => setPagina((p) => Math.max(1, p - 1))}
                  aria-label="Página anterior"
                  className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={paginaSegura >= totalPaginas}
                  onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
                  aria-label="Página siguiente"
                  className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      <ModalEtiquetasBultos
        envios={etiquetasEnvios}
        onCerrar={() => setEtiquetasEnvios(null)}
      />

      {esAdmin && (
        <ModalEliminarEnviosMasivo
          abierto={modalEliminarMasivoAbierto}
          enviosSeleccionados={enviosParaEliminarModal}
          todosEnvios={envios}
          pedidos={pedidos}
          ticketsPorEnvioId={ticketsPorEnvioId}
          entregasNacex={entregasNacex}
          onEjecutarEliminacion={eliminarEnviosMasivo}
          onFinalizarResultado={(idsEliminados) => {
            if (idsEliminados.length === 0) return;
            const elimSet = new Set(idsEliminados);
            setSeleccionados((prev) => {
              const next = new Set<number>();
              prev.forEach((id) => {
                if (!elimSet.has(id)) next.add(id);
              });
              return next;
            });
          }}
          onCerrar={() => {
            setModalEliminarMasivoAbierto(false);
            setEnviosParaEliminarModal([]);
          }}
        />
      )}
    </div>
  );
};
