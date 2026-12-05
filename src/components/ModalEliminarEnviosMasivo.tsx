import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  ProgresoEliminacionEnvios,
  ResultadoEliminacionMasivaEnvios,
  calcularResumenEliminacionEnvios,
} from '../services/eliminarEnvios';
import {
  ESTADOS_ENVIO,
  EntregaNacex,
  Envio,
  Pedido,
  TicketEnvio,
} from '../types/pedido';

interface ModalEliminarEnviosMasivoProps {
  abierto: boolean;
  enviosSeleccionados: Envio[];
  todosEnvios: Envio[];
  pedidos: Pedido[];
  ticketsPorEnvioId: Map<number, TicketEnvio>;
  entregasNacex: EntregaNacex[];
  onEjecutarEliminacion: (params: {
    enviosSeleccionados: Envio[];
    incluirEntregados: boolean;
    descargarCopia: boolean;
    onProgreso?: (progreso: ProgresoEliminacionEnvios) => void;
    debeDetener?: () => boolean;
  }) => Promise<ResultadoEliminacionMasivaEnvios>;
  onFinalizarResultado: (envioIdsEliminados: number[]) => void;
  onCerrar: () => void;
}

type FaseModalEliminacion = 'confirmar' | 'progreso' | 'resultado';

export const ModalEliminarEnviosMasivo: React.FC<ModalEliminarEnviosMasivoProps> = ({
  abierto,
  enviosSeleccionados,
  todosEnvios,
  pedidos,
  ticketsPorEnvioId,
  entregasNacex,
  onEjecutarEliminacion,
  onFinalizarResultado,
  onCerrar,
}) => {
  const [fase, setFase] = useState<FaseModalEliminacion>('confirmar');
  const [incluirEntregados, setIncluirEntregados] = useState(false);
  const [descargarCopia, setDescargarCopia] = useState(true);
  const [textoConfirmacion, setTextoConfirmacion] = useState('');
  const [errorPrevio, setErrorPrevio] = useState('');
  const [progreso, setProgreso] = useState<ProgresoEliminacionEnvios>({
    eliminados: 0,
    totalAEliminar: 0,
    loteActual: 0,
    totalLotes: 0,
    deteniendo: false,
  });
  const [resultado, setResultado] = useState<ResultadoEliminacionMasivaEnvios | null>(null);
  const [detenerSolicitado, setDetenerSolicitado] = useState(false);
  const detenerRef = useRef(false);

  // Reiniciar estado cuando se abre el modal
  useEffect(() => {
    if (!abierto) return;
    setFase('confirmar');
    setIncluirEntregados(false);
    setDescargarCopia(true);
    setTextoConfirmacion('');
    setErrorPrevio('');
    setResultado(null);
    setDetenerSolicitado(false);
    detenerRef.current = false;
  }, [abierto]);

  const pedidosMap = useMemo(
    () => new Map(pedidos.map((p) => [p.id, p])),
    [pedidos]
  );

  const resumen = useMemo(
    () =>
      calcularResumenEliminacionEnvios({
        enviosSeleccionados,
        pedidosMap,
        ticketsPorEnvioId,
        entregasNacex,
        incluirEntregados,
      }),
    [enviosSeleccionados, pedidosMap, ticketsPorEnvioId, entregasNacex, incluirEntregados]
  );

  if (!abierto) return null;

  const confirmacionValida = textoConfirmacion.trim() === 'ELIMINAR';
  const puedeEjecutar = confirmacionValida && resumen.enviosAEliminar.length > 0;

  const iniciarProceso = async (opts: {
    objetivos: Envio[];
    incluirEntregadosRun: boolean;
    descargarCopiaRun: boolean;
  }) => {
    setErrorPrevio('');
    detenerRef.current = false;
    setDetenerSolicitado(false);
    setProgreso({
      eliminados: 0,
      totalAEliminar: opts.incluirEntregadosRun
        ? opts.objetivos.length
        : opts.objetivos.filter((e) => e.estado !== 'Entregado').length,
      loteActual: 1,
      totalLotes: Math.max(1, Math.ceil(opts.objetivos.length / 100)),
      deteniendo: false,
    });
    setFase('progreso');

    try {
      const res = await onEjecutarEliminacion({
        enviosSeleccionados: opts.objetivos,
        incluirEntregados: opts.incluirEntregadosRun,
        descargarCopia: opts.descargarCopiaRun,
        onProgreso: (prog) => setProgreso(prog),
        debeDetener: () => detenerRef.current,
      });
      setResultado(res);
      setFase('resultado');
      if (res.envioIdsEliminados.length > 0) {
        onFinalizarResultado(res.envioIdsEliminados);
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo completar la operación. No se ha eliminado ningún envío.';
      setErrorPrevio(msg);
      setFase('confirmar');
    }
  };

  const handleConfirmar = () => {
    if (!puedeEjecutar) return;
    void iniciarProceso({
      objetivos: enviosSeleccionados,
      incluirEntregadosRun: incluirEntregados,
      descargarCopiaRun: descargarCopia,
    });
  };

  const handleReintentarFallidos = () => {
    if (!resultado || resultado.fallidos.length === 0) return;
    const idsFallidos = new Set(resultado.fallidos.map((f) => f.envioId));
    const objetivos = todosEnvios.filter((e) => idsFallidos.has(e.id));
    if (objetivos.length === 0) {
      onCerrar();
      return;
    }
    void iniciarProceso({
      objetivos,
      incluirEntregadosRun: true,
      descargarCopiaRun: false,
    });
  };

  const handleDetener = () => {
    detenerRef.current = true;
    setDetenerSolicitado(true);
    setProgreso((prev) => ({ ...prev, deteniendo: true }));
  };

  const porcentajeProgreso =
    progreso.totalAEliminar > 0
      ? Math.min(100, Math.round((progreso.eliminados / progreso.totalAEliminar) * 100))
      : 0;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-modal-eliminar-envios"
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* ============================================================ */}
        {/* FASE 1: CONFIRMACIÓN                                         */}
        {/* ============================================================ */}
        {fase === 'confirmar' && (
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
                  <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="titulo-modal-eliminar-envios"
                    className="text-base font-bold text-slate-900 dark:text-slate-100"
                  >
                    Eliminar envíos seleccionados
                  </h2>
                  <p className="text-xs font-medium text-red-600 dark:text-red-400">
                    Esta acción no se puede deshacer.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCerrar}
                aria-label="Cerrar ventana"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Resumen calculado antes de borrar */}
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-700">
                <span className="text-xs font-semibold tracking-wide text-slate-600 uppercase dark:text-slate-300">
                  Resumen de la eliminación
                </span>
                <span className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {resumen.enviosAEliminar.length} de {resumen.totalSeleccionados} envíos a eliminar
                </span>
              </div>

              {/* Desglose por estado */}
              <div className="mt-3 grid grid-cols-5 gap-2">
                {ESTADOS_ENVIO.map((estado) => {
                  const totalSelEstado = resumen.desgloseSeleccionados[estado] || 0;
                  const aEliminarEstado = resumen.desgloseAEliminar[estado] || 0;
                  const omitidoEstado = estado === 'Entregado' && !incluirEntregados && totalSelEstado > 0;
                  return (
                    <div
                      key={estado}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-center dark:border-slate-700 dark:bg-slate-900"
                    >
                      <p className="truncate text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        {estado}
                      </p>
                      <p
                        className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                          omitidoEstado
                            ? 'text-slate-400 line-through dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {omitidoEstado ? totalSelEstado : aEliminarEstado}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Impacto en bultos, pedidos, tickets y entregasNacex */}
              <dl className="mt-3.5 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                    Bultos liberados
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {resumen.bultosLiberados}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pedidos afectados
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {resumen.pedidosAfectados}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tickets a borrar
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {resumen.ticketsAEliminar}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                    Comprob. Nacex conservados
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                    {resumen.comprobantesNacexConservados}
                  </dd>
                </div>
              </dl>

              {resumen.ticketsAEliminar > 0 && (
                <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                  La numeración correlativa de tickets no retrocederá al eliminar estos envíos.
                </p>
              )}
            </div>

            {/* Opciones: Entregados y copia Excel */}
            <div className="mt-4 space-y-3">
              {resumen.cantidadEntregadosSeleccionados > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800/30">
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={incluirEntregados}
                      onChange={(e) => setIncluirEntregados(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    />
                    <span>
                      Incluir también los {resumen.cantidadEntregadosSeleccionados} envíos en estado
                      Entregado
                    </span>
                  </label>

                  {incluirEntregados && (
                    <div
                      role="alert"
                      className="mt-2.5 flex items-start gap-2 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2.5 text-xs font-medium text-orange-900 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-200"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600 dark:text-orange-400" aria-hidden="true" />
                      <span>
                        Los pedidos entregados por esos envíos volverán a estado Enviado y se
                        perderá la entrega registrada en el envío.
                      </span>
                    </div>
                  )}
                </div>
              )}

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800/30 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={descargarCopia}
                  onChange={(e) => setDescargarCopia(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span className="flex items-center gap-1.5">
                  <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Descargar una copia de seguridad (Excel) antes de eliminar</span>
                </span>
              </label>
            </div>

            {resumen.enviosAEliminar.length === 0 && (
              <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200">
                Todos los envíos seleccionados están en estado <strong>Entregado</strong> y no se ha
                marcado la casilla para incluirlos.
              </div>
            )}

            {errorPrevio && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorPrevio}</span>
              </div>
            )}

            {/* Campo de confirmación ELIMINAR */}
            <div className="mt-4">
              <label
                htmlFor="input-confirmar-eliminar-envios"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Escribe <span className="font-mono font-bold text-red-600 dark:text-red-400">ELIMINAR</span> para confirmar
              </label>
              <input
                id="input-confirmar-eliminar-envios"
                type="text"
                autoComplete="off"
                value={textoConfirmacion}
                onChange={(e) => setTextoConfirmacion(e.target.value)}
                placeholder="ELIMINAR"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold tracking-wider text-slate-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onCerrar}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!puedeEjecutar}
                onClick={handleConfirmar}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Eliminar definitivamente</span>
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* FASE 2: PROGRESO POR LOTES                                   */}
        {/* ============================================================ */}
        {fase === 'progreso' && (
          <div className="py-2">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="titulo-modal-eliminar-envios"
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Eliminando envíos...
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Procesando lotes atómicos de forma secuencial para mantener la coherencia.
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-2">
              <div className="flex items-center justify-between text-sm font-semibold text-slate-800 dark:text-slate-200">
                <span className="font-mono tabular-nums">
                  Eliminados {progreso.eliminados} de {progreso.totalAEliminar}
                </span>
                <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  Lote {progreso.loteActual} de {Math.max(1, progreso.totalLotes)} (
                  {porcentajeProgreso}%)
                </span>
              </div>

              <div className="h-3 w-full overflow-hidden rounded-md bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full bg-red-600 transition-all duration-200"
                  style={{ width: `${porcentajeProgreso}%` }}
                />
              </div>

              {detenerSolicitado && (
                <p className="pt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                  Deteniendo tras finalizar el lote actual... Los lotes ya confirmados se conservan
                  íntegros.
                </p>
              )}
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                disabled={detenerSolicitado}
                onClick={handleDetener}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{detenerSolicitado ? 'Deteniendo...' : 'Detener'}</span>
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* FASE 3: RESULTADO FINAL Y REINTENTO                          */}
        {/* ============================================================ */}
        {fase === 'resultado' && resultado && (
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                    resultado.fallidos.length > 0 || resultado.detenido
                      ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400'
                      : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400'
                  }`}
                >
                  {resultado.fallidos.length > 0 || resultado.detenido ? (
                    <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <h2
                    id="titulo-modal-eliminar-envios"
                    className="text-base font-bold text-slate-900 dark:text-slate-100"
                  >
                    Resultado de la eliminación
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {resultado.detenido
                      ? 'Proceso detenido entre lotes por el usuario.'
                      : resultado.fallidos.length > 0
                        ? 'La operación finalizó con incidencias en algunos envíos.'
                        : 'Eliminación completada correctamente.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCerrar}
                aria-label="Cerrar resultado"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <dt className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                  Eliminados
                </dt>
                <dd className="mt-0.5 font-mono text-xl font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                  {resultado.eliminados}
                </dd>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/50">
                <dt className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Omitidos
                </dt>
                <dd className="mt-0.5 font-mono text-xl font-bold text-slate-800 tabular-nums dark:text-slate-200">
                  {resultado.omitidos}
                </dd>
              </div>
              <div
                className={`rounded-lg border px-3 py-2.5 ${
                  resultado.fallidos.length > 0
                    ? 'border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40'
                    : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50'
                }`}
              >
                <dt
                  className={`text-[11px] font-medium ${
                    resultado.fallidos.length > 0
                      ? 'text-red-700 dark:text-red-300'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Fallidos
                </dt>
                <dd
                  className={`mt-0.5 font-mono text-xl font-bold tabular-nums ${
                    resultado.fallidos.length > 0
                      ? 'text-red-700 dark:text-red-300'
                      : 'text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {resultado.fallidos.length}
                </dd>
              </div>
            </dl>

            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Copia Excel:{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {resultado.copiaDescargada ? 'Descargada' : 'No solicitada'}
                </strong>
              </span>
              {resultado.registrosAuditoriaCreados > 0 && (
                <span>· Auditoría registrada en Historial de eliminaciones</span>
              )}
            </div>

            {resultado.fallidos.length > 0 && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50/70 p-3 dark:border-red-900/70 dark:bg-red-950/30">
                <p className="text-xs font-bold text-red-800 dark:text-red-300">
                  Envíos con error ({resultado.fallidos.length})
                </p>
                <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto text-xs text-red-900 dark:text-red-200">
                  {resultado.fallidos.map((f) => (
                    <li
                      key={f.envioId}
                      className="rounded-md border border-red-200/80 bg-white px-2.5 py-1.5 dark:border-red-900/60 dark:bg-slate-900"
                    >
                      <span className="font-mono font-bold">
                        #{f.envioId} ({f.referencia})
                      </span>
                      : {f.motivo}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
              {resultado.fallidos.length > 0 && (
                <button
                  type="button"
                  onClick={handleReintentarFallidos}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-100 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-200 dark:hover:bg-orange-900/60"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reintentar los fallidos</span>
                </button>
              )}
              <button
                type="button"
                onClick={onCerrar}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
