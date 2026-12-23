// BANDEJA DE SALIDA AL MES. El nodo MQTT de Node-RED descarta en silencio lo que se publica sin conexión con el broker.
// Por eso el informe de turno (JSON y B2MML) y el cierre de cada orden pasan por aquí: si no hay broker se guardan (en
// disco: informes/pendientes_mes.json) y se publican en orden cuando vuelve. Todo lo demás pasa sin cambios.
// Antes de publicar lo pendiente se espera unos segundos: el MES tarda en volver a conectarse y, si el broker se reinició,
// solo conservaría el último de cada tópico para quien aún no esté conectado.
// Entradas: lo que va al MES · topic 'bandeja.tick' cada segundo
// Salidas: 1 MQTT · 2 bitácora
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const REGISTROS = {
    'apm/mes/turno': (p) => 'el informe del turno ' + ((p && p.id) || ''),
    'apm/mes/orden/cierre': (p) => 'el cierre de la orden ' + ((p && p.id) || ''),
    'apm/mes/b2mml/desempeno': null                       // el mismo informe en B2MML: viaja igual, sin aviso aparte
};
const inf = global.get('informes');
const disco = !!(inf && inf.leerPendientes);
let cola = global.get('bandejaMes');
if (!cola) { cola = disco ? inf.leerPendientes() : []; global.set('bandejaMes', cola); }
const guardar = () => {
    global.set('bandejaMes', cola);
    try { if (disco) inf.guardarPendientes(cola); } catch (e) { node.warn('No pude guardar los pendientes del MES en disco: ' + e.message); }
};
const evento = (mensaje, tipo) => ({ payload: { sistema: 'MES', tipo: tipo || 'ENLACE', mensaje } });
const pintar = () => node.status(cola.length ? { fill: 'yellow', shape: 'ring', text: cola.length + ' pendiente(s) de envío' }
                                             : { fill: 'green', shape: 'dot', text: 'sin pendientes' });

const mes = scada.brokerMes || scada.broker;          // por internet, el MES tiene su propio broker (el de este PC)
if (msg.topic === 'bandeja.tick') {
    pintar();
    if (!cola.length || !mes.conectado || Date.now() - (mes.ts || 0) < cfg.bandejaEsperaMs) return null;
    const p = cola.shift();                               // uno por segundo y en el orden en que se cerraron
    guardar(); pintar();
    return [{ topic: p.topic, payload: p.payload, qos: 1, retain: true }, p.que ? evento('Enviado al MES, que estaba pendiente: ' + p.que) : null];
}

if (!Object.prototype.hasOwnProperty.call(REGISTROS, msg.topic)) return [msg, null];
// con algo pendiente, lo nuevo espera detrás: así no llega antes que lo viejo
if (mes.conectado && !cola.length) return [Object.assign({}, msg, { qos: 1, retain: true }), null];
const que = REGISTROS[msg.topic] ? REGISTROS[msg.topic](msg.payload).trim() : null;
cola.push({ topic: msg.topic, payload: msg.payload, que, ts: Date.now() });
if (cola.length > 200) cola.splice(0, cola.length - 200);
guardar(); pintar();
return [null, que ? evento('Queda pendiente de envío al MES (sin conexión con el broker): ' + que, 'ALARMA') : null];
