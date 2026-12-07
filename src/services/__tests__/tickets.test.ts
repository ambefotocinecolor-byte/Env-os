import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CAMPOS_CANONICOS_TICKET_ENVIO,
  aplicarReglaRedondeoCentimos,
  calcularDesgloseYTotalTicket,
  calcularImporteLineaCentimos,
  clavePeriodoTicket,
  construirActualizacionTicketEnvio,
  construirPayloadTicketEnvio,
  crearLineaTicketDesdeEntrada,
  eurosACentimos,
  formatearFechaHoraAndorra,
  formatearImporteTicket,
  formatearNumeroTicket,
  formatearRedondeoTicket,
  ticketRequiereMigracionEsquema,
} from '../tickets';
import {
  OperationType,
  esErrorPermisosFirestore,
  formatearErrorLoteFirestore,
  formatearMensajeErrorFirestore,
} from '../../utils/firestoreErrors';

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

test('ejemplo oficial 1: 400,00 + 380,00 sin IGI al 4,5 % con redondeo a 0,10 € -> 815,10 €', () => {
  const l1 = crearLineaTicketDesdeEntrada({
    descripcion: 'Cámara Pro',
    unidades: 1,
    precioUnitarioEuros: 400,
    descuento: 0,
    tipoIgi: 4.5,
    manual: false,
  });
  const l2 = crearLineaTicketDesdeEntrada({
    descripcion: 'Objetivo 35mm',
    unidades: 1,
    precioUnitarioEuros: 380,
    descuento: 0,
    tipoIgi: 4.5,
    manual: false,
  });

  const res = calcularDesgloseYTotalTicket([l1, l2]);
  assert.equal(res.preciosConIgi, false);
  assert.equal(res.reglaRedondeo, '0.10');
  assert.equal(res.baseTotalCent, 78000);
  assert.equal(res.igiTotalCent, 3510);
  assert.equal(res.totalAntesRedondeoCent, 81510);
  assert.equal(res.redondeoCent, 0);
  assert.equal(res.totalCent, 81510);
  assert.equal(res.desgloseIgi.length, 1);
  assert.equal(res.desgloseIgi[0].tipoIgi, 4.5);
  assert.equal(res.desgloseIgi[0].baseCent, 78000);
  assert.equal(res.desgloseIgi[0].cuotaCent, 3510);
});

test('ejemplo oficial 2: 400,00 + 378,50 sin IGI al 4,5 % con redondeo a 0,10 € -> 813,50 € (-0,03)', () => {
  const l1 = crearLineaTicketDesdeEntrada({
    descripcion: 'Artículo A',
    unidades: 1,
    precioUnitarioEuros: 400,
    descuento: 0,
    tipoIgi: 4.5,
    manual: false,
  });
  const l2 = crearLineaTicketDesdeEntrada({
    descripcion: 'Artículo B',
    unidades: 1,
    precioUnitarioEuros: 378.5,
    descuento: 0,
    tipoIgi: 4.5,
    manual: false,
  });

  const res = calcularDesgloseYTotalTicket([l1, l2], false, '0.10');
  assert.equal(res.baseTotalCent, 77850);
  assert.equal(res.igiTotalCent, 3503);
  assert.equal(res.totalAntesRedondeoCent, 81353);
  assert.equal(res.redondeoCent, -3);
  assert.equal(res.totalCent, 81350);
  assert.equal(formatearRedondeoTicket(res.redondeoCent), '-0,03');
  assert.equal(res.desgloseIgi[0].cuotaCent, 3503);
});

test('ejemplo oficial 3: 400,00 + 379,00 sin IGI al 4,5 % con redondeo a 0,10 € -> 814,10 € (+0,04)', () => {
  const l1 = crearLineaTicketDesdeEntrada({
    descripcion: 'Artículo A',
    unidades: 1,
    precioUnitarioEuros: 400,
    descuento: 0,
    tipoIgi: 4.5,
    manual: false,
  });
  const l2 = crearLineaTicketDesdeEntrada({
    descripcion: 'Artículo B',
    unidades: 1,
    precioUnitarioEuros: 379,
    descuento: 0,
    tipoIgi: 4.5,
    manual: false,
  });

  const res = calcularDesgloseYTotalTicket([l1, l2], false, '0.10');
  assert.equal(res.baseTotalCent, 77900);
  assert.equal(res.igiTotalCent, 3506);
  assert.equal(res.totalAntesRedondeoCent, 81406);
  assert.equal(res.redondeoCent, 4);
  assert.equal(res.totalCent, 81410);
  assert.equal(formatearRedondeoTicket(res.redondeoCent), '+0,04');
  assert.equal(res.desgloseIgi[0].cuotaCent, 3506);
});

test('reglas de redondeo 0.05, 0.10 (límite .04/.05), 1.00 y ninguno en céntimos enteros', () => {
  assert.equal(aplicarReglaRedondeoCentimos(1004, '0.10'), 1000);
  assert.equal(aplicarReglaRedondeoCentimos(1005, '0.10'), 1010);

  assert.equal(aplicarReglaRedondeoCentimos(1002, '0.05'), 1000);
  assert.equal(aplicarReglaRedondeoCentimos(1003, '0.05'), 1005);
  assert.equal(aplicarReglaRedondeoCentimos(1007, '0.05'), 1005);
  assert.equal(aplicarReglaRedondeoCentimos(1008, '0.05'), 1010);

  assert.equal(aplicarReglaRedondeoCentimos(1049, '1.00'), 1000);
  assert.equal(aplicarReglaRedondeoCentimos(1050, '1.00'), 1100);

  assert.equal(aplicarReglaRedondeoCentimos(1037, 'ninguno'), 1037);
});

test('desglose IGI con precios Con IGI incluido garantiza base + cuota === totalAntesRedondeoCent', () => {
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

  const res = calcularDesgloseYTotalTicket([linea1], true, 'ninguno');
  assert.equal(res.preciosConIgi, true);
  assert.equal(res.totalAntesRedondeoCent, 64500);
  assert.equal(res.totalCent, 64500);
  assert.equal(res.redondeoCent, 0);
  assert.equal(res.desgloseIgi.length, 1);
  assert.equal(res.desgloseIgi[0].tipoIgi, 4.5);
  // 64500 / 1.045 = 61722.488... -> base = 61722, cuota = 2778
  assert.equal(res.desgloseIgi[0].baseCent, 61722);
  assert.equal(res.desgloseIgi[0].cuotaCent, 2778);
  assert.equal(
    res.desgloseIgi[0].baseCent + res.desgloseIgi[0].cuotaCent,
    res.totalAntesRedondeoCent
  );
  assert.equal(res.baseTotalCent + res.igiTotalCent, res.totalAntesRedondeoCent);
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

  const resConIgi = calcularDesgloseYTotalTicket(lineas, true, '0.10');
  assert.equal(
    resConIgi.desgloseIgi.map((g) => g.tipoIgi).join(','),
    '0,1,4.5,9.5'
  );
  assert.equal(resConIgi.baseTotalCent + resConIgi.igiTotalCent, resConIgi.totalAntesRedondeoCent);
  assert.equal(resConIgi.totalAntesRedondeoCent + resConIgi.redondeoCent, resConIgi.totalCent);

  for (const g of resConIgi.desgloseIgi) {
    assert.ok(g.baseCent >= 0);
    assert.ok(g.cuotaCent >= 0);
  }

  // Modo precios sin IGI
  const resSinIgi = calcularDesgloseYTotalTicket(lineas, false, '0.10');
  assert.equal(resSinIgi.baseTotalCent + resSinIgi.igiTotalCent, resSinIgi.totalAntesRedondeoCent);
  assert.equal(resSinIgi.totalAntesRedondeoCent + resSinIgi.redondeoCent, resSinIgi.totalCent);
  assert.ok(resSinIgi.totalCent > resSinIgi.baseTotalCent);
});

test('formato de importes en español sin separador de miles y numeración de tickets', () => {
  assert.equal(formatearImporteTicket(64500), '645,00');
  assert.equal(formatearImporteTicket(123456), '1234,56');
  assert.equal(formatearImporteTicket(5), '0,05');
  assert.equal(formatearImporteTicket(-3), '-0,03');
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

test('payload canónico de ticket cumple exactamente las claves de firestore.rules sin null/undefined', () => {
  const lineaManual = crearLineaTicketDesdeEntrada({
    descripcion: 'Portes especiales',
    pedidoId: Number.NaN,
    unidades: 1,
    precioUnitarioEuros: 15,
    descuento: 0,
    tipoIgi: 4.5,
    manual: true,
  });
  assert.equal('pedidoId' in lineaManual, false);
  assert.equal('numeroBultoPedido' in lineaManual, false);
  assert.equal('totalBultosPedido' in lineaManual, false);

  const calc = calcularDesgloseYTotalTicket([lineaManual], false, '0.10');
  const docNuevo = construirPayloadTicketEnvio({
    envioId: 123,
    envioReferencia: '   ',
    numero: '2026-ENV-1',
    serie: 'env',
    anio: 2026,
    correlativo: 1,
    fecha: { seconds: 1700000000 },
    calc,
    formaPago: 'Tarjeta',
    anchoPapel: 80,
    atendidoPor: '   ',
    creadoPor: 'uid-op-1',
    creadoEn: 'SERVER_TS',
    actualizadoEn: 'SERVER_TS',
  });

  assert.deepEqual(
    Object.keys(docNuevo).sort(),
    [...CAMPOS_CANONICOS_TICKET_ENVIO].sort()
  );
  assert.equal(docNuevo.envioReferencia, 'ENV-123');
  assert.equal(docNuevo.atendidoPor, 'Usuario');
  assert.equal(docNuevo.serie, 'ENV');
  assert.equal(docNuevo.totalCent, docNuevo.totalAntesRedondeoCent + docNuevo.redondeoCent);
  assert.equal(ticketRequiereMigracionEsquema(docNuevo), false);

  const docUpd = construirActualizacionTicketEnvio({
    calc,
    formaPago: 'Efectivo',
    anchoPapel: 58,
    actualizadoEn: 'SERVER_TS',
  });
  assert.deepEqual(
    Object.keys(docUpd).sort(),
    [
      'actualizadoEn',
      'anchoPapel',
      'baseTotalCent',
      'desgloseIgi',
      'formaPago',
      'igiTotalCent',
      'lineas',
      'preciosConIgi',
      'redondeoCent',
      'reglaRedondeo',
      'totalAntesRedondeoCent',
      'totalCent',
    ].sort()
  );
});

test('detecta tickets antiguos que requieren migración de esquema antes de actualizar', () => {
  assert.equal(
    ticketRequiereMigracionEsquema({
      envioId: 12,
      numero: '2026-ENV-1',
      totalCent: 1000,
    }),
    true
  );
  assert.equal(
    ticketRequiereMigracionEsquema({
      ...Object.fromEntries(CAMPOS_CANONICOS_TICKET_ENVIO.map((k) => [k, 1])),
      subtotalCentLegacy: 999,
    }),
    true
  );
});

test('formatearMensajeErrorFirestore muestra ruta y operación exacta sin PII ni importes', () => {
  const errPerm = { code: 'permission-denied', message: 'Missing or insufficient permissions.' };
  assert.equal(esErrorPermisosFirestore(errPerm), true);
  assert.equal(
    formatearMensajeErrorFirestore(OperationType.CREATE, 'ticketsEnvio/123'),
    'No se pudo escribir ticketsEnvio/123 (create)'
  );
  assert.equal(
    formatearMensajeErrorFirestore(OperationType.CREATE, 'ticketsEnvio/123', errPerm),
    'No se pudo escribir ticketsEnvio/123 (create) [permission-denied]'
  );
  assert.equal(
    formatearMensajeErrorFirestore(OperationType.CREATE, 'contadoresTickets/2026-ENV', errPerm),
    'No se pudo escribir contadoresTickets/2026-ENV (create) [permission-denied]'
  );
  assert.equal(
    formatearMensajeErrorFirestore(OperationType.GET, 'config/ticket', errPerm),
    'No se pudo leer config/ticket (get) [permission-denied]'
  );
});

test('formatearErrorLoteFirestore lista todas las operaciones sin culpar solo a la última', () => {
  const errPerm = { code: 'permission-denied', message: 'Missing or insufficient permissions.' };
  const msg = formatearErrorLoteFirestore({
    contexto: 'el guardado del envío #55',
    error: errPerm,
    operaciones: [
      { op: OperationType.UPDATE, path: 'config/contadorEnvios' },
      { op: OperationType.CREATE, path: 'envios/55' },
      { op: OperationType.CREATE, path: 'contadoresTickets/2026-ENV' },
      { op: OperationType.CREATE, path: 'ticketsEnvio/55' },
      { op: OperationType.UPDATE, path: 'pedidos/14078' },
      { op: OperationType.CREATE, path: 'entregasNacex/55__vero__14078' },
    ],
  });

  assert.ok(
    msg.startsWith('Falló el guardado del envío #55 [permission-denied]. Firestore rechazó una de estas escrituras:')
  );
  assert.ok(msg.includes('- update config/contadorEnvios'));
  assert.ok(msg.includes('- create envios/55'));
  assert.ok(msg.includes('- create contadoresTickets/2026-ENV'));
  assert.ok(msg.includes('- create ticketsEnvio/55'));
  assert.ok(msg.includes('- update pedidos/14078'));
  assert.ok(msg.includes('- create entregasNacex/55__vero__14078'));
  assert.equal(msg.includes('No se pudo escribir entregasNacex'), false);
});

test('firestore.rules y UsuariosView unifican contadoresTickets y mantienen seguridad estricta', () => {
  const raiz = process.cwd();
  const rules = fs.readFileSync(path.join(raiz, 'firestore.rules'), 'utf8');
  const usuariosView = fs.readFileSync(path.join(raiz, 'src/views/UsuariosView.tsx'), 'utf8');

  assert.equal(rules.includes('config/contadorTickets'), false);
  assert.equal(rules.includes('etiquetasSendcloud'), false);
  assert.equal(rules.includes('allow write: if true'), false);
  assert.ok(rules.includes('match /contadoresTickets/{periodoId}'));
  assert.ok(rules.includes('incoming().ultimoCorrelativo == 1'));
  assert.ok(rules.includes('incoming().ultimoCorrelativo == existing().ultimoCorrelativo + 1'));

  const inicio = usuariosView.indexOf('const FIRESTORE_RULES_TEXTO = `');
  const fin = usuariosView.indexOf('`;\n\nfunction etiquetaRol', inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const textoEnVista = usuariosView
    .slice(inicio + 'const FIRESTORE_RULES_TEXTO = `'.length, fin)
    .replace(/\\\\/g, '\\');
  assert.equal(textoEnVista.trim(), rules.trim());

  const idxTickets = rules.indexOf('match /ticketsEnvio/{envioId}');
  assert.ok(idxTickets >= 0);
  const bloqueTickets = rules.slice(idxTickets, rules.indexOf('match /registroEliminaciones', idxTickets));
  assert.ok(bloqueTickets.includes('hasOperadorOrAdminRole()'));
  assert.equal(bloqueTickets.includes('isNacex()'), false);
  assert.equal(bloqueTickets.includes('isPersonaEnvio()'), false);
  assert.equal(bloqueTickets.includes('size() - 1'), false);
  assert.equal(bloqueTickets.includes('imp.fecha == request.time'), false);
  assert.ok(bloqueTickets.includes('incoming().actualizadoEn == request.time'));
  assert.ok(rules.includes('data.totalCent == data.totalAntesRedondeoCent + data.redondeoCent'));
});
