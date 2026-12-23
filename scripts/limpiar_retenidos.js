// Borra del broker lo que el simulador dejó retenido, publicando directamente por MQTT (sin pasar por Node-RED, que
// puede tener contraseña). La lista es la MISMA de la función «Limpiar retenidos» del flujo (node-red/flows.json).
// Lo usa iniciar.ps1 al pasar del simulador al modo real, con el SCADA todavía cerrado. Uso: node scripts/limpiar_retenidos.js
'use strict';
const fs = require('fs');
const path = require('path');
const raiz = path.resolve(__dirname, '..');

const flows = JSON.parse(fs.readFileSync(path.join(raiz, 'node-red', 'flows.json'), 'utf8'));
const nodo = flows.find((n) => n.id === 'apm.00.flim');
const mensajes = new Function('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', nodo.func)({}, { status() {} }, null, null, null, null, null)[0];

let mqtt = null;
for (const r of [path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'node-red', 'node_modules', 'mqtt'), 'mqtt']) {
    try { mqtt = require(r); break; } catch (e) { /* siguiente */ }
}
if (!mqtt) { console.error('No encuentro la librería «mqtt» (viene con Node-RED).'); process.exit(1); }

const opciones = { clientId: 'apm-limpieza-' + process.pid, reconnectPeriod: 0, connectTimeout: 8000 };
try {
    const c = JSON.parse(fs.readFileSync(process.env.APM_CLAVES_MQTT || path.join(raiz, 'mqtt.local.json'), 'utf8').replace(/^﻿/, ''));
    if (c.activo) { opciones.username = 'scada'; opciones.password = String(c.usuarios.scada); }
} catch (e) { if (e.code !== 'ENOENT') { console.error('No se entiende mqtt.local.json: ' + e.message); process.exit(1); } }

const fallar = (texto) => { console.error('No se pudieron borrar los retenidos: ' + texto); process.exit(1); };
const cliente = mqtt.connect(`mqtt://127.0.0.1:${process.env.APM_PUERTO_MQTT || '1883'}`, opciones);
const plazo = setTimeout(() => fallar('el broker no respondió a tiempo'), 15000);
cliente.on('error', (e) => fallar(e.message));
cliente.on('connect', async () => {
    try {
        for (const m of mensajes) await cliente.publishAsync(m.topic, '', { retain: true, qos: 1 });
        await cliente.endAsync();
        clearTimeout(plazo);
        console.log(`${mensajes.length} tópicos limpiados`);
        process.exit(0);
    } catch (e) { fallar(e.message); }
});
