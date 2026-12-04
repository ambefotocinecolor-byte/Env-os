import JsBarcode from 'jsbarcode';
import {
  AnchoPapelTicket,
  ConfigTicket,
  DesgloseIgiTicket,
  LineaTicketEnvio,
  ReglaRedondeoTicket,
  TicketEnvio,
} from '../types/pedido';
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

export interface DatosVistaTicket {
  envioId?: number;
  envioReferencia?: string;
  numero: string; // "(provisional)" si aún no se ha guardado
  esProvisional?: boolean;
  fecha?: unknown;
  lineas: LineaTicketEnvio[];
  formaPago: string;
  anchoPapel: AnchoPapelTicket;
  preciosConIgi?: boolean;
  reglaRedondeo?: ReglaRedondeoTicket;
  baseTotalCent?: number;
  igiTotalCent?: number;
  totalAntesRedondeoCent?: number;
  redondeoCent?: number;
  totalCent?: number;
  desgloseIgi?: DesgloseIgiTicket[];
  atendidoPor: string;
  esCopia?: boolean;
}

function escapeHtml(texto: unknown): string {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function obtenerAnchoImprimible(
  config: ConfigTicket,
  anchoPapel: AnchoPapelTicket
): number {
  const cfg = sanitizarConfigTicket(config);
  return anchoPapel === 58 ? cfg.anchoImprimible58 : cfg.anchoImprimible80;
}

export function generarCodigoBarrasSvgString(valor: string): string {
  const texto = String(valor || '').trim();
  if (!texto) return '';
  if (typeof document === 'undefined') return '';

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, texto, {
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
  svg.setAttribute('style', 'width:100%;height:auto;display:block;max-width:100%;');
  return svg.outerHTML;
}

function obtenerCssBaseImpresion(anchoPapel: AnchoPapelTicket, anchoImprimible: number): string {
  const es58 = anchoPapel === 58;
  const fsBase = es58 ? '9px' : '10.5px';
  const fsSmall = es58 ? '8px' : '9.5px';
  const fsTitle = es58 ? '13px' : '15px';
  const fsTotal = es58 ? '13px' : '15px';

  return `
    @page {
      size: ${anchoPapel}mm auto;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: Arial, Helvetica, sans-serif;
      font-size: ${fsBase};
      line-height: 1.3;
    }
    .ticket-container {
      width: ${anchoImprimible}mm;
      margin: 0 auto;
      padding: 2mm 0 10mm 0;
      background: #ffffff;
      color: #000000;
    }
    .center { text-align: center; }
    .left { text-align: left; }
    .right { text-align: right; }
    .bold { font-weight: 700; }
    .copia-banner {
      text-align: center;
      font-weight: 700;
      font-size: ${es58 ? '11px' : '12.5px'};
      letter-spacing: 0.06em;
      border-top: 1px dashed #000000;
      border-bottom: 1px dashed #000000;
      padding: 2px 0;
      margin-bottom: 5px;
    }
    .logo-img {
      display: block;
      width: 100%;
      max-width: 100%;
      height: auto;
      margin: 0 auto 4px auto;
      image-rendering: pixelated;
    }
    .logo-fallback {
      font-weight: 700;
      font-size: ${es58 ? '15px' : '18px'};
      letter-spacing: 0.04em;
      text-align: center;
      margin-bottom: 3px;
    }
    .empresa-nombre {
      font-weight: 700;
      font-size: ${fsTitle};
      text-align: center;
      margin-bottom: 2px;
    }
    .empresa-datos {
      text-align: center;
      font-size: ${fsSmall};
      line-height: 1.28;
      margin-bottom: 6px;
    }
    .meta-bloque {
      font-size: ${fsSmall};
      line-height: 1.35;
      margin-bottom: 6px;
      border-top: 1px dashed #000000;
      padding-top: 4px;
    }
    .meta-linea-flex {
      display: flex;
      justify-content: space-between;
      gap: 4px;
    }
    table.items-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: ${fsSmall};
      margin-top: 2px;
    }
    table.items-table thead th {
      border-top: 1px solid #000000;
      border-bottom: 1px solid #000000;
      padding: 3px 1px;
      font-weight: 400;
      text-align: left;
      vertical-align: bottom;
    }
    table.items-table thead th.num,
    table.items-table tbody td.num {
      text-align: right;
      white-space: nowrap;
    }
    table.items-table tbody.item-group {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    table.items-table tbody.item-group td {
      padding: 3px 1px 1px 1px;
      vertical-align: top;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .item-subline {
      font-size: ${es58 ? '7.5px' : '8.5px'};
      padding-top: 0 !important;
      padding-bottom: 3px !important;
    }
    .dashed-sep {
      border: 0;
      border-top: 1px dashed #000000;
      margin: 5px 0;
      height: 0;
    }
    .totales-bloque {
      font-weight: 400;
      font-size: ${fsSmall};
      line-height: 1.4;
      padding: 1px 0;
    }
    .totales-linea {
      display: flex;
      justify-content: space-between;
      gap: 6px;
    }
    .total-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      font-weight: 700;
      font-size: ${fsTotal};
      padding: 2px 0;
    }
    .pago-bloque {
      font-size: ${fsSmall};
      margin-top: 4px;
    }
    .pago-detalle {
      display: flex;
      justify-content: space-between;
      gap: 4px;
    }
    table.igi-table {
      width: 100%;
      border-collapse: collapse;
      font-size: ${fsSmall};
      margin-top: 5px;
      margin-bottom: 6px;
    }
    table.igi-table th {
      border-top: 1px solid #000000;
      border-bottom: 1px solid #000000;
      padding: 2px 1px;
      font-weight: 400;
      text-align: right;
    }
    table.igi-table th:first-child,
    table.igi-table td:first-child {
      text-align: left;
    }
    table.igi-table td {
      padding: 2px 1px;
      text-align: right;
      white-space: nowrap;
    }
    table.igi-table tr.igi-total td {
      border-top: 1px solid #000000;
      padding-top: 2px;
    }
    .atendido-bloque {
      font-size: ${fsSmall};
      line-height: 1.35;
      margin-bottom: 6px;
    }
    .barcode-wrap {
      width: 100%;
      margin: 6px 0 4px 0;
      text-align: center;
    }
    .barcode-provisional {
      border: 1px dashed #000000;
      padding: 4px;
      text-align: center;
      font-size: ${fsSmall};
      margin: 6px 0 4px 0;
    }
    .pie-texto {
      text-align: center;
      font-size: ${fsSmall};
      margin-top: 4px;
    }
    .no-fiscal {
      text-align: center;
      font-size: ${es58 ? '7.5px' : '8.5px'};
      margin-top: 4px;
    }
  `;
}

export function generarDocumentoHtmlTicket(
  datos: DatosVistaTicket,
  configRaw: ConfigTicket
): string {
  const cfg = sanitizarConfigTicket(configRaw);
  const anchoPapel: AnchoPapelTicket = datos.anchoPapel === 58 ? 58 : 80;
  const anchoImprimible = obtenerAnchoImprimible(cfg, anchoPapel);
  const { fecha, hora } = formatearFechaHoraAndorra(datos.fecha);

  const preciosConIgiEfectivo =
    typeof datos.preciosConIgi === 'boolean' ? datos.preciosConIgi : cfg.preciosConIgi;
  const reglaEfectiva = datos.reglaRedondeo || cfg.reglaRedondeo;

  const calc = calcularDesgloseYTotalTicket(
    datos.lineas,
    preciosConIgiEfectivo,
    reglaEfectiva
  );
  const lineas = calc.lineas;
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

  const hayDescuento = lineas.some((l) => l.descuento > 0);
  const barcodeSvg =
    !datos.esProvisional && datos.numero ? generarCodigoBarrasSvgString(datos.numero) : '';

  const esCopiaVisible = Boolean(datos.esCopia && cfg.mostrarEtiquetaCopia && cfg.textoCopia);

  const filasHtml = lineas
    .map((l) => {
      const dtoTxt =
        l.descuento > 0
          ? `-${formatearNumeroDecimalTicket(l.descuento, l.descuento % 1 === 0 ? 0 : 2)}%`
          : '';
      const subPedido =
        cfg.mostrarPedidoEnLinea && !l.manual && l.pedidoId
          ? `<tr><td colspan="${hayDescuento ? 5 : 4}" class="item-subline">Ped. #${escapeHtml(
              l.pedidoId
            )}${
              l.numeroBultoPedido && l.totalBultosPedido
                ? ` · Bulto ${escapeHtml(l.numeroBultoPedido)}/${escapeHtml(l.totalBultosPedido)}`
                : ''
            }</td></tr>`
          : '';

      return `
        <tbody class="item-group">
          <tr>
            <td>${escapeHtml(l.descripcion)}</td>
            <td class="num">${escapeHtml(formatearNumeroDecimalTicket(l.unidades, 2))}</td>
            <td class="num">${escapeHtml(formatearImporteTicket(l.precioCent))}</td>
            ${hayDescuento ? `<td class="num">${escapeHtml(dtoTxt)}</td>` : ''}
            <td class="num">${escapeHtml(formatearImporteTicket(l.importeCent))}</td>
          </tr>
          ${subPedido}
        </tbody>
      `;
    })
    .join('');

  const lineasIgiTotalesHtml = desglose
    .filter((g) => g.baseCent > 0)
    .map(
      (g) => `
      <div class="totales-linea">
        <span>IGI ${escapeHtml(formatearPorcentajeIgiTicket(g.tipoIgi))} %</span>
        <span>${escapeHtml(formatearImporteTicket(g.cuotaCent))}</span>
      </div>
    `
    )
    .join('');

  const desgloseHtml = desglose
    .map(
      (g) => `
      <tr>
        <td>${escapeHtml(formatearNumeroDecimalTicket(g.tipoIgi, 2))}</td>
        <td>${escapeHtml(formatearImporteTicket(g.baseCent))}</td>
        <td>${escapeHtml(formatearImporteTicket(g.cuotaCent))}</td>
      </tr>
    `
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Ticket ${escapeHtml(datos.numero)}</title>
  <style>${obtenerCssBaseImpresion(anchoPapel, anchoImprimible)}</style>
</head>
<body>
  <div class="ticket-container">
    ${esCopiaVisible ? `<div class="copia-banner">${escapeHtml(cfg.textoCopia)}</div>` : ''}

    ${
      cfg.logoDataUrl
        ? `<img src="${escapeHtml(cfg.logoDataUrl)}" alt="${escapeHtml(
            cfg.empresaNombre
          )}" class="logo-img" />`
        : `<div class="logo-fallback">FOTO CINE COLOR</div>`
    }

    <div class="empresa-nombre">${escapeHtml(cfg.empresaNombre)}</div>
    <div class="empresa-datos">
      ${cfg.empresaNrt ? `<div>NRT: ${escapeHtml(cfg.empresaNrt)}</div>` : ''}
      ${cfg.empresaDireccion ? `<div>${escapeHtml(cfg.empresaDireccion)}</div>` : ''}
      ${cfg.empresaCp ? `<div>${escapeHtml(cfg.empresaCp)}</div>` : ''}
      ${cfg.empresaPais ? `<div class="bold">${escapeHtml(cfg.empresaPais)}</div>` : ''}
      ${cfg.empresaTelefono ? `<div>Teléfono: ${escapeHtml(cfg.empresaTelefono)}</div>` : ''}
    </div>

    <div class="meta-bloque">
      ${
        cfg.mostrarOP
          ? `<div>OP: ${escapeHtml(
              datos.envioId !== undefined ? datos.envioId : '(provisional)'
            )}</div>`
          : ''
      }
      <div class="meta-linea-flex">
        <span>Fecha: ${escapeHtml(fecha)}</span>
        <span>Hora: ${escapeHtml(hora)}</span>
      </div>
      <div>Ticket Nº: ${escapeHtml(datos.numero)}</div>
    </div>

    <table class="items-table">
      <thead>
        <tr>
          <th style="width:${hayDescuento ? '40%' : '46%'};">Artículos</th>
          <th class="num" style="width:14%;">Ud.</th>
          <th class="num" style="width:18%;">Precio</th>
          ${hayDescuento ? '<th class="num" style="width:11%;">%D</th>' : ''}
          <th class="num" style="width:${hayDescuento ? '17%' : '22%'};">Importe</th>
        </tr>
      </thead>
      ${filasHtml}
    </table>

    <hr class="dashed-sep" />

    <div class="totales-bloque">
      <div class="totales-linea">
        <span>Base imponible</span>
        <span>${escapeHtml(formatearImporteTicket(totalBaseCent))}</span>
      </div>
      ${lineasIgiTotalesHtml}
      ${
        redondeoCent !== 0
          ? `<div class="totales-linea">
              <span>Redondeo</span>
              <span>${escapeHtml(formatearRedondeoTicket(redondeoCent))}</span>
            </div>`
          : ''
      }
    </div>

    <hr class="dashed-sep" />

    <div class="total-row">
      <span>TOTAL</span>
      <span>${escapeHtml(formatearImporteTicket(totalCent))} €</span>
    </div>

    ${
      datos.formaPago && datos.formaPago.trim()
        ? `
      <div class="pago-bloque">
        <div>Entregado en:</div>
        <div class="pago-detalle">
          <span>${escapeHtml(datos.formaPago)}</span>
          <span>${escapeHtml(formatearImporteTicket(totalCent))} €</span>
        </div>
      </div>
    `
        : ''
    }

    ${
      cfg.mostrarDesgloseIgi
        ? `
    <table class="igi-table">
      <thead>
        <tr>
          <th>%IGI</th>
          <th>Base Imponible (€)</th>
          <th>Cuota IGI (€)</th>
        </tr>
      </thead>
      <tbody>
        ${desgloseHtml}
        <tr class="igi-total">
          <td>Total</td>
          <td>${escapeHtml(formatearImporteTicket(totalBaseCent))}</td>
          <td>${escapeHtml(formatearImporteTicket(totalCuotaCent))}</td>
        </tr>
      </tbody>
    </table>
    `
        : '<div style="margin-top:5px;"></div>'
    }

    <div class="atendido-bloque">
      <div>Le ha atendido: ${escapeHtml(datos.atendidoPor)}</div>
      ${cfg.pdv ? `<div>PDV: ${escapeHtml(cfg.pdv)}</div>` : ''}
    </div>

    ${
      barcodeSvg
        ? `<div class="barcode-wrap">${barcodeSvg}</div>`
        : `<div class="barcode-provisional">Ticket Nº: (provisional)</div>`
    }

    ${cfg.textoPie ? `<div class="pie-texto">${escapeHtml(cfg.textoPie)}</div>` : ''}
    ${
      cfg.mostrarDocumentoNoFiscal && cfg.textoDocumentoNoFiscal
        ? `<div class="no-fiscal">${escapeHtml(cfg.textoDocumentoNoFiscal)}</div>`
        : ''
    }
  </div>
</body>
</html>`;
}

export function generarDocumentoHtmlTicketPrueba(
  configRaw: ConfigTicket,
  anchoPapel: AnchoPapelTicket
): string {
  const cfg = sanitizarConfigTicket(configRaw);
  const anchoImprimible = obtenerAnchoImprimible(cfg, anchoPapel);
  const { fecha, hora } = formatearFechaHoraAndorra(new Date());
  const barcodeSvg = generarCodigoBarrasSvgString(`TEST-${cfg.serie}-0001`);

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Ticket de prueba ${anchoPapel}mm</title>
  <style>
    ${obtenerCssBaseImpresion(anchoPapel, anchoImprimible)}
    .regla-box {
      border-left: 2px solid #000000;
      border-right: 2px solid #000000;
      border-top: 1px solid #000000;
      padding: 2px 3px;
      margin: 4px 0 6px 0;
      display: flex;
      justify-content: space-between;
      font-size: 8px;
      font-weight: 700;
    }
  </style>
</head>
<body>
  <div class="ticket-container">
    <div class="regla-box">
      <span>0 mm</span>
      <span>ANCHURA IMPRIMIBLE: ${escapeHtml(anchoImprimible)} mm (${anchoPapel} mm)</span>
      <span>${escapeHtml(anchoImprimible)} mm</span>
    </div>

    ${
      cfg.logoDataUrl
        ? `<img src="${escapeHtml(cfg.logoDataUrl)}" alt="Logo" class="logo-img" />`
        : `<div class="logo-fallback">FOTO CINE COLOR</div>`
    }
    <div class="empresa-nombre">${escapeHtml(cfg.empresaNombre)}</div>
    <div class="empresa-datos">
      <div>PRUEBA DE CALIBRACIÓN EPSON TM-T20IV</div>
      <div>Fecha: ${escapeHtml(fecha)} · Hora: ${escapeHtml(hora)}</div>
    </div>

    <hr class="dashed-sep" />
    <div style="font-size:9px;">
      Línea de ejemplo larga para comprobar el ajuste automático sin recortes ni saltos horizontales en rollo térmico de ${anchoPapel} mm.
    </div>
    <hr class="dashed-sep" />

    <div class="total-row">
      <span>TOTAL PRUEBA</span>
      <span>100,00 €</span>
    </div>

    <table class="igi-table">
      <thead>
        <tr>
          <th>%IGI</th>
          <th>Base Imponible (€)</th>
          <th>Cuota IGI (€)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>4,50</td>
          <td>95,69</td>
          <td>4,31</td>
        </tr>
        <tr class="igi-total">
          <td>Total</td>
          <td>95,69</td>
          <td>4,31</td>
        </tr>
      </tbody>
    </table>

    ${barcodeSvg ? `<div class="barcode-wrap">${barcodeSvg}</div>` : ''}

    <div class="regla-box">
      <span>0 mm</span>
      <span>FIN DE CALIBRACIÓN</span>
      <span>${escapeHtml(anchoImprimible)} mm</span>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Imprime HTML en un iframe oculto aislado para no imprimir el resto de la aplicación.
 */
export async function imprimirHtmlTicketAislado(html: string): Promise<void> {
  if (typeof document === 'undefined') return;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';

  document.body.appendChild(iframe);

  const limpiar = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1500);
  };

  try {
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      limpiar();
      throw new Error('No se pudo inicializar el documento de impresión.');
    }

    doc.open();
    doc.write(html);
    doc.close();

    // Esperar a que carguen posibles imágenes (logoDataUrl) antes de lanzar la impresión
    const imgs = Array.from(doc.querySelectorAll('img'));
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) {
              resolve();
              return;
            }
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
            setTimeout(resolve, 1200);
          })
      )
    );

    await new Promise<void>((resolve) => setTimeout(resolve, 60));

    iframe.contentWindow.focus();
    iframe.contentWindow.print();
    limpiar();
  } catch (err) {
    limpiar();
    throw err;
  }
}

export function ticketEnvioADatosVista(
  ticket: TicketEnvio,
  esCopia?: boolean
): DatosVistaTicket {
  return {
    envioId: ticket.envioId,
    envioReferencia: ticket.envioReferencia,
    numero: ticket.numero,
    esProvisional: false,
    fecha: ticket.fecha,
    lineas: ticket.lineas,
    formaPago: ticket.formaPago,
    anchoPapel: ticket.anchoPapel,
    preciosConIgi: ticket.preciosConIgi,
    reglaRedondeo: ticket.reglaRedondeo,
    baseTotalCent: ticket.baseTotalCent,
    igiTotalCent: ticket.igiTotalCent,
    totalAntesRedondeoCent: ticket.totalAntesRedondeoCent,
    redondeoCent: ticket.redondeoCent,
    totalCent: ticket.totalCent,
    desgloseIgi: normalizarDesgloseIgiLista(
      ticket.desgloseIgi as Array<{
        tipoIgi?: number;
        tipo?: number;
        baseCent: number;
        cuotaCent: number;
      }>
    ),
    atendidoPor: ticket.atendidoPor,
    esCopia: esCopia ?? (ticket.impresiones?.length || 0) > 0,
  };
}
