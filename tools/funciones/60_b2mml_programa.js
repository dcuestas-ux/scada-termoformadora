// MES → SCADA en B2MML · convierte el OperationsSchedule en órdenes del SCADA. Cada una entra por la MISMA puerta que
// las órdenes en JSON («Orden de producción»): mismas validaciones, misma cola y el mismo acuse en apm/mes/orden/estado.
// Entrada: el XML ya leído por el nodo «xml», o el error de lectura que entrega el nodo «catch».
// Salidas: 1 órdenes (una por mensaje) · 2 acuse(s) al MES (MQTT) · 3 bitácora
const b2mml = global.get('b2mml');
const ts = new Date(Date.now()).toISOString();
const evento = (mensaje) => ({ payload: { sistema: 'MES', tipo: 'OPERACIÓN', mensaje } });
const acuse = (id, motivos) => ({ topic: 'apm/mes/orden/estado', retain: false, qos: 1, payload: { id, estado: 'RECHAZADA', formato: 'B2MML', motivos, ts } });
if (!b2mml) return [null, acuse(null, ['el SCADA no tiene cargado el módulo B2MML']), evento('Programa B2MML sin atender: falta el módulo B2MML')];
if (msg.error) {
    return [null, acuse(null, ['el XML no está bien formado']), evento('Programa B2MML rechazado: el XML no está bien formado')];
}
const r = b2mml.programa(msg.payload);
if (r.error) {
    node.status({ fill: 'red', shape: 'ring', text: r.error });
    return [null, acuse(r.id, [r.error]), evento('Programa B2MML rechazado: ' + r.error)];
}
const limpio = (t) => String(t === null || t === undefined ? '' : t).replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 60);
const acuses = r.rechazadas.map((x) => acuse(x.id ? limpio(x.id) : null, x.motivos.map((m) => limpio(m) === m ? m : m.replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 200))));
const eventos = [evento(`Programa B2MML ${limpio(r.id) || '(sin ID)'} recibido: ${r.ordenes.length} orden(es) para revisar` +
    (r.rechazadas.length ? ` · ${r.rechazadas.length} rechazada(s): ${r.rechazadas.map((x) => limpio(x.id || '(sin ID)') + ' (' + limpio(x.motivos[0]) + ')').join('; ')}` : ''))];
node.status({ fill: r.rechazadas.length ? 'yellow' : 'green', shape: 'dot', text: `${r.ordenes.length} orden(es) · ${r.rechazadas.length} rechazada(s)` });
return [r.ordenes.map((o) => ({ topic: 'apm/mes/orden', payload: o })), acuses.length ? acuses : null, eventos];
