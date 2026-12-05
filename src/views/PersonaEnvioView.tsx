import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Loader2,
  Package,
  RefreshCw,
  UserCheck,
  X,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { obtenerFechaLocalHoy, usePedidos } from '../context/PedidosContext';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { confirmarEntregaNacexDoc } from '../services/entregas';
import { normalizarNombrePersona, personasCoinciden } from '../services/sincronizacion';
import { EntregaNacex } from '../types/pedido';
import { formatearFechaHoraHistorial } from '../utils/fechas';

function extraerMillisTimestamp(valor: unknown): number {
  if (!valor) return 0;
  if (typeof valor === 'number') return valor;
  if (valor instanceof Date) return valor.getTime();
  if (typeof valor === 'string') {
    const t = Date.parse(valor);
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof valor === 'object') {
    const obj = valor as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      return obj.toMillis();
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

function esFechaLocalHoyMs(ms: number, hoyStr: string): boolean {
  if (!ms) return false;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return false;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}` === hoyStr;
}

export const PersonaEnvioView: React.FC = () => {
  const { userProfile } = useAuth();
  const {
    vista,
    entregasNacex: entregasContexto,
    cargandoEntregasNacex: cargandoContexto,
    agregarToast,
  } = usePedidos();

  const esRolPersona = userProfile?.rol === 'persona_envio';
  const esAdmin = userProfile?.rol === 'admin';
  const esOperador = userProfile?.rol === 'operador';
  const puedeConfirmarEntrega = esRolPersona || esAdmin;
  const viendoEntregados = vista === 'persona_entregados';

  const [entregasPersonaDirecto, setEntregasPersonaDirecto] = useState<EntregaNacex[]>([]);
  const [cargandoDirecto, setCargandoDirecto] = useState<boolean>(esRolPersona);
  const [errorListener, setErrorListener] = useState<string>('');
  const [filtroPersonaAdmin, setFiltroPersonaAdmin] = useState<string>('Todas');

  const [confirmacionItem, setConfirmacionItem] = useState<EntregaNacex | null>(null);
  const [guardandoEntrega, setGuardandoEntrega] = useState(false);

  // Suscripción aislada en tiempo real SOLO a entregasNacex para el rol persona_envio
  useEffect(() => {
    if (!esRolPersona || !userProfile) {
      setEntregasPersonaDirecto([]);
      setCargandoDirecto(false);
      return;
    }

    const personaClave =
      (typeof userProfile.personaClave === 'string' && userProfile.personaClave.trim()) ||
      normalizarNombrePersona(userProfile.personaEnvio);

    if (!personaClave) {
      setEntregasPersonaDirecto([]);
      setCargandoDirecto(false);
      setErrorListener(
        'Tu cuenta aún no tiene un nombre de "Persona de envío" configurado. Contacta con un administrador.'
      );
      return;
    }

    setCargandoDirecto(true);
    setErrorListener('');

    const estadoObjetivo = viendoEntregados ? 'Entregado' : 'Pendiente';
    const q = query(
      collection(db, 'entregasNacex'),
      where('personaClave', '==', personaClave),
      where('estado', '==', estadoObjetivo)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({
          ...(d.data() as EntregaNacex),
          id: d.id,
        }));
        setEntregasPersonaDirecto(docs);
        setCargandoDirecto(false);
        setErrorListener('');
      },
      (err) => {
        setCargandoDirecto(false);
        try {
          handleFirestoreError(err, OperationType.LIST, 'entregasNacex');
        } catch {
          // Mostrar aviso legible en interfaz móvil sin romper pantalla
        }
        setErrorListener(
          'No se pudieron cargar tus pedidos pendientes. Comprueba tu conexión o tus permisos.'
        );
      }
    );

    return () => unsubscribe();
  }, [esRolPersona, userProfile, viendoEntregados]);

  const fuenteEntregas = esRolPersona ? entregasPersonaDirecto : entregasContexto;
  const cargando = esRolPersona ? cargandoDirecto : cargandoContexto;

  // Selector de persona para admin / operador
  const personasDisponiblesAdmin = useMemo(() => {
    if (esRolPersona) return [];
    const mapa = new Map<string, string>();
    for (const d of entregasContexto) {
      if (d.estado === 'Anulado') continue;
      const nombre = (d.personaEnvio || d.entregadoANacexPor || '').trim();
      const clave = d.personaClave || normalizarNombrePersona(nombre);
      if (clave && nombre && !mapa.has(clave)) {
        mapa.set(clave, nombre);
      }
    }
    return Array.from(mapa.values()).sort((a, b) => a.localeCompare(b, 'es'));
  }, [esRolPersona, entregasContexto]);

  // Tarjetas ordenadas (1 tarjeta = 1 pedido asignado a esa persona)
  const itemsTarjetas = useMemo(() => {
    const estadoObjetivo = viendoEntregados ? 'Entregado' : 'Pendiente';
    const filtrados = fuenteEntregas.filter((d) => {
      if (d.estado !== estadoObjetivo) return false;
      if (!Array.isArray(d.bultos) || d.bultos.length === 0) return false;
      if (!esRolPersona && filtroPersonaAdmin !== 'Todas') {
        return personasCoinciden(d.personaEnvio, filtroPersonaAdmin);
      }
      return true;
    });

    const copia = [...filtrados];
    if (viendoEntregados) {
      copia.sort((a, b) => {
        const msB =
          extraerMillisTimestamp(b.entregadoANacexEn) ||
          extraerMillisTimestamp(b.actualizadoEn);
        const msA =
          extraerMillisTimestamp(a.entregadoANacexEn) ||
          extraerMillisTimestamp(a.actualizadoEn);
        if (msB !== msA) return msB - msA;
        return b.pedidoId - a.pedidoId;
      });
    } else {
      copia.sort((a, b) => {
        const msB =
          extraerMillisTimestamp(b.actualizadoEn) || extraerMillisTimestamp(b.creadoEn);
        const msA =
          extraerMillisTimestamp(a.actualizadoEn) || extraerMillisTimestamp(a.creadoEn);
        if (msB !== msA) return msB - msA;
        return b.pedidoId - a.pedidoId;
      });
    }

    return copia;
  }, [fuenteEntregas, viendoEntregados, esRolPersona, filtroPersonaAdmin]);

  const hoyStr = obtenerFechaLocalHoy();
  const entregadosHoy = useMemo(() => {
    if (!viendoEntregados) return 0;
    return itemsTarjetas.filter((item) => {
      const ms =
        extraerMillisTimestamp(item.entregadoANacexEn) ||
        extraerMillisTimestamp(item.actualizadoEn);
      return esFechaLocalHoyMs(ms, hoyStr);
    }).length;
  }, [itemsTarjetas, viendoEntregados, hoyStr]);

  const ejecutarConfirmacionEntrega = async () => {
    if (!confirmacionItem || !userProfile || guardandoEntrega) return;
    setGuardandoEntrega(true);

    const usuarioActor = (userProfile.nombre || userProfile.usuario || 'Usuario').trim();

    try {
      await confirmarEntregaNacexDoc(confirmacionItem.id, usuarioActor, {
        uid: userProfile.uid,
        esAdmin,
        personaEnvioVisible: confirmacionItem.personaEnvio,
      });

      const pedidoIdOk = confirmacionItem.pedidoId;
      const numBultosOk = confirmacionItem.bultos.length;
      setConfirmacionItem(null);

      agregarToast({
        tipo: 'exito',
        titulo: `Pedido #${pedidoIdOk} entregado a Nacex`,
        descripcion: `${numBultosOk} ${
          numBultosOk === 1 ? 'bulto confirmado' : 'bultos confirmados'
        }.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      const codigo =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (codigo === 'permission-denied' || msg.includes('Missing or insufficient permissions') || msg.includes('permisos')) {
        try {
          handleFirestoreError(err, OperationType.UPDATE, `entregasNacex/${confirmacionItem.id}`);
        } catch {
          // Registrado con contexto Auth/Firestore; mostrar toast legible al usuario
        }
      }
      agregarToast({
        tipo: 'error',
        titulo: 'No se pudo confirmar la entrega a Nacex',
        descripcion:
          err instanceof Error && err.message
            ? err.message
            : 'Error inesperado al actualizar Firestore.',
      });
    } finally {
      setGuardandoEntrega(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      {/* Cabecera y contador */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
              {viendoEntregados ? (
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              ) : (
                <UserCheck className="h-6 w-6" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {viendoEntregados ? 'Entregados a Nacex' : 'Por entregar a Nacex'}
              </h2>
              {!viendoEntregados ? (
                <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                  {itemsTarjetas.length}{' '}
                  {itemsTarjetas.length === 1
                    ? 'pedido por entregar a Nacex'
                    : 'pedidos por entregar a Nacex'}
                </p>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Historial de pedidos confirmados como entregados a Nacex
                </p>
              )}
            </div>
          </div>

          {/* Selector de persona solo para Admin u Operador */}
          {!esRolPersona && (
            <div className="w-full sm:w-auto">
              <label
                htmlFor="selector-persona-envio-vista"
                className="block text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400"
              >
                Persona de envío
              </label>
              <select
                id="selector-persona-envio-vista"
                value={filtroPersonaAdmin}
                onChange={(e) => setFiltroPersonaAdmin(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus:border-emerald-500 focus:outline-none sm:min-w-[200px] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="Todas">Todas</option>
                {personasDisponiblesAdmin.map((nombre) => (
                  <option key={nombre} value={nombre}>
                    {nombre}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Contadores en vista Entregados a Nacex */}
        {viendoEntregados && (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total entregados
              </p>
              <p className="mt-0.5 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {itemsTarjetas.length}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
              <p className="flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                <CalendarCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Entregados hoy</span>
              </p>
              <p className="mt-0.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                {entregadosHoy}
              </p>
            </div>
          </div>
        )}

        {esOperador && !viendoEntregados && (
          <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-medium text-blue-900 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200">
            Modo consulta: como operador puedes supervisar los pedidos pendientes de entregar a
            Nacex, pero solo la persona asignada o un administrador puede confirmarlo.
          </div>
        )}
      </div>

      {errorListener && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{errorListener}</span>
        </div>
      )}

      {/* Listado de tarjetas (1 tarjeta = 1 pedido asignado a esa persona) */}
      {cargando ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-16 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-600" aria-hidden="true" />
          <span>Cargando pedidos...</span>
        </div>
      ) : itemsTarjetas.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center dark:border-slate-700 dark:bg-slate-900">
          <Package
            className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600"
            aria-hidden="true"
          />
          <p className="mt-3 text-base font-bold text-slate-800 dark:text-slate-100">
            {viendoEntregados
              ? 'Todavía no hay entregas a Nacex registradas'
              : 'No tienes pedidos pendientes'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {viendoEntregados
              ? 'Los pedidos confirmados como entregados a Nacex aparecerán aquí ordenados del más reciente al más antiguo.'
              : 'Cuando tengas pedidos asignados en un envío activo aparecerán aquí automáticamente.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {itemsTarjetas.map((item) => {
            const fechaEntregaMs =
              extraerMillisTimestamp(item.entregadoANacexEn) ||
              extraerMillisTimestamp(item.actualizadoEn);
            const entregadoPor = (item.entregadoANacexPor || item.personaEnvio || 'Persona').trim();

            return (
              <article
                key={item.id}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
              >
                {/* Cabecera del Pedido (sin datos del envío, importes, notas ni destinatario) */}
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3.5 dark:border-slate-800">
                  <div className="min-w-0">
                    <p className="font-mono text-xl font-extrabold text-slate-900 tabular-nums dark:text-slate-100">
                      Pedido #{item.pedidoId} · {item.pedidoReferencia}
                    </p>
                    {item.modificadoTrasEntrega === true && !viendoEntregados && (
                      <span className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        <RefreshCw className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Actualizado</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1.5">
                    <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {item.bultos.length} {item.bultos.length === 1 ? 'bulto' : 'bultos'}
                    </span>
                    {item.envioEliminado === true && (
                      <span className="rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Envío eliminado
                      </span>
                    )}
                    {!esRolPersona && item.personaEnvio && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-400">
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{item.personaEnvio}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Lista de bultos de este pedido asignados a esta persona */}
                <ul className="mt-3.5 space-y-2.5">
                  {item.bultos.map((bulto, idx) => (
                    <li
                      key={`${item.id}-${bulto.numeroBultoPedido}-${idx}`}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-mono text-[11px] font-bold text-red-700 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300">
                          Bulto {bulto.numeroBultoPedido} de {bulto.totalBultosPedido}
                        </span>
                        <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300">
                          Cantidad: {bulto.cantidad} ud{bulto.cantidad === 1 ? '' : 's'}.
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                        {bulto.producto}
                      </p>
                    </li>
                  ))}
                </ul>

                {/* Pie según vista */}
                {viendoEntregados ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <span className="inline-flex items-center gap-1.5 font-bold">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        Entregado a Nacex por {entregadoPor} el{' '}
                        {fechaEntregaMs ? formatearFechaHoraHistorial(new Date(fechaEntregaMs)) : '—'}
                      </span>
                    </span>
                    {item.registradoPor && (
                      <span className="text-[11px] font-medium opacity-90">
                        Registrado por {item.registradoPor}
                      </span>
                    )}
                  </div>
                ) : (
                  puedeConfirmarEntrega && (
                    <button
                      type="button"
                      onClick={() => setConfirmacionItem(item)}
                      className="mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3.5 text-base font-extrabold tracking-wide text-white shadow-sm transition-colors hover:bg-emerald-700 active:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                    >
                      <Check className="h-5 w-5 shrink-0 stroke-[2.75]" aria-hidden="true" />
                      <span>ENTREGADO A NACEX</span>
                    </button>
                  )
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Modal de confirmación simple */}
      {confirmacionItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="titulo-confirmar-persona"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3
                  id="titulo-confirmar-persona"
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Confirmar entrega a Nacex
                </h3>
              </div>

              <button
                type="button"
                disabled={guardandoEntrega}
                onClick={() => setConfirmacionItem(null)}
                aria-label="Cerrar confirmación"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-4 text-sm leading-relaxed font-medium text-slate-700 dark:text-slate-300">
              ¿Confirmas que has entregado el{' '}
              <strong className="font-mono text-slate-900 dark:text-white">
                pedido #{confirmacionItem.pedidoId} ({confirmacionItem.bultos.length}{' '}
                {confirmacionItem.bultos.length === 1 ? 'bulto' : 'bultos'})
              </strong>{' '}
              a Nacex?
            </p>

            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                Ref: {confirmacionItem.pedidoReferencia}
              </p>
              {!esRolPersona && confirmacionItem.personaEnvio && (
                <p className="mt-0.5">Persona: {confirmacionItem.personaEnvio}</p>
              )}
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={guardandoEntrega}
                onClick={() => setConfirmacionItem(null)}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={guardandoEntrega}
                onClick={() => void ejecutarConfirmacionEntrega()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {guardandoEntrega ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Guardando...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Sí, entregado</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
