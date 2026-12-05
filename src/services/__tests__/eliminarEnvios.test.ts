import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EstadoSimulacionEliminacion,
  calcularResumenEliminacionEnvios,
  construirFilasBackupEnviosExcel,
  dividirIdsParaRegistroEliminacion,
  ejecutarLotesPlanificados,
  planificarEliminacionEnvios,
  verificarPermisoAdminEliminacion,
} from '../eliminarEnvios';
import {
  Destinatario,
  EntregaNacex,
  Envio,
  Pedido,
  TicketEnvio,
} from '../../types/pedido';

function destinatarioBase(): Destinatario {
  return {
    nombre: 'Laura',
    apellidos: 'Gómez',
    email: 'laura@ejemplo.com',
    telefono: '600112233',
    direccion: 'Av. Meritxell 10',
    codigoPostal: 'AD500',
    ciudad: 'Andorra la Vella',
    pais: 'AD',
  };
}

function crearEstadoEscenarioBase(): EstadoSimulacionEliminacion {
  // Pedido 100: 2 líneas -> línea L1 en Envío 1 (Pendiente), línea L2 en Envío 4 (Enviado, NO se borra)
  const pedido100: Pedido = {
    id: 100,
    referencia: 'PED-100',
    fecha: '2026-04-01',
    importeTotal: 35,
    personaEnvio: 'Pedro, Ana',
    imputacionesEnvio: [
      {
        envioId: 1,
        envioReferencia: 'ENV-1',
        persona: 'Pedro',
        importe: 15,
        fecha: '2026-04-01',
        estado: 'Pendiente',
        bultos: [{ numeroBulto: 1, producto: 'Cámara Compacta', cantidad: 1 }],
      },
      {
        envioId: 4,
        envioReferencia: 'ENV-4',
        persona: 'Ana',
        importe: 20,
        fecha: '2026-04-01',
        estado: 'Enviado',
        bultos: [{ numeroBulto: 1, producto: 'Tarjeta SD 128GB', cantidad: 2 }],
      },
    ],
    estado: 'Enviado',
    notas: '',
    destinatario: destinatarioBase(),
    lineas: [
      {
        id: 'L1',
        producto: 'Cámara Compacta',
        cantidad: 1,
        numeroBultoPedido: 1,
        envioId: 1,
      },
      {
        id: 'L2',
        producto: 'Tarjeta SD 128GB',
        cantidad: 2,
        numeroBultoPedido: 2,
        envioId: 4,
      },
    ],
    historialEstados: [{ estado: 'Enviado', fecha: '2026-04-01 10:00' }],
    creadoPor: 'uid-admin',
  };

  // Pedido 101: 1 línea en Envío 2 (Preparado)
  const pedido101: Pedido = {
    id: 101,
    referencia: 'PED-101',
    fecha: '2026-04-02',
    importeTotal: 10,
    personaEnvio: 'Luis',
    imputacionesEnvio: [
      {
        envioId: 2,
        envioReferencia: 'ENV-2',
        persona: 'Luis',
        importe: 10,
        fecha: '2026-04-02',
        estado: 'Preparado',
        bultos: [{ numeroBulto: 1, producto: 'Trípode aluminio', cantidad: 1 }],
      },
    ],
    estado: 'Preparado',
    notas: '',
    destinatario: destinatarioBase(),
    lineas: [
      {
        id: 'L3',
        producto: 'Trípode aluminio',
        cantidad: 1,
        numeroBultoPedido: 1,
        envioId: 2,
      },
    ],
    historialEstados: [{ estado: 'Preparado', fecha: '2026-04-02 09:00' }],
    creadoPor: 'uid-admin',
  };

  // Pedido 102: 1 línea en Envío 3 (Enviado, se borra y tiene entregaNacex Entregado)
  const pedido102: Pedido = {
    id: 102,
    referencia: 'PED-102',
    fecha: '2026-04-03',
    importeTotal: 12,
    personaEnvio: 'Pedro',
    imputacionesEnvio: [
      {
        envioId: 3,
        envioReferencia: 'ENV-3',
        persona: 'Pedro',
        importe: 12,
        fecha: '2026-04-03',
        estado: 'Enviado',
        bultos: [{ numeroBulto: 1, producto: 'Batería extra', cantidad: 1 }],
      },
    ],
    estado: 'Enviado',
    notas: '',
    destinatario: destinatarioBase(),
    lineas: [
      {
        id: 'L4',
        producto: 'Batería extra',
        cantidad: 1,
        numeroBultoPedido: 1,
        envioId: 3,
      },
    ],
    historialEstados: [{ estado: 'Enviado', fecha: '2026-04-03 11:00' }],
    creadoPor: 'uid-admin',
  };

  // Pedido 103: Entregado por Envío 5 (Entregado)
  const pedido103: Pedido = {
    id: 103,
    referencia: 'PED-103',
    fecha: '2026-04-04',
    importeTotal: 18,
    personaEnvio: 'Marta',
    imputacionesEnvio: [
      {
        envioId: 5,
        envioReferencia: 'ENV-5',
        persona: 'Marta',
        importe: 18,
        fecha: '2026-04-04',
        estado: 'Entregado',
        bultos: [{ numeroBulto: 1, producto: 'Objetivo 50mm', cantidad: 1 }],
      },
    ],
    estado: 'Entregado',
    notas: '',
    destinatario: destinatarioBase(),
    lineas: [
      {
        id: 'L5',
        producto: 'Objetivo 50mm',
        cantidad: 1,
        numeroBultoPedido: 1,
        envioId: 5,
        entregado: true,
        entregadoEn: '2026-04-04 18:00',
      },
    ],
    historialEstados: [
      { estado: 'Enviado', fecha: '2026-04-04 10:00' },
      { estado: 'Entregado', fecha: '2026-04-04 18:00', nota: 'Entregado vía envío #5' },
    ],
    creadoPor: 'uid-admin',
  };

  const envio1: Envio = {
    id: 1,
    referencia: 'ENV-1',
    fecha: '2026-04-01',
    importe: 15,
    personaEnvio: 'Pedro',
    estado: 'Pendiente',
    bultos: [
      {
        numeroBulto: 1,
        pedidoId: 100,
        pedidoReferencia: 'PED-100',
        lineaId: 'L1',
        producto: 'Cámara Compacta',
        cantidad: 1,
        numeroBultoPedido: 1,
        totalBultosPedido: 2,
      },
    ],
    historialEstados: [{ estado: 'Pendiente', fecha: '2026-04-01 09:00', usuario: 'Admin' }],
    creadoPor: 'uid-admin',
  };

  const envio2: Envio = {
    id: 2,
    referencia: 'ENV-2',
    fecha: '2026-04-02',
    importe: 10,
    personaEnvio: 'Luis',
    estado: 'Preparado',
    bultos: [
      {
        numeroBulto: 1,
        pedidoId: 101,
        pedidoReferencia: 'PED-101',
        lineaId: 'L3',
        producto: 'Trípode aluminio',
        cantidad: 1,
        numeroBultoPedido: 1,
        totalBultosPedido: 1,
      },
    ],
    historialEstados: [{ estado: 'Preparado', fecha: '2026-04-02 09:00', usuario: 'Admin' }],
    creadoPor: 'uid-admin',
  };

  const envio3: Envio = {
    id: 3,
    referencia: 'ENV-3',
    fecha: '2026-04-03',
    importe: 12,
    personaEnvio: 'Pedro',
    estado: 'Enviado',
    bultos: [
      {
        numeroBulto: 1,
        pedidoId: 102,
        pedidoReferencia: 'PED-102',
        lineaId: 'L4',
        producto: 'Batería extra',
        cantidad: 1,
        numeroBultoPedido: 1,
        totalBultosPedido: 1,
      },
    ],
    historialEstados: [{ estado: 'Enviado', fecha: '2026-04-03 11:00', usuario: 'Admin' }],
    creadoPor: 'uid-admin',
  };

  // Envío 4 permanece activo y comparte el Pedido 100 con Envío 1
  const envio4: Envio = {
    id: 4,
    referencia: 'ENV-4',
    fecha: '2026-04-01',
    importe: 20,
    personaEnvio: 'Ana',
    estado: 'Enviado',
    bultos: [
      {
        numeroBulto: 1,
        pedidoId: 100,
        pedidoReferencia: 'PED-100',
        lineaId: 'L2',
        producto: 'Tarjeta SD 128GB',
        cantidad: 2,
        numeroBultoPedido: 2,
        totalBultosPedido: 2,
      },
    ],
    resumenPedidos: [
      {
        pedidoId: 100,
        pedidoReferencia: 'PED-100',
        total: 2,
        enEsteEnvio: 1,
        faltan: 1,
        faltantes: [{ producto: 'Cámara Compacta', envioId: 1 }],
        completo: false,
      },
    ],
    historialEstados: [{ estado: 'Enviado', fecha: '2026-04-01 10:00', usuario: 'Admin' }],
    creadoPor: 'uid-admin',
  };

  // Envío 5 en estado Entregado
  const envio5: Envio = {
    id: 5,
    referencia: 'ENV-5',
    fecha: '2026-04-04',
    importe: 18,
    personaEnvio: 'Marta',
    estado: 'Entregado',
    bultos: [
      {
        numeroBulto: 1,
        pedidoId: 103,
        pedidoReferencia: 'PED-103',
        lineaId: 'L5',
        producto: 'Objetivo 50mm',
        cantidad: 1,
        numeroBultoPedido: 1,
        totalBultosPedido: 1,
        entregado: true,
        entregadoEn: '2026-04-04 18:00',
      },
    ],
    historialEstados: [
      { estado: 'Enviado', fecha: '2026-04-04 10:00', usuario: 'Admin' },
      { estado: 'Entregado', fecha: '2026-04-04 18:00', usuario: 'Nacex' },
    ],
    creadoPor: 'uid-admin',
  };

  const ticket1: TicketEnvio = {
    envioId: 1,
    envioReferencia: 'ENV-1',
    numero: '2026-ENV-10',
    serie: 'ENV',
    anio: 2026,
    correlativo: 10,
    fecha: '2026-04-01',
    lineas: [],
    formaPago: 'Tarjeta',
    anchoPapel: 80,
    preciosConIgi: false,
    reglaRedondeo: '0.10',
    baseTotalCent: 10000,
    igiTotalCent: 450,
    totalAntesRedondeoCent: 10450,
    redondeoCent: 0,
    totalCent: 10450,
    desgloseIgi: [{ tipoIgi: 4.5, baseCent: 10000, cuotaCent: 450 }],
    atendidoPor: 'Admin',
    creadoPor: 'uid-admin',
    creadoEn: '2026-04-01 09:05',
    actualizadoEn: '2026-04-01 09:05',
    impresiones: [],
  };

  const entregaPendiente: EntregaNacex = {
    id: '2__luis__101',
    envioId: 2,
    envioReferencia: 'ENV-2',
    personaEnvio: 'Luis',
    personaClave: 'luis',
    pedidoId: 101,
    pedidoReferencia: 'PED-101',
    bultos: [{ numeroBultoPedido: 1, totalBultosPedido: 1, producto: 'Trípode aluminio', cantidad: 1 }],
    estado: 'Pendiente',
    modificadoTrasEntrega: false,
  };

  const entregaEntregada: EntregaNacex = {
    id: '3__pedro__102',
    envioId: 3,
    envioReferencia: 'ENV-3',
    personaEnvio: 'Pedro',
    personaClave: 'pedro',
    pedidoId: 102,
    pedidoReferencia: 'PED-102',
    bultos: [{ numeroBultoPedido: 1, totalBultosPedido: 1, producto: 'Batería extra', cantidad: 1 }],
    estado: 'Entregado',
    modificadoTrasEntrega: false,
    entregadoANacexPor: 'Pedro',
    entregadoANacexEn: '2026-04-03 12:30',
  };

  return {
    enviosMap: new Map([
      [1, envio1],
      [2, envio2],
      [3, envio3],
      [4, envio4],
      [5, envio5],
    ]),
    pedidosMap: new Map([
      [100, pedido100],
      [101, pedido101],
      [102, pedido102],
      [103, pedido103],
    ]),
    ticketsMap: new Map([[1, ticket1]]),
    entregasNacexMap: new Map([
      [entregaPendiente.id, entregaPendiente],
      [entregaEntregada.id, entregaEntregada],
    ]),
  };
}

test('elimina envíos Pendiente, Preparado y Enviado liberando líneas, recalculando envíos compartidos, borrando tickets y preservando entregasNacex Entregado', async () => {
  const estado = crearEstadoEscenarioBase();
  const seleccionados = [
    estado.enviosMap.get(1)!,
    estado.enviosMap.get(2)!,
    estado.enviosMap.get(3)!,
  ];

  // Verificar resumen previo y filas de Excel
  const resumen = calcularResumenEliminacionEnvios({
    enviosSeleccionados: seleccionados,
    pedidosMap: estado.pedidosMap,
    ticketsPorEnvioId: estado.ticketsMap,
    entregasNacex: Array.from(estado.entregasNacexMap.values()),
    incluirEntregados: false,
  });
  assert.equal(resumen.enviosAEliminar.length, 3);
  assert.equal(resumen.bultosLiberados, 3);
  assert.equal(resumen.pedidosAfectados, 3);
  assert.equal(resumen.ticketsAEliminar, 1);
  assert.equal(resumen.comprobantesNacexConservados, 1);
  assert.equal(resumen.comprobantesNacexEliminados, 1);

  const filasExcel = construirFilasBackupEnviosExcel({
    envios: seleccionados,
    ticketsPorEnvioId: estado.ticketsMap,
    entregasNacex: Array.from(estado.entregasNacexMap.values()),
  });
  assert.equal(filasExcel.length, 3);
  assert.equal(filasExcel[0].Numero_Ticket, '2026-ENV-10');
  assert.equal(filasExcel[0].Total_Ticket_EUR, 104.5);
  assert.equal(filasExcel[2].Entregado_A_Nacex_Por, 'Pedro');
  assert.equal(filasExcel[2].Entregado_A_Nacex_En, '2026-04-03 12:30');

  const plan = planificarEliminacionEnvios({
    enviosSeleccionados: seleccionados,
    enviosMap: estado.enviosMap,
    pedidosMap: estado.pedidosMap,
    ticketsMap: estado.ticketsMap,
    entregasNacexMap: estado.entregasNacexMap,
    incluirEntregados: false,
    actorNombre: 'Admin Principal',
  });

  const { resultado, estadoFinal } = await ejecutarLotesPlanificados({
    rol: 'admin',
    estadoInicial: estado,
    lotesPlanificados: plan.lotes,
    enviosOmitidosIds: plan.enviosOmitidosIds,
    totalSolicitados: seleccionados.length,
    incluirEntregados: false,
    copiaDescargada: true,
    actorNombre: 'Admin Principal',
    ahoraTimestamp: '2026-04-05 10:00',
    serverTimestampValor: 'SERVER_TS',
    commitLoteFn: async () => {},
  });

  assert.equal(resultado.eliminados, 3);
  assert.equal(resultado.fallidos.length, 0);
  assert.equal(estadoFinal.enviosMap.has(1), false);
  assert.equal(estadoFinal.enviosMap.has(2), false);
  assert.equal(estadoFinal.enviosMap.has(3), false);
  assert.equal(estadoFinal.ticketsMap.has(1), false);

  // Pedido 100 mantiene solo la línea L2 del Envío 4 y recalcula importe y persona
  const ped100Final = estadoFinal.pedidosMap.get(100)!;
  const linea1 = ped100Final.lineas.find((l) => l.id === 'L1')!;
  const linea2 = ped100Final.lineas.find((l) => l.id === 'L2')!;
  assert.equal(linea1.envioId, undefined);
  assert.equal(linea2.envioId, 4);
  assert.equal(ped100Final.importeTotal, 20);
  assert.equal(ped100Final.personaEnvio, 'Ana');

  // Envío 4 actualiza su resumenPedidos indicando que Cámara Compacta queda aún sin preparar
  const envio4Final = estadoFinal.enviosMap.get(4)!;
  assert.equal(envio4Final.resumenPedidos?.[0].faltan, 1);
  assert.equal(envio4Final.resumenPedidos?.[0].faltantes[0].envioId, null);

  // entregasNacex: Pendiente borrado, Entregado conservado con envioEliminado: true
  assert.equal(estadoFinal.entregasNacexMap.has('2__luis__101'), false);
  assert.equal(estadoFinal.entregasNacexMap.get('3__pedro__102')?.estado, 'Entregado');
  assert.equal(estadoFinal.entregasNacexMap.get('3__pedro__102')?.envioEliminado, true);
});

test('respeta incluirEntregados=false omitiendo Entregado y con incluirEntregados=true revierte pedido Entregado a Enviado con nota en historial', async () => {
  const estado = crearEstadoEscenarioBase();
  const seleccionados = [estado.enviosMap.get(1)!, estado.enviosMap.get(5)!];

  // Caso A: incluirEntregados = false
  const planSinEntregados = planificarEliminacionEnvios({
    enviosSeleccionados: seleccionados,
    enviosMap: estado.enviosMap,
    pedidosMap: estado.pedidosMap,
    ticketsMap: estado.ticketsMap,
    entregasNacexMap: estado.entregasNacexMap,
    incluirEntregados: false,
    actorNombre: 'Admin',
  });
  assert.deepEqual(planSinEntregados.enviosAEliminarIds, [1]);
  assert.deepEqual(planSinEntregados.enviosOmitidosIds, [5]);

  const resSin = await ejecutarLotesPlanificados({
    rol: 'admin',
    estadoInicial: estado,
    lotesPlanificados: planSinEntregados.lotes,
    enviosOmitidosIds: planSinEntregados.enviosOmitidosIds,
    totalSolicitados: 2,
    incluirEntregados: false,
    copiaDescargada: true,
    actorNombre: 'Admin',
    ahoraTimestamp: '2026-04-05 10:00',
    serverTimestampValor: 'SERVER_TS',
    commitLoteFn: async () => {},
  });
  assert.equal(resSin.resultado.eliminados, 1);
  assert.equal(resSin.resultado.omitidos, 1);
  assert.equal(resSin.estadoFinal.pedidosMap.get(103)?.estado, 'Entregado');

  // Caso B: incluirEntregados = true
  const planConEntregados = planificarEliminacionEnvios({
    enviosSeleccionados: seleccionados,
    enviosMap: estado.enviosMap,
    pedidosMap: estado.pedidosMap,
    ticketsMap: estado.ticketsMap,
    entregasNacexMap: estado.entregasNacexMap,
    incluirEntregados: true,
    actorNombre: 'Carlos Admin',
  });
  assert.deepEqual(planConEntregados.enviosAEliminarIds, [1, 5]);
  assert.equal(planConEntregados.enviosOmitidosIds.length, 0);

  const resCon = await ejecutarLotesPlanificados({
    rol: 'admin',
    estadoInicial: estado,
    lotesPlanificados: planConEntregados.lotes,
    enviosOmitidosIds: [],
    totalSolicitados: 2,
    incluirEntregados: true,
    copiaDescargada: true,
    actorNombre: 'Carlos Admin',
    ahoraTimestamp: '2026-04-05 10:05',
    serverTimestampValor: 'SERVER_TS',
    commitLoteFn: async () => {},
  });
  assert.equal(resCon.resultado.eliminados, 2);
  const ped103Final = resCon.estadoFinal.pedidosMap.get(103)!;
  assert.equal(ped103Final.estado, 'Enviado');
  assert.equal(ped103Final.lineas[0].envioId, undefined);
  assert.equal(ped103Final.lineas[0].entregado, undefined);
  assert.equal(ped103Final.lineas[0].entregadoEn, undefined);
  const ultimaEntrada = ped103Final.historialEstados[ped103Final.historialEstados.length - 1];
  assert.equal(ultimaEntrada.estado, 'Enviado');
  assert.equal(ultimaEntrada.nota, 'Envío #5 eliminado por Carlos Admin');
});

test('detener entre lotes deja los envíos restantes intactos y divide auditoría > 1000 IDs', async () => {
  const estado = crearEstadoEscenarioBase();
  const seleccionados = [
    estado.enviosMap.get(1)!,
    estado.enviosMap.get(2)!,
    estado.enviosMap.get(3)!,
  ];

  // Forzar 1 envío por lote para probar múltiples lotes secuenciales y detención tras el lote 1
  const plan = planificarEliminacionEnvios({
    enviosSeleccionados: seleccionados,
    enviosMap: estado.enviosMap,
    pedidosMap: estado.pedidosMap,
    ticketsMap: estado.ticketsMap,
    entregasNacexMap: estado.entregasNacexMap,
    incluirEntregados: false,
    actorNombre: 'Admin',
    maxOpsPorLote: 3,
  });
  assert.ok(plan.lotes.length >= 2);

  let detener = false;
  let lotesEjecutados = 0;
  let auditoriaRegistrada: { envioIdsEliminados: number[]; omitidos: number; fallidos: number } | null =
    null;

  const { resultado, estadoFinal } = await ejecutarLotesPlanificados({
    rol: 'admin',
    estadoInicial: estado,
    lotesPlanificados: plan.lotes,
    enviosOmitidosIds: [],
    totalSolicitados: 3,
    incluirEntregados: false,
    copiaDescargada: true,
    actorNombre: 'Admin',
    ahoraTimestamp: '2026-04-05 10:10',
    serverTimestampValor: 'SERVER_TS',
    debeDetener: () => detener,
    commitLoteFn: async () => {
      lotesEjecutados++;
      detener = true;
    },
    registrarAuditoriaFn: async (res) => {
      auditoriaRegistrada = res;
      return 1;
    },
  });

  assert.equal(lotesEjecutados, 1);
  assert.equal(resultado.detenido, true);
  assert.equal(resultado.eliminados, plan.lotes[0].envioIds.length);
  assert.equal(estadoFinal.enviosMap.has(1), false);
  // Envío 3 (de lotes posteriores) sigue intacto y coherente
  assert.equal(estadoFinal.enviosMap.has(3), true);
  assert.equal(estadoFinal.pedidosMap.get(102)?.lineas[0].envioId, 3);
  assert.ok(auditoriaRegistrada !== null);

  // Verificar división de >1000 IDs en múltiples documentos de auditoría
  const muchosIds = Array.from({ length: 2350 }, (_, idx) => idx + 1);
  const chunks = dividirIdsParaRegistroEliminacion(muchosIds, 1000);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 1000);
  assert.equal(chunks[1].length, 1000);
  assert.equal(chunks[2].length, 350);
});

test('bloquea la ejecución a roles no administradores (operador, nacex, persona_envio)', async () => {
  const estado = crearEstadoEscenarioBase();

  for (const rol of ['operador', 'nacex', 'persona_envio', undefined] as const) {
    assert.throws(() => verificarPermisoAdminEliminacion(rol), /administrador/i);
    await assert.rejects(
      () =>
        ejecutarLotesPlanificados({
          rol,
          estadoInicial: estado,
          lotesPlanificados: [],
          enviosOmitidosIds: [],
          totalSolicitados: 0,
          incluirEntregados: false,
          copiaDescargada: false,
          actorNombre: 'NoAdmin',
          ahoraTimestamp: '2026-04-05 10:15',
          serverTimestampValor: 'SERVER_TS',
          commitLoteFn: async () => {},
        }),
      /administrador/i
    );
  }
});
