// ENLACE MES → SCADA · solicitud de acción (apm/mes/solicitud, QoS 1, no retenida).
// El MES PIDE, no manda: la línea no se detiene ni se cierra el turno sin que el operador acepte en el panel
// (franja amarilla con «Aceptar» / «Rechazar»). Acciones admitidas: PARO · CERRAR_TURNO.
// Una solicitud sin respuesta vence a los 5 min (la función «Vencer solicitudes» avisa al MES).
// Entrada no confiable: se valida y se acota. Salidas: 1 respuesta al MES (MQTT) · 2 bitácora · 3 refrescar panel
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
const s = msg.payload;
const evento = (mensaje) => ({ payload: { sistema: 'MES', tipo: 'OPERACIÓN', mensaje } });
const resp = (id, accion, respuesta, motivo) => ({
    topic: 'apm/mes/solicitud/resp', retain: false, qos: 1,
    payload: { id, accion, respuesta, motivo: motivo || undefined, ts: new Date(ahora).toISOString() }
});
const limpio = (t, n) => String(t).replace(/[\u0000-\u001f<>]/g, ' ').slice(0, n);
const ACCIONES = ['PARO', 'CERRAR_TURNO'];

if (!s || typeof s !== 'object' || Array.isArray(s)) {
    return [resp(null, null, 'RECHAZADA', 'la solicitud no es un objeto JSON'), evento('Solicitud del MES rechazada: no es un objeto JSON'), null];
}
const id = (typeof s.id === 'string' || typeof s.id === 'number') ? String(s.id).replace(/[^\w.\-]/g, '').slice(0, 40) : '';
const accion = typeof s.accion === 'string' ? s.accion.toUpperCase() : '';
if (!id || !ACCIONES.includes(accion)) {
    return [resp(id || null, accion || null, 'RECHAZADA', `solicitud no válida: se necesita id y acción (${ACCIONES.join(' / ')})`),
            evento(`Solicitud del MES rechazada: falta el id o la acción no es ${ACCIONES.join(' / ')}`), null];
}
const previa = scada.solicitud;
if (previa && previa.id === id) return null;                 // reenvío de la misma solicitud
const salida = [];
if (previa) salida.push(resp(previa.id, previa.accion, 'REEMPLAZADA', `llegó la solicitud ${id}`));
scada.solicitud = { id, accion, motivo: s.motivo ? limpio(s.motivo, 140) : '', desde: ahora };
global.set('scada', scada);
node.status({ fill: 'yellow', shape: 'dot', text: `${accion} · ${id} · espera al operador` });
return [salida.length ? salida : null,
        evento(`El MES solicita ${accion === 'PARO' ? 'PARO de la línea' : 'CIERRE DE TURNO'} (${id})${scada.solicitud.motivo ? ': ' + scada.solicitud.motivo : ''} · espera la decisión del operador`),
        { payload: 'render' }];
