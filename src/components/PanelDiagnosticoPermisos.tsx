import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, Loader2, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import {
  ResultadoDiagnosticoPermisos,
  ejecutarDiagnosticoPermisosAdmin,
} from '../services/diagnosticoPermisos';
import { UserProfile } from '../types/pedido';

interface PanelDiagnosticoPermisosProps {
  userProfile: UserProfile | null | undefined;
  compacto?: boolean;
  titulo?: string;
}

export const PanelDiagnosticoPermisos: React.FC<PanelDiagnosticoPermisosProps> = ({
  userProfile,
  compacto = false,
  titulo = 'Diagnóstico aislado de permisos Firestore (__diag__)',
}) => {
  const [ejecutando, setEjecutando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoDiagnosticoPermisos | null>(null);
  const [errorEjecucion, setErrorEjecucion] = useState('');
  const [copiado, setCopiado] = useState(false);

  if (!userProfile || userProfile.rol !== 'admin') {
    return null;
  }

  const ejecutar = async () => {
    if (ejecutando) return;
    setEjecutando(true);
    setErrorEjecucion('');
    try {
      const res = await ejecutarDiagnosticoPermisosAdmin(userProfile);
      setResultado(res);
    } catch (err) {
      setErrorEjecucion(
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo ejecutar el diagnóstico de permisos.'
      );
    } finally {
      setEjecutando(false);
    }
  };

  const copiarInforme = async () => {
    if (!resultado) return;
    const texto = [
      `Diagnóstico de permisos (${resultado.ejecutadoEnIso})`,
      `UID: ${resultado.uid}`,
      `Resultado general: ${resultado.todasOk ? 'OK' : 'CON FALLOS'}`,
      `Limpieza: ${resultado.limpiezaDetalle}`,
      ...resultado.pasos.map(
        (p) =>
          `- [${p.ok ? 'OK' : `FALLO ${p.codigoError || ''}`}] ${p.titulo} (${p.operacion} ${p.ruta}): ${p.detalle}`
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Ignorar si no hay acceso al portapapeles
    }
  };

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${
        compacto ? 'p-3' : 'p-5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-100">
              {titulo}
            </h3>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Prueba una por una las 6 escrituras sobre documentos temporales{' '}
            <span className="font-mono">__diag__</span> (sin tocar datos reales) y los borra al
            terminar.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {resultado && (
            <button
              type="button"
              onClick={() => void copiarInforme()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {copiado ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copiado ? 'Copiado' : 'Copiar informe'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={ejecutando}
            onClick={() => void ejecutar()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {ejecutando ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Diagnosticando...</span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Diagnosticar permisos</span>
              </>
            )}
          </button>
        </div>
      </div>

      {errorEjecucion && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
        >
          {errorEjecucion}
        </div>
      )}

      {resultado && (
        <div className="mt-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950">
            <span
              className={`font-bold ${
                resultado.todasOk
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {resultado.todasOk
                ? 'Todas las escrituras de prueba han pasado'
                : 'Se detectaron rechazos de permisos en una o más escrituras'}
            </span>
            <span
              className={`text-[11px] font-medium ${
                resultado.limpiezaOk
                  ? 'text-slate-600 dark:text-slate-400'
                  : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              {resultado.limpiezaDetalle}
            </span>
          </div>

          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {resultado.pasos.map((paso) => (
              <li
                key={paso.id}
                className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  {paso.ok ? (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <XCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {paso.titulo}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {paso.operacion} · {paso.ruta}
                    </p>
                    <p
                      className={`mt-0.5 text-[11px] ${
                        paso.ok
                          ? 'text-slate-600 dark:text-slate-400'
                          : 'font-medium text-red-700 dark:text-red-300'
                      }`}
                    >
                      {paso.detalle}
                    </p>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                    paso.ok
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                  }`}
                >
                  {paso.ok ? 'OK' : paso.codigoError || 'ERROR'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
