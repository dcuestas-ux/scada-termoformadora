// Conexión del propio SCADA con el broker, a partir del estado de los nodos mqtt in.
// Salidas: 1 refrescar panel · 2 evento de bitácora
const scada = global.get('scada');
if (!scada) return null;
const conectado = !!(msg.status && msg.status.fill === 'green');
if (scada.broker.conectado === conectado) return null;
scada.broker = { conectado, ts: Date.now() };
const donde = (global.get('config') || {}).brokerInternet;
global.set('scada', scada);
return [
    { payload: 'render' },
    { payload: { sistema: 'SCADA', tipo: conectado ? 'ENLACE' : 'ALARMA',
                 mensaje: (conectado ? 'Conectado al broker MQTT' : 'Conexión con el broker perdida') + (donde ? ` · público de internet (${donde})` : '') } }
];
