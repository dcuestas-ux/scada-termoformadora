// Prepara los archivos de entrega del Portátil 3 en la carpeta entrega/. Uso: node scripts/preparar_entrega.js
//   <equipo>_Portatil3.json  el flujo de Node-RED sin el simulador, revisado: sin conexiones rotas ni datos privados
//   <equipo>.txt             equipo, responsables y enlace al video. Se crea una sola vez: nunca pisa lo que usted escriba
// Volver a ejecutarlo después de cualquier cambio en el SCADA, para que el .json sea el de la versión que se muestra.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const EQUIPO = 'Equipo 5 · IntegraMotion';
const PREFIJO = 'Equipo5_IntegraMotion';
const SIMULADOR = 'apm.t90';
const raiz = path.resolve(__dirname, '..');
const dir = path.join(raiz, 'entrega');

// 1 · flujo recién generado, en modo real
execFileSync(process.execPath, [path.join(raiz, 'tools', 'generar_flujo.js')], { stdio: 'pipe' });
const todo = JSON.parse(fs.readFileSync(path.join(raiz, 'node-red', 'flows.json'), 'utf8'));

// 2 · sin el simulador (sus nodos y las referencias que otros guardan hacia ellos)
const fuera = new Set(todo.filter((n) => n.id === SIMULADOR || n.z === SIMULADOR).map((n) => n.id));
const flujo = todo.filter((n) => !fuera.has(n.id)).map((n) => {
    const m = Object.assign({}, n);
    if (Array.isArray(m.links)) m.links = m.links.filter((id) => !fuera.has(id));
    if (Array.isArray(m.wires)) m.wires = m.wires.map((p) => p.filter((id) => !fuera.has(id)));
    if (Array.isArray(m.scope)) m.scope = m.scope.filter((id) => !fuera.has(id));
    return m;
});

// 3 · revisiones. Si alguna falla no se escribe el .json
const fallos = [];
const ids = new Set(flujo.map((n) => n.id));
for (const n of flujo) {
    // en el nodo del broker, «broker» es la dirección (localhost), no una referencia a otro nodo
    const campos = ['z', 'broker', 'group', 'page', 'ui', 'theme'].filter((k) => !(k === 'broker' && n.type === 'mqtt-broker'));
    const refs = [].concat((n.wires || []).flat(), n.links || [], n.scope || [], campos.map((k) => n[k]).filter(Boolean));
    for (const r of refs) if (typeof r === 'string' && !ids.has(r)) fallos.push(`conexión rota: ${n.id} → ${r}`);
    if (n.credentials) fallos.push('un nodo lleva credenciales: ' + n.id);
}
const pestanas = flujo.filter((n) => n.type === 'tab');
for (const t of pestanas) if (!t.label.startsWith('APM-SCADA ·')) fallos.push('pestaña ajena al reto: ' + t.label);

const texto = JSON.stringify(flujo, null, 4) + '\n';
const leerJson = (f) => { try { return JSON.parse(fs.readFileSync(path.join(raiz, f), 'utf8').replace(/^﻿/, '')); } catch (e) { return null; } };
const correo = leerJson('correo.local.json') || {}, claves = (leerJson('mqtt.local.json') || {}).usuarios || {};
// secretos y datos personales de este equipo: se buscan sin mostrarlos nunca
const secretos = [correo.contrasena, String(correo.contrasena || '').replace(/\s+/g, ''), correo.usuario, ...String(correo.para || '').split(/[,;]/), ...String(correo.copia || '').split(/[,;]/), ...Object.values(claves)]
    .map((s) => String(s || '').trim()).filter((s) => s.length >= 6);
if (secretos.some((s) => texto.includes(s) || texto.includes(JSON.stringify(s).slice(1, -1)))) fallos.push('el flujo contiene el correo, su contraseña o una clave del broker');
const sospechas = [[/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/, 'una dirección de correo'], [/[Cc]:[\\/]{1,2}Users[\\/]/, 'una ruta de este equipo'],
    [/\b(192\.168|10\.\d{1,3})\.\d{1,3}\.\d{1,3}\b/, 'una dirección de red privada']];
for (const [patron, que] of sospechas) { const m = patron.exec(texto); if (m) fallos.push(`el flujo contiene ${que}`); }

if (fallos.length) { console.error('NO se generó el .json:\n  - ' + [...new Set(fallos)].slice(0, 12).join('\n  - ')); process.exit(1); }

fs.mkdirSync(dir, { recursive: true });
const rutaJson = path.join(dir, PREFIJO + '_Portatil3.json');
fs.writeFileSync(rutaJson, texto, 'utf8');

const rutaTxt = path.join(dir, PREFIJO + '.txt');
const nuevo = !fs.existsSync(rutaTxt);
if (nuevo) {
    fs.writeFileSync(rutaTxt, ['APM 2026-2 - Reto de Comunicaciones Industriales', '', 'Equipo: ' + EQUIPO, '', 'Responsables:',
        '- Portátil 1 (Siemens NX, PLC Allen-Bradley y Node-RED): [NOMBRE COMPLETO DEL RESPONSABLE DEL PORTÁTIL 1]',
        '- Portátil 2 (robot ABB, RobotStudio y Node-RED): [NOMBRE COMPLETO DEL RESPONSABLE DEL PORTÁTIL 2]',
        '- Portátil 3 (SCADA en Node-RED Dashboard): [NOMBRE COMPLETO DEL RESPONSABLE DEL PORTÁTIL 3]', '',
        'Video: [ENLACE DE YOUTUBE]', ''].join('\r\n'), 'utf8');
}

console.log(`OK  ${path.relative(raiz, rutaJson)}`);
console.log(`    ${flujo.length} nodos · ${pestanas.length} pestañas APM-SCADA (sin el simulador) · sin conexiones rotas, correos, claves ni rutas de este equipo`);
console.log(`OK  ${path.relative(raiz, rutaTxt)}${nuevo ? ' (creado)' : ' (ya existía: no se tocó)'}`);
const pendientes = fs.readFileSync(rutaTxt, 'utf8').match(/\[[^\]]+\]/g) || [];
if (pendientes.length) console.log('FALTA completar en el .txt:\n  - ' + pendientes.join('\n  - '));
else console.log('    El .txt no tiene huecos por completar');
