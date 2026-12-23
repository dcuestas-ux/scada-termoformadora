// Confirmación de comando (handshake): llega un cambio de estado real desde P1/P2.
// Salidas: 1 evento de bitácora · 2 refrescar panel
if (msg.payload.soloTelemetria) return null;
const { sis, estado, ts } = msg.payload;
const scada = global.get('scada');
if (!scada) return null;
const c = scada[sis].comando;
if (!c || !['ENVIADO', 'SIN_RESPUESTA'].includes(c.estado)) return null;
const E = sis.toUpperCase();
const ms = ts - c.t0;

if (estado === c.esperado) {
    const tarde = c.estado === 'SIN_RESPUESTA';
    c.estado = 'CONFIRMADO';
    c.latenciaMs = ms;
    c.detalle = `${estado} en ${ms} ms${tarde ? ' (fuera de plazo)' : ''}`;
    global.set('scada', scada);
    node.status({ fill: 'green', shape: 'dot', text: `${E} ${c.cmd} confirmado · ${ms} ms` });
    return [{ payload: { sistema: E, tipo: 'CONFIRMADO', mensaje: `Tras ${c.cmd} de P3 (id ${c.id}), se observó ${estado} a los ${ms} ms` } },
            { payload: 'render' }];
}
if (estado === 'FALLA') {
    c.estado = 'RECHAZADO';
    c.detalle = 'el sistema pasó a FALLA';
    global.set('scada', scada);
    return [{ payload: { sistema: E, tipo: 'ALARMA', mensaje: `${c.cmd} no se completó: el sistema pasó a FALLA` } },
            { payload: 'render' }];
}
return null;
