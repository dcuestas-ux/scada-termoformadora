// SIMULADOR del MES (solo para desarrollo: esta pestaña se desactiva en la demo).
//
// Inject sueltos (cada uno manda un mensaje del MES):
//   «orden» · «orden_corta» · «orden_mala» · «paro» · «cierre»
// Y el ESCENARIO COMPLETO (inject «escenario»), pensado para producir el informe más completo posible sin tocar nada:
//     0 s  el «operador simulado» arranca NX y ABB si hacía falta
//     3 s  orden mala (150 piezas, no es múltiplo de lote): el SCADA la rechaza y sugiere metas válidas
//     6 s  orden 1 buena: 2 lotes de 20 piezas
//   150 s  solicitud de PARO del MES → el operador simulado la acepta a los 6 s y vuelve a arrancar a los 35 s
//   al cumplirse la orden 1 → el operador la despacha a los 8 s; 10 s después llega la orden 2 (1 lote de 12 piezas)
//   al cumplirse la orden 2 → a los 8 s el MES pide CERRAR EL TURNO y queda ESPERANDO al operador de verdad:
//        al aceptar se cierra el turno, se genera el PDF y se envía el correo
//   Siempre: el MES acusa recibo de cada registro de turno (apm/mes/turno/ack) 1,5 s después.
// Salidas: 1 mensajes MQTT del MES · 2 decisiones del operador simulado · 3 comandos START del operador simulado
const ahora = Date.now();
const dos = (n) => String(n).padStart(2, '0');
const hoy = new Date(ahora);
const idDia = `${hoy.getFullYear()}${dos(hoy.getMonth() + 1)}${dos(hoy.getDate())}`;
const mqtt = (m) => node.send([m, null, null]);
const decide = (d) => node.send([null, { payload: d }, null]);
const cmd = (sis) => node.send([null, null, { payload: { sis, cmd: 'START' } }]);
const luego = (s, f) => setTimeout(f, s * 1000);

const ordenMsg = (sufijo, lotes, piezas, minutos) => ({
    topic: 'apm/mes/orden', retain: true, qos: 1, payload: {
        id: `OP-${idDia}-${sufijo}`, linea: 'E16', lotes, piezas_por_lote: piezas,
        producto: 'Q1 campesino 500 g', receta: 'RM-Q1-v3', tina: 'TQ-301', ciclo_ideal_s: 6.0,
        peso_minimo_g: 495, peso_objetivo_g: 505,
        inicio: new Date(Date.now()).toISOString(), fin: new Date(Date.now() + minutos * 60000).toISOString(),
        nota: 'Orden de prueba del simulador del MES' } });
const solicitud = (accion, motivo) => ({
    topic: 'apm/mes/solicitud', retain: false, qos: 1, payload: { id: `SOL-${Date.now().toString(36)}`, accion, motivo, origen: 'MES' } });

if (msg.topic === 'orden') { mqtt(ordenMsg('01', ['B-Q1-001', 'B-Q1-002'], 20, 10)); return null; }
if (msg.topic === 'orden_corta') {
    mqtt({ topic: 'apm/mes/orden', retain: true, qos: 1, payload: {
        id: `OP-${idDia}-C${(ahora % 100000).toString(36)}`, linea: 'E16', lotes: ['B-Q1-901'], piezas_por_lote: 3,
        inicio: new Date(ahora).toISOString(), fin: new Date(ahora + 5 * 60000).toISOString(), nota: 'Orden corta de prueba' } });
    return null;
}
if (msg.topic === 'orden_cola') {                       // se encola detrás de la vigente (no reemplaza a nadie), sin retener
    mqtt({ topic: 'apm/mes/orden', retain: false, qos: 1, payload: {
        id: `OP-${idDia}-Q${(ahora % 100000).toString(36)}`, linea: 'E16', lotes: ['B-Q1-902'], piezas_por_lote: 3, cola: true,
        nota: 'Orden corta de prueba en cola' } });
    return null;
}
if (msg.topic === 'paro_programado') {                 // el MES programa un lavado de 2 min que empieza ya
    mqtt({ topic: 'apm/mes/paro', retain: false, qos: 1, payload: { id: `PP-${idDia}-${(ahora % 100000).toString(36)}`, tipo: 'CIP', duracion_min: 2, motivo: 'Lavado entre lotes (prueba)' } });
    return null;
}
if (msg.topic === 'programa_b2mml') {                  // el MES manda su programa en B2MML: dos órdenes cortas, la urgente va segunda
    const peticion = (sufijo, prioridad, lote) => `  <OperationsRequest>
    <ID>OP-${idDia}-X${(ahora % 100000).toString(36)}-${sufijo}</ID>
    <Priority>${prioridad}</Priority>
    <SegmentRequirement>
      <ID>SR-${sufijo}</ID>
      <ProcessSegmentID>EMPAQUE-E16</ProcessSegmentID>
      <OperationsDefinitionID>EMPAQUE-CAMPESINO</OperationsDefinitionID>
      <OperationsSegmentID>CARGA-E16</OperationsSegmentID>
      <SegmentParameter><ID>PesoMinimo_g</ID><Value><ValueString>495</ValueString></Value></SegmentParameter>
      <EquipmentRequirement><ID>LINEA</ID><EquipmentID>E16</EquipmentID></EquipmentRequirement>
      <MaterialRequirement>
        <ID>MR-${sufijo}</ID>
        <MaterialDefinitionID>Q1</MaterialDefinitionID>
        <MaterialLotID>${lote}</MaterialLotID>
        <MaterialUse>Produced</MaterialUse>
        <Quantity><QuantityString>3</QuantityString><DataType>integer</DataType><UnitOfMeasure>pieza</UnitOfMeasure></Quantity>
      </MaterialRequirement>
    </SegmentRequirement>
  </OperationsRequest>`;
    mqtt({ topic: 'apm/mes/b2mml/programa', retain: false, qos: 1, payload:
        `<?xml version="1.0" encoding="UTF-8"?>
<OperationsSchedule xmlns="http://www.mesa.org/xml/B2MML">
  <ID>PROG-${idDia}-${(ahora % 100000).toString(36)}</ID>
  <OperationsType>Production</OperationsType>
${peticion('B', 5, 'B-Q1-951')}
${peticion('A', 1, 'B-Q1-950')}
</OperationsSchedule>` });
    return null;
}
if (msg.topic === 'orden_mala') { mqtt({ topic: 'apm/mes/orden', retain: false, qos: 1, payload: { id: `OP-${idDia}-99`, linea: 'E16', meta_piezas: 150 } }); return null; }
if (msg.topic === 'paro') { mqtt(solicitud('PARO', 'Lote de materia prima en revisión de calidad')); return null; }
if (msg.topic === 'cierre') { mqtt(solicitud('CERRAR_TURNO', 'Fin del turno programado')); return null; }

// ── acuse de cada registro de turno ──
if (msg.topic === 'apm/mes/turno') {
    const reg = msg.payload;
    if (reg && typeof reg === 'object' && reg.id) {
        luego(1.5, () => mqtt({ topic: 'apm/mes/turno/ack', retain: false, qos: 1, payload: { id: reg.id, ts: new Date().toISOString() } }));
    }
    return null;
}

// ── escenario completo ──
const E = context.get('esc') || { activo: false };
if (msg.topic === 'escenario') {
    if (E.activo && ahora - E.t0 < 15 * 60000) { node.status({ fill: 'yellow', shape: 'ring', text: 'el escenario ya está en curso' }); return null; }
    context.set('esc', { activo: true, t0: ahora, orden1: `OP-${idDia}-ESC1`, orden2: `OP-${idDia}-ESC2`, cerro1: false, cerro2: false });
    node.status({ fill: 'blue', shape: 'dot', text: 'escenario en curso' });
    cmd('nx'); cmd('abb');
    luego(3, () => mqtt({ topic: 'apm/mes/orden', retain: false, qos: 1, payload: { id: `OP-${idDia}-99`, linea: 'E16', meta_piezas: 150 } }));
    luego(6, () => mqtt(ordenMsg('ESC1', ['B-Q1-001', 'B-Q1-002'], 20, 10)));
    luego(150, () => {
        const s = solicitud('PARO', 'Lote de materia prima en revisión de calidad');
        mqtt(s);
        luego(6, () => decide({ id: s.payload.id, decision: 'aceptar' }));
        luego(35, () => { cmd('nx'); cmd('abb'); });
    });
    return null;
}
// el MES oye el estado de sus órdenes: al cumplirse, el operador simulado actúa
if (msg.topic === 'apm/mes/orden/estado' && E.activo && msg.payload && msg.payload.estado === 'CUMPLIDA') {
    const id = msg.payload.id;
    if (id === E.orden1 && !E.cerro1) {
        E.cerro1 = true; context.set('esc', E);
        luego(8, () => decide({ id, decision: 'cerrar', de: 'orden' }));
        luego(18, () => mqtt(ordenMsg('ESC2', ['B-Q1-003'], 12, 6)));
    } else if (id === E.orden2 && !E.cerro2) {
        E.cerro2 = true; context.set('esc', E);
        luego(8, () => mqtt(solicitud('CERRAR_TURNO', 'Fin del turno programado: espera al operador')));   // queda pendiente a propósito
        node.status({ fill: 'green', shape: 'dot', text: 'escenario listo: acepta el cierre de turno' });
    }
    return null;
}
return null;
