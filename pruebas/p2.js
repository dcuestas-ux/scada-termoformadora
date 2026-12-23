// Pruebas del flujo de ejemplo para P2: ejecuta el código REAL del nodo «Puente» del .json que P2 importa, con reloj
// simulado, y entrega lo que publica al SCADA (con sus funciones reales) y al monitor.
// Uso: node p2/generar_flujo_p2.js && node tools/generar_flujo.js && node pruebas/p2.js
const fs = require('fs');
const path = require('path');
const raiz = path.resolve(__dirname, '..');
const flujoP2 = JSON.parse(fs.readFileSync(raiz + '/p2/flujo_ejemplo_P2.json', 'utf8'));
const flows = JSON.parse(fs.readFileSync(raiz + '/node-red/flows.json', 'utf8'));
const { crear } = require(raiz + '/scripts/monitor_nucleo.js');
const puente = flujoP2.find((n) => n.id === 'p2apm.puente');

let T = 1700000000000;
Date.now = () => T;
let fallos = 0, pruebas = 0;
const ok = (cond, texto, extra) => { pruebas++; if (!cond) fallos++; console.log((cond ? '  ✔ ' : '  ✘ ') + texto + (!cond && extra !== undefined ? '  → ' + extra : '')); };
const mapa = () => { const m = new Map(); return { get: (k) => m.get(k), set: (k, v) => m.set(k, v) }; };
const compilar = (c) => new Function('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', c);

function robot() {
    const ctx = mapa(), avisos = [], estados = [];
    const nodo = { status: (s) => estados.push(s.text), warn: (t) => avisos.push(t), error() {}, send() {} };
    const f = compilar(puente.func);
    const pub = [], ordenes = [], cargas = [];
    const escuchas = [];
    const enviar = (topic, payload, extra) => {
        const r = f(Object.assign({ topic, payload }, extra || {}), nodo, ctx, ctx, ctx, { get() {} }, {});
        for (const m of (r[0] || [])) { pub.push(Object.assign({ en: T }, m)); for (const e of escuchas) e(m); }
        if (r[1]) ordenes.push('START'); if (r[2]) ordenes.push('STOP'); if (r[3]) cargas.push(r[3].payload);
        return r;
    };
    const desde = () => { const n = pub.length; return () => pub.slice(n); };
    const seg = (s, lecturas) => { for (let k = 0; k < s; k++) { T += 1000; if (lecturas) for (const [t, v] of Object.entries(lecturas)) enviar(t, v); enviar('tick', T); } };
    return { enviar, seg, desde, pub, ordenes, cargas, avisos, estados, escuchas };
}
const ultimo = (lista, topic) => { const x = lista.filter((m) => m.topic === topic); return x.length ? x[x.length - 1].payload : undefined; };

console.log('A · recién importado: no inventa nada');
{
    const r = robot(); r.seg(10);
    ok(r.pub.length === 0, 'sin lecturas del robot no publica nada', JSON.stringify(r.pub.slice(0, 3)));
    ok(/esperando lecturas/.test(r.estados[r.estados.length - 1]), 'y lo dice en el nodo');
    r.enviar('apm/abb/cmd', { cmd: 'START', id: 'x' });
    ok(r.ordenes.join() === 'START' && !r.pub.some((m) => m.topic === 'apm/abb/estado'), 'una orden se pasa al robot, pero NO cambia el estado publicado');
}

console.log('\nB · con lecturas del robot');
{
    const r = robot(); const L = { programa: false, piezas_cargadas: 40 };
    r.seg(3, L);
    ok(ultimo(r.pub, 'apm/abb/estado') === 'DETENIDO' && ultimo(r.pub, 'apm/abb/tag/programa') === false && ultimo(r.pub, 'apm/abb/tag/piezas_cargadas') === 40, 'publica estado, programa y contador');
    const d = r.desde(); r.seg(10, L);
    const veces = d().filter((m) => m.topic === 'apm/abb/estado').length;
    ok(veces >= 10 && veces <= 11, 'aunque nada cambie, publica cada segundo', veces);
    ok(d().every((m) => m.retain === false) && d().every((m) => !/cmd/.test(m.topic)), 'sin retain y nunca en el tópico de órdenes');
    const d2 = r.desde(); T += 300; r.enviar('programa', true);
    ok(d2().some((m) => m.topic === 'apm/abb/estado' && m.payload === 'EN_MARCHA'), 'un cambio se publica al momento, sin esperar al siguiente segundo');
    r.enviar('falla', true);
    ok(ultimo(r.pub, 'apm/abb/estado') === 'FALLA', 'la falla manda sobre el programa');
    r.enviar('falla', false); r.enviar('estado', 'stopped'); r.seg(1, { programa: true });
    ok(ultimo(r.pub, 'apm/abb/estado') === 'DETENIDO', 'si hay lectura «estado», manda sobre «programa»');

    // se pierde la lectura del robot
    const r2 = robot(); r2.seg(5, { programa: true, piezas_cargadas: 1 });
    const d3 = r2.desde(); r2.seg(20);
    const tras = d3();
    ok(tras.length && tras.every((m) => m.en - tras[0].en <= 5000), 'si deja de leer el robot, a los 5 s deja de publicar', tras.length);
    ok(/sin lectura del robot/.test(r2.estados[r2.estados.length - 1]), 'y el nodo lo muestra en rojo');
    r2.enviar('carga_ok', false); r2.enviar('pieza_tomada', true);
    ok(!d3().some((m) => m.en > tras[tras.length - 1].en), 'otras señales sueltas no lo hacen parecer vivo');
    r2.enviar('programa', true);
    ok(d3().some((m) => m.topic === 'apm/abb/estado' && m.en === T), 'al volver la lectura vuelve a publicar');
}

console.log('\nC · órdenes');
{
    const r = robot(); r.seg(2, { programa: false });
    r.enviar('apm/abb/cmd', { cmd: 'START' }, { retain: true });
    ok(r.ordenes.length === 0 && r.avisos.some((a) => /RETENIDA/.test(a)), 'una orden retenida no mueve el robot');
    for (const mala of [{ cmd: 'MOVER' }, 'START', {}, null, '{mal']) r.enviar('apm/abb/cmd', mala);
    ok(r.ordenes.length === 0, 'lo que no sea START o STOP se ignora');
    r.enviar('apm/abb/cmd', '{"cmd":"STOP"}'); r.enviar('apm/abb/cmd', { cmd: 'START' });
    ok(r.ordenes.join() === 'STOP,START', 'START y STOP salen cada uno por su salida');
}

console.log('\nD · cargas: P1 pide, el robot termina, se contesta con la misma pieza');
{
    const r = robot(); r.seg(2, { programa: false, piezas_cargadas: 10, tomas_fallidas: 0 });
    r.enviar('integramotion5/robot/start', { pieza: 7 });
    ok(r.cargas.length === 0, 'con el robot detenido no se pide ninguna carga');
    r.seg(1, { programa: true, piezas_cargadas: 10, tomas_fallidas: 0 });
    r.enviar('integramotion5/robot/start', { pieza: 8 }); r.enviar('integramotion5/robot/start', { pieza: 9 }); r.enviar('integramotion5/robot/start', { pieza: 9 });
    ok(r.cargas.join() === '8,9', 'pide la carga una sola vez por pieza', r.cargas.join());
    r.seg(1, { programa: true, piezas_cargadas: 11, tomas_fallidas: 0 });
    let done = r.pub.filter((m) => m.topic === 'integramotion5/robot/done');
    ok(done.length === 1 && done[0].payload.pieza === 8 && done[0].payload.ok === true && done[0].qos === 1, 'al subir el contador contesta done de la pieza más antigua', JSON.stringify(done.map((m) => m.payload)));
    r.seg(3, { programa: true, piezas_cargadas: 11, tomas_fallidas: 0 });
    ok(r.pub.filter((m) => m.topic === 'integramotion5/robot/done').length === 1, 'leer el mismo contador otra vez no repite el done');
    r.seg(1, { programa: true, piezas_cargadas: 11, tomas_fallidas: 1 });
    done = r.pub.filter((m) => m.topic === 'integramotion5/robot/done');
    ok(done.length === 2 && done[1].payload.pieza === 9 && done[1].payload.ok === false, 'una toma fallida contesta ok:false');
    r.seg(1, { programa: true, piezas_cargadas: 0, tomas_fallidas: 0 });
    ok(r.pub.filter((m) => m.topic === 'integramotion5/robot/done').length === 2 && ultimo(r.pub, 'apm/abb/tag/piezas_cargadas') === 0, 'si el contador se reinicia no inventa cargas');

    // sin contador: con una señal
    const s = robot(); const base = { programa: true };
    s.seg(1, Object.assign({ carga_ok: true }, base));
    ok(!s.pub.some((m) => m.topic === 'integramotion5/robot/done') && ultimo(s.pub, 'apm/abb/tag/piezas_cargadas') === 0, 'una señal que ya estaba en true al empezar no cuenta');
    s.seg(1, Object.assign({ carga_ok: false }, base)); s.enviar('integramotion5/robot/start', { pieza: 3 });
    s.seg(4, Object.assign({ carga_ok: true }, base));
    ok(s.pub.filter((m) => m.topic === 'integramotion5/robot/done').length === 1 && ultimo(s.pub, 'apm/abb/tag/piezas_cargadas') === 1, 'la señal leída varias veces en true cuenta una sola vez', ultimo(s.pub, 'apm/abb/tag/piezas_cargadas'));
    const t = robot(); t.seg(2, { programa: false });
    ok(!t.pub.some((m) => /piezas_cargadas|tomas_fallidas|pieza_tomada|cavidad/.test(m.topic)), 'lo que no está conectado no se publica');
    t.enviar('programa', 'quizás'); t.enviar('piezas_cargadas', -1); t.enviar('estado', 'BAILANDO'); t.enviar('otra_cosa', 1);
    ok(t.avisos.length === 3 && ultimo(t.pub, 'apm/abb/estado') === 'DETENIDO', 'una lectura inválida avisa y no se publica', t.avisos.length);
}

console.log('\nE · modo ensayo');
{
    const r = robot(); r.seg(3);
    r.enviar('ensayo', true); r.seg(2);
    ok(ultimo(r.pub, 'apm/abb/tag/ensayo') === true && ultimo(r.pub, 'apm/abb/estado') === 'DETENIDO', 'se anuncia como ensayo');
    r.enviar('apm/abb/cmd', { cmd: 'START' }); r.seg(1);
    ok(ultimo(r.pub, 'apm/abb/estado') === 'EN_MARCHA' && r.ordenes.length === 0, 'obedece de mentira y NO manda nada al robot real');
    r.enviar('integramotion5/robot/start', { pieza: 4 }); r.seg(3);
    ok(r.cargas.length === 0 && ultimo(r.pub, 'integramotion5/robot/done').pieza === 4 && ultimo(r.pub, 'apm/abb/tag/piezas_cargadas') === 1, 'simula la carga sin pedírsela al robot real');
    r.enviar('programa', false); r.enviar('piezas_cargadas', 999); r.seg(1);
    ok(ultimo(r.pub, 'apm/abb/tag/piezas_cargadas') === 1, 'en ensayo ignora las lecturas reales: no se mezclan');
    const d = r.desde(); r.enviar('ensayo', false); r.seg(10);
    ok(d().length === 1 && d()[0].topic === 'apm/abb/tag/ensayo' && d()[0].payload === false, 'al apagarlo avisa y no deja publicando nada inventado', JSON.stringify(d().slice(0, 4)));
    r.seg(2, { programa: true });
    ok(ultimo(r.pub, 'apm/abb/estado') === 'EN_MARCHA' && !d().some((m) => /piezas_cargadas/.test(m.topic)), 'vuelve a datos reales sin restos del ensayo');
}

console.log('\nF · lo que publica lo entiende el SCADA, y el SCADA y el monitor avisan del ensayo');
{
    const g = mapa(), ctxs = {};
    const nodo = { status() {}, warn() {}, error() {}, send() {} };
    const correr = (id, msg, codigo) => compilar(codigo || flows.find((n) => n.id === id).func)(msg, nodo, ctxs[id] || (ctxs[id] = mapa()), mapa(), g, { get() {} }, {});
    correr('apm.00.fini', {}, flows.find((n) => n.id === 'apm.00.fini').initialize);
    g.set('b2mml', require(raiz + '/node-red/b2mml.js'));
    const sc = () => g.get('scada');
    const mon = crear(raiz);
    const r = robot();
    r.escuchas.push((m) => {
        const texto = typeof m.payload === 'string' ? m.payload : JSON.stringify(m.payload);
        mon.mensaje(m.topic, texto, false, T);
        if (m.topic.startsWith('apm/abb/')) { const x = correr('apm.10.norm', { topic: m.topic, payload: m.payload }); if (x) correr('apm.20.fmod', x); }
        else if (/robot\/done/.test(m.topic)) { const x = correr('apm.15.frob', { topic: m.topic, payload: m.payload }); if (x && x[0]) for (const y of x[0]) correr('apm.20.fmod', y); }
    });
    const vigilar = () => { sc().broker.conectado = true; correr('apm.20.fvig', { topic: '', payload: T }); correr('apm.20.foee', { topic: '', payload: T }); };
    let c = 0;
    for (let k = 0; k < 12; k++) { r.seg(1, { programa: k >= 3, piezas_cargadas: k >= 6 ? ++c : 0, pieza_tomada: k % 2 === 0, tomas_fallidas: 0 }); vigilar(); }
    ok(sc().abb.estado === 'EN_MARCHA' && sc().abb.tags.piezas_cargadas.v === c && sc().abb.online === null, 'el SCADA recibe estado y variables', sc().abb.estado);
    ok(!sc().alarmas['abb.enlace'] && !sc().alarmas['abb.congelado'], 'sin alarmas de «sin señal» ni de datos congelados', Object.keys(sc().alarmas).join());
    let vista = correr('apm.40.frender', { payload: 'render' });
    ok(!vista[1].payload.tags.some((x) => x.nombre === 'ensayo') && !sc().alarmas['abb.ensayo'], 'en datos reales no aparece nada de «ensayo»');
    ok(mon.entrega()[1][0] && !mon.avisos(T).some((a) => /ENSAYO/.test(a)) && ![...mon.estado.problemas.values()].length, 'el monitor da por buenas las variables y no ve problemas', [...mon.estado.problemas.values()].map((p) => p.texto).join(' | '));

    r.enviar('ensayo', true);
    for (let k = 0; k < 3; k++) { r.seg(1); vigilar(); }
    r.enviar('apm/abb/cmd', { cmd: 'START' }); mon.mensaje('apm/abb/cmd', '{"cmd":"START"}', false, T); r.seg(1); vigilar();
    vista = correr('apm.40.frender', { payload: 'render' });
    ok(sc().alarmas['abb.ensayo'] && /inventados/.test(sc().alarmas['abb.ensayo'].mensaje) && vista[1].payload.tags.some((x) => x.nombre === 'ensayo' && x.valor === true), 'en ensayo el SCADA levanta una alarma y lo muestra en la tarjeta');
    ok(mon.avisos(T).some((a) => /MODO ENSAYO/.test(a)) && mon.entrega().filter((f) => f[1].includes('robot')).every((f) => !f[0] && /ensayo/.test(f[2])), 'el monitor avisa y no cuenta NADA del robot para la entrega', JSON.stringify(mon.entrega()));
    const reg = correr('apm.50.fcierre', { payload: 'cerrar' })[0].payload;
    ok(reg.datos_de_ensayo === true, 'el registro del turno queda marcado');
    ok(/IncluyeDatosDeEnsayo/.test(g.get('b2mml').desempeno(reg)), 'también en B2MML');
    const doc = flows.find((n) => n.id === 'apm.50.fdoc').func;
    ok(/ESTE TURNO INCLUYE DATOS DE ENSAYO/.test(doc), 'y el informe lo dice');
    r.enviar('ensayo', false); vigilar(); r.seg(2, { programa: false, piezas_cargadas: 5 }); vigilar();
    ok(!sc().alarmas['abb.ensayo'], 'al apagar el ensayo la alarma se quita');
    ok(!mon.estado.ensayo && !mon.entrega()[3][0] && mon.entrega()[3][2] !== 'respondió', 'el monitor empieza a contar de nuevo: lo del ensayo no se arrastra', JSON.stringify(mon.entrega()));
}

console.log('\nG · el archivo que se importa');
{
    const ids = new Set(flujoP2.map((n) => n.id));
    ok(flujoP2.every((n) => (n.wires || []).flat().every((d) => ids.has(d))), 'todas las conexiones apuntan a nodos que existen');
    ok(puente.wires.length === puente.outputs, 'el puente tiene sus 4 salidas');
    const propios = new Set(['tab', 'mqtt-broker', 'comment', 'inject', 'mqtt in', 'mqtt out', 'function', 'change', 'debug']);
    ok(flujoP2.every((n) => propios.has(n.type)), 'solo usa nodos que vienen con Node-RED');
    const b = flujoP2.find((n) => n.type === 'mqtt-broker');
    ok(b.broker === 'IP_DEL_PORTATIL_3' && !b.credentials && b.clientid === '' && b.willTopic === 'apm/abb/online', 'sin dirección ni claves de nadie; avisa si se desconecta');
    ok(!flujoP2.some((n) => n.type === 'inject' && n.topic === 'ensayo' && (n.once || n.repeat)), 'el ensayo no se enciende solo');
    ok(fs.readFileSync(raiz + '/p2/puente_p2.js', 'utf8').replace(/\r\n/g, '\n') === puente.func, 'el .json está al día con el código');
}

console.log('\nH · el producto de la orden: se recibe, y solo se informa lo que se LEE del robot');
{
    const r = robot(); const salidas = [];
    const recibir = (payload, extra) => { const x = r.enviar('apm/abb/config', payload, extra); if (x[4]) salidas.push(x[4].payload); return x; };
    r.seg(3, { programa: true });
    recibir({ orden: 'OP-1', lote: 'L-1', producto_id: 'Q1' }, { retain: true });
    ok(salidas.join() === 'Q1', 'el producto sale por su salida, aunque el mensaje venga retenido', salidas.join());
    recibir(JSON.stringify({ orden: 'OP-1', lote: 'L-2', producto_id: 'Q1' }));
    ok(salidas.length === 1, 'otro lote del mismo producto no vuelve a pedir cambio de programa');
    r.seg(3, { programa: true });
    ok(!r.pub.some((m) => m.topic === 'apm/abb/tag/producto_aplicado'), 'recibirlo NO es aplicarlo: sin lectura del robot no informa nada');
    ok(r.ordenes.length === 0, 'y no manda arrancar ni detener');
    const d = r.desde(); r.enviar('producto_robot', ' q1 '); r.seg(3, { programa: true });
    const veces = d().filter((m) => m.topic === 'apm/abb/tag/producto_aplicado');
    ok(veces.length >= 3 && veces.every((m) => m.payload === 'Q1' && m.retain === false), 'lo que se lee del robot se publica al momento y cada segundo', veces.length);
    recibir({ lote: 'L-3', producto_id: 'Q2' }); r.seg(3, { programa: true });
    ok(salidas.join() === 'Q1,Q2' && ultimo(r.pub, 'apm/abb/tag/producto_aplicado') === 'Q1', 'si cambia la orden y el robot no cambia, sigue informando el que tiene');
    recibir({ orden: null, lote: null, producto_id: null }); recibir('basura'); recibir('');
    ok(salidas.length === 2, 'sin orden o con un mensaje roto no pide nada');
    r.seg(2, { programa: true });
    const d3 = r.desde(); r.seg(20, { producto_robot: 'Q1' });          // solo sigue llegando el producto
    const estados = d3().filter((m) => m.topic === 'apm/abb/estado');
    ok(estados.length <= 5 && d3().every((m) => m.en - estados[0].en <= 6000), 'la lectura del producto no mantiene vivo un robot cuyo estado dejó de leerse', estados.length + ' estados · último a los ' + Math.max(0, ...d3().map((m) => m.en - (estados[0] || m).en)) + ' ms');
    const e = robot();
    e.enviar('apm/abb/config', { producto_id: 'Q2' }, { retain: true });
    e.enviar('ensayo', true); e.seg(2);
    ok(ultimo(e.pub, 'apm/abb/tag/producto_aplicado') === 'Q2', 'en ensayo se responde con el producto pedido (todo el ensayo es inventado y se anuncia)');
    ok(flujoP2.some((n) => n.type === 'mqtt in' && n.topic === 'apm/abb/config') && puente.wires.length === 5 && flujoP2.find((n) => n.id === 'p2apm.leer.producto_robot'), 'el flujo trae la entrada, la salida y la lectura nuevas');
    ok(!puente.wires[4].some((id) => /leer\.producto_robot/.test(id)), 'la salida no viene unida a la lectura: eso sería darlo por aplicado');
}

console.log(`\n${pruebas - fallos} de ${pruebas} comprobaciones correctas` + (fallos ? ` · ${fallos} FALLARON` : ''));
process.exit(fallos ? 1 : 0);
