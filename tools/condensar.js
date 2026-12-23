// SCADA CONDENSADO: todo el flujo en UNA pestaña y con UNA sola función («Motor del SCADA»), como un .json para importar.
// No se reescribe la lógica: el motor lleva el código de cada función del proyecto tal cual y reparte los mensajes por las
// mismas conexiones del flujo original. Las pantallas (ui-template) y los nodos que hablan con el exterior se conservan.
// La fuente sigue siendo tools/: este .json se genera, no se edita a mano.
//   node tools/condensar.js            → entrega/SCADA_Portatil3_condensado.json   (equipos por internet, MES en este PC)
//   node tools/condensar.js --local    → el mismo, con los equipos en el Mosquitto de este PC
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const raiz = path.resolve(__dirname, '..');
const LOCAL = process.argv.includes('--local');

// 1 · flujo completo recién generado, en una copia aparte (no toca node-red/ del proyecto ni lleva correo ni claves)
const copia = fs.mkdtempSync(path.join(os.tmpdir(), 'apm-condensar-'));
fs.mkdirSync(path.join(copia, 'node-red'));
fs.cpSync(path.join(raiz, 'tools'), path.join(copia, 'tools'), { recursive: true });
fs.copyFileSync(path.join(raiz, 'node-red', 'b2mml.js'), path.join(copia, 'node-red', 'b2mml.js'));
execFileSync(process.execPath, [path.join(copia, 'tools', 'generar_flujo.js'), ...(LOCAL ? [] : ['--por-internet'])],
    { env: Object.assign({}, process.env, { APM_CLAVES_MQTT: path.join(copia, 'no_hay.json') }), stdio: 'pipe' });
const todo = JSON.parse(fs.readFileSync(path.join(copia, 'node-red', 'flows.json'), 'utf8'));
fs.rmSync(copia, { recursive: true, force: true });

const nodos = todo.filter((n) => n.id !== 'apm.t90' && n.z !== 'apm.t90');

// CONVIVIR con el flujo del Portátil 1 en el MISMO Node-RED. El Dashboard 2.0 solo admite una «ui-base»: con dos no abre
// ningún panel. Por eso se usa la misma (mismo identificador y mismos datos que la de ese flujo; al importar, Node-RED ve
// que ya existe), nuestra página de operación va en /e16 (la suya es /scada) y nuestros estilos van solo en nuestras páginas.
const BASE_COMUN = { id: 'pc3base000000001', type: 'ui-base', name: 'Lácteos Fúquene · SCADA', path: '/dashboard', includeClientData: true,
    acceptsClientConfig: ['ui-notification', 'ui-control'], showPathInSidebar: false, navigationStyle: 'none', titleBarStyle: 'hidden' };
const baseVieja = nodos.find((n) => n.type === 'ui-base');
const idViejo = baseVieja.id;
for (const n of nodos) if (n.ui === idViejo) n.ui = BASE_COMUN.id;
nodos[nodos.indexOf(baseVieja)] = BASE_COMUN;
const operacion = nodos.find((n) => n.type === 'ui-page' && n.path === '/scada');
if (!operacion) throw new Error('no encuentro la página de operación');
operacion.path = '/e16';
let enlaces = 0;
for (const n of nodos) if (n.type === 'ui-template' && typeof n.format === 'string' && n.format.includes("ruta: '/scada' }")) { n.format = n.format.split("ruta: '/scada' }").join("ruta: '/e16' }"); enlaces++; }
if (!enlaces) throw new Error('no encontré el enlace a Operación en la barra');
for (const e of nodos.filter((n) => n.type === 'ui-template' && n.templateScope === 'site:style')) {
    nodos.splice(nodos.indexOf(e), 1);
    for (const p of nodos.filter((n) => n.type === 'ui-page')) nodos.push(Object.assign({}, e, { id: e.id + '.' + p.id.split('.').pop(), name: 'Estilos · ' + p.name, templateScope: 'page:style', page: p.id, group: '', ui: '' }));
}
const porId = new Map(nodos.map((n) => [n.id, n]));
const deTipo = (t) => nodos.filter((n) => n.type === t);
const funciones = deTipo('function');
const esFuncion = (id) => porId.has(id) && porId.get(id).type === 'function';

// 2 · el grafo: a dónde va cada salida, ya sin «link in / link out» ni nodos de depuración
function destinos(id, visto = new Set()) {
    const n = porId.get(id);
    if (!n || n.type === 'debug') return [];
    if (n.type === 'link in') return n.wires.flat().flatMap((d) => destinos(d, visto));
    if (n.type === 'link out') {
        if (visto.has(id)) return [];
        visto.add(id);
        return (n.links || []).flatMap((d) => destinos(d, visto));
    }
    return [id];
}
const salidasDe = (n) => (n.wires || []).map((puerto) => puerto.flatMap((d) => destinos(d)));

// 3 · externos: lo que sigue siendo un nodo de verdad
const PANTALLAS = deTipo('ui-template').filter((n) => !/:style$/.test(n.templateScope || ''));
const ESTILOS = deTipo('ui-template').filter((n) => /:style$/.test(n.templateScope || ''));
const PASO = [...deTipo('delay'), ...deTipo('xml')];                 // reciben del motor y le devuelven
const CORREO = deTipo('e-mail');
const SALIDAS_MQTT = deTipo('mqtt out');
const RESPUESTAS = deTipo('http response');
const brokers = [...new Set(deTipo('mqtt in').concat(SALIDAS_MQTT).map((n) => n.broker))];

// puertos de salida del motor, en orden
const PUERTOS = [];
const puerto = (clave, nombre) => { PUERTOS.push({ clave, nombre }); return PUERTOS.length - 1; };
const PUERTO_DE = {};
for (const b of brokers) { const p = puerto('mqtt:' + b); for (const n of SALIDAS_MQTT.filter((x) => x.broker === b)) PUERTO_DE[n.id] = p; }
for (const n of PANTALLAS.concat(PASO, CORREO)) PUERTO_DE[n.id] = puerto(n.id);
const pHttp = puerto('http');
for (const n of RESPUESTAS) PUERTO_DE[n.id] = pHttp;

// lo que cada nodo de salida le pone al mensaje (la configuración del nodo original manda sobre el mensaje)
const AJUSTES = {};
for (const n of SALIDAS_MQTT) AJUSTES[n.id] = { topic: n.topic || '', qos: n.qos === '' ? '' : Number(n.qos), retain: n.retain === '' ? '' : String(n.retain) === 'true' };

// 4 · entradas: cómo reconoce el motor de dónde viene cada mensaje
const GRAFO = {};
for (const f of funciones) GRAFO[f.id] = salidasDe(f);
const ENTRADAS = {};                                                 // origen externo → destinos
for (const n of PASO.concat(CORREO, deTipo('status'), deTipo('catch'), deTipo('http in'), deTipo('ui-button'), PANTALLAS)) ENTRADAS[n.id] = salidasDe(n).flat();

// mqtt: se reconoce por el tópico y el broker de la suscripción original
const SUSCRIPCIONES = deTipo('mqtt in').map((n) => ({ broker: n.broker, filtro: n.topic, destinos: salidasDe(n).flat() })).filter((s) => s.destinos.length);

// relojes: uno por intervalo; cada destino recibe el mensaje con el tópico que traía su reloj original
const relojes = { inicio: [], cada1: [], cada10: [], limpiar: [] };
for (const n of deTipo('inject')) {
    const grupo = String(n.repeat) === '1' ? 'cada1' : String(n.repeat) === '10' ? 'cada10' : n.once ? 'inicio' : 'limpiar';
    if (n.id === 'apm.00.ini') continue;                             // la inicialización va en el arranque del motor
    for (const d of salidasDe(n).flat()) relojes[grupo].push({ destino: d, topic: n.topic || '' });
}

// pantallas y botones: se agrupan por destino; un nodo «change» por grupo marca de dónde viene
const grupos = new Map();
for (const n of PANTALLAS.concat(deTipo('ui-button'))) {
    const d = ENTRADAS[n.id];
    if (!d.length) continue;
    const clave = d.join('+');
    if (!grupos.has(clave)) grupos.set(clave, { destinos: d, nodos: [] });
    grupos.get(clave).nodos.push(n.id);
}
const NOMBRE_GRUPO = (g) => g.destinos.map((d) => (porId.get(d) || {}).name || d).join(' + ').replace(/Control de acceso · /g, '');
const ORIGENES = {};
[...grupos.values()].forEach((g, i) => { g.marca = 'ui' + (i + 1); ORIGENES[g.marca] = g.destinos; });
const ESTADOS = Object.fromEntries(deTipo('status').map((n) => [n.id, { alcance: n.scope, destinos: ENTRADAS[n.id] }]));
const CAPTURA = deTipo('catch').flatMap((n) => ENTRADAS[n.id]);
const RUTAS = Object.fromEntries(deTipo('http in').map((n) => [n.url, ENTRADAS[n.id]]));

// 5 · código del motor
const modulo = (nombre, archivo, extra) => `const ${nombre} = (function () {
    const module = { exports: {} }, exports = module.exports;
    const require = (n) => LIBS[n];${extra || ''}
${fs.readFileSync(path.join(raiz, 'node-red', archivo), 'utf8').replace(/\r\n/g, '\n')}
    return module.exports;
})();`;

const ini = porId.get('apm.00.fini');
const ARRANQUE = `// ═════════════ AJUSTES ═════════════
const CORREO_PARA = '';        // dirección que recibe el reporte de turno ('' = no se envía). Usuario y clave: en el nodo de correo
const CORREO_COPIA = '';
const CARPETA = 'SCADA_E16';   // dentro de su carpeta de usuario: ahí quedan informes/ y, si se crean, usuarios.local.json

// ═════════════ piezas que en el proyecto van en archivos aparte ═════════════
const LIBS = { fs, os, path, child_process, crypto };   // las librerías de la pestaña «Setup» de este nodo
const raizDatos = path.join(os.homedir(), CARPETA);
${modulo('modB2mml', 'b2mml.js')}
${modulo('modInformes', 'informes.js')}
${modulo('modAcceso', 'acceso.js', `
    const __dirname = LIBS.path.join(LIBS.os.homedir(), CARPETA, 'node-red');`)}
const correo = { habilitado: !!CORREO_PARA, para: CORREO_PARA, copia: CORREO_COPIA };
if (!global.get('b2mml')) global.set('b2mml', modB2mml);
if (!global.get('informes')) global.set('informes', modInformes(raizDatos));
if (!global.get('acceso')) global.set('acceso', modAcceso.abrir(modAcceso.rutaPorDefecto));
if (!global.get('correo')) global.set('correo', correo);
if (!global.get('leerCorreo')) global.set('leerCorreo', () => correo);

// ═════════════ configuración del SCADA (función «Inicializar») ═════════════
${(ini.initialize || '').replace(/\r\n/g, '\n')}`;

const cuerpo = funciones.map((f) => `
// ─────────────────────────────────────────────────────────────────────────────
// ${(porId.get(f.z) || {}).label || ''}  ·  ${f.name}
F[${JSON.stringify(f.id)}] = function (msg, node, context, flow, global, env, RED) {
${f.func.replace(/\r\n/g, '\n')}
};`).join('\n');

const MOTOR = `// MOTOR DEL SCADA · Portátil 3. Una sola función con todo el SCADA.
// Cada bloque F["…"] es una función del proyecto, sin cambios; abajo está el reparto que las conecta.
// GENERADO por tools/condensar.js: para cambiar algo se edita el proyecto y se vuelve a generar.

const GRAFO = ${JSON.stringify(GRAFO)};
const SUSCRIPCIONES = ${JSON.stringify(SUSCRIPCIONES)};
const RELOJES = ${JSON.stringify(relojes)};
const ORIGENES = ${JSON.stringify(ORIGENES)};
const ESTADOS = ${JSON.stringify(ESTADOS)};
const CAPTURA = ${JSON.stringify(CAPTURA)};
const RUTAS = ${JSON.stringify(RUTAS)};
const PASO = ${JSON.stringify(Object.fromEntries(PASO.concat(CORREO).map((n) => [n.id, ENTRADAS[n.id]])))};
const PUERTO_DE = ${JSON.stringify(PUERTO_DE)};
const AJUSTES = ${JSON.stringify(AJUSTES)};
const SUB_ID = ${JSON.stringify(Object.fromEntries(brokers.map((b) => [b, 'cd.in.' + b])))};
const N_PUERTOS = ${PUERTOS.length};

let F = context.get('F');
if (!F) {
F = {};
${cuerpo}
    context.set('F', F);
}

const motor = node;
const cola = [];
const salidas = Array.from({ length: N_PUERTOS }, () => []);
let procesando = false;

// cada función cree que es su propio nodo: su memoria («context») va aparte
function entorno(id) {
    const memoria = {
        get: (k) => context.get(id + '|' + k),
        set: (k, v) => context.set(id + '|' + k, v)
    };
    const nodo = {
        id,
        status() {}, done() {}, log: (t) => motor.log(t),
        warn: (t) => motor.warn(id + ': ' + t),
        error: (t) => motor.error(id + ': ' + t),
        send(r) { repartir(id, r); if (!procesando) vaciar(true); }          // envíos que llegan después (generar el PDF)
    };
    return { nodo, memoria };
}

function enviar(destino, msg) {
    if (Object.prototype.hasOwnProperty.call(F, destino)) { cola.push([destino, msg]); return; }
    const p = PUERTO_DE[destino];
    if (p === undefined) return;
    const a = AJUSTES[destino];
    if (a) {
        if (a.topic) msg.topic = a.topic;
        if (a.qos !== '') msg.qos = a.qos;
        if (a.retain !== '') msg.retain = a.retain;
    }
    if (PASO[destino]) msg._motor = destino;
    salidas[p].push(msg);
}

// las mismas reglas de Node-RED: un objeto va a la salida 1; en una lista, cada posición es una salida
function repartir(origen, r) {
    if (r === null || r === undefined) return;
    const porSalida = Array.isArray(r) ? r : [r];
    porSalida.forEach((contenido, i) => {
        const ds = (GRAFO[origen] || [])[i] || [];
        for (const m of [].concat(contenido)) {
            if (m === null || m === undefined || !ds.length) continue;
            ds.forEach((d, k) => enviar(d, k === ds.length - 1 ? m : RED.util.cloneMessage(m)));
        }
    });
}

function ejecutar(id, msg) {
    const e = entorno(id);
    try {
        const r = F[id](msg, e.nodo, e.memoria, flow, global, env, RED);
        repartir(id, r);
    } catch (x) {
        motor.error(id + ': ' + (x && x.stack ? x.stack : x));
    }
}

function vaciar(tarde) {
    procesando = true;
    let n = 0;
    while (cola.length) {
        const [id, m] = cola.shift();
        ejecutar(id, m);
        if (++n > 5000) { motor.error('demasiados mensajes en cadena: se descartan ' + cola.length); cola.length = 0; }
    }
    procesando = false;
    if (tarde && salidas.some((s) => s.length)) {
        const copia = salidas.map((s) => s.splice(0));
        motor.send(copia.map((s) => (s.length ? s : null)));
    }
}

const entregar = (ds, m) => ds.forEach((d, k) => enviar(d, k === ds.length - 1 ? m : RED.util.cloneMessage(m)));
const coincide = (filtro, tema) => {
    const f = filtro.split('/'), t = String(tema).split('/');
    for (let i = 0; i < f.length; i++) {
        if (f[i] === '#') return true;
        if (i >= t.length || (f[i] !== '+' && f[i] !== t[i])) return false;
    }
    return f.length === t.length;
};

// ── de dónde viene el mensaje ──
const marca = msg._motor, origen = msg.origen;
if (marca) {                                              // vuelve del limitador, del lector de XML o del correo
    delete msg._motor;
    if (msg.error) entregar(CAPTURA, msg); else entregar(PASO[marca] || [], msg);
} else if (msg.status && msg.status.source) {
    for (const [, s] of Object.entries(ESTADOS)) {
        const de = msg.status.source.id;
        const esCorreo = s.alcance.some((x) => x === 'apm.50.mail') && msg.status.source.type === 'e-mail';
        const esBroker = s.alcance.some((x) => x.startsWith('apm.')) && SUSCRIPCIONES.some((u) => SUB_ID[u.broker] === de && s.alcance.some((a) => (a.startsWith('apm.60.') ? u.filtro.startsWith('apm/mes/') : !u.filtro.startsWith('apm/mes/'))));
        if (esCorreo || esBroker) entregar(s.destinos, RED.util.cloneMessage(msg));
    }
} else if (msg.error && msg.error.source) {
    entregar(CAPTURA, msg);
} else if (msg.req && msg.res) {
    const ruta = msg.req.route && msg.req.route.path;
    entregar(RUTAS[ruta] || [], msg);
} else if (origen && RELOJES[origen]) {
    delete msg.origen;
    for (const r of RELOJES[origen]) enviar(r.destino, { _msgid: RED.util.generateId(), topic: r.topic, payload: Date.now() });
} else if (origen && ORIGENES[origen]) {
    delete msg.origen;
    entregar(ORIGENES[origen], msg);
} else if (typeof msg.topic === 'string' && msg.topic) {  // llegó por MQTT
    const delMes = msg.topic.startsWith('apm/mes/');
    let p = msg.payload;
    if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { /* texto tal cual, como «auto-detect» */ } }
    for (const u of SUSCRIPCIONES) {
        if (u.filtro.startsWith('apm/mes/') !== delMes || !coincide(u.filtro, msg.topic)) continue;
        const copia = RED.util.cloneMessage(msg);
        copia.payload = RED.util.cloneMessage({ v: p }).v;
        entregar(u.destinos, copia);
    }
}
vaciar(false);
return salidas.map((s) => (s.length ? s : null));
`;

// 6 · armar el .json: una pestaña
const Z = 'cd.tab';
const flujo = [];
const poner = (n) => { flujo.push(n); return n.id; };
const copiar = (n, extra) => Object.assign(JSON.parse(JSON.stringify(n)), extra);
poner({ id: Z, type: 'tab', label: 'SCADA · Línea E16 (condensado)', disabled: false, info:
    'Todo el SCADA del Portátil 3 en una pestaña. La lógica está en «Motor del SCADA»; los ajustes (correo) al comienzo de su pestaña «On Start».\n' +
    'Necesita @flowfuse/node-red-dashboard. Panel: /dashboard/e16. Puede estar en el mismo Node-RED que el flujo del Portátil 1 (el suyo sigue en /dashboard/scada):\n' +
    'al importar, si Node-RED avisa que la configuración «Lácteos Fúquene · SCADA» (ui-base) ya existe, NO la importe como copia.\n' +
    'Los informes quedan en la carpeta SCADA_E16 de su usuario.' });
// configuración (no se ve en el lienzo)
for (const t of ['mqtt-broker', 'ui-base', 'ui-theme', 'ui-page', 'ui-group']) for (const n of deTipo(t)) {
    const m = copiar(n);
    if (n.type === 'mqtt-broker' && n.id === 'apm.broker' && !LOCAL) m.clientid = '';
    poner(m);
}
ESTILOS.forEach((n, i) => poner(copiar(n, { z: Z, x: 1530, y: 80 + i * 50, wires: [[]] })));

poner({ id: 'cd.nota', type: 'comment', z: Z, name: 'SCADA E16 · entradas → Motor → pantallas y órdenes (abra la información de la pestaña)', info: '', x: 330, y: 40, wires: [] });
const MOTOR_ID = 'cd.motor';
let y = 100;
const paso = () => (y += 50);

// entradas MQTT: una por familia de tópicos
for (const b of brokers) {
    const filtros = [...new Set(SUSCRIPCIONES.filter((s) => s.broker === b).map((s) => s.filtro))];
    const familias = new Map();
    for (const f of filtros) { const k = f.split('/').slice(0, f.startsWith('integramotion5') ? 1 : 2).join('/') + '/#'; familias.set(k, true); }
    const nombreBroker = (porId.get(b) || {}).name || b;
    if (familias.size) {
        // un solo nodo por broker: se suscribe a las familias con una acción al arrancar
        const [primera, ...resto] = [...familias.keys()];
        poner({ id: SUB_ID_DE(b), type: 'mqtt in', z: Z, name: 'Entradas · ' + nombreBroker, topic: primera, qos: '1', datatype: 'auto-detect', broker: b, nl: false, rap: true, rh: 0, inputs: 0, x: 170, y: paso(), wires: [[MOTOR_ID]] });
        resto.forEach((f, i) => poner({ id: SUB_ID_DE(b) + '.' + i, type: 'mqtt in', z: Z, name: f, topic: f, qos: '1', datatype: 'auto-detect', broker: b, nl: false, rap: true, rh: 0, inputs: 0, x: 170, y: paso(), wires: [[MOTOR_ID]] }));
    }
}
function SUB_ID_DE(b) { return 'cd.in.' + b; }
// estado de la conexión de cada broker
poner({ id: 'cd.estado', type: 'status', z: Z, name: 'Estado de las conexiones', scope: flujo.filter((n) => n.type === 'mqtt in').map((n) => n.id).concat(CORREO.map((n) => n.id)), x: 170, y: paso(), wires: [[MOTOR_ID]] });
poner({ id: 'cd.captura', type: 'catch', z: Z, name: 'XML mal formado', scope: deTipo('xml').map((n) => n.id), uncaught: false, x: 170, y: paso(), wires: [[MOTOR_ID]] });
// relojes
const reloj = (id, nombre, marca, repeat, once, delay) => poner({ id, type: 'inject', z: Z, name: nombre, props: [{ p: 'payload' }, { p: 'origen', v: marca, vt: 'str' }],
    repeat, crontab: '', once, onceDelay: delay, topic: '', payload: '', payloadType: 'date', x: 170, y: paso(), wires: [[MOTOR_ID]] });
if (relojes.inicio.length) reloj('cd.inicio', 'Al arrancar', 'inicio', '', true, 2);
reloj('cd.r1', 'Cada segundo', 'cada1', '1', true, 5);
reloj('cd.r10', 'Cada 10 s', 'cada10', '10', true, 5);
reloj('cd.limpiar', 'Limpiar retenidos (a mano)', 'limpiar', '', false, 0.1);
// páginas de informes
for (const n of deTipo('http in')) poner(copiar(n, { z: Z, x: 170, y: paso(), wires: [[MOTOR_ID]] }));

// motor
const cables = PUERTOS.map(() => []);
poner({ id: MOTOR_ID, type: 'function', z: Z, name: 'Motor del SCADA (todo el SCADA)', func: MOTOR, outputs: PUERTOS.length, timeout: 0, noerr: 0,
    initialize: ARRANQUE, finalize: '', libs: ['fs', 'os', 'path', 'child_process', 'crypto'].map((m) => ({ var: m, module: m })), x: 520, y: 420, wires: cables });

// pantallas, a la derecha, en el orden del panel
let yp = 60;
const marcaDe = {};
for (const g of grupos.values()) for (const id of g.nodos) marcaDe[id] = g.marca;
for (const n of PANTALLAS) {
    const m = marcaDe[n.id];
    poner(copiar(n, { z: Z, x: 880, y: (yp += 50), wires: [m ? ['cd.' + m] : []] }));
    cables[PUERTO_DE[n.id]].push(n.id);
}
for (const n of deTipo('ui-button')) poner(copiar(n, { z: Z, x: 170, y: paso(), wires: [marcaDe[n.id] ? ['cd.' + marcaDe[n.id]] : []] }));
let yc = 80;
for (const g of grupos.values()) poner({ id: 'cd.' + g.marca, type: 'change', z: Z, name: 'de pantalla: ' + NOMBRE_GRUPO(g), rules: [{ t: 'set', p: 'origen', pt: 'msg', to: g.marca, tot: 'str' }],
    action: '', property: '', from: '', to: '', reg: false, x: 1230, y: (yc += 70), wires: [[MOTOR_ID]] });

// limitador, XML, correo, respuestas web y salidas MQTT
let ys = yp + 40;
for (const n of PASO) { poner(copiar(n, { z: Z, x: 880, y: (ys += 50), wires: [[MOTOR_ID]] })); cables[PUERTO_DE[n.id]].push(n.id); }
for (const n of CORREO) { poner(copiar(n, { z: Z, x: 880, y: (ys += 50), name: n.name || 'Correo del reporte', wires: [] })); cables[PUERTO_DE[n.id]].push(n.id); }
poner({ id: 'cd.http', type: 'http response', z: Z, name: 'Respuesta de las páginas de informes', statusCode: '', headers: {}, x: 880, y: (ys += 50), wires: [] });
cables[pHttp].push('cd.http');
for (const b of brokers) {
    const id = 'cd.out.' + b;
    poner({ id, type: 'mqtt out', z: Z, name: 'Publicar · ' + ((porId.get(b) || {}).name || b), topic: '', qos: '', retain: '', respTopic: '', contentType: '', userProps: '', correl: '', expiry: '', broker: b, x: 880, y: (ys += 50), wires: [] });
    cables[PUERTOS.findIndex((p) => p.clave === 'mqtt:' + b)].push(id);
}

// 7 · comprobaciones antes de escribir
const ids = new Set(flujo.map((n) => n.id));
const fallos = [];
const rotas = flujo.flatMap((n) => [].concat((n.wires || []).flat(), n.scope || [])).filter((x) => !ids.has(x));
if (rotas.length) fallos.push('conexiones rotas: ' + rotas.join());
for (const f of funciones) if (!MOTOR.includes('F[' + JSON.stringify(f.id) + '] = function')) fallos.push('falta la función ' + f.id);
for (const f of funciones) for (const d of salidasDe(f).flat()) if (!esFuncion(d) && PUERTO_DE[d] === undefined) fallos.push(f.id + ' envía a ' + d + ', que no quedó conectado');
const AsyncF = Object.getPrototypeOf(async function () {}).constructor;
try { new AsyncF('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', MOTOR); } catch (e) { fallos.push('el motor tiene un error de sintaxis: ' + e.message); }
try { new AsyncF('node', 'context', 'flow', 'global', 'env', 'RED', 'fs', 'os', 'path', 'child_process', 'crypto', ARRANQUE); } catch (e) { fallos.push('el arranque tiene un error de sintaxis: ' + e.message); }
const texto = JSON.stringify(flujo, null, 4) + '\n';
if (/[A-Za-z0-9._%+-]+@(gmail|hotmail|outlook|unal)\.[a-z]/i.test(texto) || /C:\\\\Users/.test(texto) || /"password"\s*:\s*"[^"]/.test(texto)) fallos.push('hay datos privados');
if (fallos.length) { console.error('NO se escribe:\n  ' + fallos.join('\n  ')); process.exit(1); }

const salida = process.env.APM_SALIDA || path.join(raiz, 'entrega', 'SCADA_Portatil3_condensado' + (LOCAL ? '_local' : '') + '.json');   // APM_SALIDA: para pruebas
fs.mkdirSync(path.dirname(salida), { recursive: true });
fs.writeFileSync(salida, texto);
const enLienzo = flujo.filter((n) => n.z === Z);
console.log('OK  ' + path.relative(raiz, salida) + ' · ' + enLienzo.length + ' nodos en 1 pestaña (antes ' + nodos.filter((n) => n.z).length + ') · ' + funciones.length + ' funciones dentro del motor · ' + PUERTOS.length + ' salidas del motor');
