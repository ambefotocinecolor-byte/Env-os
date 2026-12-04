import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ImagePlus,
  Loader2,
  Plus,
  Printer,
  Receipt,
  Save,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePedidos } from '../context/PedidosContext';
import {
  normalizarReglaRedondeo,
  normalizarTipoIgi,
  procesarLogoBlancoNegro,
  sanitizarConfigTicket,
  sanitizarSerieTicket,
} from '../services/tickets';
import {
  AnchoPapelTicket,
  ConfigTicket,
  REGLAS_REDONDEO_TICKET,
  TIPOS_IGI_DEFECTO,
} from '../types/pedido';
import {
  generarDocumentoHtmlTicketPrueba,
  imprimirHtmlTicketAislado,
} from '../utils/ticketImpresion';

export const ConfigTicketView: React.FC = () => {
  const { userProfile } = useAuth();
  const { configTicket, guardarConfigTicket, agregarToast } = usePedidos();

  const esAdmin = userProfile?.rol === 'admin';

  const [form, setForm] = useState<ConfigTicket>(() => sanitizarConfigTicket(configTicket));
  const [nuevoTipoIgi, setNuevoTipoIgi] = useState('');
  const [umbralLogo, setUmbralLogo] = useState<number>(145);
  const [archivoLogoOriginal, setArchivoLogoOriginal] = useState<File | null>(null);
  const [procesandoLogo, setProcesandoLogo] = useState(false);
  const [errorLogo, setErrorLogo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [imprimiendoPrueba, setImprimiendoPrueba] = useState<AnchoPapelTicket | null>(null);

  useEffect(() => {
    setForm(sanitizarConfigTicket(configTicket));
  }, [configTicket]);

  if (!esAdmin) {
    return (
      <div className="rounded-xl border border-red-200 bg-white p-8 text-center dark:border-red-900 dark:bg-slate-900">
        <Shield className="mx-auto h-8 w-8 text-red-500" aria-hidden="true" />
        <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
          Acceso restringido a administradores
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Solo los usuarios con rol Administrador pueden configurar el diseño y parámetros del
          ticket térmico.
        </p>
      </div>
    );
  }

  const convertirYGuardarLogo = async (archivo: File, umbral: number) => {
    setProcesandoLogo(true);
    setErrorLogo('');
    try {
      const res = await procesarLogoBlancoNegro(archivo, umbral);
      setForm((prev) => ({ ...prev, logoDataUrl: res.dataUrl }));
    } catch (err) {
      setErrorLogo(
        err instanceof Error && err.message ? err.message : 'No se pudo procesar el logotipo.'
      );
    } finally {
      setProcesandoLogo(false);
    }
  };

  const handleSeleccionarLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0];
    if (!archivo) return;
    setArchivoLogoOriginal(archivo);
    await convertirYGuardarLogo(archivo, umbralLogo);
    e.target.value = '';
  };

  const handleCambioUmbral = async (nuevoUmbral: number) => {
    setUmbralLogo(nuevoUmbral);
    if (archivoLogoOriginal) {
      await convertirYGuardarLogo(archivoLogoOriginal, nuevoUmbral);
    }
  };

  const handleQuitarLogo = () => {
    setArchivoLogoOriginal(null);
    setErrorLogo('');
    setForm((prev) => {
      const copia = { ...prev };
      delete copia.logoDataUrl;
      return copia;
    });
  };

  const handleAgregarTipoIgi = () => {
    const valor = Number(nuevoTipoIgi.replace(',', '.'));
    if (Number.isNaN(valor) || valor < 0 || valor > 100) {
      agregarToast({
        tipo: 'error',
        titulo: 'Tipo de IGI no válido',
        descripcion: 'Introduce un porcentaje entre 0 y 100.',
      });
      return;
    }
    const norm = normalizarTipoIgi(valor);
    setForm((prev) => {
      if (prev.tiposIgi.includes(norm)) return prev;
      if (prev.tiposIgi.length >= 10) return prev;
      return {
        ...prev,
        tiposIgi: [...prev.tiposIgi, norm].sort((a, b) => a - b),
      };
    });
    setNuevoTipoIgi('');
  };

  const handleQuitarTipoIgi = (tipo: number) => {
    setForm((prev) => {
      const restantes = prev.tiposIgi.filter((t) => t !== tipo);
      return {
        ...prev,
        tiposIgi: restantes.length > 0 ? restantes : [...TIPOS_IGI_DEFECTO],
      };
    });
  };

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true);
    try {
      await guardarConfigTicket(form);
    } catch {
      // El toast con el detalle del error ya se muestra desde guardarConfigTicket
    } finally {
      setGuardando(false);
    }
  };

  const handleImprimirPrueba = async (ancho: AnchoPapelTicket) => {
    if (imprimiendoPrueba) return;
    setImprimiendoPrueba(ancho);
    try {
      const html = generarDocumentoHtmlTicketPrueba(form, ancho);
      await imprimirHtmlTicketAislado(html);
    } catch (err) {
      agregarToast({
        tipo: 'error',
        titulo: 'No se pudo imprimir el ticket de prueba',
        descripcion: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setImprimiendoPrueba(null);
    }
  };

  const tamanoLogoKb = form.logoDataUrl ? Math.round((form.logoDataUrl.length / 1024) * 10) / 10 : 0;

  return (
    <form onSubmit={handleGuardar} noValidate className="mx-auto max-w-4xl space-y-6">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-blue-600">
            <Receipt className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Configuración del ticket térmico
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Parámetros globales de tienda, IGI, serie y calibración para Epson TM-T20IV (80 mm / 58 mm)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={imprimiendoPrueba !== null}
            onClick={() => void handleImprimirPrueba(80)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ticket prueba 80 mm</span>
          </button>
          <button
            type="button"
            disabled={imprimiendoPrueba !== null}
            onClick={() => void handleImprimirPrueba(58)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ticket prueba 58 mm</span>
          </button>
          <button
            type="submit"
            disabled={guardando}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {guardando ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{guardando ? 'Guardando...' : 'Guardar configuración'}</span>
          </button>
        </div>
      </div>

      {/* 1. Datos de empresa */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-slate-100">
          1. Datos fiscales y punto de venta
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Razón social / Nombre comercial *
            </label>
            <input
              type="text"
              maxLength={160}
              required
              value={form.empresaNombre}
              onChange={(e) => setForm((p) => ({ ...p, empresaNombre: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              NRT / NIF
            </label>
            <input
              type="text"
              maxLength={40}
              value={form.empresaNrt}
              onChange={(e) => setForm((p) => ({ ...p, empresaNrt: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Dirección
            </label>
            <input
              type="text"
              maxLength={160}
              value={form.empresaDireccion}
              onChange={(e) => setForm((p) => ({ ...p, empresaDireccion: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Código Postal
              </label>
              <input
                type="text"
                maxLength={24}
                value={form.empresaCp}
                onChange={(e) => setForm((p) => ({ ...p, empresaCp: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                País (en negrita)
              </label>
              <input
                type="text"
                maxLength={80}
                value={form.empresaPais}
                onChange={(e) => setForm((p) => ({ ...p, empresaPais: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Teléfono
            </label>
            <input
              type="text"
              maxLength={40}
              value={form.empresaTelefono}
              onChange={(e) => setForm((p) => ({ ...p, empresaTelefono: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              PDV (Punto de venta)
            </label>
            <input
              type="text"
              maxLength={120}
              value={form.pdv}
              onChange={(e) => setForm((p) => ({ ...p, pdv: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Serie de numeración (ej. ENV)
            </label>
            <input
              type="text"
              maxLength={16}
              value={form.serie}
              onChange={(e) =>
                setForm((p) => ({ ...p, serie: sanitizarSerieTicket(e.target.value) }))
              }
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900 uppercase focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Formato generado: <span className="font-mono">2026-{form.serie || 'ENV'}-1</span>
            </p>
          </div>
        </div>
      </section>

      {/* 2. Logotipo blanco y negro */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              2. Logotipo para impresora térmica (blanco y negro puro 1-bit)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sube un PNG, JPG o SVG. Se convierte automáticamente a blanco y negro sin grises (máx.
              576 px de ancho, máx. 120 KB).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{procesandoLogo ? 'Procesando...' : 'Subir logotipo'}</span>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
                onChange={(e) => void handleSeleccionarLogo(e)}
                className="sr-only"
              />
            </label>
            {form.logoDataUrl && (
              <button
                type="button"
                onClick={handleQuitarLogo}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Quitar logo</span>
              </button>
            )}
          </div>
        </div>

        {errorLogo && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorLogo}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Umbral de contraste B/N ({umbralLogo})
            </label>
            <input
              type="range"
              min={30}
              max={230}
              value={umbralLogo}
              disabled={!archivoLogoOriginal || procesandoLogo}
              onChange={(e) => void handleCambioUmbral(Number(e.target.value))}
              className="mt-2 w-full accent-slate-900 disabled:opacity-40 dark:accent-blue-500"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {archivoLogoOriginal
                ? 'Ajusta el deslizador para afinar el grosor de trazos negros.'
                : 'Sube una imagen en esta sesión para ajustar su umbral en vivo.'}
            </p>
          </div>

          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white p-4 dark:border-slate-700">
            {form.logoDataUrl ? (
              <>
                <img
                  src={form.logoDataUrl}
                  alt="Previsualización B/N del logotipo"
                  className="max-h-24 w-auto object-contain"
                />
                <span className="mt-2 font-mono text-[11px] text-slate-500">
                  Tamaño en Firestore: {tamanoLogoKb} KB / 120 KB
                </span>
              </>
            ) : (
              <div className="text-center">
                <p className="font-sans text-base font-bold tracking-wide text-black">
                  FOTO CINE COLOR
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Texto alternativo usado cuando no hay logotipo cargado
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. IGI y Papel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-slate-100">
          3. Impuestos (IGI), papel térmico y textos del ticket
        </h3>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Tipos de IGI disponibles (%)
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {form.tiposIgi.map((tipo) => (
                <span
                  key={tipo}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <span>{String(tipo).replace('.', ',')}%</span>
                  <button
                    type="button"
                    onClick={() => handleQuitarTipoIgi(tipo)}
                    aria-label={`Quitar tipo IGI ${tipo}%`}
                    className="rounded p-0.5 text-slate-400 hover:text-red-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <input
                type="text"
                inputMode="decimal"
                placeholder="Ej. 4,5"
                value={nuevoTipoIgi}
                onChange={(e) => setNuevoTipoIgi(e.target.value)}
                className="w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleAgregarTipoIgi}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Añadir tipo</span>
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Los precios unitarios por defecto son
                </label>
                <select
                  value={form.preciosConIgi ? 'con' : 'sin'}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, preciosConIgi: e.target.value === 'con' }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="sin">Sin IGI (por defecto)</option>
                  <option value="con">Con IGI incluido</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Regla de redondeo del total
                </label>
                <select
                  value={form.reglaRedondeo}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      reglaRedondeo: normalizarReglaRedondeo(e.target.value),
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {REGLAS_REDONDEO_TICKET.map((r) => (
                    <option key={r.valor} value={r.valor}>
                      {r.etiqueta}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Papel por defecto
              </label>
              <select
                value={form.anchoPapelDefecto}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    anchoPapelDefecto: Number(e.target.value) === 58 ? 58 : 80,
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value={80}>80 mm</option>
                <option value={58}>58 mm</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Imprimible 80 mm
              </label>
              <input
                type="number"
                step="0.5"
                min={40}
                max={80}
                value={form.anchoImprimible80}
                onChange={(e) =>
                  setForm((p) => ({ ...p, anchoImprimible80: Number(e.target.value) || 72 }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Imprimible 58 mm
              </label>
              <input
                type="number"
                step="0.5"
                min={30}
                max={58}
                value={form.anchoImprimible58}
                onChange={(e) =>
                  setForm((p) => ({ ...p, anchoImprimible58: Number(e.target.value) || 52.5 }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2 dark:border-slate-800">
          <div className="space-y-2.5">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.mostrarDesgloseIgi}
                onChange={(e) =>
                  setForm((p) => ({ ...p, mostrarDesgloseIgi: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Mostrar tabla de desglose de IGI al final del ticket</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.mostrarOP}
                onChange={(e) => setForm((p) => ({ ...p, mostrarOP: e.target.checked }))}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Mostrar &quot;OP: &#123;envioId&#125;&quot; en la cabecera del ticket</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.mostrarPedidoEnLinea}
                onChange={(e) =>
                  setForm((p) => ({ ...p, mostrarPedidoEnLinea: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Mostrar &quot;Ped. #ID · Bulto N/M&quot; debajo de cada artículo</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.mostrarEtiquetaCopia}
                onChange={(e) =>
                  setForm((p) => ({ ...p, mostrarEtiquetaCopia: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Mostrar etiqueta de copia en reimpresiones</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.mostrarDocumentoNoFiscal}
                onChange={(e) =>
                  setForm((p) => ({ ...p, mostrarDocumentoNoFiscal: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Mostrar aviso final de documento no fiscal</span>
            </label>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Texto de copia
              </label>
              <input
                type="text"
                maxLength={80}
                value={form.textoCopia}
                onChange={(e) => setForm((p) => ({ ...p, textoCopia: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Texto de pie
              </label>
              <input
                type="text"
                maxLength={120}
                value={form.textoPie}
                onChange={(e) => setForm((p) => ({ ...p, textoPie: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Texto documento no fiscal
              </label>
              <input
                type="text"
                maxLength={120}
                value={form.textoDocumentoNoFiscal}
                onChange={(e) =>
                  setForm((p) => ({ ...p, textoDocumentoNoFiscal: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>
        </div>
      </section>
    </form>
  );
};
