import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Eye,
  Loader2,
  Package,
  Plus,
  Receipt,
  SlidersHorizontal,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { ModalConfirmacion } from './ModalConfirmacion';
import { ModalTicketEnvio } from './ModalTicketEnvio';
import { PanelDiagnosticoPermisos } from './PanelDiagnosticoPermisos';
import { useAuth } from '../context/AuthContext';
import {
  generarReferenciaEnvioAuto,
  obtenerFechaLocalHoy,
  usePedidos,
} from '../context/PedidosContext';
import {
  calcularImportesPorBulto,
  calcularSumaBultosEnvio,
  formatearImporteEUR,
  obtenerPersonaEfectivaBulto,
  obtenerPosicionBultoEnPedido,
  redondearImporte,
  tieneImportePropioBulto,
} from '../services/sincronizacion';
import {
  MAX_LINEAS_TICKET,
  calcularDesgloseYTotalTicket,
  centimosAEuros,
  crearLineaTicketDesdeEntrada,
  formatearImporteTicket,
  formatearPorcentajeIgiTicket,
  formatearRedondeoTicket,
} from '../services/tickets';
import {
  AnchoPapelTicket,
  BultoEnvio,
  ESTADOS_ENVIO,
  EstadoEnvio,
  FORMAS_PAGO_TICKET,
  LineaTicketEnvio,
  SeleccionBultoItem,
} from '../types/pedido';
import { DatosVistaTicket } from '../utils/ticketImpresion';

interface ModalGenerarEnvioProps {
  abierto: boolean;
  onCerrar: () => void;
}

interface FilaTicketEditable {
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
}

export const ModalGenerarEnvio: React.FC<ModalGenerarEnvioProps> = ({ abierto, onCerrar }) => {
  const { userProfile } = useAuth();
  const {
    pedidos,
    envios,
    configTicket,
    seleccionBultos,
    quitarDeSeleccionEnvio,
    crearEnvioDesdeSeleccion,
  } = usePedidos();

  const uidKey = userProfile?.uid || 'anon';
  const storageActivoKey = `fotocine_ticket_activo_${uidKey}`;
  const storagePapelKey = `fotocine_ticket_papel_${uidKey}`;

  const [bultosLocales, setBultosLocales] = useState<SeleccionBultoItem[]>([]);
  const [bultosExpandidos, setBultosExpandidos] = useState<Set<string>>(new Set());
  const [referencia, setReferencia] = useState('');
  const [personaEnvio, setPersonaEnvio] = useState('');
  const [importe, setImporte] = useState<string>('');
  const [calcularDesdeBultos, setCalcularDesdeBultos] = useState(false);
  const [fecha, setFecha] = useState<string>(obtenerFechaLocalHoy);
  const [estado, setEstado] = useState<EstadoEnvio>('Enviado');
  const [confirmando, setConfirmando] = useState(false);
  const [confirmandoEntregaDirecta, setConfirmandoEntregaDirecta] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorModal, setErrorModal] = useState('');
  const errorAlertRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (errorModal && errorAlertRef.current) {
      errorAlertRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [errorModal]);

  // Estado del Ticket de envío opcional
  const [ticketSeccionAbierta, setTicketSeccionAbierta] = useState(false);
  const [imprimirTicket, setImprimirTicket] = useState(false);
  const [filasTicket, setFilasTicket] = useState<FilaTicketEditable[]>([]);
  const [bultosOmitidosTicket, setBultosOmitidosTicket] = useState<Set<string>>(new Set());
  const [formaPagoTicket, setFormaPagoTicket] = useState<string>('');
  const [preciosConIgiTicket, setPreciosConIgiTicket] = useState<boolean>(
    configTicket.preciosConIgi
  );
  const [anchoPapelTicket, setAnchoPapelTicket] = useState<AnchoPapelTicket>(
    configTicket.anchoPapelDefecto
  );
  const [usarTotalTicketEnEnvio, setUsarTotalTicketEnEnvio] = useState(false);
  const [previewProvisional, setPreviewProvisional] = useState<DatosVistaTicket | null>(null);

  const igiPorDefecto = configTicket.tiposIgi.includes(4.5)
    ? 4.5
    : configTicket.tiposIgi[0] ?? 4.5;

  useEffect(() => {
    if (!abierto) return;
    const iniciales = seleccionBultos.map((b) => ({ ...b }));
    setBultosLocales(iniciales);
    setBultosExpandidos(new Set());
    setReferencia('');
    setPersonaEnvio('');
    setImporte('');
    setCalcularDesdeBultos(false);
    setFecha(obtenerFechaLocalHoy());
    setEstado('Enviado');
    setConfirmando(false);
    setConfirmandoEntregaDirecta(false);
    setGuardando(false);
    setErrorModal('');
    setUsarTotalTicketEnEnvio(false);
    setFormaPagoTicket('');
    setPreciosConIgiTicket(Boolean(configTicket.preciosConIgi));
    setBultosOmitidosTicket(new Set());
    setPreviewProvisional(null);

    let activoGuardado = false;
    let papelGuardado: AnchoPapelTicket = configTicket.anchoPapelDefecto;
    try {
      activoGuardado = localStorage.getItem(storageActivoKey) === '1';
      const pRaw = localStorage.getItem(storagePapelKey);
      if (pRaw === '58' || pRaw === '80') {
        papelGuardado = Number(pRaw) as AnchoPapelTicket;
      }
    } catch {
      // Ignorar errores de localStorage
    }
    setImprimirTicket(activoGuardado);
    setTicketSeccionAbierta(activoGuardado);
    setAnchoPapelTicket(papelGuardado);

    const pedidosLookup = new Map(pedidos.map((p) => [p.id, p]));
    setFilasTicket(
      iniciales.slice(0, MAX_LINEAS_TICKET).map((item) => {
        const ped = pedidosLookup.get(item.pedidoId);
        const pos = ped ? obtenerPosicionBultoEnPedido(ped, item.lineaId, item.producto) : null;
        return {
          key: `bulto::${item.pedidoId}::${item.lineaId}`,
          manual: false,
          pedidoId: item.pedidoId,
          numeroBultoPedido: pos?.numero ?? item.numeroBultoPedido,
          totalBultosPedido: pos?.total ?? item.totalBultosPedido ?? ped?.lineas.length,
          descripcion: item.producto,
          unidades: String(item.cantidad),
          precio: tieneImportePropioBulto(item) ? String(item.importe) : '',
          descuento: '',
          tipoIgi: igiPorDefecto,
        };
      })
    );
  }, [
    abierto,
    seleccionBultos,
    configTicket.anchoPapelDefecto,
    configTicket.preciosConIgi,
    igiPorDefecto,
    storageActivoKey,
    storagePapelKey,
  ]);

  const sumaBultosCalculada = useMemo(
    () => calcularSumaBultosEnvio(bultosLocales),
    [bultosLocales]
  );

  const importesEfectivosPorNumero = useMemo(() => {
    const bultosPreview: BultoEnvio[] = bultosLocales.map((item, idx) => ({
      numeroBulto: idx + 1,
      pedidoId: item.pedidoId,
      pedidoReferencia: item.pedidoReferencia,
      producto: item.producto,
      cantidad: item.cantidad,
      lineaId: item.lineaId,
      ...(tieneImportePropioBulto(item) ? { importe: item.importe } : {}),
      ...(item.personaEnvio?.trim() ? { personaEnvio: item.personaEnvio.trim() } : {}),
    }));
    const impTotal = calcularDesdeBultos
      ? sumaBultosCalculada
      : importe.trim() === ''
        ? 0
        : redondearImporte(Number(importe) || 0);

    return calcularImportesPorBulto({
      importe: impTotal,
      bultos: bultosPreview,
      calcularImporteDesdeBultos: calcularDesdeBultos,
    });
  }, [bultosLocales, calcularDesdeBultos, sumaBultosCalculada, importe]);

  const pedidosMap = useMemo(
    () => new Map(pedidos.map((p) => [p.id, p])),
    [pedidos]
  );

  const { gruposPorPedido, resumenIncompletosModal } = useMemo(() => {
    const grupos: Array<{
      pedidoId: number;
      pedidoReferencia: string;
      totalPedido: number;
      items: Array<{ item: SeleccionBultoItem; idxGlobal: number; numPedido: number; totalPedido: number }>;
      faltantes: Array<{ numero: number; total: number; producto: string }>;
    }> = [];
    const indicePorPedido = new Map<number, number>();

    bultosLocales.forEach((item, idxGlobal) => {
      const ped = pedidosMap.get(item.pedidoId);
      const pos = ped ? obtenerPosicionBultoEnPedido(ped, item.lineaId, item.producto) : null;
      const numPedido = pos?.numero ?? item.numeroBultoPedido ?? 1;
      const totalPedido = pos?.total ?? item.totalBultosPedido ?? ped?.lineas.length ?? 1;

      let gIdx = indicePorPedido.get(item.pedidoId);
      if (gIdx === undefined) {
        gIdx = grupos.length;
        indicePorPedido.set(item.pedidoId, gIdx);
        grupos.push({
          pedidoId: item.pedidoId,
          pedidoReferencia: ped?.referencia || item.pedidoReferencia,
          totalPedido,
          items: [],
          faltantes: [],
        });
      }
      grupos[gIdx].items.push({ item, idxGlobal, numPedido, totalPedido });
    });

    const incompletos: Array<{
      pedidoId: number;
      pedidoReferencia: string;
      totalPedido: number;
      seleccionados: number;
      faltantes: Array<{ numero: number; total: number; producto: string }>;
    }> = [];

    for (const grupo of grupos) {
      const ped = pedidosMap.get(grupo.pedidoId);
      if (!ped) continue;
      const idsSeleccionados = new Set(grupo.items.map((x) => x.item.lineaId));
      const totalPed = ped.lineas.length;
      const faltantesPed: Array<{ numero: number; total: number; producto: string }> = [];

      ped.lineas.forEach((linea, lIdx) => {
        if (!idsSeleccionados.has(linea.id)) {
          const num =
            typeof linea.numeroBultoPedido === 'number' &&
            Number.isInteger(linea.numeroBultoPedido) &&
            linea.numeroBultoPedido >= 1 &&
            linea.numeroBultoPedido <= totalPed
              ? linea.numeroBultoPedido
              : lIdx + 1;
          faltantesPed.push({
            numero: num,
            total: totalPed,
            producto: linea.producto,
          });
        }
      });

      grupo.faltantes = faltantesPed;
      if (faltantesPed.length > 0) {
        incompletos.push({
          pedidoId: grupo.pedidoId,
          pedidoReferencia: grupo.pedidoReferencia,
          totalPedido: totalPed,
          seleccionados: grupo.items.length,
          faltantes: faltantesPed,
        });
      }
    }

    return { gruposPorPedido: grupos, resumenIncompletosModal: incompletos };
  }, [bultosLocales, pedidosMap]);

  // Cálculos en vivo del ticket (en céntimos enteros)
  const { lineasTicketCalculadas, calculoTicket, erroresFilasTicket } = useMemo(() => {
    const errores = new Map<string, string>();
    const lineas: LineaTicketEnvio[] = [];

    for (const fila of filasTicket) {
      const udsNum = Number(fila.unidades.replace(',', '.'));
      const precioTxt = fila.precio.trim().replace(',', '.');
      const precioNum = precioTxt === '' ? Number.NaN : Number(precioTxt);
      const dtoTxt = fila.descuento.trim().replace(',', '.');
      const dtoNum = dtoTxt === '' ? 0 : Number(dtoTxt);

      if (!fila.descripcion.trim()) {
        errores.set(fila.key, 'Falta la descripción');
      } else if (!Number.isFinite(udsNum) || udsNum <= 0) {
        errores.set(fila.key, 'Unidades > 0');
      } else if (precioTxt === '' || !Number.isFinite(precioNum) || precioNum < 0) {
        errores.set(fila.key, 'Precio obligatorio (>= 0)');
      } else if (!Number.isFinite(dtoNum) || dtoNum < 0 || dtoNum > 100) {
        errores.set(fila.key, '%D entre 0 y 100');
      }

      lineas.push(
        crearLineaTicketDesdeEntrada({
          descripcion: fila.descripcion,
          pedidoId: fila.pedidoId,
          numeroBultoPedido: fila.numeroBultoPedido,
          totalBultosPedido: fila.totalBultosPedido,
          unidades: Number.isFinite(udsNum) && udsNum > 0 ? udsNum : 1,
          precioUnitarioEuros: Number.isFinite(precioNum) && precioNum >= 0 ? precioNum : 0,
          descuento: Number.isFinite(dtoNum) ? dtoNum : 0,
          tipoIgi: fila.tipoIgi,
          manual: fila.manual,
        })
      );
    }

    const calc = calcularDesgloseYTotalTicket(
      lineas,
      preciosConIgiTicket,
      configTicket.reglaRedondeo
    );
    return {
      lineasTicketCalculadas: calc.lineas,
      calculoTicket: calc,
      erroresFilasTicket: errores,
    };
  }, [filasTicket, preciosConIgiTicket, configTicket.reglaRedondeo]);

  const totalTicketEuros = centimosAEuros(calculoTicket.totalCent);

  if (!abierto) return null;

  const siguienteIdEstimado = envios.reduce((max, e) => Math.max(max, e.id), 0) + 1;
  const refPreviewAuto = generarReferenciaEnvioAuto(fecha, siguienteIdEstimado);
  const referenciaFinalMostrar = referencia.trim() || refPreviewAuto;
  const sinPersonaAsignada =
    bultosLocales.length > 0 &&
    bultosLocales.some(
      (b) => !obtenerPersonaEfectivaBulto({ personaEnvio: b.personaEnvio }, { personaEnvio })
    );

  const claveItem = (item: SeleccionBultoItem) => `${item.pedidoId}::${item.lineaId}`;

  const toggleExpandirBulto = (clave: string) => {
    setBultosExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(clave)) next.delete(clave);
      else next.add(clave);
      return next;
    });
  };

  const actualizarImporteBulto = (clave: string, valor: string) => {
    setBultosLocales((prev) =>
      prev.map((item) => {
        if (claveItem(item) !== clave) return item;
        if (valor.trim() === '') {
          const copia = { ...item };
          delete copia.importe;
          return copia;
        }
        const parsed = Number(valor);
        return {
          ...item,
          importe: Number.isNaN(parsed) || parsed < 0 ? 0 : redondearImporte(parsed),
        };
      })
    );
  };

  const actualizarPersonaBulto = (clave: string, valor: string) => {
    setBultosLocales((prev) =>
      prev.map((item) => {
        if (claveItem(item) !== clave) return item;
        return {
          ...item,
          personaEnvio: valor,
        };
      })
    );
  };

  const handleQuitarBulto = (item: SeleccionBultoItem) => {
    setBultosLocales((prev) =>
      prev.filter((b) => !(b.pedidoId === item.pedidoId && b.lineaId === item.lineaId))
    );
    setFilasTicket((prev) =>
      prev.filter((f) => f.key !== `bulto::${item.pedidoId}::${item.lineaId}`)
    );
    quitarDeSeleccionEnvio(item.pedidoId, item.lineaId);
  };

  const toggleImprimirTicket = (activo: boolean) => {
    setImprimirTicket(activo);
    if (activo) setTicketSeccionAbierta(true);
    else setUsarTotalTicketEnEnvio(false);
    try {
      localStorage.setItem(storageActivoKey, activo ? '1' : '0');
    } catch {
      // Ignorar
    }
  };

  const cambiarAnchoPapelTicket = (ancho: AnchoPapelTicket) => {
    setAnchoPapelTicket(ancho);
    try {
      localStorage.setItem(storagePapelKey, String(ancho));
    } catch {
      // Ignorar
    }
  };

  const actualizarFilaTicket = (
    key: string,
    patch: Partial<FilaTicketEditable>
  ) => {
    setFilasTicket((prev) => prev.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  };

  const agregarLineaManualTicket = () => {
    if (filasTicket.length >= MAX_LINEAS_TICKET) return;
    setFilasTicket((prev) => [
      ...prev,
      {
        key: `manual::${Date.now()}::${Math.random().toString(36).slice(2, 6)}`,
        manual: true,
        descripcion: '',
        unidades: '1',
        precio: '',
        descuento: '',
        tipoIgi: igiPorDefecto,
      },
    ]);
  };

  const quitarFilaTicket = (fila: FilaTicketEditable) => {
    setFilasTicket((prev) => prev.filter((f) => f.key !== fila.key));
    if (!fila.manual && fila.pedidoId) {
      setBultosOmitidosTicket((prev) => new Set(prev).add(fila.key));
    }
  };

  const restaurarBultosOmitidosTicket = () => {
    const existentes = new Set(filasTicket.map((f) => f.key));
    const recuperados: FilaTicketEditable[] = [];
    for (const item of bultosLocales) {
      const k = `bulto::${item.pedidoId}::${item.lineaId}`;
      if (!existentes.has(k) && filasTicket.length + recuperados.length < MAX_LINEAS_TICKET) {
        const ped = pedidosMap.get(item.pedidoId);
        const pos = ped ? obtenerPosicionBultoEnPedido(ped, item.lineaId, item.producto) : null;
        recuperados.push({
          key: k,
          manual: false,
          pedidoId: item.pedidoId,
          numeroBultoPedido: pos?.numero ?? item.numeroBultoPedido,
          totalBultosPedido: pos?.total ?? item.totalBultosPedido ?? ped?.lineas.length,
          descripcion: item.producto,
          unidades: String(item.cantidad),
          precio: tieneImportePropioBulto(item) ? String(item.importe) : '',
          descuento: '',
          tipoIgi: igiPorDefecto,
        });
      }
    }
    setFilasTicket((prev) => [...recuperados, ...prev].slice(0, MAX_LINEAS_TICKET));
    setBultosOmitidosTicket(new Set());
  };

  const validarTicketParaEnvio = (): boolean => {
    if (!imprimirTicket) return true;
    if (filasTicket.length === 0) {
      setTicketSeccionAbierta(true);
      setErrorModal(
        'Has activado imprimir ticket, pero no queda ninguna línea en el ticket. Añade una línea o desactiva el ticket.'
      );
      return false;
    }
    if (erroresFilasTicket.size > 0) {
      setTicketSeccionAbierta(true);
      setErrorModal(
        'Revisa las líneas del ticket: todos los artículos deben tener descripción, unidades > 0 y un precio unitario obligatorio (>= 0).'
      );
      return false;
    }
    return true;
  };

  const handleAbrirVistaPreviaProvisional = () => {
    if (!validarTicketParaEnvio()) return;
    setErrorModal('');
    const nombreUsuario = (userProfile?.nombre || userProfile?.usuario || 'Usuario')
      .trim()
      .slice(0, 120);
    setPreviewProvisional({
      numero: '(provisional)',
      esProvisional: true,
      fecha: new Date(),
      lineas: lineasTicketCalculadas,
      formaPago: formaPagoTicket,
      anchoPapel: anchoPapelTicket,
      preciosConIgi: preciosConIgiTicket,
      reglaRedondeo: calculoTicket.reglaRedondeo,
      baseTotalCent: calculoTicket.baseTotalCent,
      igiTotalCent: calculoTicket.igiTotalCent,
      totalAntesRedondeoCent: calculoTicket.totalAntesRedondeoCent,
      redondeoCent: calculoTicket.redondeoCent,
      totalCent: calculoTicket.totalCent,
      desgloseIgi: calculoTicket.desgloseIgi,
      atendidoPor: nombreUsuario,
      esCopia: false,
    });
  };

  const handleIntentarGenerar = (e: React.FormEvent) => {
    e.preventDefault();
    if (bultosLocales.length === 0) {
      setErrorModal('Debe haber al menos un bulto para generar el envío.');
      return;
    }
    if (bultosLocales.length > 100) {
      setErrorModal('Un envío admite un máximo de 100 bultos.');
      return;
    }
    if (!validarTicketParaEnvio()) return;

    if (!usarTotalTicketEnEnvio && !calcularDesdeBultos) {
      const impNum = importe.trim() === '' ? 0 : Number(importe);
      if (Number.isNaN(impNum) || impNum < 0) {
        setErrorModal('El importe debe ser un número mayor o igual que 0.');
        return;
      }
    }
    if (!fecha.trim()) {
      setErrorModal('Selecciona una fecha para el envío.');
      return;
    }
    setErrorModal('');
    setConfirmando(true);
  };

  const ejecutarCreacion = async () => {
    if (guardando || bultosLocales.length === 0) return;
    setGuardando(true);
    setErrorModal('');
    try {
      const usarTicket = imprimirTicket && lineasTicketCalculadas.length > 0;
      const sincronizarImporte = usarTicket && usarTotalTicketEnEnvio;
      const impNum = sincronizarImporte
        ? totalTicketEuros
        : calcularDesdeBultos
          ? sumaBultosCalculada
          : importe.trim() === ''
            ? 0
            : redondearImporte(Number(importe));
      await crearEnvioDesdeSeleccion({
        items: bultosLocales.map((b) => ({
          ...b,
          personaEnvio: b.personaEnvio?.trim() ? b.personaEnvio.trim().slice(0, 120) : undefined,
        })),
        referencia: referencia.trim(),
        personaEnvio: personaEnvio.trim(),
        importe: Math.max(0, impNum),
        calcularImporteDesdeBultos: sincronizarImporte ? false : calcularDesdeBultos,
        fecha: fecha.trim(),
        estado,
        ...(usarTicket
          ? {
              ticket: {
                lineas: lineasTicketCalculadas,
                formaPago: formaPagoTicket,
                anchoPapel: anchoPapelTicket,
                preciosConIgi: preciosConIgiTicket,
              },
            }
          : {}),
      });
      setConfirmando(false);
      setConfirmandoEntregaDirecta(false);
      onCerrar();
    } catch (err) {
      setConfirmando(false);
      setConfirmandoEntregaDirecta(false);
      setErrorModal(
        err instanceof Error && err.message ? err.message : 'No se pudo generar el envío.'
      );
    } finally {
      setGuardando(false);
    }
  };

  return (
    <>
      <div
        className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-modal-generar-envio"
      >
        <form
          onSubmit={handleIntentarGenerar}
          noValidate
          className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
        >
          {/* Cabecera */}
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400">
                <Truck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="titulo-modal-generar-envio"
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Generar envío
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {bultosLocales.length} {bultosLocales.length === 1 ? 'bulto' : 'bultos'}{' '}
                  seleccionados desde Listado de pedidos
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={guardando}
              onClick={onCerrar}
              aria-label="Cerrar modal de generar envío"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Cuerpo desplazable */}
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {/* 1. Bultos a crear */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  <Package className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>1. Bultos del envío ({bultosLocales.length})</span>
                </h3>
              </div>

              {bultosLocales.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
                  Has quitado todos los bultos. Añade productos desde el Listado de pedidos para
                  generar el envío.
                </div>
              ) : (
                <div className="space-y-3">
                  {gruposPorPedido.map((grupo) => (
                    <div
                      key={grupo.pedidoId}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-4 py-2 text-xs dark:border-slate-800 dark:bg-slate-800">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            Pedido #{grupo.pedidoId}
                          </span>
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            ({grupo.pedidoReferencia})
                          </span>
                        </div>
                        {grupo.faltantes.length > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>
                              {grupo.items.length} de {grupo.totalPedido} bultos (falta{' '}
                              {grupo.faltantes.length})
                            </span>
                          </span>
                        ) : (
                          <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Pedido completo ({grupo.totalPedido}/{grupo.totalPedido})
                          </span>
                        )}
                      </div>

                      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                        {grupo.items.map(({ item, idxGlobal, numPedido, totalPedido }) => {
                          const clave = claveItem(item);
                          const abiertoPersonalizar = bultosExpandidos.has(clave);
                          const importeEfectivo = importesEfectivosPorNumero.get(idxGlobal + 1) ?? 0;
                          const personaEfectiva = obtenerPersonaEfectivaBulto(
                            { personaEnvio: item.personaEnvio },
                            { personaEnvio }
                          );
                          const tienePersonalizado =
                            tieneImportePropioBulto(item) || Boolean(item.personaEnvio?.trim());

                          return (
                            <li key={clave} className="px-4 py-3 text-xs">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="inline-flex items-center rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white dark:bg-slate-700">
                                      Bulto {idxGlobal + 1}
                                    </span>
                                    <span className="inline-flex items-center rounded border border-red-200 bg-red-50 px-2 py-0.5 font-mono text-[11px] font-bold text-red-700 dark:border-red-800/80 dark:bg-red-950/60 dark:text-red-300">
                                      Bulto {numPedido} de {totalPedido}
                                    </span>
                                    {tienePersonalizado && (
                                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                                        Personalizado
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 truncate font-medium text-slate-800 dark:text-slate-200">
                                    {item.producto}
                                  </p>
                                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span>
                                      Persona:{' '}
                                      <strong className="text-slate-700 dark:text-slate-200">
                                        {personaEfectiva || '—'}
                                      </strong>
                                    </span>
                                    <span>
                                      Importe asignado:{' '}
                                      <strong className="font-mono text-slate-800 tabular-nums dark:text-slate-100">
                                        {formatearImporteEUR(importeEfectivo)}
                                      </strong>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => toggleExpandirBulto(clave)}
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
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-3">
                                  <span className="rounded-md bg-white px-2.5 py-1 font-mono font-bold text-slate-700 tabular-nums shadow-2xs dark:bg-slate-900 dark:text-slate-200">
                                    {item.cantidad} ud{item.cantidad === 1 ? '' : 's'}.
                                  </span>
                                  <button
                                    type="button"
                                    disabled={guardando}
                                    onClick={() => handleQuitarBulto(item)}
                                    title="Quitar bulto de este envío"
                                    aria-label={`Quitar bulto ${idxGlobal + 1}: ${item.producto}`}
                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>

                              {abiertoPersonalizar && (
                                <div className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-900">
                                  <div>
                                    <label
                                      htmlFor={`bulto-imp-${idxGlobal}`}
                                      className="block text-[11px] font-bold text-red-700 dark:text-red-400"
                                    >
                                      Importe propio (€)
                                    </label>
                                    <input
                                      id={`bulto-imp-${idxGlobal}`}
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      value={tieneImportePropioBulto(item) ? item.importe : ''}
                                      onChange={(e) => actualizarImporteBulto(clave, e.target.value)}
                                      placeholder="Heredar del envío"
                                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900 tabular-nums placeholder:font-normal placeholder:text-slate-400 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                    />
                                  </div>
                                  <div>
                                    <label
                                      htmlFor={`bulto-per-${idxGlobal}`}
                                      className="block text-[11px] font-bold text-red-700 dark:text-red-400"
                                    >
                                      Persona propia
                                    </label>
                                    <input
                                      id={`bulto-per-${idxGlobal}`}
                                      type="text"
                                      maxLength={120}
                                      value={item.personaEnvio || ''}
                                      onChange={(e) => actualizarPersonaBulto(clave, e.target.value)}
                                      placeholder={
                                        personaEnvio.trim()
                                          ? `Hereda: ${personaEnvio.trim()}`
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
                    </div>
                  ))}

                  {resumenIncompletosModal.length > 0 && (
                    <div
                      role="status"
                      className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle
                          className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                          aria-hidden="true"
                        />
                        <div className="space-y-1">
                          <p className="font-bold">Aviso: pedidos incompletos en este envío</p>
                          <ul className="space-y-1">
                            {resumenIncompletosModal.map((inc) => (
                              <li key={inc.pedidoId}>
                                <span className="font-semibold">
                                  Pedido #{inc.pedidoId} incompleto:
                                </span>{' '}
                                {inc.faltantes
                                  .map(
                                    (f) => `falta Bulto ${f.numero} de ${f.total} (${f.producto})`
                                  )
                                  .join(' · ')}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 2. Campos del envío (mismo estilo rojo y negrita de Identificación y logística) */}
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  2. Datos del envío
                </h3>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    disabled={imprimirTicket && usarTotalTicketEnEnvio}
                    checked={!(imprimirTicket && usarTotalTicketEnEnvio) && calcularDesdeBultos}
                    onChange={(e) => setCalcularDesdeBultos(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500 disabled:opacity-50"
                  />
                  <span>Calcular como suma de bultos</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="envio-referencia"
                    className="block text-xs font-bold text-red-700 dark:text-red-400"
                  >
                    Referencia del envío
                  </label>
                  <input
                    id="envio-referencia"
                    type="text"
                    maxLength={32}
                    value={referencia}
                    onChange={(e) =>
                      setReferencia(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
                    }
                    placeholder={`Auto: ${refPreviewAuto}`}
                    className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 font-mono text-sm font-bold tracking-wider text-red-700 uppercase placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-red-500 focus:outline-none dark:border-red-800/80 dark:bg-slate-800 dark:text-red-400 dark:placeholder:text-slate-500"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Máx. 32 caracteres. Si se deja vacío se usará{' '}
                    <span className="font-mono font-semibold">{refPreviewAuto}</span>.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="envio-persona"
                    className="block text-xs font-bold text-red-700 dark:text-red-400"
                  >
                    Persona de envío
                  </label>
                  <input
                    id="envio-persona"
                    type="text"
                    maxLength={120}
                    value={personaEnvio}
                    onChange={(e) => setPersonaEnvio(e.target.value)}
                    placeholder="Nombre quien lleva el paquete a Nacex (ej. Ana)..."
                    className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-bold text-red-700 placeholder:font-normal placeholder:text-slate-400 focus:border-red-500 focus:outline-none dark:border-red-800/80 dark:bg-slate-800 dark:text-red-400 dark:placeholder:text-slate-500"
                  />
                </div>
              </div>

              {sinPersonaAsignada && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <span>Sin Persona de envío, nadie podrá confirmar la entrega a Nacex.</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="envio-importe"
                    className="block text-xs font-bold text-red-700 dark:text-red-400"
                  >
                    Importe (€)
                  </label>
                  <input
                    id="envio-importe"
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={calcularDesdeBultos || (imprimirTicket && usarTotalTicketEnEnvio)}
                    value={
                      imprimirTicket && usarTotalTicketEnEnvio
                        ? totalTicketEuros.toFixed(2)
                        : calcularDesdeBultos
                          ? sumaBultosCalculada.toFixed(2)
                          : importe
                    }
                    onChange={(e) => setImporte(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 font-mono text-sm font-bold text-red-700 tabular-nums placeholder:font-normal placeholder:text-slate-400 focus:border-red-500 focus:outline-none disabled:bg-slate-100 disabled:opacity-80 dark:border-red-800/80 dark:bg-slate-800 dark:text-red-400 dark:placeholder:text-slate-500 dark:disabled:bg-slate-800/60"
                  />
                  {imprimirTicket && usarTotalTicketEnEnvio ? (
                    <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      Sincronizado con el total del ticket.
                    </p>
                  ) : (
                    calcularDesdeBultos && (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Suma automática de los bultos.
                      </p>
                    )
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="envio-fecha"
                      className="block text-xs font-bold text-red-700 dark:text-red-400"
                    >
                      Fecha
                    </label>
                    <button
                      type="button"
                      onClick={() => setFecha(obtenerFechaLocalHoy())}
                      className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Hoy
                    </button>
                  </div>
                  <input
                    id="envio-fecha"
                    type="date"
                    value={fecha}
                    onChange={(e) => setFecha(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-bold text-red-700 focus:border-red-500 focus:outline-none dark:border-red-800/80 dark:bg-slate-800 dark:text-red-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="envio-estado"
                    className="block text-xs font-bold text-red-700 dark:text-red-400"
                  >
                    Estado del envío
                  </label>
                  <select
                    id="envio-estado"
                    value={estado}
                    onChange={(e) => setEstado(e.target.value as EstadoEnvio)}
                    className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-bold text-red-700 focus:border-red-500 focus:outline-none dark:border-red-800/80 dark:bg-slate-800 dark:text-red-400"
                  >
                    {ESTADOS_ENVIO.map((est) => (
                      <option key={est} value={est}>
                        {est}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Al generarse como Enviado, aparecerá de inmediato en el Panel Nacex.
                  </p>
                </div>
              </div>
            </section>

            {/* 3. Ticket de envío (opcional) */}
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-3 dark:bg-slate-800/60">
                <button
                  type="button"
                  onClick={() => setTicketSeccionAbierta((v) => !v)}
                  aria-expanded={ticketSeccionAbierta}
                  className="flex items-center gap-2 text-left text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-slate-200"
                >
                  {ticketSeccionAbierta ? (
                    <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  )}
                  <Receipt className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>3. Ticket de envío (opcional)</span>
                </button>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={imprimirTicket}
                    onChange={(e) => toggleImprimirTicket(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                  />
                  <span>Imprimir ticket de los artículos del envío</span>
                </label>
              </div>

              {ticketSeccionAbierta && (
                <div className="space-y-4 border-t border-slate-200 p-4 dark:border-slate-800">
                  {!imprimirTicket ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Activa la casilla &quot;Imprimir ticket de los artículos del envío&quot; para
                      editar los precios unitarios, el IGI y generar el ticket térmico al crear el
                      envío.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            htmlFor="ticket-precios-con-igi"
                            className="text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            Los precios son:
                          </label>
                          <select
                            id="ticket-precios-con-igi"
                            value={preciosConIgiTicket ? 'con' : 'sin'}
                            onChange={(e) => setPreciosConIgiTicket(e.target.value === 'con')}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          >
                            <option value="sin">Sin IGI (por defecto)</option>
                            <option value="con">Con IGI incluido</option>
                          </select>
                        </div>
                        <div className="flex items-center gap-2">
                          {bultosOmitidosTicket.size > 0 && (
                            <button
                              type="button"
                              onClick={restaurarBultosOmitidosTicket}
                              className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                            >
                              Restaurar bultos omitidos
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={filasTicket.length >= MAX_LINEAS_TICKET}
                            onClick={agregarLineaManualTicket}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Añadir línea manual</span>
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {filasTicket.map((fila, idx) => {
                          const lineaCalc = lineasTicketCalculadas[idx];
                          const errFila = erroresFilasTicket.get(fila.key);
                          return (
                            <div
                              key={fila.key}
                              className={`rounded-lg border p-3 text-xs ${
                                errFila
                                  ? 'border-red-300 bg-red-50/40 dark:border-red-900 dark:bg-red-950/20'
                                  : 'border-slate-200 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-800/40'
                              }`}
                            >
                              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {fila.manual ? (
                                    <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                                      Línea manual
                                    </span>
                                  ) : (
                                    <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                                      Ped. #{fila.pedidoId}
                                      {fila.numeroBultoPedido && fila.totalBultosPedido
                                        ? ` · Bulto ${fila.numeroBultoPedido}/${fila.totalBultosPedido}`
                                        : ''}
                                    </span>
                                  )}
                                  {errFila && (
                                    <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                                      {errFila}
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => quitarFilaTicket(fila)}
                                  title="Quitar fila solo del ticket (no quita el bulto del envío)"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Quitar del ticket</span>
                                </button>
                              </div>

                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                <div className="sm:col-span-5">
                                  <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                    Descripción
                                  </label>
                                  <input
                                    type="text"
                                    maxLength={200}
                                    value={fila.descripcion}
                                    onChange={(e) =>
                                      actualizarFilaTicket(fila.key, {
                                        descripcion: e.target.value,
                                      })
                                    }
                                    placeholder={
                                      fila.manual
                                        ? 'Ej. Gastos de envío...'
                                        : 'Descripción para el ticket'
                                    }
                                    className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                  />
                                </div>

                                <div className="grid grid-cols-4 gap-2 sm:col-span-7 sm:grid-cols-7">
                                  <div className="sm:col-span-1">
                                    <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                      Ud.
                                    </label>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0.01"
                                      value={fila.unidades}
                                      onChange={(e) =>
                                        actualizarFilaTicket(fila.key, {
                                          unidades: e.target.value,
                                        })
                                      }
                                      className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                    />
                                  </div>

                                  <div className="sm:col-span-2">
                                    <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                      Precio (€) *
                                    </label>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      value={fila.precio}
                                      onChange={(e) =>
                                        actualizarFilaTicket(fila.key, {
                                          precio: e.target.value,
                                        })
                                      }
                                      placeholder="0.00"
                                      className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                    />
                                  </div>

                                  <div className="sm:col-span-1">
                                    <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                      %D
                                    </label>
                                    <input
                                      type="number"
                                      step="0.1"
                                      min="0"
                                      max="100"
                                      value={fila.descuento}
                                      onChange={(e) =>
                                        actualizarFilaTicket(fila.key, {
                                          descuento: e.target.value,
                                        })
                                      }
                                      placeholder="0"
                                      className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                    />
                                  </div>

                                  <div className="sm:col-span-2">
                                    <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                      IGI
                                    </label>
                                    <select
                                      value={fila.tipoIgi}
                                      onChange={(e) =>
                                        actualizarFilaTicket(fila.key, {
                                          tipoIgi: Number(e.target.value),
                                        })
                                      }
                                      className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                    >
                                      {configTicket.tiposIgi.map((t) => (
                                        <option key={t} value={t}>
                                          {String(t).replace('.', ',')} %
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  <div className="col-span-4 flex items-end justify-between sm:col-span-1 sm:flex-col sm:items-end">
                                    <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                      Importe
                                    </span>
                                    <span className="py-1.5 font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                                      {formatearImporteTicket(lineaCalc?.importeCent || 0)} €
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                            Forma de pago
                          </label>
                          <select
                            value={formaPagoTicket}
                            onChange={(e) => setFormaPagoTicket(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          >
                            {FORMAS_PAGO_TICKET.map((fp) => (
                              <option key={fp.valor} value={fp.valor}>
                                {fp.etiqueta}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                            Ancho del papel
                          </label>
                          <select
                            value={anchoPapelTicket}
                            onChange={(e) =>
                              cambiarAnchoPapelTicket(Number(e.target.value) === 58 ? 58 : 80)
                            }
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          >
                            <option value={80}>80 mm (térmico estándar)</option>
                            <option value={58}>58 mm (térmico estrecho)</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-[200px] flex-1 space-y-1 text-xs">
                            <div className="flex justify-between gap-4 text-slate-600 dark:text-slate-300">
                              <span>Base imponible</span>
                              <span className="font-mono tabular-nums">
                                {formatearImporteTicket(calculoTicket.baseTotalCent)} €
                              </span>
                            </div>
                            {calculoTicket.desgloseIgi
                              .filter((g) => g.baseCent > 0)
                              .map((g) => (
                                <div
                                  key={g.tipoIgi}
                                  className="flex justify-between gap-4 text-slate-600 dark:text-slate-300"
                                >
                                  <span>IGI {formatearPorcentajeIgiTicket(g.tipoIgi)} %</span>
                                  <span className="font-mono tabular-nums">
                                    {formatearImporteTicket(g.cuotaCent)} €
                                  </span>
                                </div>
                              ))}
                            {calculoTicket.redondeoCent !== 0 && (
                              <div className="flex justify-between gap-4 text-slate-600 dark:text-slate-300">
                                <span>Redondeo</span>
                                <span className="font-mono tabular-nums">
                                  {formatearRedondeoTicket(calculoTicket.redondeoCent)} €
                                </span>
                              </div>
                            )}
                            <div className="flex justify-between gap-4 border-t border-slate-200 pt-1 text-sm font-bold text-slate-900 dark:border-slate-700 dark:text-slate-100">
                              <span>TOTAL</span>
                              <span className="font-mono tabular-nums">
                                {formatearImporteTicket(calculoTicket.totalCent)} €
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={handleAbrirVistaPreviaProvisional}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Vista previa</span>
                          </button>
                        </div>

                        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={usarTotalTicketEnEnvio}
                            onChange={(e) => setUsarTotalTicketEnEnvio(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                          />
                          <span>Usar el total del ticket como Importe (€) del envío</span>
                        </label>

                        {usarTotalTicketEnEnvio && (
                          <p className="flex items-start gap-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              Al generar el envío, se sobrescribirá el campo &quot;Importe (€)&quot;
                              del envío con {formatearImporteTicket(calculoTicket.totalCent)} € y se
                              recalculará en los pedidos incluidos.
                            </span>
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </section>

            {errorModal && (
              <div ref={errorAlertRef} className="space-y-3">
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
                    aria-hidden="true"
                  />
                  <span className="whitespace-pre-line font-mono text-[11px] leading-relaxed">
                    {errorModal}
                  </span>
                </div>

                {userProfile?.rol === 'admin' &&
                  (errorModal.includes('permission') ||
                    errorModal.includes('Firestore rechazó')) && (
                    <PanelDiagnosticoPermisos
                      userProfile={userProfile}
                      compacto
                      titulo="Diagnóstico de permisos (solo admin)"
                    />
                  )}
              </div>
            )}
          </div>

          {/* Pie de botones */}
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/80">
            <button
              type="button"
              disabled={guardando}
              onClick={onCerrar}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando || bultosLocales.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {guardando ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Generando...</span>
                </>
              ) : (
                <>
                  <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Generar envío</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      <ModalConfirmacion
        abierto={confirmando}
        titulo="Confirmar creación del envío"
        contenidoAntes={
          resumenIncompletosModal.length > 0 ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              <p className="font-bold">
                Atención: este envío incluye pedidos incompletos:
              </p>
              <ul className="mt-1.5 space-y-1">
                {resumenIncompletosModal.map((inc) => (
                  <li key={inc.pedidoId}>
                    <strong>Pedido #{inc.pedidoId}</strong> ({inc.seleccionados} de{' '}
                    {inc.totalPedido} bultos): falta{' '}
                    {inc.faltantes
                      .map((f) => `Bulto ${f.numero} de ${f.total} (${f.producto})`)
                      .join(', ')}
                  </li>
                ))}
              </ul>
            </div>
          ) : undefined
        }
        mensaje={`¿Crear el envío ${referenciaFinalMostrar} con ${bultosLocales.length} ${
          bultosLocales.length === 1 ? 'bulto' : 'bultos'
        } en estado ${estado}?`}
        textoCancelar="Cancelar"
        textoConfirmar={
          estado === 'Entregado'
            ? 'Continuar'
            : guardando
              ? 'Generando...'
              : 'Generar envío'
        }
        variante={resumenIncompletosModal.length > 0 ? 'aviso' : 'exito'}
        onConfirmar={() => {
          if (estado === 'Entregado') {
            setConfirmando(false);
            setConfirmandoEntregaDirecta(true);
          } else {
            void ejecutarCreacion();
          }
        }}
        onCancelar={() => {
          if (!guardando) setConfirmando(false);
        }}
      />

      <ModalConfirmacion
        abierto={confirmandoEntregaDirecta}
        titulo="Confirmación adicional: generar como Entregado"
        contenidoAntes={
          <div className="space-y-2">
            <div className="rounded-lg border border-orange-300 bg-orange-50 p-3 text-xs text-orange-950 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-200">
              <p className="font-bold">
                Este envío se creará directamente en estado Entregado.
              </p>
              <p className="mt-1">
                Se marcarán como entregados todos los productos incluidos y se actualizará
                automáticamente el estado de los pedidos correspondientes.
              </p>
            </div>
            {resumenIncompletosModal.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                <p className="font-bold">
                  Además, contiene pedidos incompletos que quedarán marcados como entrega parcial:
                </p>
                <ul className="mt-1 space-y-1">
                  {resumenIncompletosModal.map((inc) => (
                    <li key={inc.pedidoId}>
                      <strong>Pedido #{inc.pedidoId}</strong> ({inc.seleccionados} de{' '}
                      {inc.totalPedido} bultos)
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        }
        mensaje={`¿Confirmas definitivamente crear el envío ${referenciaFinalMostrar} ya marcado como Entregado?`}
        textoCancelar="Volver"
        textoConfirmar={guardando ? 'Generando...' : 'Confirmar entrega directa'}
        variante="naranja"
        onConfirmar={() => void ejecutarCreacion()}
        onCancelar={() => {
          if (!guardando) setConfirmandoEntregaDirecta(false);
        }}
      />

      <ModalTicketEnvio
        abierto={previewProvisional !== null}
        datos={previewProvisional}
        configTicket={configTicket}
        onCerrar={() => setPreviewProvisional(null)}
      />
    </>
  );
};
