import React, { useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { HelpCircle, Loader2, Printer, Receipt, X } from 'lucide-react';
import {
  calcularDesgloseYTotalTicket,
  formatearFechaHoraAndorra,
  formatearImporteTicket,
  formatearNumeroDecimalTicket,
  formatearPorcentajeIgiTicket,
  formatearRedondeoTicket,
  normalizarDesgloseIgiLista,
  sanitizarConfigTicket,
} from '../services/tickets';
import { AnchoPapelTicket, ConfigTicket } from '../types/pedido';
import {
  DatosVistaTicket,
  generarDocumentoHtmlTicket,
  imprimirHtmlTicketAislado,
  obtenerAnchoImprimible,
} from '../utils/ticketImpresion';

const STORAGE_GUIA_OCULTA_KEY = 'fotocine_ticket_guia_oculta_v1';

interface ModalTicketEnvioProps {
  abierto: boolean;
  datos: DatosVistaTicket | null;
  configTicket: ConfigTicket;
  onCerrar: () => void;
  onRegistrarImpresion?: (anchoPapel: AnchoPapelTicket) => Promise<boolean>;
}

const CodigoBarrasPreviewSvg: React.FC<{ valor: string }> = ({ valor }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !valor.trim()) return;
    try {
      JsBarcode(svgRef.current, valor.trim(), {
        format: 'CODE128',
        lineColor: '#000000',
        background: '#ffffff',
        width: 1.8,
        height: 46,
        displayValue: true,
        font: 'Arial, Helvetica, sans-serif',
        fontSize: 11,
        textMargin: 3,
        margin: 0,
      });
    } catch {
      // Ignorar errores transitorios de renderizado de barras
    }
  }, [valor]);

  return (
    <svg
      ref={svgRef}
      aria-label={`Código de barras ${valor}`}
      className="mx-auto block h-auto w-full max-w-full"
    />
  );
};

export const ModalTicketEnvio: React.FC<ModalTicketEnvioProps> = ({
  abierto,
  datos,
  configTicket,
  onCerrar,
  onRegistrarImpresion,
}) => {
  const [anchoPapel, setAnchoPapel] = useState<AnchoPapelTicket>(
    datos?.anchoPapel === 58 ? 58 : 80
  );
  const [imprimiendo, setImprimiendo] = useState(false);
  const [errorImpresion, setErrorImpresion] = useState('');
  const [mostrarGuia, setMostrarGuia] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_GUIA_OCULTA_KEY) !== '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (datos) {
      setAnchoPapel(datos.anchoPapel === 58 ? 58 : 80);
      setErrorImpresion('');
    }
  }, [datos]);

  const cfg = useMemo(() => sanitizarConfigTicket(configTicket), [configTicket]);

  const calculo = useMemo(() => {
    if (!datos) return null;
    const preciosConIgiEfectivo =
      typeof datos.preciosConIgi === 'boolean' ? datos.preciosConIgi : cfg.preciosConIgi;
    const reglaEfectiva = datos.reglaRedondeo || cfg.reglaRedondeo;
    const calc = calcularDesgloseYTotalTicket(
      datos.lineas,
      preciosConIgiEfectivo,
      reglaEfectiva
    );
    const desglose =
      datos.desgloseIgi && datos.desgloseIgi.length > 0
        ? normalizarDesgloseIgiLista(datos.desgloseIgi)
        : calc.desgloseIgi;
    const totalBaseCent =
      typeof datos.baseTotalCent === 'number'
        ? datos.baseTotalCent
        : desglose.reduce((acc, d) => acc + d.baseCent, 0);
    const totalCuotaCent =
      typeof datos.igiTotalCent === 'number'
        ? datos.igiTotalCent
        : desglose.reduce((acc, d) => acc + d.cuotaCent, 0);
    const redondeoCent =
      typeof datos.redondeoCent === 'number' ? datos.redondeoCent : calc.redondeoCent;
    const totalCent = typeof datos.totalCent === 'number' ? datos.totalCent : calc.totalCent;
    return {
      lineas: calc.lineas,
      totalCent,
      desglose,
      totalBaseCent,
      totalCuotaCent,
      redondeoCent,
    };
  }, [datos, cfg.preciosConIgi, cfg.reglaRedondeo]);

  if (!abierto || !datos || !calculo) return null;

  const anchoImprimible = obtenerAnchoImprimible(cfg, anchoPapel);
  const es58 = anchoPapel === 58;
  const hayDescuento = calculo.lineas.some((l) => l.descuento > 0);
  const { fecha, hora } = formatearFechaHoraAndorra(datos.fecha);
  const esCopiaVisible = Boolean(datos.esCopia && cfg.mostrarEtiquetaCopia && cfg.textoCopia);

  const ocultarGuiaParaSiempre = () => {
    setMostrarGuia(false);
    try {
      localStorage.setItem(STORAGE_GUIA_OCULTA_KEY, '1');
    } catch {
      // Ignorar
    }
  };

  const handleImprimir = async () => {
    if (datos.esProvisional || imprimiendo) return;
    setImprimiendo(true);
    setErrorImpresion('');
    try {
      let esCopiaActual = datos.esCopia;
      if (onRegistrarImpresion) {
        esCopiaActual = await onRegistrarImpresion(anchoPapel);
      }
      const html = generarDocumentoHtmlTicket(
        {
          ...datos,
          anchoPapel,
          esCopia: esCopiaActual,
        },
        cfg
      );
      await imprimirHtmlTicketAislado(html);
    } catch (err) {
      setErrorImpresion(
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo registrar o imprimir el ticket.'
      );
    } finally {
      setImprimiendo(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-modal-ticket-envio"
    >
      <div className="flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Cabecera */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-slate-800">
              <Receipt className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="titulo-modal-ticket-envio"
                className="text-sm font-bold text-slate-900 dark:text-slate-100"
              >
                {datos.esProvisional
                  ? 'Vista previa del ticket (provisional)'
                  : `Ticket Nº ${datos.numero}`}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Rollo térmico {anchoPapel} mm · Zona imprimible {anchoImprimible} mm
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Ancho del papel"
              value={anchoPapel}
              onChange={(e) => setAnchoPapel(Number(e.target.value) === 58 ? 58 : 80)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value={80}>Papel 80 mm</option>
              <option value={58}>Papel 58 mm</option>
            </select>

            <button
              type="button"
              onClick={() => setMostrarGuia((v) => !v)}
              title="Guía de impresión Epson TM-T20IV"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Guía</span>
            </button>

            <button
              type="button"
              onClick={onCerrar}
              aria-label="Cerrar vista previa de ticket"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Guía rápida Epson TM-T20IV */}
        {mostrarGuia && (
          <div className="border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-bold">Ajustes recomendados para Epson TM-T20IV:</p>
                <p className="mt-0.5 leading-relaxed">
                  Selecciona tu impresora <strong>Epson TM-T20IV</strong>, tamaño de papel{' '}
                  <strong>{anchoPapel} mm</strong> (rollo continuo), márgenes{' '}
                  <strong>Ninguno</strong>, escala <strong>100 %</strong> y desmarca{' '}
                  <strong>Encabezados y pies de página</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={ocultarGuiaParaSiempre}
                className="shrink-0 text-[11px] font-semibold text-amber-800 underline hover:no-underline dark:text-amber-300"
              >
                No volver a mostrar
              </button>
            </div>
          </div>
        )}

        {/* Papel térmico a escala real */}
        <div className="flex-1 overflow-y-auto bg-slate-200/80 p-5 dark:bg-slate-950">
          <div
            style={{
              width: `${anchoPapel}mm`,
              backgroundColor: '#FFFFFF',
              color: '#000000',
              fontFamily: 'Arial, Helvetica, sans-serif',
            }}
            className="mx-auto shadow-lg"
          >
            <div
              style={{
                width: `${anchoImprimible}mm`,
                margin: '0 auto',
                padding: '3mm 0 10mm 0',
                fontSize: es58 ? '9px' : '10.5px',
                lineHeight: 1.3,
              }}
            >
              {esCopiaVisible && (
                <div
                  style={{
                    borderTop: '1px dashed #000000',
                    borderBottom: '1px dashed #000000',
                    fontSize: es58 ? '11px' : '12.5px',
                    letterSpacing: '0.06em',
                    padding: '2px 0',
                    marginBottom: '5px',
                  }}
                  className="text-center font-bold"
                >
                  {cfg.textoCopia}
                </div>
              )}

              {cfg.logoDataUrl ? (
                <img
                  src={cfg.logoDataUrl}
                  alt={cfg.empresaNombre}
                  style={{
                    width: '100%',
                    height: 'auto',
                    display: 'block',
                    marginBottom: '4px',
                    imageRendering: 'pixelated',
                  }}
                />
              ) : (
                <div
                  style={{
                    fontSize: es58 ? '15px' : '18px',
                    letterSpacing: '0.04em',
                    marginBottom: '3px',
                  }}
                  className="text-center font-bold"
                >
                  FOTO CINE COLOR
                </div>
              )}

              <div
                style={{ fontSize: es58 ? '13px' : '15px', marginBottom: '2px' }}
                className="text-center font-bold"
              >
                {cfg.empresaNombre}
              </div>

              <div
                style={{ fontSize: es58 ? '8px' : '9.5px', lineHeight: 1.28, marginBottom: '6px' }}
                className="text-center"
              >
                {cfg.empresaNrt && <div>NRT: {cfg.empresaNrt}</div>}
                {cfg.empresaDireccion && <div>{cfg.empresaDireccion}</div>}
                {cfg.empresaCp && <div>{cfg.empresaCp}</div>}
                {cfg.empresaPais && <div className="font-bold">{cfg.empresaPais}</div>}
                {cfg.empresaTelefono && <div>Teléfono: {cfg.empresaTelefono}</div>}
              </div>

              <div
                style={{
                  fontSize: es58 ? '8px' : '9.5px',
                  lineHeight: 1.35,
                  marginBottom: '6px',
                  borderTop: '1px dashed #000000',
                  paddingTop: '4px',
                }}
              >
                {cfg.mostrarOP && (
                  <div>
                    OP: {datos.envioId !== undefined ? datos.envioId : '(provisional)'}
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span>Fecha: {fecha}</span>
                  <span>Hora: {hora}</span>
                </div>
                <div>Ticket Nº: {datos.numero}</div>
              </div>

              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  tableLayout: 'fixed',
                  fontSize: es58 ? '8px' : '9.5px',
                }}
              >
                <thead>
                  <tr>
                    <th
                      style={{
                        borderTop: '1px solid #000000',
                        borderBottom: '1px solid #000000',
                        padding: '3px 1px',
                        fontWeight: 400,
                        textAlign: 'left',
                        width: hayDescuento ? '40%' : '46%',
                      }}
                    >
                      Artículos
                    </th>
                    <th
                      style={{
                        borderTop: '1px solid #000000',
                        borderBottom: '1px solid #000000',
                        padding: '3px 1px',
                        fontWeight: 400,
                        textAlign: 'right',
                        width: '14%',
                      }}
                    >
                      Ud.
                    </th>
                    <th
                      style={{
                        borderTop: '1px solid #000000',
                        borderBottom: '1px solid #000000',
                        padding: '3px 1px',
                        fontWeight: 400,
                        textAlign: 'right',
                        width: '18%',
                      }}
                    >
                      Precio
                    </th>
                    {hayDescuento && (
                      <th
                        style={{
                          borderTop: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '3px 1px',
                          fontWeight: 400,
                          textAlign: 'right',
                          width: '11%',
                        }}
                      >
                        %D
                      </th>
                    )}
                    <th
                      style={{
                        borderTop: '1px solid #000000',
                        borderBottom: '1px solid #000000',
                        padding: '3px 1px',
                        fontWeight: 400,
                        textAlign: 'right',
                        width: hayDescuento ? '17%' : '22%',
                      }}
                    >
                      Importe
                    </th>
                  </tr>
                </thead>
                {calculo.lineas.map((l, idx) => (
                  <tbody key={idx}>
                    <tr>
                      <td
                        style={{
                          padding: '3px 1px 1px 1px',
                          verticalAlign: 'top',
                          wordBreak: 'break-word',
                          overflowWrap: 'anywhere',
                        }}
                      >
                        {l.descripcion}
                      </td>
                      <td
                        style={{
                          padding: '3px 1px 1px 1px',
                          verticalAlign: 'top',
                          textAlign: 'right',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatearNumeroDecimalTicket(l.unidades, 2)}
                      </td>
                      <td
                        style={{
                          padding: '3px 1px 1px 1px',
                          verticalAlign: 'top',
                          textAlign: 'right',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatearImporteTicket(l.precioCent)}
                      </td>
                      {hayDescuento && (
                        <td
                          style={{
                            padding: '3px 1px 1px 1px',
                            verticalAlign: 'top',
                            textAlign: 'right',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {l.descuento > 0
                            ? `-${formatearNumeroDecimalTicket(
                                l.descuento,
                                l.descuento % 1 === 0 ? 0 : 2
                              )}%`
                            : ''}
                        </td>
                      )}
                      <td
                        style={{
                          padding: '3px 1px 1px 1px',
                          verticalAlign: 'top',
                          textAlign: 'right',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatearImporteTicket(l.importeCent)}
                      </td>
                    </tr>
                    {cfg.mostrarPedidoEnLinea && !l.manual && l.pedidoId && (
                      <tr>
                        <td
                          colSpan={hayDescuento ? 5 : 4}
                          style={{
                            fontSize: es58 ? '7.5px' : '8.5px',
                            padding: '0 1px 3px 1px',
                          }}
                        >
                          Ped. #{l.pedidoId}
                          {l.numeroBultoPedido && l.totalBultosPedido
                            ? ` · Bulto ${l.numeroBultoPedido}/${l.totalBultosPedido}`
                            : ''}
                        </td>
                      </tr>
                    )}
                  </tbody>
                ))}
              </table>

              <hr
                style={{
                  border: 0,
                  borderTop: '1px dashed #000000',
                  margin: '5px 0',
                  height: 0,
                }}
              />

              <div
                style={{
                  fontWeight: 400,
                  fontSize: es58 ? '8px' : '9.5px',
                  lineHeight: 1.4,
                  padding: '1px 0',
                }}
              >
                <div className="flex justify-between gap-2">
                  <span>Base imponible</span>
                  <span>{formatearImporteTicket(calculo.totalBaseCent)}</span>
                </div>
                {calculo.desglose
                  .filter((g) => g.baseCent > 0)
                  .map((g) => (
                    <div key={g.tipoIgi} className="flex justify-between gap-2">
                      <span>IGI {formatearPorcentajeIgiTicket(g.tipoIgi)} %</span>
                      <span>{formatearImporteTicket(g.cuotaCent)}</span>
                    </div>
                  ))}
                {calculo.redondeoCent !== 0 && (
                  <div className="flex justify-between gap-2">
                    <span>Redondeo</span>
                    <span>{formatearRedondeoTicket(calculo.redondeoCent)}</span>
                  </div>
                )}
              </div>

              <hr
                style={{
                  border: 0,
                  borderTop: '1px dashed #000000',
                  margin: '5px 0',
                  height: 0,
                }}
              />

              <div
                style={{
                  fontSize: es58 ? '13px' : '15px',
                  padding: '2px 0',
                }}
                className="flex items-baseline justify-between font-bold"
              >
                <span>TOTAL</span>
                <span>{formatearImporteTicket(calculo.totalCent)} €</span>
              </div>

              {datos.formaPago && datos.formaPago.trim() && (
                <div style={{ fontSize: es58 ? '8px' : '9.5px', marginTop: '4px' }}>
                  <div>Entregado en:</div>
                  <div className="flex justify-between gap-2">
                    <span>{datos.formaPago}</span>
                    <span>{formatearImporteTicket(calculo.totalCent)} €</span>
                  </div>
                </div>
              )}

              {cfg.mostrarDesgloseIgi ? (
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: es58 ? '8px' : '9.5px',
                    marginTop: '5px',
                    marginBottom: '6px',
                  }}
                >
                  <thead>
                    <tr>
                      <th
                        style={{
                          borderTop: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '2px 1px',
                          fontWeight: 400,
                          textAlign: 'left',
                        }}
                      >
                        %IGI
                      </th>
                      <th
                        style={{
                          borderTop: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '2px 1px',
                          fontWeight: 400,
                          textAlign: 'right',
                        }}
                      >
                        Base Imponible (€)
                      </th>
                      <th
                        style={{
                          borderTop: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '2px 1px',
                          fontWeight: 400,
                          textAlign: 'right',
                        }}
                      >
                        Cuota IGI (€)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {calculo.desglose.map((g) => (
                      <tr key={g.tipoIgi}>
                        <td style={{ padding: '2px 1px', textAlign: 'left', whiteSpace: 'nowrap' }}>
                          {formatearNumeroDecimalTicket(g.tipoIgi, 2)}
                        </td>
                        <td style={{ padding: '2px 1px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {formatearImporteTicket(g.baseCent)}
                        </td>
                        <td style={{ padding: '2px 1px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {formatearImporteTicket(g.cuotaCent)}
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <td
                        style={{
                          borderTop: '1px solid #000000',
                          padding: '2px 1px 0 1px',
                          textAlign: 'left',
                        }}
                      >
                        Total
                      </td>
                      <td
                        style={{
                          borderTop: '1px solid #000000',
                          padding: '2px 1px 0 1px',
                          textAlign: 'right',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatearImporteTicket(calculo.totalBaseCent)}
                      </td>
                      <td
                        style={{
                          borderTop: '1px solid #000000',
                          padding: '2px 1px 0 1px',
                          textAlign: 'right',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatearImporteTicket(calculo.totalCuotaCent)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <div style={{ marginTop: '5px' }} />
              )}

              <div
                style={{
                  fontSize: es58 ? '8px' : '9.5px',
                  lineHeight: 1.35,
                  marginBottom: '6px',
                }}
              >
                <div>Le ha atendido: {datos.atendidoPor}</div>
                {cfg.pdv && <div>PDV: {cfg.pdv}</div>}
              </div>

              {!datos.esProvisional && datos.numero ? (
                <div style={{ margin: '6px 0 4px 0' }}>
                  <CodigoBarrasPreviewSvg valor={datos.numero} />
                </div>
              ) : (
                <div
                  style={{
                    border: '1px dashed #000000',
                    padding: '4px',
                    fontSize: es58 ? '8px' : '9.5px',
                    margin: '6px 0 4px 0',
                  }}
                  className="text-center"
                >
                  Ticket Nº: (provisional)
                </div>
              )}

              {cfg.textoPie && (
                <div
                  style={{ fontSize: es58 ? '8px' : '9.5px', marginTop: '4px' }}
                  className="text-center"
                >
                  {cfg.textoPie}
                </div>
              )}
              {cfg.mostrarDocumentoNoFiscal && cfg.textoDocumentoNoFiscal && (
                <div
                  style={{ fontSize: es58 ? '7.5px' : '8.5px', marginTop: '4px' }}
                  className="text-center"
                >
                  {cfg.textoDocumentoNoFiscal}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Pie */}
        {errorImpresion && (
          <div
            role="alert"
            className="max-h-40 overflow-y-auto whitespace-pre-line border-t border-red-200 bg-red-50 px-5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
          >
            {errorImpresion}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/90">
          {datos.esProvisional ? (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Vista previa provisional. El número y código de barras definitivos se asignan al
              generar el envío.
            </span>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Si cierras sin imprimir, podrás abrir y reimprimir este ticket desde el detalle del
              envío.
            </span>
          )}

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onCerrar}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Cerrar
            </button>
            {!datos.esProvisional && (
              <button
                type="button"
                disabled={imprimiendo}
                onClick={() => void handleImprimir()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
              >
                {imprimiendo ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Preparando impresión...</span>
                  </>
                ) : (
                  <>
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{datos.esCopia ? 'Imprimir copia' : 'Imprimir'}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
