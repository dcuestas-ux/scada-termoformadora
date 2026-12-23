// Cada 10 s: una solicitud del MES que el operador no atiende en 5 min vence (el MES se entera).
// Salidas: 1 respuesta al MES · 2 bitácora · 3 refrescar panel
const scada = global.get('scada');
if (!scada || !scada.solicitud) return null;
const VENCE_MS = 5 * 60 * 1000;
const ahora = Date.now();
const s = scada.solicitud;
if (ahora - s.desde < VENCE_MS) return null;
scada.solicitud = null;
global.set('scada', scada);
return [
    { topic: 'apm/mes/solicitud/resp', retain: false, qos: 1,
      payload: { id: s.id, accion: s.accion, respuesta: 'VENCIDA', motivo: 'el operador no respondió en 5 min', ts: new Date(ahora).toISOString() } },
    { payload: { sistema: 'MES', tipo: 'OPERACIÓN', mensaje: `La solicitud del MES (${s.id}, ${s.accion}) venció sin respuesta del operador` } },
    { payload: 'render' }
];
