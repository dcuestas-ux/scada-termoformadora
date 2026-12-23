// Recepción: tópico apm/<sis>/<clase>[/<nombre>] → mensaje interno uniforme.
// Tolera los formatos que puedan traer P1 y P2: valor crudo o {v|valor|value: …}.
const [raiz, sis, clase, nombre] = String(msg.topic || '').split('/');
if (raiz !== 'apm' || !['nx', 'abb'].includes(sis)) return null;
if (clase === 'cmd') return null;                           // eco de nuestros propios comandos

let v = msg.payload;
if (Buffer.isBuffer(v)) v = v.toString();
if (v === '' || v === null || v === undefined) return null; // borrado de un retenido
if (typeof v === 'object' && !Array.isArray(v)) {
    if ('v' in v) v = v.v; else if ('valor' in v) v = v.valor; else if ('value' in v) v = v.value;
}
if (typeof v === 'string') {
    const s = v.trim();
    if (/^-?\d+(\.\d+)?$/.test(s)) v = Number(s);
    else if (/^(true|false)$/i.test(s)) v = s.toLowerCase() === 'true';
    else v = s;
}
const ts = Date.now();
// «Retenido»: el broker lo tenía guardado y lo entrega al suscribirse o reconectar. No prueba que el equipo esté vivo.
const guardado = msg.retain === true ? { guardado: true } : {};

if (clase === 'tag' && nombre) {
    return { payload: { sis, clase: 'tag', nombre, valor: v, ts, ...guardado } };
}
if (clase === 'estado') {
    return { payload: { sis, clase: 'estado', valor: normalizarEstado(v), crudo: v, ts, ...guardado } };
}
if (clase === 'online') {
    return { payload: { sis, clase: 'online', valor: (v === 1 || v === true || v === 'online'), ts, ...guardado } };
}
return null;

function normalizarEstado(x) {
    if (x === true || x === 1) return 'EN_MARCHA';
    if (x === false || x === 0) return 'DETENIDO';
    const s = String(x).toUpperCase().replace(/\s+/g, '_');
    if (['EN_MARCHA', 'MARCHA', 'RUN', 'RUNNING', 'START', 'STARTED', 'ON'].includes(s)) return 'EN_MARCHA';
    if (['DETENIDO', 'PARADO', 'STOP', 'STOPPED', 'OFF', 'IDLE'].includes(s)) return 'DETENIDO';
    if (['FALLA', 'FALLO', 'FAULT', 'ERROR', 'ALARM', 'ALARMA', 'EMERGENCIA', 'ESTOP'].includes(s)) return 'FALLA';
    return s;
}
