import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  userMessage: string;
  errorMessage: string;
  esErrorPermisos: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      userMessage: '',
      errorMessage: '',
      esErrorPermisos: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let userMessage = '';
    let mensaje = error.message || 'Ha ocurrido un error inesperado.';
    let esErrorPermisos = false;

    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.userMessage === 'string' && parsed.userMessage.trim()) {
          userMessage = parsed.userMessage.trim();
        } else if (typeof parsed.path === 'string' && typeof parsed.operationType === 'string') {
          const verbo =
            parsed.operationType === 'get' || parsed.operationType === 'list'
              ? 'leer'
              : parsed.operationType === 'delete'
                ? 'eliminar'
                : 'escribir';
          userMessage = `No se pudo ${verbo} ${parsed.path} (${parsed.operationType})`;
        }
        if (typeof parsed.error === 'string') {
          mensaje = parsed.error;
          if (
            parsed.error.toLowerCase().includes('permission') ||
            parsed.error.toLowerCase().includes('insufficient')
          ) {
            esErrorPermisos = true;
          }
        }
      }
    } catch {
      if (
        mensaje.toLowerCase().includes('permission') ||
        mensaje.toLowerCase().includes('insufficient')
      ) {
        esErrorPermisos = true;
      }
    }

    return {
      hasError: true,
      userMessage,
      errorMessage: mensaje,
      esErrorPermisos,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Error capturado por ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {this.state.esErrorPermisos
                    ? 'Acceso o permisos insuficientes'
                    : 'Se ha producido un error'}
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {this.state.esErrorPermisos
                    ? 'Tu cuenta no tiene permisos para realizar esta operación en Firestore o falta configurar las reglas de seguridad.'
                    : 'La aplicación encontró un problema inesperado al comunicarse con el servicio.'}
                </p>
              </div>
            </div>

            {this.state.userMessage && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-xs font-semibold text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {this.state.userMessage}
              </div>
            )}

            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] break-words text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              {this.state.errorMessage}
            </div>

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Recargar aplicación</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
