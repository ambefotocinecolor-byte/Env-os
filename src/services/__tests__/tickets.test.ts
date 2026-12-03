import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calcularDesgloseYTotalTicket,
  calcularImporteLineaCentimos,
  clavePeriodoTicket,
  crearLineaTicketDesdeEntrada,
  eurosACentimos,
  formatearFechaHoraAndorra,
  formatearImporteTicket,
  formatearNumeroTicket,
} from '../tickets';

test('calcula líneas con descuento y redondeo exacto en céntimos enteros', () => {
  // 2 unidades * 19,95 € con 15% de descuento = 33,915 -> 3392 céntimos
  const precioCent = eurosACentimos(19.95);
  assert.equal(precioCent, 1995);
  const importe = calcularImporteLineaCentimos(2, precioCent, 15);
  assert.equal(importe, 3392);

  const linea = crearLineaTicketDesdeEntrada({
    descripcion: 'Álbum profesional 30x30',
    pedidoId: 14000,
    numeroBultoPedido: 1,
    totalBultosPedido: 2,
    unidades: 2,
    precioUnitarioEuros: 19.95,
    descuento: 15,
    tipoIgi: 4.5,
    manual: false,
  });

  assert.equal(linea.importeCent, 3392);
  assert.equal(linea.pedidoId, 14000);
  assert.equal(linea.numeroBultoPedido, 1);
  assert.equal(linea.totalBultosPedido, 2);
});

test('desglose IGI con precios IGI incluido garantiza base + cuota === total', () => {
  const linea1 = crearLineaTicketDesdeEntrada({
    descripcion: 'Cámara Mirrorless',
    pedidoId: 14001,
    numeroBultoPedido: 1,
    totalBultosPedido: 1,
    unidades: 1,
    precioUnitarioEuros: 645,
    descuento: 0,
    tipoIgi: 4.5,
    manual: false,
  });

  const res = calcularDesgloseYTotalTicket([linea1], true);
  assert.equal(res.totalCent, 64500);
  assert.equal(res.desgloseIgi.length, 1);
  assert.equal(res.desgloseIgi[0].tipo, 4.5);
  // 64500 / 1.045 = 61722.488... -> base = 61722, cuota = 2778
  assert.equal(res.desgloseIgi[0].baseCent, 61722);
  assert.equal(res.desgloseIgi[0].cuotaCent, 2778);
  assert.equal(
    res.desgloseIgi[0].baseCent + res.desgloseIgi[0].cuotaCent,
    res.totalCent
  );
  assert.equal(res.totalBaseCent + res.totalCuotaCent, res.totalCent);
});

test('múltiples tipos de IGI y líneas manuales mantienen exactitud sin discrepancia de céntimos', () => {
  const lineas = [
    crearLineaTicketDesdeEntrada({
      descripcion: 'Impresión libro foto',
      pedidoId: 14010,
      numeroBultoPedido: 1,
      totalBultosPedido: 2,
      unidades: 1,
      precioUnitarioEuros: 33.33,
      descuento: 10,
      tipoIgi: 1,
      manual: false,
    }),
    crearLineaTicketDesdeEntrada({
      descripcion: 'Objetivo 50mm',
      pedidoId: 14010,
      numeroBultoPedido: 2,
      totalBultosPedido: 2,
      unidades: 2,
      precioUnitarioEuros: 129.95,
      descuento: 5,
      tipoIgi: 4.5,
      manual: false,
    }),
    crearLineaTicketDesdeEntrada({
      descripcion: 'Producto especial',
      unidades: 1,
      precioUnitarioEuros: 19.99,
      descuento: 0,
      tipoIgi: 9.5,
      manual: true,
    }),
    crearLineaTicketDesdeEntrada({
      descripcion: 'Gastos de envío',
      unidades: 1,
      precioUnitarioEuros: 12.5,
      descuento: 0,
      tipoIgi: 0,
      manual: true,
    }),
  ];

  const resConIgi = calcularDesgloseYTotalTicket(lineas, true);
  assert.equal(
    resConIgi.desgloseIgi.map((g) => g.tipo).join(','),
    '0,1,4.5,9.5'
  );
  assert.equal(resConIgi.totalBaseCent + resConIgi.totalCuotaCent, resConIgi.totalCent);

  for (const g of resConIgi.desgloseIgi) {
    assert.ok(g.baseCent >= 0);
    assert.ok(g.cuotaCent >= 0);
  }

  // Modo precios sin IGI
  const resSinIgi = calcularDesgloseYTotalTicket(lineas, false);
  assert.equal(resSinIgi.totalBaseCent + resSinIgi.totalCuotaCent, resSinIgi.totalCent);
  assert.ok(resSinIgi.totalCent > resSinIgi.totalBaseCent);
});

test('formato de importes en español sin separador de miles y numeración de tickets', () => {
  assert.equal(formatearImporteTicket(64500), '645,00');
  assert.equal(formatearImporteTicket(123456), '1234,56');
  assert.equal(formatearImporteTicket(5), '0,05');
  assert.equal(clavePeriodoTicket(2026, 'env'), '2026-ENV');
  assert.equal(formatearNumeroTicket(2026, 'ENV', 17), '2026-ENV-17');
});

test('formatea fecha DD-MM-AAAA y hora HH:MM:SS en zona horaria Europe/Andorra', () => {
  // Invierno UTC+1: 2026-01-15T14:05:09Z -> 15-01-2026 15:05:09
  const invierno = formatearFechaHoraAndorra(new Date('2026-01-15T14:05:09Z'));
  assert.equal(invierno.fecha, '15-01-2026');
  assert.equal(invierno.hora, '15:05:09');
  assert.equal(invierno.anio, 2026);

  // Verano UTC+2 (cambio horario CEST): 2026-07-20T22:30:45Z -> 21-07-2026 00:30:45
  const verano = formatearFechaHoraAndorra(new Date('2026-07-20T22:30:45Z'));
  assert.equal(verano.fecha, '21-07-2026');
  assert.equal(verano.hora, '00:30:45');
  assert.equal(verano.anio, 2026);
});
