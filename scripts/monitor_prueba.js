// MONITOR DE LA PRUEBA con P1 y P2: escucha el broker y dice, en vivo, qué llega, qué falta de lo que pide la entrega y qué
// hay que corregir. SOLO ESCUCHA: no publica nada, no manda START ni STOP. Se usa junto al SCADA.
//   node scripts/monitor_prueba.js                 (o doble clic en «Monitor de prueba.cmd»)
//   opciones: --host 127.0.0.1  --puerto 1883  --claves ruta/mqtt.local.json
// Ctrl+C para terminar. Deja un informe en pruebas/salida/prueba_<fecha>.md (se va guardando cada 10 s).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { crear } = require('./monitor_nucleo.js');

const raiz = path.resolve(__dirname, '..');
const opcion = (nombre, porDefecto) => { const i = process.argv.indexOf('--' + nombre); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : porDefecto; };
const host = opcion('host', '127.0.0.1'), puerto = Number(opcion('puerto', '1883'));
const rutaClaves = opcion('claves', path.join(raiz, 'mqtt.local.json'));
const enEstePc = ['127.0.0.1', 'localhost', '::1'].includes(host) && !process.argv.includes('--internet');

let mqtt = null;
for (const r of [path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'node-red', 'node_modules', 'mqtt'), 'mqtt']) {
    try { mqtt = require(r); break; } catch (e) { /* siguiente */ }
}
if (!mqtt) { console.error('No encuentro la librería «mqtt» (viene con Node-RED instalado en este equipo).'); process.exit(1); }

let opciones = { clientId: 'apm-monitor-' + process.pid, reconnectPeriod: 2000, connectTimeout: 5000 };
let usuario = 'sin usuario';
try {
    if (!enEstePc) throw Object.assign(new Error('broker de fuera: sin claves'), { code: 'ENOENT' });
    const c = JSON.parse(fs.readFileSync(rutaClaves, 'utf8').replace(/^﻿/, ''));
    if (c.activo) { opciones.username = 'monitor'; opciones.password = String(c.usuarios.monitor); usuario = 'usuario «monitor»'; }
} catch (e) { if (e.code !== 'ENOENT') console.error('No se entiende ' + rutaClaves + ': ' + e.message); }

const monitor = crear(raiz);
const inicio = new Date();
const dos = (n) => String(n).padStart(2, '0');
const salida = path.join(raiz, 'pruebas', 'salida');
fs.mkdirSync(salida, { recursive: true });
const rutaInforme = path.join(salida, `prueba_${inicio.getFullYear()}${dos(inicio.getMonth() + 1)}${dos(inicio.getDate())}-${dos(inicio.getHours())}${dos(inicio.getMinutes())}.md`);

// direcciones de este PC en la red: la que hay que darles a P1 y P2 (las de máquinas virtuales no sirven)
const direcciones = () => Object.entries(os.networkInterfaces())
    .flatMap(([nombre, lista]) => (lista || []).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => ({ nombre, ip: a.address })))
    .filter((a) => !/virtual|vmware|vethernet|vbox|hyper-v|wsl|loopback/i.test(a.nombre) && !a.ip.startsWith('192.168.56.'))
    .sort((a, b) => (/wi-?fi/i.test(b.nombre) ? 1 : 0) - (/wi-?fi/i.test(a.nombre) ? 1 : 0));

// ¿el SCADA está abierto y en qué modo? Si el simulador está encendido, los mensajes NO son de P1 y P2
// El modo sale de la marca que deja iniciar.ps1; el panel responde sin contraseña (las funciones de administración no)
let modoScada = 'comprobando…';
function revisarScada() {
    const pedir = http.get({ host: '127.0.0.1', port: 1881, path: '/dashboard/scada', timeout: 4000 }, (r) => {
        r.resume();
        let marca = '';
        try { marca = fs.readFileSync(path.join(raiz, 'node-red', '.modo'), 'utf8').trim(); } catch (e) { marca = ''; }
        modoScada = r.statusCode !== 200 ? 'no responde bien' : (marca === 'simulador' ? 'SIMULADOR' : (marca === 'real' ? 'REAL' : 'desconocido'));
    });
    pedir.on('timeout', () => pedir.destroy());
    pedir.on('error', () => { modoScada = 'CERRADO'; });
}

let conectado = false, errorBroker = '';
const cliente = mqtt.connect(`mqtt://${host}:${puerto}`, opciones);
cliente.on('connect', () => { conectado = true; errorBroker = ''; cliente.subscribe(enEstePc ? '#' : ['apm/#', 'integramotion5/#'], { qos: 0 }); });   // en un broker público, solo lo del reto
cliente.on('close', () => { conectado = false; });
cliente.on('error', (e) => { errorBroker = e.message; });
cliente.on('message', (topic, payload, paquete) => {
    try { monitor.mensaje(topic, payload, paquete.retain, Date.now()); } catch (e) { errorBroker = 'no se pudo leer «' + topic + '»: ' + e.message; }
});

function cabecera() {
    const ips = direcciones();
    const l = [`PRUEBA CON P1 Y P2 · línea E16 · ${new Date().toLocaleTimeString('es-CO', { hourCycle: 'h23' })}`,
        `Broker ${host}:${puerto} (${usuario}): ${conectado ? 'conectado' : 'SIN CONEXIÓN ' + errorBroker}`,
        !enEstePc ? `P1 y P2 usan este mismo broker: ${host}  puerto ${puerto}` : 'Dirección para P1 y P2: ' + (ips.length ? ips.map((a) => `${a.ip} (${a.nombre})`).join(' · ') + `  puerto ${puerto}` : 'este PC no está en ninguna red')];
    if (modoScada === 'SIMULADOR') l.push('*** EL SCADA ESTÁ EN MODO SIMULADOR: lo que ve abajo NO es de P1 ni de P2. Abra «Iniciar SCADA.cmd» ***');
    else if (modoScada === 'CERRADO') l.push('*** El SCADA está cerrado: abra «Iniciar SCADA.cmd» (sin él no hay botones START/STOP) ***');
    else l.push(`SCADA: modo ${modoScada}${monitor.estado.scada === false ? ' · el broker lo ve desconectado' : ''}`);
    return l;
}

const guardar = () => { try { fs.writeFileSync(rutaInforme, monitor.informe(Date.now(), cabecera()), 'utf8'); } catch (e) { /* se reintenta */ } };
revisarScada();
setInterval(revisarScada, 15000);
setInterval(() => {
    monitor.avanzar(Date.now());
    const cuerpo = monitor.texto(Date.now(), cabecera()) + `\n\nSolo escucha: no envía órdenes. Informe: ${path.relative(raiz, rutaInforme)} · Ctrl+C para terminar`;
    if (process.stdout.isTTY) process.stdout.write('\x1b[2J\x1b[3J\x1b[H' + cuerpo + '\n');
}, 1000);
setInterval(guardar, 10000);
if (!process.stdout.isTTY) {                                   // sin consola (pruebas): un solo volcado al terminar
    const s = Number(opcion('segundos', '20'));
    setTimeout(() => { monitor.avanzar(Date.now()); guardar(); console.log(monitor.texto(Date.now(), cabecera())); console.log('\nInforme: ' + rutaInforme); process.exit(0); }, s * 1000);
}
process.on('SIGINT', () => { guardar(); console.log('\nInforme guardado en ' + rutaInforme); cliente.end(true); process.exit(0); });
