// MES → SCADA en B2MML · filtro ANTES de leer el XML (entrada no confiable).
// Tópico apm/mes/b2mml/programa: un OperationsSchedule. NO debe ir retenido: al reconectar volvería a encolar
// órdenes que ya se hicieron.
// Salidas: 1 al lector de XML · 2 acuse al MES (MQTT) · 3 bitácora
const rechazar = (motivo) => {
    node.status({ fill: 'red', shape: 'ring', text: motivo });
    return [null, { topic: 'apm/mes/orden/estado', retain: false, qos: 1, payload: { id: null, estado: 'RECHAZADA', formato: 'B2MML', motivos: [motivo], ts: new Date(Date.now()).toISOString() } },
            { payload: { sistema: 'MES', tipo: 'OPERACIÓN', mensaje: 'Programa B2MML rechazado: ' + motivo } }];
};
if (msg.retain === true) return rechazar('el programa llegó retenido en el broker; publíquelo sin retener');
const texto = Buffer.isBuffer(msg.payload) ? msg.payload.toString('utf8') : msg.payload;
if (typeof texto !== 'string' || !texto.trim()) return rechazar('el mensaje no es un documento XML');
if (texto.length > 200000) return rechazar('el documento pasa de 200 kB');
if (/<!DOCTYPE|<!ENTITY/i.test(texto)) return rechazar('no se aceptan documentos con DOCTYPE ni entidades propias');
const limpio = texto.replace(/^﻿/, '').trim();
if (limpio[0] !== '<') return rechazar('el mensaje no es un documento XML');
msg.payload = limpio;
return [msg, null, null];
