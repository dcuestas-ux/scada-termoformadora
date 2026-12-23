// Uso: node tools/generar_flujo.js && node pruebas/arnes.js
// Arnés de pruebas: ejecuta las funciones REALES del flujo generado con un entorno simulado (contexto global y reloj controlado).
const fs = require('fs');
const path = require('path');
const raiz = path.resolve(__dirname, '..');
const salidaDir = path.join(__dirname, 'salida');
fs.mkdirSync(salidaDir, { recursive: true });
const flows = JSON.parse(fs.readFileSync(raiz + '/node-red/flows.json', 'utf8'));
const fnode = (id) => flows.find((n) => n.id === id);
// El modo automático solo se genera para practicar (--con-sim): aquí se añade para seguir probando su función
const SIN_AUTO_EN_REAL = !flows.some((n) => n.id === 'apm.60.fauto' || n.id === 'apm.60.autot');
if (SIN_AUTO_EN_REAL) flows.push({ id: 'apm.60.fauto', func: fs.readFileSync(raiz + '/tools/funciones/60_modo_automatico.js', 'utf8') }, { id: 'apm.60.autot', topic: 'tick' });
let T = 1700000000000;
Date.now = () => T;

let fallos = 0, pruebas = 0;
const ok = (cond, texto, extra) => { pruebas++; if (!cond) fallos++; console.log((cond ? '  ✔ ' : '  ✘ ') + texto + (extra !== undefined ? '  → ' + extra : '')); };
const cerca = (a, b, tol) => Math.abs(a - b) <= tol;

function entorno() {
    const store = new Map();
    const mk = () => { const m = new Map(); return { get: (k) => m.get(k), set: (k, v) => m.set(k, v) }; };
    return { global: { get: (k) => store.get(k), set: (k, v) => store.set(k, v) },
             node: { status() {}, warn() {}, error() {}, send() {} }, ctx: mk() };
}
function correr(id, msg, env, codigo) {
    const n = fnode(id);
    const f = new Function('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', codigo || n.func);
    return f(msg, env.node, env.ctx, env.ctx, env.global, { get() {} }, {});
}
function iniciar() {
    const env = entorno();
    env.global.set('b2mml', require(raiz + '/node-red/b2mml.js'));
    correr('apm.00.fini', {}, env, fnode('apm.00.fini').initialize);
    return env;
}
// Al reemplazar una orden salen primero los avisos de la anterior: el acuse de la nueva es el último de la salida
const acuseNuevo = (r) => [].concat(r[0]).filter((m) => m.topic === 'apm/mes/orden/estado').pop();
const enviarOrden = (env, o, retain) => { const r = correr('apm.60.forden', { topic: 'apm/mes/orden', payload: o, retain }, env); if (r && [].concat(r[0] || []).some((m) => m.topic === 'apm/mes/orden/cierre')) r[0] = acuseNuevo(r); return r; };
// P1 publica su JSON → traductor → modelo
function p1(env, d, retain) {
    const r = correr('apm.15.fest', { topic: 'integramotion5/linea/estado', payload: d, retain }, env);
    if (r) for (const m of r[0]) correr('apm.20.fmod', m, env);
    return r;
}
function p2(env, tags, estado) {
    for (const [nombre, valor] of tags) correr('apm.20.fmod', { payload: { sis: 'abb', clase: 'tag', nombre, valor, ts: T } }, env);
    if (estado) correr('apm.20.fmod', { payload: { sis: 'abb', clase: 'estado', valor: estado, ts: T } }, env);
}
// El mensaje que envía DE VERDAD cada reloj del flujo (no uno escrito a mano: así se escapó que los paros programados no vencían)
const reloj = (id) => ({ topic: fnode(id).topic, payload: T });
const tick = (env) => correr('apm.20.foee', reloj('apm.20.tick'), env);

// ───────────────────────── A · solo P1: cargadas de P1, calidad de la inspección ─────────────────────────
console.log('\nA · P1 con inspección; P2 sin contadores (solo en marcha)');
{
    const env = iniciar();
    let pick = 100, conf = 90, rech = 5;
    for (let t = 0; t <= 60; t++) {
        T += 1000;
        if (t > 0 && t % 6 === 0) { pick++; if (t === 36) rech++; else conf++; }
        p1(env, { Auto: true, BT01_Run: true, PE01_Detect: false, Count_Pick: pick, Count_OK: conf, Count_Reject: rech });
        p2(env, [['programa', true]], 'EN_MARCHA');
        tick(env);
    }
    const s = env.global.get('scada'), o = s.oee, c = o.calculo;
    ok(s.fuente === 'nx', 'la fuente de piezas cargadas es P1', s.fuente);
    ok(o.cargadas === 10, '10 piezas tomadas (incrementos, sin contar la línea base de 100)', o.cargadas);
    ok(o.conformes === 9 && o.rechazadas === 1, '9 conformes y 1 rechazada', `${o.conformes}/${o.rechazadas}`);
    ok(c.origen === 'inspeccion', 'calidad desde la inspección E18', c.origen);
    ok(cerca(c.D, 1, 1e-9) && cerca(c.R, 1, 1e-9) && cerca(c.C, 0.9, 1e-9), 'D = 100 %, R = 100 %, C = 90 %', `${c.D} ${c.R} ${c.C}`);
    ok(cerca(c.oee, 0.9, 1e-9), 'OEE = 90 %', c.oee);
    ok(o.buenas === 9 && o.malas === 1, 'buenas/malas = base de la calidad', `${o.buenas}/${o.malas}`);
    ok(s.kpi.ciclo !== null && cerca(s.kpi.ciclo, 6, 0.01), 'ciclo por pieza ≈ 6,0 s con el contador de P1', s.kpi.ciclo);
}

// ───────────────────────── B · P2 aparece a mitad del turno ─────────────────────────
console.log('\nB · P2 empieza a publicar su contador en el segundo 30');
{
    const env = iniciar();
    let pick = 100, conf = 90, rech = 5, cargP2 = 500;
    for (let t = 0; t <= 60; t++) {
        T += 1000;
        if (t > 0 && t % 6 === 0) { pick++; conf++; if (t >= 36) cargP2++; }
        p1(env, { Auto: true, BT01_Run: true, Count_Pick: pick, Count_OK: conf, Count_Reject: rech });
        p2(env, t >= 30 ? [['programa', true], ['piezas_cargadas', cargP2], ['tomas_fallidas', 0]] : [['programa', true]], 'EN_MARCHA');
        tick(env);
    }
    const s = env.global.get('scada'), o = s.oee, c = o.calculo;
    ok(s.fuente === 'abb', 'al aparecer el contador de P2, pasa a ser la fuente', s.fuente);
    ok(o.cargadas >= 9 && o.cargadas <= 10, 'no hay salto de 400 piezas al cambiar de fuente', o.cargadas);
    ok(c.R <= 1 + 1e-9, 'rendimiento ≤ 100 %', c.R);
    ok(s.kpi.ciclo !== null && cerca(s.kpi.ciclo, 6, 0.01), 'ciclo por pieza ≈ 6,0 s con el contador de P2', s.kpi.ciclo);
}

// ───────────────────────── C · sin contadores de inspección: calidad del robot ─────────────────────────
console.log('\nC · P1 no publica la inspección: la calidad sale de las tomas del robot (P2)');
{
    const env = iniciar();
    let carg = 500, fall = 0;
    for (let t = 0; t <= 60; t++) {
        T += 1000;
        if (t > 0 && t % 6 === 0) { if (t === 36) fall++; else carg++; }
        p1(env, { Auto: true, BT01_Run: true });
        p2(env, [['programa', true], ['piezas_cargadas', carg], ['tomas_fallidas', fall]], 'EN_MARCHA');
        tick(env);
    }
    const s = env.global.get('scada'), o = s.oee, c = o.calculo;
    ok(c.origen === 'robot', 'calidad desde las tomas del robot', c.origen);
    ok(o.buenas === 9 && o.malas === 1, '9 cargadas y 1 toma fallida', `${o.buenas}/${o.malas}`);
    ok(cerca(c.C, 0.9, 1e-9), 'calidad = 90 %', c.C);
}

// ───────────────────────── D · un contador se reinicia ─────────────────────────
console.log('\nD · el contador Count_Pick de P1 se reinicia a 0 a mitad del turno');
{
    const env = iniciar();
    let pick = 100, conf = 90;
    for (let t = 0; t <= 60; t++) {
        T += 1000;
        if (t > 0 && t % 6 === 0) { pick++; conf++; }
        if (t === 30) pick = 0;
        p1(env, { Auto: true, BT01_Run: true, Count_Pick: pick, Count_OK: conf, Count_Reject: 0 });
        p2(env, [['programa', true]], 'EN_MARCHA');
        tick(env);
    }
    const o = env.global.get('scada').oee;
    ok(o.cargadas >= 0 && Number.isFinite(o.cargadas), 'nunca queda negativo', o.cargadas);
    ok(o.cargadas === 9, 'cuenta 4 antes, 0 en el reinicio y 5 después', o.cargadas);
}

// ───────────────────────── E · traductor de estado ─────────────────────────
console.log('\nE · traductor del estado de P1');
{
    const env = iniciar();
    const r = p1(env, { Auto: true, BT01_Run: true, BT02_Run: false, PE01_Detect: true, R0: false, R5: true, S0: true, I2: true,
                        Count_Pick: 7, Count_OK: 6, Count_Reject: 1, Reject_Req: true, XYZ: 99 });
    const s = env.global.get('scada').nx;
    ok(s.estado === 'EN_MARCHA', 'Auto → EN_MARCHA', s.estado);
    ok(s.tags.banda.v === true && s.tags.pieza_en_toma.v === true && s.tags.transferencia.v === false, 'BT01_Run / PE01_Detect / BT02_Run → banda / pieza_en_toma / transferencia');
    ok(s.tags.paso_robot.v === 'R5 · Traslada' && s.tags.paso_E16.v === 'S0 · Reposo' && s.tags.paso_E18.v === 'I2 · Decide', 'pasos activos del Grafcet', `${s.tags.paso_robot.v} | ${s.tags.paso_E16.v} | ${s.tags.paso_E18.v}`);
    ok(s.tags.piezas_tomadas.v === 7 && s.tags.conformes.v === 6 && s.tags.rechazadas.v === 1, 'contadores');
    ok(!Object.keys(s.tags).some((n) => /^[RSI]\d$/.test(n) || n === 'XYZ'), 'los bits sueltos del Grafcet y los campos desconocidos no llegan al modelo', Object.keys(s.tags).length + ' tags');
    ok(correr('apm.15.fest', { payload: 'texto' }, env) === null, 'un mensaje que no es JSON se ignora sin romper nada');
    ok(correr('apm.15.fest', { payload: { otra_cosa: 1 } }, env) === null, 'un JSON sin ningún campo conocido se ignora');
    p1(env, { Auto: false, BT01_Run: false });
    ok(env.global.get('scada').nx.estado === 'DETENIDO', 'Auto = false → DETENIDO');
}

// ───────────────────────── F · traductor de inspección ─────────────────────────
console.log('\nF · traductor de la inspección E18');
{
    const env = iniciar();
    const m1 = { payload: { pieza: 'P-0001', peso: 503.2, minimo: 495, resultado: 'Conforme', causa: '' } };
    const r1 = correr('apm.15.finsp', m1, env);
    ok(r1[0] === null && r1[1].payload === 'render', 'una pieza conforme no genera evento');
    ok(correr('apm.15.finsp', JSON.parse(JSON.stringify(m1)), env) === null, 'la misma pieza republicada no se cuenta dos veces');
    const r2 = correr('apm.15.finsp', { payload: { pieza: 'P-0002', peso: 488.1, minimo: 495, resultado: 'Rechazada', causa: 'Peso bajo' } }, env);
    ok(r2[0] && r2[0].payload.tipo === 'RECHAZO' && /peso bajo/.test(r2[0].payload.mensaje), 'un rechazo se anota en la bitácora', r2[0] && r2[0].payload.mensaje);
    T += 10000;                                                          // ya pasó el arranque
    correr('apm.15.finsp', { payload: { pieza: 'P-0003', peso: 501, resultado: 'Rechazada', causa: 'Metal detectado' } }, env);
    const i = env.global.get('scada').insp;
    ok(i.causas['Peso bajo'] === 1 && i.causas['Metal detectado'] === 1, 'rechazos por causa', JSON.stringify(i.causas));
    ok(i.lista.length === 3 && i.lista[0].pieza === 'P-0003', 'historial: la más reciente primero');
    ok(i.lista[0].minimo === 495, 'sin «minimo» en el mensaje se usa el de la configuración', i.lista[0].minimo);
    // un resultado retenido que llega justo al conectar es historia, no un rechazo nuevo
    const env2 = iniciar();
    correr('apm.15.finsp', { retain: true, payload: { pieza: 'P-0099', peso: 480, resultado: 'Rechazada', causa: 'Peso bajo' } }, env2);
    const j = env2.global.get('scada').insp;
    ok(j.lista.length === 1 && Object.keys(j.causas).length === 0, 'un rechazo retenido al conectar entra al historial pero no a la cuenta');
}

// ───────────────────────── G · comandos y panel ─────────────────────────
console.log('\nG · comandos hacia P1 y vista del panel');
{
    const env = iniciar();
    p1(env, { Auto: false, BT01_Run: false, Count_OK: 1, Count_Reject: 0, Reject_Req: false });
    const c = correr('apm.30.femit', { payload: { sis: 'nx', cmd: 'START' } }, env);
    const ordenes = c[0];
    ok(ordenes.length === 2, 'START de NX publica en dos tópicos', ordenes.map((m) => m.topic).join(' + '));
    ok(ordenes[0].topic === 'apm/nx/cmd' && ordenes[0].payload.cmd === 'START', 'tópico propio (JSON con id)');
    ok(ordenes[1].topic === 'integramotion5/linea/cmd' && ordenes[1].payload === 'start', 'tópico de P1 (texto plano «start»)', JSON.stringify(ordenes[1]));
    const c2 = correr('apm.30.femit', { payload: { sis: 'abb', cmd: 'STOP' } }, env);
    ok(c2[0].map((m) => m.topic).join(' ') === 'apm/abb/cmd integramotion5/robot/cmd' && c2[0][1].payload === 'stop', 'el comando de ABB va solo a P2: su tópico propio y el que escucha el P2 real', c2[0].map((m) => m.topic).join(' '));
    const rr = correr('apm.30.frech', {}, env);
    ok(rr[0].topic === 'integramotion5/linea/cmd' && rr[0].payload === 'reject', 'el rechazo de prueba va a P1 como «reject»');
    // la confirmación sigue funcionando con el estado derivado de Auto
    p1(env, { Auto: true, BT01_Run: true, Count_OK: 1, Count_Reject: 0 });
    const conf = env.global.get('scada').nx.comando;
    ok(conf.estado === 'ENVIADO', 'el comando espera la confirmación', conf.estado);
    // Confirmar: el modelo envía el cambio de estado por su salida 4
    const env3 = iniciar();
    p1(env3, { Auto: false });
    correr('apm.30.femit', { payload: { sis: 'nx', cmd: 'START' } }, env3);
    T += 400;
    const sal = [];
    const r = correr('apm.15.fest', { payload: { Auto: true, BT01_Run: true } }, env3);
    for (const m of r[0]) { const o = correr('apm.20.fmod', m, env3); if (o && o[3]) sal.push(o[3]); }
    ok(sal.length === 1 && sal[0].payload.estado === 'EN_MARCHA', 'el cambio de Auto a true dispara la confirmación', sal.length && sal[0].payload.estado);
    correr('apm.30.fconf', sal[0], env3);
    const cmd = env3.global.get('scada').nx.comando;
    ok(cmd.estado === 'CONFIRMADO' && cmd.latenciaMs === 400, 'START confirmado con su latencia', `${cmd.estado} ${cmd.latenciaMs} ms`);

    const v = correr('apm.40.frender', { payload: 'render' }, env);
    ok(v.length === 12, 'la vista del panel tiene 12 salidas', v.length);
    ok(!v[0].payload.tags.some((t) => t.nombre === 'rechazo_pendiente'), 'rechazo_pendiente no se lista en la tarjeta de NX');
    ok(v[0].payload.tags.length <= 10, 'la tarjeta de NX queda con ≤ 10 variables', v[0].payload.tags.map((t) => t.nombre).join(', '));
    ok(v[7].payload.pendiente === false && v[7].payload.minimo === 495, 'la inspección lleva el mínimo y el rechazo pendiente');
}

// ───────────────────────── H · cierre de turno con inspección ─────────────────────────
console.log('\nH · cierre de turno: registro para el MES e informe, con la inspección de P1');
{
    const env = iniciar();
    T += 10000;                                                      // pasó el arranque: los rechazos cuentan
    let pick = 100, conf = 90, rech = 5;
    for (let t = 0; t <= 60; t++) {
        T += 1000;
        if (t > 0 && t % 6 === 0) { pick++; if (t === 36) rech++; else conf++; }
        if (t === 36) correr('apm.15.finsp', { payload: { pieza: 'P-0007', peso: 488.4, resultado: 'Rechazada', causa: 'Peso bajo' } }, env);
        if (t === 40) correr('apm.15.finsp', { payload: { pieza: 'P-0008', peso: 502, resultado: 'Rechazada', causa: '<img src=x onerror=alert(1)>' } }, env);
        p1(env, { Auto: true, BT01_Run: true, Count_Pick: pick, Count_OK: conf, Count_Reject: rech });
        p2(env, [['programa', true]], 'EN_MARCHA');
        tick(env);
    }
    const cierre = correr('apm.50.fcierre', { payload: 'confirm_clicked' }, env);
    const reg = cierre[0].payload;
    ok(cierre[0].topic === 'apm/mes/turno', 'el registro se publica para el MES');
    ok(reg.produccion.calidad_origen === 'inspeccion_E18', 'el registro dice que la calidad sale de la inspección E18', reg.produccion.calidad_origen);
    ok(reg.produccion.buenas === 9 && reg.produccion.fallidas === 1 && reg.produccion.procesadas === 10, 'buenas 9 · rechazadas 1 · procesadas 10', JSON.stringify([reg.produccion.buenas, reg.produccion.fallidas, reg.produccion.procesadas]));
    ok(reg.produccion.rechazos_por_causa['Peso bajo'] === 1, 'rechazos por causa en el registro', JSON.stringify(reg.produccion.rechazos_por_causa));
    ok(cerca(reg.oee.oee, 0.9, 1e-3), 'OEE del registro = 90 %', reg.oee.oee);
    const inf = correr('apm.50.fdoc', { payload: reg }, env);
    ok(inf && inf[0] && inf[0].pdf === false, 'sin archivo de informes: queda la página, sin PDF');
    const html = env.global.get('ultimoInforme').html;
    ok(/Rechazadas/.test(html), 'el informe rotula las rechazadas');
    ok(/Peso bajo/.test(html), 'el informe lista los rechazos por causa');
    ok(!/<img/.test(html) && /&lt;img/.test(html), 'una causa con HTML (llega por MQTT) se escapa y no se inyecta en el informe');
    ok(html.includes('LÁCTEOS FÚQUENE') && !html.includes('<b>INTEGRAMOTION</b>') && !/Portátil [0-9]/.test(html), 'el informe lleva la marca del cliente y no detalles internos (portátiles)');
    // al reiniciar el turno, los rechazos por causa empiezan de cero
    correr('apm.20.foee', { topic: 'reiniciar' }, env);
    ok(Object.keys(env.global.get('scada').insp.causas).length === 0, 'al reiniciar el turno los rechazos por causa se ponen en cero');
}

// ───────────────────────── I · datos de aguas abajo para el sinóptico ─────────────────────────
console.log('\nI · sinóptico: transferencia, inspección E18 y encajado');
{
    const env = iniciar();
    T += 10000;
    p1(env, { Auto: true, BT01_Run: false, BT02_Run: true, PE01_Detect: false, I2: true, Count_Pick: 20, Count_OK: 17, Count_Reject: 1 });
    correr('apm.15.finsp', { payload: { pieza: 18, peso: 507.9, minimo: 500, resultado: 'Conforme', causa: '' } }, env);
    const v = correr('apm.40.frender', { payload: 'render' }, env);
    const s = v[3].payload;
    ok(s.nx.transferencia === true, 'BT02_Run llega al sinóptico como «transferencia»', s.nx.transferencia);
    ok(s.nx.pasoE18 === 'I2 · Decide', 'el paso de la inspección llega al sinóptico', s.nx.pasoE18);
    ok(s.nx.conformes === 17, 'los conformes (encajado E19) llegan al sinóptico', s.nx.conformes);
    ok(s.insp && s.insp.pieza === '18' && s.insp.peso === 507.9 && s.insp.rechazada === false, 'la última pieza inspeccionada llega con su peso y resultado', JSON.stringify(s.insp && [s.insp.pieza, s.insp.peso]));
    p1(env, { Auto: true, I3: true, BT02_Run: true });
    ok(/^I3/.test(correr('apm.40.frender', { payload: 'render' }, env)[3].payload.nx.pasoE18), 'el paso I3 (cilindro rechazando) llega para marcar la inspección en ámbar');
    const env2 = iniciar();
    const v2 = correr('apm.40.frender', { payload: 'render' }, env2)[3].payload;
    ok(v2.insp === null && v2.nx.transferencia === null && v2.nx.conformes === null, 'sin datos de P1 todo llega vacío (el sinóptico muestra «—» y no falla)');
}


// ───────────────────────── G · mensajes EXACTOS del flujo de P1 (PC1_Pasarela_Tramo.json) ─────────────────────────
console.log('\nG · inspección y robot con el formato real de P1');
{
    const env = iniciar();
    // Inspección: pieza numérica, causa vacía si es conforme, «Bajo peso» / «Metal detectado» / «Pedido del operador»
    const m = (pieza, peso, resultado, causa) => ({ topic: 'integramotion5/linea/inspeccion', payload: { pieza, peso, resultado, causa, minimo: 495, ts: T } });
    correr('apm.15.finsp', m(1, 505.3, 'Conforme', ''), env);
    const rB = correr('apm.15.finsp', m(2, 489.9, 'Rechazada', 'Bajo peso'), env);
    correr('apm.15.finsp', m(3, 510.2, 'Rechazada', 'Metal detectado'), env);
    correr('apm.15.finsp', m(4, 503.0, 'Rechazada', 'Pedido del operador'), env);
    const I = env.global.get('scada').insp;
    ok(I.lista.length === 4 && I.lista[0].pieza === '4', 'pieza numérica de P1 se acepta', I.lista.map((x) => x.pieza).join(','));
    ok(I.causas['Bajo peso'] === 1 && I.causas['Metal detectado'] === 1 && I.causas['Pedido del operador'] === 1, 'las 3 causas reales de P1 se cuentan por separado', JSON.stringify(I.causas));
    ok(I.lista[3].rechazada === false && I.lista[3].causa === '', 'conforme con causa vacía no cuenta como rechazo');
    ok(rB && rB[0] && /bajo peso/.test(rB[0].payload.mensaje), 'el rechazo de P1 entra a la bitácora', rB && rB[0] && rB[0].payload.mensaje);

    // Enlace con P2: robot/start (P1) → robot/done (P2)
    const rs = correr('apm.15.frob', { topic: 'integramotion5/robot/start', payload: { pieza: 7, ts: T } }, env);
    ok(rs && rs[0].length === 1 && rs[0][0].payload.sis === 'nx' && rs[0][0].payload.nombre === 'pieza_para_robot' && rs[0][0].payload.valor === 7, 'robot/start → tag de NX «pieza_para_robot»');
    T += 1600;
    const rd = correr('apm.15.frob', { topic: 'integramotion5/robot/done', payload: { pieza: 7, ok: true } }, env);
    const tags = Object.fromEntries(rd[0].map((x) => [x.payload.nombre, x.payload.valor]));
    ok(rd[0].every((x) => x.payload.sis === 'abb') && tags.pieza_confirmada === 7 && cerca(tags.respuesta_s, 1.6, 0.01), 'robot/done → tags de ABB: pieza confirmada y tiempo de respuesta de P2', JSON.stringify(tags));
    ok(rd[1] === null, 'toma buena: sin evento');
    for (const x of rd[0]) correr('apm.20.fmod', x, env);
    const abb = env.global.get('scada').abb;
    ok(abb.tags.pieza_confirmada && abb.tags.respuesta_s, 'los tags de P2 quedan en el modelo de ABB');
    correr('apm.15.frob', { topic: 'integramotion5/robot/start', payload: { pieza: 8, ts: T } }, env);
    T += 1500;
    const rf = correr('apm.15.frob', { topic: 'integramotion5/robot/done', payload: { pieza: 8, ok: false } }, env);
    ok(rf[1] && rf[1].payload.tipo === 'TOMA_FALLIDA', 'robot/done con ok:false → evento TOMA_FALLIDA');
    const rn = correr('apm.15.frob', { topic: 'integramotion5/robot/done', payload: 9 }, env);
    ok(rn && rn[0].some((x) => x.payload.nombre === 'pieza_confirmada' && x.payload.valor === 9) && rn[1] === null, 'robot/done como número suelto también se entiende, sin tiempo si no hubo start');
    ok(correr('apm.15.frob', { topic: 'integramotion5/robot/start', payload: 'hola' }, env) === null, 'robot/start sin pieza válida no rompe nada');
}


// ───────────────────────── J · turno largo realista: informe nuevo ─────────────────────────
console.log('\nJ · turno de 20 min con un paro, rechazos de varias causas y alarmas');
{
    const env = iniciar();
    T += 10000;
    let pick = 0, conf = 0, rech = 0, pieza = 0, seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let t = 0; t <= 1200; t++) {
        T += 1000;
        const parado = t >= 400 && t < 580;
        const sinP1 = t >= 900 && t < 960;
        if (!parado && !sinP1 && t > 0 && t % 7 === 0) {
            pick++; pieza++;
            const u = rnd(), peso = +(505 + 7 * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * u)).toFixed(1);
            let causa = '';
            if (rnd() < 0.015) causa = 'Metal detectado'; else if (peso < 495) causa = 'Bajo peso';
            if (t === 700) causa = 'Pedido del operador';
            if (causa) rech++; else conf++;
            correr('apm.15.finsp', { payload: { pieza, peso, minimo: 495, resultado: causa ? 'Rechazada' : 'Conforme', causa } }, env);
        }
        if (!sinP1) p1(env, { Auto: !parado, BT01_Run: !parado, Count_Pick: pick, Count_OK: conf, Count_Reject: rech });
        p2(env, [['programa', !parado]], parado ? 'DETENIDO' : 'EN_MARCHA');
        tick(env);
        correr('apm.20.fhist', { topic: 'tick' }, env);
        if (t % 5 === 0) correr('apm.20.fvig', { topic: 'tick' }, env);
    }
    const cierre = correr('apm.50.fcierre', { payload: 'confirm_clicked' }, env);
    const reg = cierre[0].payload;
    const L = reg.perdidas_piezas;
    ok(reg.version === 2, 'el registro es versión 2');
    ok(Math.abs(L.teorico - L.paros - L.velocidad - L.rechazos - reg.produccion.buenas) <= 2, 'las pérdidas suman: posibles − paros − velocidad − rechazos = buenas',
       JSON.stringify(L) + ' buenas ' + reg.produccion.buenas);
    ok(L.paros >= 20, 'los paros del turno aparecen como pérdida', L.paros);
    ok(reg.peso_inspeccion && reg.peso_inspeccion.n === pieza && cerca(reg.peso_inspeccion.medio_g, 505, 4), 'estadística de peso con todas las piezas pesadas', JSON.stringify(reg.peso_inspeccion));
    ok(reg.peso_inspeccion.margen_g > 0 && reg.peso_inspeccion.minimo_g === 495, 'margen del promedio sobre el mínimo de 495 g');
    ok(reg.linea_tiempo && reg.linea_tiempo.linea.length >= 3, 'la línea de tiempo viaja en el registro', reg.linea_tiempo && reg.linea_tiempo.linea.length + ' tramos');
    ok(reg.robot.tomas === pick, 'tomas del robot en el registro', reg.robot.tomas);
    ok(JSON.stringify(reg).length < 20000, 'el registro retenido para el MES sigue siendo liviano', JSON.stringify(reg).length + ' bytes');
    correr('apm.50.fdoc', { payload: reg }, env);
    const html = env.global.get('ultimoInforme').html;
    ok(/Análisis de pérdidas/.test(html) && /Disponibilidad y paros/.test(html) && /Cpk/.test(html), 'el documento trae pérdidas, estados, calidad y Cpk');
    ok(/Pedido del operador/.test(html) && /Bajo peso/.test(html), 'causas reales de P1 en el informe');
    ok(/Observaciones/.test(html) && /Revisado por/.test(html), 'el documento trae observaciones y firmas');
    fs.writeFileSync(path.join(salidaDir, 'registro_j.json'), JSON.stringify(reg));
    console.log('  (registro del turno guardado)');
    correr('apm.20.foee', { topic: 'reiniciar' }, env);
    ok(env.global.get('scada').insp.stats === null, 'al reiniciar el turno la estadística de peso se pone en cero');
}


// ───────────────────────── K · página Turno y Calidad en vivo ─────────────────────────
console.log('\nK · pérdidas y capacidad del peso en vivo');
{
    const env = iniciar();
    T += 10000;
    let pick = 0, conf = 0, rech = 0, pieza = 0, seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let t = 0; t <= 400; t++) {
        T += 1000;
        if (t > 0 && t % 7 === 0) {
            pick++; pieza++;
            const peso = +(505 + 7 * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd())).toFixed(1);
            const causa = peso < 495 ? 'Bajo peso' : '';
            if (causa) rech++; else conf++;
            correr('apm.15.finsp', { payload: { pieza, peso, minimo: 495, resultado: causa ? 'Rechazada' : 'Conforme', causa } }, env);
        }
        p1(env, { Auto: true, BT01_Run: true, Count_Pick: pick, Count_OK: conf, Count_Reject: rech });
        p2(env, [['programa', true]], 'EN_MARCHA');
        tick(env);
    }
    const v = correr('apm.40.frender', { payload: 'render' }, env);
    const perd = v[8].payload, ins = v[7].payload;
    ok(perd.iniciado && perd.teorico > 50, 'pérdidas en vivo: piezas posibles del turno', JSON.stringify(perd));
    ok(Math.abs(perd.teorico - perd.paros - perd.velocidad - perd.rechazos - perd.buenas) <= 2, 'la cascada en vivo suma');
    ok(ins.peso && ins.peso.n === pieza && ins.peso.bins.length > 3, 'el histograma de peso llega a la página Calidad', ins.peso && ins.peso.bins.length + ' barras');
    ok(ins.peso.cpk !== null && ins.peso.objetivo > 495 && ins.peso.lsl === 495, 'Cpk y peso recomendado en vivo', JSON.stringify([ins.peso.cpk, ins.peso.objetivo]));
    ok(ins.peso.bins.reduce((s, b) => s + b.n, 0) === ins.peso.n, 'las barras suman las piezas pesadas');
    const v0 = correr('apm.40.frender', { payload: 'render' }, iniciar());
    ok(v0[8].payload.teorico === 0 && v0[7].payload.peso === null, 'sin datos todo llega vacío y no falla');
}


// ───────────────────────── L · enlace MES → SCADA ─────────────────────────
console.log('\nL · orden, solicitudes y acuse del MES');
{
    const env = iniciar();
    const orden = (o, retain) => enviarOrden(env, o, retain);
    const buena = { id: 'OP-1', linea: 'E16', lotes: 3, piezas_por_lote: 50, ciclo_ideal_s: 5.5, peso_minimo_g: 500, peso_objetivo_g: 510,
                    inicio: new Date(T).toISOString(), fin: new Date(T + 20 * 60000).toISOString(), nota: 'prueba' };

    // validación: entrada no confiable
    const malas = [[null, 'sin cuerpo'], ['texto', 'no es un objeto'], [{ id: 'X', meta_piezas: 0 }, 'meta 0'], [{ id: 'X', meta_piezas: 10, linea: 'E99' }, 'otra línea'],
                   [{ meta_piezas: 10 }, 'sin id'], [{ id: 'X', meta_piezas: 10, ciclo_ideal_s: 0.1 }, 'ciclo fuera de rango'], [{ id: 'X', meta_piezas: 10, peso_minimo_g: 5 }, 'peso fuera de rango']];
    let rechazadas = 0;
    for (const [o] of malas) { const r = orden(o); if (r && r[0] && r[0].payload.estado === 'RECHAZADA') rechazadas++; }
    ok(rechazadas === malas.length - 1, 'las órdenes inválidas se rechazan con acuse al MES (el cuerpo vacío solo retira)', rechazadas + ' de ' + (malas.length - 1));
    ok(env.global.get('scada').orden === null, 'una orden rechazada no cambia el modelo');

    // aceptada: ciclo y peso se aplican con el turno recién empezado
    const r1 = orden(buena);
    const s1 = env.global.get('scada'), c1 = env.global.get('config');
    ok(r1[0].topic === 'apm/mes/orden/estado' && r1[0].retain === true && /^ACEPTADA/.test(r1[0].payload.estado), 'acuse retenido ACEPTADA', r1[0].payload.estado);
    ok(s1.orden.meta === 150 && c1.caso.cicloMetaS === 5.5 && c1.inspeccion.minimoG === 500, 'meta, ciclo ideal y límite de peso aplicados', JSON.stringify([s1.orden.meta, c1.caso.cicloMetaS, c1.inspeccion.minimoG]));
    ok(r1[1] && /Orden OP-1 aceptada/.test(r1[1].payload.mensaje), 'la bitácora anota la orden');
    ok(orden(JSON.parse(JSON.stringify(buena)), true)[1] === null, 'el mismo retenido al reconectar no llena la bitácora');

    // P1 aplica otro límite: aviso al MES
    correr('apm.15.finsp', { payload: { pieza: 1, peso: 505, minimo: 495, resultado: 'Conforme', causa: '' } }, env);
    const r2 = orden(Object.assign({}, buena));
    ok(r2[0].payload.estado === 'ACEPTADA_CON_AVISO' && /inspección de la línea rechaza por debajo de 495/.test(r2[0].payload.avisos.join(' ')), 'si P1 aplica otro límite el SCADA avisa al MES', r2[0].payload.estado);

    // el ciclo ideal no cambia a mitad de turno
    for (let t = 0; t < 120; t++) { T += 1000; tick(env); }
    const r3 = orden(Object.assign({}, buena, { id: 'OP-2', ciclo_ideal_s: 7 }));
    const c3 = env.global.get('config');
    ok(c3.caso.cicloMetaS === 5.5 && acuseNuevo(r3).payload.aplica.ciclo_ideal_s === 'proximo_turno', 'con el turno en marcha el ciclo ideal espera al próximo turno', c3.caso.cicloMetaS);
    correr('apm.20.foee', { topic: 'reiniciar' }, env);
    ok(env.global.get('config').caso.cicloMetaS === 7, 'al empezar el turno se aplica el ciclo pendiente');

    // panel: orden y proyección
    const v = correr('apm.40.frender', { payload: 'render' }, env);
    ok(v[5].payload.orden && v[5].payload.orden.id === 'OP-2' && v[5].payload.orden.meta === 150, 'el panel recibe la orden con su avance');

    // solicitudes
    const sol = (o) => correr('apm.60.fsol', { topic: 'apm/mes/solicitud', payload: o }, env);
    ok(sol({ id: 'S0', accion: 'BORRAR_TODO' })[0].payload.respuesta === 'RECHAZADA', 'una acción desconocida se rechaza');
    const s5 = sol({ id: 'S1', accion: 'paro', motivo: 'lote en revisión <b>x</b>' });
    const sc = env.global.get('scada');
    ok(sc.solicitud && sc.solicitud.accion === 'PARO' && !/[<>]/.test(sc.solicitud.motivo), 'la solicitud queda pendiente y su texto se limpia', JSON.stringify(sc.solicitud));
    ok(correr('apm.40.frender', { payload: 'render' }, env)[2].payload.solicitud.id === 'S1', 'la barra del panel recibe la solicitud');
    ok(sol({ id: 'S1', accion: 'PARO' }) === null, 'un reenvío de la misma solicitud se ignora');
    // el operador ACEPTA: STOP a los dos sistemas, respuesta al MES
    const a = correr('apm.60.fresp', { payload: { id: 'S1', decision: 'aceptar' } }, env);
    ok(a[0].payload.respuesta === 'ACEPTADA' && a[0].topic === 'apm/mes/solicitud/resp', 'respuesta ACEPTADA al MES');
    ok(Array.isArray(a[3]) && a[3].length === 2 && a[3].every((m) => m.payload.cmd === 'STOP') && a[3].map((m) => m.payload.sis).join() === 'nx,abb', 'aceptar un paro envía STOP a NX y a ABB');
    ok(env.global.get('scada').solicitud === null, 'la solicitud ya no está pendiente');
    ok(correr('apm.60.fresp', { payload: { id: 'S1', decision: 'aceptar' } }, env) === null, 'una respuesta repetida o ajena no hace nada');
    // rechazar y cierre de turno
    sol({ id: 'S2', accion: 'CERRAR_TURNO' });
    const rr = correr('apm.60.fresp', { payload: { id: 'S2', decision: 'rechazar' } }, env);
    ok(rr[0].payload.respuesta === 'RECHAZADA' && rr[3] === null && rr[4] === null, 'rechazar no ejecuta nada');
    sol({ id: 'S3', accion: 'CERRAR_TURNO' });
    ok(correr('apm.60.fresp', { payload: { id: 'S3', decision: 'aceptar' } }, env)[4].payload === 'cerrar', 'aceptar un cierre de turno lo dispara');
    // vence a los 5 min
    sol({ id: 'S4', accion: 'PARO' });
    ok(correr('apm.60.fvence', { payload: 1 }, env) === null, 'antes de 5 min no vence');
    T += 301000;
    const ve = correr('apm.60.fvence', { payload: 1 }, env);
    ok(ve && ve[0].payload.respuesta === 'VENCIDA' && env.global.get('scada').solicitud === null, 'a los 5 min vence y el MES se entera');

    // acuse del registro de turno
    ok(correr('apm.60.fack', { topic: 'apm/mes/turno/ack', payload: { id: '../../x' } }, env) === null, 'un acuse con id raro se ignora');
    const k = correr('apm.60.fack', { topic: 'apm/mes/turno/ack', payload: { id: 'TURNO-E16-20261124-0900' } }, env);
    ok(k && /acusó recibo/.test(k[0].payload.mensaje), 'el acuse del MES se anota');
    ok(correr('apm.60.fack', { topic: 'apm/mes/turno/ack', payload: { id: 'TURNO-E16-20261124-0900' } }, env) === null, 'el mismo acuse no se repite');

    // el registro del turno dice a qué orden pertenece
    for (let t = 0; t < 3; t++) { T += 1000; tick(env); }
    const cierre = correr('apm.50.fcierre', { payload: 'confirm_clicked' }, env);
    ok(cierre && cierre[0] && cierre[0].payload.orden && cierre[0].payload.orden.id === 'OP-2', 'el registro del MES lleva la orden', cierre && cierre[0] && JSON.stringify(cierre[0].payload.orden));
}


// ───────────────────────── M · lotes, orden cumplida y ritmo ─────────────────────────
console.log('\nM · órdenes por lotes: regla del múltiplo, avance, orden cumplida y ritmo');
{
    const env = iniciar();
    const orden = (o) => enviarOrden(env, o);
    // datos del caso
    const lote = env.global.get('config').caso.lote;
    ok(lote.piezas === 1098 && lote.litros === 4500 && lote.kg === 549, 'el lote de referencia sale del proyecto: 4.500 L → 549 kg → 1.098 piezas', JSON.stringify(lote));
    // regla del múltiplo
    const mala = orden({ id: 'X1', meta_piezas: 150 });
    ok(mala[0].payload.estado === 'RECHAZADA' && /no es un número entero de lotes/.test(mala[0].payload.motivos[0]), '150 piezas no es múltiplo del lote: se rechaza', mala[0].payload.motivos[0]);
    ok(JSON.stringify(mala[0].payload.sugerencia.opciones) === JSON.stringify([{ lotes: 1, meta_piezas: 1098 }]), 'sugiere la meta válida más cercana', JSON.stringify(mala[0].payload.sugerencia.opciones));
    const mala2 = orden({ id: 'X2', meta_piezas: 2000 });
    ok(mala2[0].payload.sugerencia.opciones.map((x) => x.lotes).join() === '1,2', 'entre dos lotes sugiere 1 y 2', JSON.stringify(mala2[0].payload.sugerencia.opciones));
    ok(orden({ id: 'X3', meta_piezas: 2196 })[0].payload.estado === 'ACEPTADA' && env.global.get('scada').orden.lotes.length === 2, '2.196 piezas = 2 lotes: se acepta');
    ok(orden({ id: 'X4', lotes: 2, meta_piezas: 500 })[0].payload.estado === 'RECHAZADA', 'meta que no coincide con los lotes se rechaza');
    ok(orden({ id: 'X5', lotes: ['A', 'A', 'B'] })[0].payload.meta_piezas === 2196, 'los ids repetidos no suman lotes');
    const cfg = env.global.get('config'); cfg.mes.regla = 'aviso'; env.global.set('config', cfg);
    const av = orden({ id: 'X6', meta_piezas: 1500 });
    ok(av[0].payload.estado === 'ACEPTADA_CON_AVISO' && env.global.get('scada').orden.lotes[1].piezas === 402, 'con regla «aviso» se acepta y el último lote queda incompleto', av[0].payload.avisos[0]);
    cfg.mes.regla = 'multiplo'; env.global.set('config', cfg);

    // avance por lotes y orden cumplida: 2 lotes de 5 piezas
    const ac = orden({ id: 'OP-M', lotes: ['B-Q1-001', 'B-Q1-002'], piezas_por_lote: 5, producto: 'Q1 campesino 500 g', fin: new Date(T + 10 * 60000).toISOString() });
    ok(ac[0].payload.estado === 'ACEPTADA_CON_AVISO' && /lote de prueba/.test(ac[0].payload.avisos.join()), 'un lote distinto del de referencia se acepta con aviso de prueba');
    let pick = 0, conf = 0;
    const eventos = [], mqtt = [];
    let cumplidaEn = null, lote1En = null;
    for (let t = 0; t <= 90; t++) {
        T += 1000;
        if (t > 0 && t % 4 === 0 && t <= 60) { pick++; conf++; }              // una pieza buena cada 4 s: 15 piezas
        p1(env, { Auto: true, BT01_Run: true, Count_Pick: pick, Count_OK: conf, Count_Reject: 0 });
        p2(env, [['programa', true]], 'EN_MARCHA');
        tick(env);
        correr('apm.20.fritmo', {}, env);
        const r = correr('apm.60.favance', {}, env);
        if (r) {
            if (r[0]) mqtt.push(r[0]);
            for (const e of [].concat(r[1] || [])) eventos.push(e.payload.mensaje);
            const o = env.global.get('scada').orden;
            if (o.idxLote === 1 && lote1En === null) lote1En = t;
            if (o.cumplidaTs && cumplidaEn === null) cumplidaEn = t;
        }
    }
    const so = env.global.get('scada').orden;
    ok(so.producido === 15 && so.lotes[0].buenas === 5 && so.lotes[1].buenas === 5, 'cada lote guarda solo sus 5 piezas y el resto es excedente', JSON.stringify([so.producido, so.lotes.map((l) => l.buenas)]));
    ok(lote1En !== null && cumplidaEn > lote1En, 'el primer lote cierra antes que la orden', lote1En + ' < ' + cumplidaEn);
    ok(eventos.filter((m) => /Lote B-Q1-00\d completo/.test(m)).length === 2, 'la bitácora anota cada lote completo');
    ok(eventos.filter((m) => /CUMPLIDA/.test(m)).length === 1, 'la orden cumplida se anota una sola vez');
    ok(mqtt.length === 1 && mqtt[0].payload.estado === 'CUMPLIDA' && mqtt[0].payload.lotes.length === 2 && mqtt[0].retain === true, 'el MES recibe CUMPLIDA con los lotes', JSON.stringify(mqtt[0] && mqtt[0].payload.duracion_s));
    ok(so.lotes[1].t1 > so.lotes[0].t1 && so.tInicioReal < so.lotes[0].t0 + 1, 'los lotes llevan su hora de inicio y fin');
    const v = correr('apm.40.frender', { payload: 'render' }, env);
    ok(v[2].payload.ordenCumplida && v[2].payload.ordenCumplida.excedente === 5, 'la barra ofrece decidir y cuenta el excedente', JSON.stringify(v[2].payload.ordenCumplida));
    ok(v[5].payload.orden.cumplida === true && v[5].payload.orden.lote === 2 && v[5].payload.orden.lotes === 2, 'el panel de OEE muestra la orden cumplida y su lote');
    const ri = v[9].payload;
    ok(ri.barras.length === 12 && ri.ideal === 10 && ri.actual > 0, 'el ritmo llega con 12 minutos de barras y el ideal', JSON.stringify([ri.ideal, ri.actual]));
    // el operador decide
    const seg = correr('apm.60.fresp', { payload: { id: 'OP-M', decision: 'seguir', de: 'orden' } }, env);
    ok(seg && seg[3] === null && env.global.get('scada').orden.avisoDescartado === true && !correr('apm.40.frender', { payload: 'render' }, env)[2].payload.ordenCumplida, '«Seguir» oculta el aviso y no detiene nada');
    const ce = correr('apm.60.fresp', { payload: { id: 'OP-M', decision: 'cerrar_parar', de: 'orden' } }, env);
    ok(Array.isArray(ce[0]) && ce[0][0].topic === 'apm/mes/orden/cierre' && ce[0][0].payload.estado === 'COMPLETADA' && ce[0][0].payload.lotes.length === 2, 'cerrar despacha el registro de la orden al MES con sus lotes');
    ok(ce[0][0].payload.duracion_s > 0 && ce[0][0].payload.producido === 15 && ce[0][0].payload.excedente === 5, 'el registro trae el tiempo para cumplirla y el excedente', JSON.stringify([ce[0][0].payload.duracion_s, ce[0][0].payload.excedente]));
    ok(ce[3] && ce[3].length === 2 && ce[3].every((m) => m.payload.cmd === 'STOP'), '«Cerrar y parar» envía STOP a NX y ABB');
    ok(env.global.get('scada').orden === null && env.global.get('scada').ordenesCerradas.length >= 1, 'la orden despachada deja de estar vigente y queda archivada');
    ok(correr('apm.60.fresp', { payload: { id: 'OP-M', decision: 'cerrar', de: 'orden' } }, env) === null, 'una decisión repetida no hace nada');
    // el registro del turno lleva la orden cerrada
    for (let t = 0; t < 3; t++) { T += 1000; tick(env); }
    const ci = correr('apm.50.fcierre', { payload: 'confirm_clicked' }, env);
    ok(ci[0].payload.ordenes_cerradas.some((x) => x.id === 'OP-M' && x.lotes.length === 2), 'el registro del turno incluye las órdenes cerradas con sus lotes');
    fs.writeFileSync(path.join(salidaDir, 'registro_m.json'), JSON.stringify(ci[0].payload));
    const doc = correr('apm.50.fdoc', { payload: ci[0].payload }, env);
    const html = env.global.get('ultimoInforme').html;
    ok(/Órdenes de producción y lotes/.test(html) && /B-Q1-001/.test(html) && /Tiempo para cumplir la orden/.test(html), 'el PDF trae la sección de órdenes y lotes');
}


// ───────────────────────── N · datos del turno, límite de 7 h y alarmas ISA-18.2 ─────────────────────────
console.log('\nN · responsable, trabajadores, observaciones, límite del turno y alarmas con prioridad');
{
    const env = iniciar();
    T += 10000;
    for (let t = 0; t < 5; t++) { T += 1000; p1(env, { Auto: true, BT01_Run: true, Count_Pick: t, Count_OK: t, Count_Reject: 0 }); p2(env, [['programa', true]], 'EN_MARCHA'); tick(env); }
    // datos del turno
    const dt = correr('apm.50.fdatos', { topic: 'datos', payload: { responsable: '  Ana <b>Gómez</b> ', trabajadores: 'Luis Pérez, , Marta  Ruiz;Pedro' } }, env);
    const g = env.global.get('datosTurno');
    ok(g.responsable === 'Ana b Gómez /b' || !/[<>]/.test(g.responsable), 'el responsable se limpia de marcas', JSON.stringify(g.responsable));
    ok(g.trabajadores === 'Luis Pérez, Marta Ruiz, Pedro', 'los trabajadores se separan y se limpian', g.trabajadores);
    ok(correr('apm.50.fdatos', { topic: 'datos', payload: 'texto' }, env) === null, 'unos datos que no son un objeto se ignoran');
    const v = correr('apm.40.frender', { payload: 'render' }, env);
    ok(v[10].payload.datos.responsable === g.responsable && v[10].payload.iniciado === true, 'la tarjeta de acciones recibe el responsable guardado');
    ok(v[5].payload.maxTurnoS === 25200, 'el panel conoce el límite de 7 h');
    // cierre con las observaciones del supervisor
    const largo = 'x'.repeat(2000);
    const ci = correr('apm.50.fcierre', { topic: 'cerrar', payload: { responsable: 'Ana Gómez', trabajadores: 'Luis, Marta', observaciones: 'Paro por <script>alert(1)</script> falta de película.\nSe revisó el sello.' + largo } }, env);
    const reg = ci[0].payload;
    ok(reg.responsable === 'Ana Gómez' && reg.trabajadores.join('|') === 'Luis|Marta', 'el registro lleva el responsable y los trabajadores', JSON.stringify([reg.responsable, reg.trabajadores]));
    ok(reg.observaciones_supervisor.length <= 800 && !/[<>]/.test(reg.observaciones_supervisor) && /\n/.test(reg.observaciones_supervisor), 'las observaciones se acotan a 800, sin marcas y conservan los saltos de línea');
    correr('apm.50.fdoc', { payload: reg }, env);
    const html = env.global.get('ultimoInforme').html;
    ok(/Ana Gómez/.test(html) && /Luis, Marta/.test(html) && /falta de película/.test(html) && !/<script>/.test(html), 'el PDF muestra responsable, trabajadores y observaciones, sin inyectar marcas');
    ok(/Responsable del turno/.test(html), 'las firmas incluyen al responsable del turno');
    // cierre pedido por el MES: usa los datos guardados y deja las observaciones vacías
    for (let t = 0; t < 3; t++) { T += 1000; tick(env); }
    const c2 = correr('apm.50.fcierre', { payload: 'cerrar' }, env);
    ok(c2[0].payload.responsable === 'Ana Gómez' && c2[0].payload.observaciones_supervisor === '', 'un cierre pedido por el MES usa el responsable guardado');

    // límite de 7 h
    const e2 = iniciar();
    for (let t = 0; t < 3; t++) { T += 1000; tick(e2); }
    const sc = e2.global.get('scada');
    sc.oee.inicio = T - (6 * 3600 + 40 * 60) * 1000; e2.global.set('scada', sc);
    correr('apm.20.fvig', { topic: 'tick' }, e2);
    let al = e2.global.get('scada').alarmas['turno.limite'];
    ok(al && al.prioridad === 'BAJA' && /quedan \d+ min/.test(al.mensaje) && al.ficha && /relevo/.test(al.ficha.accion[0]), 'a 6 h 40 min avisa (BAJA) que faltan minutos para las 7 h, con su ficha', al && al.mensaje);
    sc.oee.inicio = T - (7 * 3600 + 120) * 1000; e2.global.set('scada', sc);
    const r7 = correr('apm.20.fvig', { topic: 'tick' }, e2);
    al = e2.global.get('scada').alarmas['turno.limite'];
    ok(al && al.prioridad === 'ALTA' && /pasó el límite de 7 h/.test(al.mensaje), 'pasadas las 7 h la alarma es ALTA', al && al.mensaje);
    // prioridad y reconocimiento (ISA-18.2)
    const sc2 = e2.global.get('scada'); sc2.broker.conectado = false; e2.global.set('scada', sc2);
    const r1 = correr('apm.20.fvig', { topic: 'tick' }, e2);
    ok(/\[ALTA\]/.test(r7[1].map((m) => m.payload.mensaje).join(' ')), 'la bitácora anota la prioridad de la alarma');
    let barra = correr('apm.40.frender', { payload: 'render' }, e2)[2].payload;
    ok(barra.alarmas.length >= 2 && barra.alarmas.every((a) => a.prioridad && a.reconocida === false), 'todas las alarmas nuevas llegan sin reconocer y con prioridad');
    const reconocer = (clave) => correr('apm.60.fresp', { payload: { de: 'alarma', decision: 'reconocer', clave } }, e2);
    ok(correr('apm.60.fresp', { payload: { de: 'alarma', decision: 'reconocer' } }, e2) === null && reconocer('no-existe') === null && reconocer('__proto__') === null,
        'sin decir cuál, o con una que no existe, no se reconoce ninguna (ya no hay «reconocer todas»)');
    const claves = barra.alarmas.map((a) => a.clave);
    const rc = reconocer(claves[0]);
    ok(rc && /reconoció la alarma \[/.test(rc[1].payload.mensaje), 'el operador reconoce una alarma', rc && rc[1].payload.mensaje.slice(0, 80));
    correr('apm.20.fvig', { topic: 'tick' }, e2);
    barra = correr('apm.40.frender', { payload: 'render' }, e2)[2].payload;
    ok(barra.alarmas.filter((a) => a.reconocida).map((a) => a.clave).join() === claves[0], 'solo queda reconocida esa: las demás siguen pidiendo atención', barra.alarmas.map((a) => a.clave + ':' + a.reconocida).join(' '));
    ok(reconocer(claves[0]) === null, 'reconocer otra vez la misma no hace nada');
    for (const k of claves.slice(1)) reconocer(k);
    correr('apm.20.fvig', { topic: 'tick' }, e2);
    barra = correr('apm.40.frender', { payload: 'render' }, e2)[2].payload;
    ok(barra.alarmas.length >= 2 && barra.alarmas.every((a) => a.reconocida === true && a.reconocidaTs), 'reconocida sigue activa hasta que se normaliza, con la hora del reconocimiento');
    const sc3 = e2.global.get('scada'); sc3.broker.conectado = true; e2.global.set('scada', sc3);
    const r2 = correr('apm.20.fvig', { topic: 'tick' }, e2);
    ok(!e2.global.get('scada').alarmas['broker'] && /Normalizada/.test(r2[1].map((m) => m.payload.mensaje).join(' ')), 'al normalizarse la alarma desaparece');
}

// ───────────────────────── O · integridad del registro y viabilidad de las órdenes ─────────────────────────
console.log('\nO · invariantes del registro (3 turnos de 3 h) y ventana de las órdenes');
{
    const env = iniciar();
    const orden = (o) => enviarOrden(env, o);
    const iso = (x) => new Date(x).toISOString();
    const inviable = orden({ id: 'V1', meta_piezas: 1098, inicio: iso(T), fin: iso(T + 3600000) });
    ok(inviable[0].payload.estado === 'ACEPTADA_CON_AVISO' && /no alcanza/.test(inviable[0].payload.avisos.join(' ')), 'una ventana de 60 min para 1.098 piezas se acepta con aviso de que no alcanza', inviable[0].payload.avisos.join(' | '));
    const viable = orden({ id: 'V2', meta_piezas: 1098, inicio: iso(T), fin: iso(T + 3 * 3600000) });
    ok(!/no alcanza/.test((viable[0].payload.avisos || []).join(' ')), 'una ventana de 3 h para 1.098 piezas no genera aviso de capacidad');
    const salida = require('child_process').execSync('node scripts/casos_demo.js', { cwd: raiz, encoding: 'utf8', timeout: 120000 });
    ok(/Caso A/.test(salida) && /Caso B/.test(salida) && /Caso C/.test(salida), 'los tres casos de demostración se generan');
    ok(!/✘/.test(salida), 'el OEE es buenas × ciclo ideal ÷ turno, las pérdidas suman, la tendencia suma y toda pieza buena tiene orden o queda declarada sin orden', (salida.match(/✘.*/g) || []).join(' | '));
}

// ───────────────────────── P · modo automático de órdenes ─────────────────────────
console.log('\nP · modo automático: arranque de órdenes limpias, casos especiales y cierre');
{
    const E1 = (env, d) => { env.mem1 = d; p1(env, d); };
    const E2 = (env, tags, est) => { env.mem2 = [tags, est]; p2(env, tags, est); };
    const parada = (env) => { E1(env, { Auto: false, BT01_Run: false, Count_Pick: 0, Count_OK: 0, Count_Reject: 0 }); E2(env, [['programa', false]], 'DETENIDO'); };
    const arrancar = (env) => { E1(env, { Auto: true, BT01_Run: true, Count_Pick: 0, Count_OK: 0, Count_Reject: 0 }); E2(env, [['programa', true]], 'EN_MARCHA'); };
    const sala = { cmds: [], eventos: [] };
    // un segundo de reloj: el modo automático y sus salidas (comandos → emisión, decisiones → respuesta)
    const seg = (env, msg) => {
        T += 1000;
        if (env.mem1) p1(env, env.mem1); if (env.mem2) p2(env, env.mem2[0], env.mem2[1]);   // los equipos publican cada segundo
        const r = correr('apm.60.fauto', msg || reloj('apm.60.autot'), env);
        if (!r) return null;
        for (const m of [].concat(r[0] || [])) { sala.cmds.push(m.payload.sis + ':' + m.payload.cmd); correr('apm.30.femit', m, env); }
        for (const e of [].concat(r[1] || [])) sala.eventos.push(e.payload.mensaje);
        for (const m of [].concat(r[3] || [])) {
            const o = correr('apm.60.fresp', m, env);
            for (const m2 of [].concat(o && o[3] || [])) { sala.cmds.push(m2.payload.sis + ':' + m2.payload.cmd); correr('apm.30.femit', m2, env); }
        }
        return r;
    };
    const orden = (env, o) => enviarOrden(env, o);
    const nuevo = () => { sala.cmds.length = 0; sala.eventos.length = 0; const env = iniciar(); T += 10000; parada(env); for (let i = 0; i < 3; i++) { T += 1000; tick(env); } return env; };
    const pend = (env) => env.global.get('scada').auto && env.global.get('scada').auto.pendiente;

    // 1 · apagado (el estado de fábrica): nada arranca solo
    let env = nuevo();
    orden(env, { id: 'M1', meta_piezas: 1098 });
    for (let i = 0; i < 60; i++) seg(env);
    ok(!pend(env) && sala.cmds.length === 0, 'con el modo apagado una orden no genera cuenta regresiva ni comandos');

    // 2 · activar → cuenta regresiva de 30 s → START de NX y, cuando NX está en marcha, de ABB
    seg(env, { payload: { de: 'auto', decision: 'activar' } });
    seg(env);
    ok(pend(env) && pend(env).tipo === 'INICIO' && pend(env).id === 'M1', 'activado el modo, la orden limpia queda en cuenta regresiva de inicio', JSON.stringify(pend(env)));
    const barra = correr('apm.40.frender', { payload: 'render' }, env)[2].payload;
    ok(barra.auto.activo === true && barra.auto.pendiente.tipo === 'INICIO' && barra.auto.pendiente.restanteS > 0 && barra.auto.pendiente.restanteS <= 30, 'la barra recibe el modo y los segundos que faltan', JSON.stringify(barra.auto));
    for (let i = 0; i < 27; i++) seg(env);
    ok(sala.cmds.length === 0, 'antes de los 30 s no sale ningún comando', sala.cmds.join());
    for (let i = 0; i < 4; i++) seg(env);
    ok(sala.cmds.join() === 'nx:START', 'a los 30 s sale el START de NX y solo ese', sala.cmds.join());
    ok(!pend(env), 'la cuenta regresiva termina al enviar el START');
    seg(env);
    ok(sala.cmds.join() === 'nx:START', 'ABB espera a que NX esté en marcha (permisivo)');
    E1(env, { Auto: true, BT01_Run: true, Count_Pick: 0, Count_OK: 0, Count_Reject: 0 });
    seg(env);
    ok(sala.cmds.join() === 'nx:START,abb:START', 'con NX en marcha sale el START de ABB', sala.cmds.join());
    E2(env, [['programa', true]], 'EN_MARCHA');
    seg(env);
    ok(sala.eventos.some((e) => /Arranque automático completo/.test(e)), 'la bitácora anota que el arranque se completó');
    ok(env.global.get('scada').auto.cuenta.inicios === 1, 'el turno cuenta 1 inicio automático');

    // ── la hora de la orden: antes de «inicio» no arranca nada solo ──
    {
        const isoEn = (ms) => new Date(T + ms).toISOString();
        const activar = (e) => seg(e, { payload: { de: 'auto', decision: 'activar' } });
        const franja = (e) => correr('apm.40.frender', { payload: 'render' }, e)[2].payload.auto.pendiente;
        let eh = nuevo();
        activar(eh);
        orden(eh, { id: 'H1', meta_piezas: 1098, inicio: isoEn(10 * 60000) });
        for (let i = 0; i < 120; i++) seg(eh);
        ok(pend(eh) && pend(eh).tipo === 'HORA' && sala.cmds.length === 0, 'una orden con hora futura no arranca: queda anunciada como programada', JSON.stringify(pend(eh)) + ' ' + sala.cmds.join());
        ok(franja(eh).tipo === 'HORA' && franja(eh).hora === eh.global.get('scada').orden.inicio, 'la franja recibe la hora programada', JSON.stringify(franja(eh)));
        ok(sala.eventos.filter((e) => /programada para las/.test(e)).length === 1, 'la bitácora lo anota una sola vez');
        T += 10 * 60000 - 125000;
        for (let i = 0; i < 3; i++) seg(eh);
        ok(pend(eh).tipo === 'HORA' && sala.cmds.length === 0, 'segundos antes de la hora sigue esperando');
        for (let i = 0; i < 5; i++) seg(eh);
        ok(pend(eh) && pend(eh).tipo === 'INICIO', 'llegada la hora empieza la cuenta regresiva normal', JSON.stringify(pend(eh)));
        for (let i = 0; i < 31; i++) seg(eh);
        ok(sala.cmds.join() === 'nx:START', 'y a los 30 s sale el START', sala.cmds.join());

        // sin cola: una orden de otro producto que llega con la línea parada tampoco arranca sola
        eh = nuevo(); activar(eh);
        eh.global.get('scada').productoLinea = { clave: 'Q1', nombre: 'Q1 campesino 500 g' };
        orden(eh, { id: 'C1', producto_id: 'Q2', meta_piezas: 819 });
        for (let i = 0; i < 60; i++) seg(eh);
        ok(pend(eh) && pend(eh).tipo === 'DECISION' && /cambio de producto/.test(pend(eh).motivos.join()) && sala.cmds.length === 0, 'una orden de otro producto no arranca sola aunque no venga de la cola', JSON.stringify(pend(eh)) + ' ' + sala.cmds.join());
        eh = nuevo(); activar(eh);
        eh.global.get('scada').productoLinea = { clave: 'Q1', nombre: 'Q1 campesino 500 g' };
        orden(eh, { id: 'C2', producto: 'Q1 campesino 500 g', meta_piezas: 1098 });
        seg(eh);
        ok(pend(eh) && pend(eh).tipo === 'INICIO', 'del mismo producto (por código o por producto_id) sí hay cuenta regresiva', JSON.stringify(pend(eh)));

        eh = nuevo(); activar(eh);
        orden(eh, { id: 'H2', meta_piezas: 1098, inicio: isoEn(3600000) });
        seg(eh);
        seg(eh, { payload: { de: 'auto', decision: 'ahora', id: 'H2' } });
        ok(sala.cmds.join() === 'nx:START' && sala.eventos.some((e) => /antes de la hora programada/.test(e)), 'el operador puede adelantarla y queda registrado', sala.cmds.join());

        eh = nuevo(); activar(eh);
        orden(eh, { id: 'H3', meta_piezas: 1098, inicio: isoEn(60000) });
        seg(eh);
        seg(eh, { payload: { de: 'auto', decision: 'espera', id: 'H3' } });
        for (let i = 0; i < 150; i++) seg(eh);
        ok(!pend(eh) && sala.cmds.length === 0, 'dejada en manual, tampoco arranca sola al llegar la hora', sala.cmds.join());

        eh = nuevo(); activar(eh);
        orden(eh, { id: 'H4', meta_piezas: 1098 });
        for (let i = 0; i < 10; i++) seg(eh);
        ok(pend(eh).tipo === 'INICIO', 'sin hora, la cuenta regresiva empieza al llegar la orden');
        orden(eh, { id: 'H4', meta_piezas: 1098, inicio: isoEn(3600000) });
        for (let i = 0; i < 60; i++) seg(eh);
        ok(pend(eh).tipo === 'HORA' && sala.cmds.length === 0, 'si el MES reenvía la orden con hora futura, la cuenta se descarta', JSON.stringify(pend(eh)) + ' ' + sala.cmds.join());
    }

    // 3 · cancelar: el START queda manual
    env = nuevo();
    seg(env, { payload: { de: 'auto', decision: 'activar' } });
    orden(env, { id: 'M2', meta_piezas: 1098 });
    seg(env); seg(env);
    seg(env, { payload: { de: 'auto', decision: 'cancelar', id: 'M2' } });
    for (let i = 0; i < 60; i++) seg(env);
    ok(sala.cmds.length === 0 && !pend(env) && env.global.get('scada').auto.cuenta.cancelados === 1, 'cancelar la cuenta regresiva deja el START en manual y no insiste');

    // 4 · «iniciar ya»
    env = nuevo();
    seg(env, { payload: { de: 'auto', decision: 'activar' } });
    orden(env, { id: 'M3', meta_piezas: 1098 });
    seg(env); seg(env);
    seg(env, { payload: { de: 'auto', decision: 'ahora', id: 'M3' } });
    ok(sala.cmds[0] === 'nx:START', '«iniciar ya» adelanta el START', sala.cmds.join());

    // 5 · caso especial: orden con aviso (el peso del MES no es el de la inspección) → decide el operador
    env = nuevo();
    correr('apm.15.finsp', { payload: { pieza: 1, peso: 505, minimo: 495, resultado: 'Conforme', causa: '' } }, env);
    seg(env, { payload: { de: 'auto', decision: 'activar' } });
    orden(env, { id: 'M4', meta_piezas: 1098, peso_minimo_g: 500 });
    seg(env); seg(env);
    ok(pend(env) && pend(env).tipo === 'DECISION' && /con aviso/.test(pend(env).motivos.join()), 'una orden con aviso no arranca sola: queda para decidir', JSON.stringify(pend(env)));
    for (let i = 0; i < 45; i++) seg(env);
    ok(sala.cmds.length === 0, 'un caso especial no arranca aunque pase el tiempo');
    seg(env, { payload: { de: 'auto', decision: 'ahora', id: 'M4' } });
    ok(sala.cmds[0] === 'nx:START' && env.global.get('scada').auto.cuenta.decisiones === 1, '«Iniciar de todos modos» arranca y cuenta una decisión especial', sala.cmds.join());

    // 6 · caso especial duro: un equipo en falla no arranca ni aunque el operador insista
    env = nuevo();
    E2(env, [['programa', false]], 'FALLA');
    seg(env, { payload: { de: 'auto', decision: 'activar' } });
    orden(env, { id: 'M5', meta_piezas: 1098 });
    seg(env); seg(env);
    ok(pend(env) && pend(env).tipo === 'DECISION' && /en falla/.test(pend(env).motivos.join()), 'un equipo en falla convierte el inicio en decisión del operador', JSON.stringify(pend(env) && pend(env).motivos));
    seg(env, { payload: { de: 'auto', decision: 'ahora', id: 'M5' } });
    ok(sala.cmds.length === 0 && sala.eventos.some((e) => /No se puede arrancar/.test(e)), 'ni «Iniciar de todos modos» arranca un equipo en falla');
    seg(env, { payload: { de: 'auto', decision: 'espera', id: 'M5' } });
    ok(!pend(env), '«Dejar en espera» descarta la decisión');

    // 7 · la línea ya está en marcha: no hay nada que arrancar
    env = nuevo();
    arrancar(env);
    seg(env, { payload: { de: 'auto', decision: 'activar' } });
    orden(env, { id: 'M6', meta_piezas: 1098 });
    for (let i = 0; i < 40; i++) seg(env);
    ok(!pend(env) && sala.cmds.length === 0, 'con la línea ya en marcha la orden cuenta sin cuenta regresiva ni comandos');

    // 8 · orden cumplida: cuenta regresiva y cierre (despacho al MES y STOP)
    env = nuevo();
    arrancar(env);
    seg(env, { payload: { de: 'auto', decision: 'activar' } });
    orden(env, { id: 'M7', lotes: ['L1'], piezas_por_lote: 5 });
    for (let k = 1; k <= 6; k++) { T += 1000; E1(env, { Auto: true, BT01_Run: true, Count_Pick: k, Count_OK: k, Count_Reject: 0 }); E2(env, [['programa', true]], 'EN_MARCHA'); tick(env); correr('apm.60.favance', {}, env); }
    seg(env);
    ok(pend(env) && pend(env).tipo === 'CIERRE', 'orden cumplida: cuenta regresiva de cierre', JSON.stringify(pend(env)));
    const barra2 = correr('apm.40.frender', { payload: 'render' }, env)[2].payload;
    ok(barra2.ordenCumplida === null && barra2.auto.pendiente.tipo === 'CIERRE', 'con el modo automático la franja de orden cumplida es la del modo, no la manual');
    for (let i = 0; i < 31; i++) seg(env);
    ok(sala.cmds.filter((c) => /STOP/.test(c)).length === 2, 'a los 30 s se despacha la orden y se envía STOP a NX y ABB', sala.cmds.join());
    ok(env.global.get('scada').orden === null && env.global.get('scada').ordenesCerradas.some((x) => x.id === 'M7' && x.estado === 'COMPLETADA'), 'la orden queda cerrada como COMPLETADA');
    ok(env.global.get('scada').auto.cuenta.cierres === 1, 'el turno cuenta 1 cierre automático');

    // 9 · «seguir produciendo» y desactivar
    env = nuevo();
    arrancar(env);
    seg(env, { payload: { de: 'auto', decision: 'activar' } });
    orden(env, { id: 'M8', lotes: ['L1'], piezas_por_lote: 3 });
    for (let k = 1; k <= 4; k++) { T += 1000; E1(env, { Auto: true, BT01_Run: true, Count_Pick: k, Count_OK: k, Count_Reject: 0 }); E2(env, [['programa', true]], 'EN_MARCHA'); tick(env); correr('apm.60.favance', {}, env); }
    seg(env);
    seg(env, { payload: { de: 'auto', decision: 'seguir', id: 'M8' } });
    for (let i = 0; i < 40; i++) seg(env);
    ok(sala.cmds.length === 0 && env.global.get('scada').orden && env.global.get('scada').orden.id === 'M8' && !pend(env), '«Seguir produciendo» no cierra ni para la línea');
    seg(env, { payload: { de: 'auto', decision: 'desactivar' } });
    ok(env.global.get('scada').auto.activo === false, 'el operador puede desactivar el modo');

    // 10 · el registro del turno dice qué hizo el modo automático; y los datos del turno incompletos se marcan
    env = nuevo();
    arrancar(env);
    seg(env, { payload: { de: 'auto', decision: 'activar' } });
    for (let t2 = 0; t2 < 3; t2++) { T += 1000; tick(env); }
    const cierre = correr('apm.50.fcierre', { payload: 'cerrar' }, env);
    const reg = cierre[0].payload;
    ok(reg.automatizacion && reg.automatizacion.modo_automatico_al_cierre === true && reg.automatizacion.inicios_automaticos === 0, 'el registro del turno trae la sección de automatización');
    ok(reg.datos_turno_completos === false, 'sin responsable ni trabajadores el cierre se marca provisional');
    const al = iniciar(); T += 5000; parada(al);
    ok(!correr('apm.40.frender', { payload: 'render' }, al)[2].payload.auto.activo, 'el modo automático arranca apagado');
}

// ───────────────────────── Q · cola de órdenes, producto y tiempo sin orden ─────────────────────────
console.log('\nQ · cola de órdenes: prioridad, retiro, activación en cadena, producto y tiempo sin orden');
{
    const env = iniciar(); T += 10000;
    const orden = (o) => enviarOrden(env, o);
    const sc = () => env.global.get('scada');
    const todos = (r) => [].concat(r[0] || []);
    // sin orden vigente, «cola» no espera: arranca
    const a = orden({ id: 'Q-A', lotes: 1, piezas_por_lote: 5, cola: true });
    ok(sc().orden && sc().orden.id === 'Q-A' && (!sc().cola || sc().cola.length === 0), 'con «cola» y sin orden vigente, la orden arranca como siempre');
    // con vigente: espera
    const b = orden({ id: 'Q-B', lotes: 1, piezas_por_lote: 5, cola: true });
    const msgB = todos(b);
    ok(sc().orden.id === 'Q-A' && sc().cola.map((x) => x.id).join() === 'Q-B', 'con orden vigente la nueva espera en la cola y no la reemplaza');
    ok(msgB[0].payload.estado === 'EN_COLA' && msgB[0].retain === false && msgB[0].payload.posicion === 1, 'acuse EN_COLA sin retener y con su puesto', JSON.stringify(msgB[0].payload).slice(0, 120));
    ok(msgB[1].topic === 'apm/mes/orden/cola' && msgB[1].retain === true && msgB[1].payload.vigente === 'Q-A' && msgB[1].payload.cola.length === 1, 'el estado de la cola se publica retenido', JSON.stringify(msgB[1].payload).slice(0, 140));
    // prioridad: una urgente pasa delante
    orden({ id: 'Q-C', lotes: 1, piezas_por_lote: 5, cola: true });
    orden({ id: 'Q-U', lotes: 1, piezas_por_lote: 5, cola: true, prioridad: 1 });
    ok(sc().cola.map((x) => x.id).join() === 'Q-U,Q-B,Q-C', 'la prioridad 1 pasa delante y el resto sigue por llegada', sc().cola.map((x) => x.id).join());
    // un reenvío actualiza sin duplicar ni llenar la bitácora
    const rr = orden({ id: 'Q-B', lotes: 1, piezas_por_lote: 5, cola: true, prioridad: 1 });
    ok(sc().cola.length === 3 && rr[1] === null && sc().cola.map((x) => x.id).join() === 'Q-U,Q-B,Q-C', 'reenviar la misma orden en cola la actualiza (misma prioridad, llegada original) sin duplicarla');
    // retirar
    const ret = orden({ id: 'Q-C', retirar: true });
    ok(sc().cola.map((x) => x.id).join() === 'Q-U,Q-B' && todos(ret)[0].payload.estado === 'RETIRADA_DE_COLA', 'el MES retira una orden de la cola');
    ok(todos(orden({ id: 'NO-EXISTE', retirar: true }))[0].payload.estado === 'RECHAZADA', 'retirar una orden que no está en la cola se rechaza');
    ok(todos(orden({ id: 'Q-A', retirar: true }))[0].payload.estado === 'RECHAZADA' && sc().orden.id === 'Q-A', 'la orden vigente no se retira por la cola');
    // la cola no se mueve mientras la vigente siga
    ok(correr('apm.60.fcola', {}, env) === null && sc().orden.id === 'Q-A', 'la cola espera mientras la orden vigente siga abierta');
    // la vigente se despacha → pasa la siguiente
    sc().oee = null;
    p1(env, { Auto: true, BT01_Run: true, Count_Pick: 0, Count_OK: 0, Count_Reject: 0 });
    for (let k = 1; k <= 6; k++) { T += 1000; p1(env, { Auto: true, BT01_Run: true, Count_Pick: k, Count_OK: k, Count_Reject: 0 }); p2(env, [['programa', true]], 'EN_MARCHA'); tick(env); correr('apm.60.favance', {}, env); }
    const cierre = correr('apm.60.fresp', { payload: { id: 'Q-A', decision: 'cerrar', de: 'orden' } }, env);
    ok(sc().orden === null && sc().cola.length === 2, 'al despachar la vigente queda libre y la cola intacta');
    const act = correr('apm.60.fcola', {}, env);
    ok(sc().orden && sc().orden.id === 'Q-U' && sc().cola.map((x) => x.id).join() === 'Q-B', 'la siguiente por prioridad pasa a ejecución', sc().orden && sc().orden.id);
    const m = todos(act);
    ok(/^ACTIVADA/.test(m[0].payload.estado) && m[0].payload.desde_cola === true && m[0].retain === true && m[1].payload.cola.length === 1, 'acuse ACTIVADA retenido y cola actualizada');
    ok(sc().ordenPrev === null && sc().orden.estado === 'EN_CURSO' && sc().orden.producido === 0, 'la orden activada cuenta desde cero');
    const barra = correr('apm.40.frender', { payload: 'render' }, env);
    ok(barra[5].payload.cola.length === 1 && barra[5].payload.cola[0].id === 'Q-B', 'el panel de OEE conoce lo que sigue en la cola');

    // activación con el peso mínimo del MES distinto del de la inspección: aviso
    const env2 = iniciar(); T += 10000;
    const o2 = (o) => enviarOrden(env2, o);
    correr('apm.15.finsp', { payload: { pieza: 1, peso: 505, minimo: 495, resultado: 'Conforme', causa: '' } }, env2);
    o2({ id: 'R-1', lotes: 1, piezas_por_lote: 5 });
    o2({ id: 'R-2', lotes: 1, piezas_por_lote: 5, cola: true, peso_minimo_g: 500 });
    ok(env2.global.get('config').inspeccion.minimoG !== 500, 'una orden en cola no cambia el peso mínimo hasta que se activa');
    correr('apm.60.fresp', { payload: { id: 'R-1', decision: 'cerrar', de: 'orden' } }, env2);
    env2.global.get('scada').orden = null;
    const a2 = correr('apm.60.fcola', {}, env2);
    ok(env2.global.get('config').inspeccion.minimoG === 500 && a2[0][0].payload.estado === 'ACTIVADA_CON_AVISO', 'al activarse aplica su peso mínimo y avisa de la discrepancia con la inspección', a2[0][0].payload.estado);

    // producto: el lote depende de producto_id (Q2 doble crema = 819 piezas)
    const env3 = iniciar(); T += 10000;
    const q2 = correr('apm.60.forden', { topic: 'apm/mes/orden', payload: { id: 'D-1', lotes: 1, producto_id: 'Q2' } }, env3);
    const so = env3.global.get('scada').orden;
    ok(so && so.meta === 819 && so.receta === 'RM-Q2-v1' && so.tina === 'TQ-302' && /doble crema/i.test(so.producto), 'producto_id Q2: lote de 819 piezas, receta y tina de la doble crema', so && JSON.stringify([so.meta, so.receta, so.tina]));
    ok(!/lote de prueba/.test((q2[0].payload.avisos || []).join()), 'el lote de Q2 no se toma por lote de prueba');
    const q1 = correr('apm.60.forden', { topic: 'apm/mes/orden', payload: { id: 'D-2', lotes: 1 } }, env3);
    ok(env3.global.get('scada').orden.meta === 1098, 'sin producto_id sigue siendo el lote de campesino (1.098 piezas)');

    // modo automático: con otra orden esperando, al cumplirse la línea sigue sin parar
    const env4 = iniciar(); T += 10000;
    const E1 = (d) => { env4.mem1 = d; p1(env4, d); }, E2 = (tags, est) => { env4.mem2 = [tags, est]; p2(env4, tags, est); };
    E1({ Auto: true, BT01_Run: true, Count_Pick: 0, Count_OK: 0, Count_Reject: 0 }); E2([['programa', true]], 'EN_MARCHA');
    const cmds = [];
    const seg = (msg) => {
        T += 1000; p1(env4, env4.mem1); p2(env4, env4.mem2[0], env4.mem2[1]);
        const r = correr('apm.60.fauto', msg || reloj('apm.60.autot'), env4);
        if (r) {
            for (const mm of [].concat(r[0] || [])) { cmds.push(mm.payload.sis + ':' + mm.payload.cmd); correr('apm.30.femit', mm, env4); }
            for (const mm of [].concat(r[3] || [])) { cmds.push('dec:' + mm.payload.decision); const oo = correr('apm.60.fresp', mm, env4); for (const m2 of [].concat(oo && oo[3] || [])) cmds.push(m2.payload.sis + ':' + m2.payload.cmd); }
        }
        correr('apm.60.fcola', {}, env4);
    };
    seg({ payload: { de: 'auto', decision: 'activar' } });
    correr('apm.60.forden', { topic: 'apm/mes/orden', payload: { id: 'S-1', lotes: 1, piezas_por_lote: 3 } }, env4);
    correr('apm.60.forden', { topic: 'apm/mes/orden', payload: { id: 'S-2', lotes: 1, piezas_por_lote: 3, cola: true } }, env4);
    for (let k = 1; k <= 4; k++) { T += 1000; E1({ Auto: true, BT01_Run: true, Count_Pick: k, Count_OK: k, Count_Reject: 0 }); tick(env4); correr('apm.60.favance', {}, env4); }
    seg();
    const bp = correr('apm.40.frender', { payload: 'render' }, env4)[2].payload;
    ok(bp.auto.pendiente && bp.auto.pendiente.tipo === 'CIERRE' && bp.auto.pendiente.siguiente === 'S-2', 'la franja anuncia que la línea seguirá con la orden en cola', JSON.stringify(bp.auto.pendiente));
    for (let i = 0; i < 31; i++) seg();
    ok(cmds.includes('dec:cerrar') && !cmds.some((c) => /STOP/.test(c)), 'con otra orden en cola la orden cumplida se despacha SIN parar la línea', cmds.join());
    ok(env4.global.get('scada').orden && env4.global.get('scada').orden.id === 'S-2' && env4.global.get('scada').ordenesCerradas.some((x) => x.id === 'S-1' && x.estado === 'COMPLETADA'), 'la orden siguiente queda en ejecución y la anterior despachada');

    // la misma cola, pero la segunda orden tiene hora futura: la línea no sigue de largo
    {
        cmds.length = 0;
        env4.global.get('scada').orden = null; env4.global.get('scada').cola = [];
        env4.global.get('scada').auto.pendiente = null; env4.global.get('scada').auto.fase = null;
        correr('apm.60.forden', { topic: 'apm/mes/orden', payload: { id: 'S-3', lotes: 1, piezas_por_lote: 3 } }, env4);
        correr('apm.60.forden', { topic: 'apm/mes/orden', payload: { id: 'S-4', lotes: 1, piezas_por_lote: 3, cola: true, inicio: new Date(T + 3600000).toISOString() } }, env4);
        for (let k = 5; k <= 8; k++) { T += 1000; E1({ Auto: true, BT01_Run: true, Count_Pick: k, Count_OK: k, Count_Reject: 0 }); tick(env4); correr('apm.60.favance', {}, env4); }
        seg();
        const bf = correr('apm.40.frender', { payload: 'render' }, env4)[2].payload.auto.pendiente;
        ok(bf && bf.tipo === 'CIERRE' && bf.siguiente === null, 'con la siguiente a una hora futura la franja anuncia que la línea se detiene', JSON.stringify(bf));
        for (let i = 0; i < 31; i++) seg();
        ok(cmds.includes('dec:cerrar_parar') && cmds.includes('nx:STOP') && cmds.includes('abb:STOP'), 'y al cerrar se detiene la línea', cmds.join());
        E1({ Auto: false, BT01_Run: false, Count_Pick: 8, Count_OK: 8, Count_Reject: 0 }); E2([['programa', false]], 'DETENIDO');
        for (let i = 0; i < 40; i++) seg();
        const sc4 = env4.global.get('scada');
        ok(sc4.orden && sc4.orden.id === 'S-4' && sc4.auto.pendiente && sc4.auto.pendiente.tipo === 'HORA' && !cmds.some((c) => /START/.test(c)), 'la orden en cola se activa pero espera su hora', JSON.stringify(sc4.auto.pendiente) + ' ' + cmds.join());
    }

    // cambio de producto: la línea se detiene y el producto nuevo no arranca solo
    {
        const sc = () => env4.global.get('scada');
        const marcha = (k) => { E1({ Auto: true, BT01_Run: true, Count_Pick: k, Count_OK: k, Count_Reject: 0 }); E2([['programa', true]], 'EN_MARCHA'); };
        const pieza = (k) => { T += 1000; E1({ Auto: true, BT01_Run: true, Count_Pick: k, Count_OK: k, Count_Reject: 0 }); tick(env4); correr('apm.60.favance', {}, env4); };
        const mandar = (o) => correr('apm.60.forden', { topic: 'apm/mes/orden', payload: o }, env4);
        cmds.length = 0;
        sc().orden = null; sc().cola = []; sc().auto.pendiente = null; sc().auto.fase = null; sc().ordenPrev = null;
        marcha(8); tick(env4);
        mandar({ id: 'S-5', producto_id: 'Q1', lotes: 1, piezas_por_lote: 3 });
        mandar({ id: 'S-6', producto_id: 'Q2', lotes: 1, piezas_por_lote: 30, cola: true });
        correr('apm.60.favance', {}, env4);
        for (let k = 9; k <= 12; k++) pieza(k);
        seg();
        const bc = correr('apm.40.frender', { payload: 'render' }, env4)[2].payload.auto.pendiente;
        ok(bc && bc.tipo === 'CIERRE' && bc.siguiente === null && bc.motivoParo === 'PRODUCTO', 'con la siguiente de otro producto la franja anuncia el paro por cambio de producto', JSON.stringify(bc));
        for (let i = 0; i < 31; i++) seg();
        ok(cmds.includes('dec:cerrar_parar') && cmds.includes('nx:STOP') && cmds.includes('abb:STOP'), 'y al cerrar detiene la línea', cmds.join());
        // la línea tarda unos segundos en frenar y todavía saca una pieza
        seg(); correr('apm.60.favance', {}, env4); pieza(13); seg(); seg();
        ok(sc().orden && sc().orden.id === 'S-6' && !sc().auto.pendiente && sc().orden.tInicioReal, 'mientras frena no pregunta ni da nada por hecho (aunque salga una pieza)', JSON.stringify(sc().auto.pendiente));
        E1({ Auto: false, BT01_Run: false, Count_Pick: 13, Count_OK: 13, Count_Reject: 0 }); E2([['programa', false]], 'DETENIDO');
        for (let i = 0; i < 90; i++) seg();
        const pc = sc().auto.pendiente;
        ok(pc && pc.tipo === 'DECISION' && /cambio de producto, de .*campesino.* a .*doble crema/.test(pc.motivos.join()) && !cmds.some((c) => /START/.test(c)), 'parada la línea, el producto nuevo NO arranca solo: lo decide el operador', JSON.stringify(pc) + ' ' + cmds.join());
        seg({ payload: { de: 'auto', decision: 'ahora', id: 'S-6' } });
        ok(cmds.includes('nx:START'), 'cuando el operador confirma, arranca', cmds.join());
    }

    // ── OEE sobre el tiempo programado ──
    // equipos publicando cada segundo; «marcha» = línea corriendo; una pieza buena cada 6 s cuando corre
    const planta = () => {
        const env = iniciar(); T += 10000;
        let n = 0, s = 0;
        const andar = (segundos, marcha) => {
            for (let k = 0; k < segundos; k++) {
                T += 1000; if (marcha && ++s % 6 === 0) n++;
                p1(env, { Auto: marcha, BT01_Run: marcha, Count_Pick: n, Count_OK: n, Count_Reject: 0 });
                p2(env, [['programa', marcha]], marcha ? 'EN_MARCHA' : 'DETENIDO');
                tick(env); correr('apm.20.fhist', { topic: 'tick' }, env); correr('apm.60.favance', {}, env);
            }
        };
        const ordenar = (o) => correr('apm.60.forden', { topic: 'apm/mes/orden', payload: o }, env);
        const cerrar = () => correr('apm.50.fcierre', { payload: 'cerrar' }, env)[0].payload;
        return { env, andar, ordenar, cerrar };
    };
    // 1 · esperando trabajo y luego produciendo
    let P = planta();
    P.andar(600, false);
    P.ordenar({ id: 'T-1', lotes: 1, piezas_por_lote: 500 });
    P.andar(600, true);
    const panel = correr('apm.40.frender', { payload: 'render' }, P.env);
    let rg = P.cerrar();
    ok(rg.oee.base === 'tiempo_programado' && Math.abs(rg.tiempos_s.programado - 600) <= 3 && Math.abs(rg.tiempos_s.sin_programa - 600) <= 3, 'la espera sin orden no es tiempo programado', JSON.stringify(rg.tiempos_s));
    ok(rg.oee.oee > 0.95 && rg.oee.disponibilidad > 0.99 && rg.tiempos_s.paros <= 2, 'trabajando bien todo el tiempo programado el OEE es ≈ 100 %, sin paros', rg.oee.oee + ' · paros ' + rg.tiempos_s.paros);
    ok(Math.abs(rg.oee.utilizacion - 0.5) < 0.02 && Math.abs(rg.oee.oee_turno_completo - rg.oee.oee * rg.oee.utilizacion) < 0.01, 'se informan aparte la utilización (50 %) y el OEE del turno completo', rg.oee.utilizacion + ' · ' + rg.oee.oee_turno_completo);
    ok(rg.paros.every((p) => p.duracion_s <= 5), 'la espera sin programa no aparece en la lista de paros', JSON.stringify(rg.paros.map((p) => p.duracion_s)));
    ok(rg.linea_tiempo.programa && rg.linea_tiempo.programa.some((x) => x.estado === 'SIN_PROGRAMA') && rg.linea_tiempo.programa.some((x) => x.estado === 'PROGRAMADO'), 'la línea de tiempo muestra cuándo hubo programa');
    ok(panel[5].payload.porPrograma === true && Math.abs(panel[5].payload.progS - 600) <= 3 && panel[6].payload.filas[0].clave === 'programa', 'el panel muestra el tiempo programado y su fila en la línea de tiempo', panel[5].payload.progS);
    ok(Math.abs(rg.perdidas_piezas.teorico - 100) <= 1, 'las piezas posibles son las del tiempo programado (600 s ÷ 6 s)', rg.perdidas_piezas.teorico);
    // 2 · parada con orden vigente: sí es paro
    P = planta();
    P.ordenar({ id: 'T-2', lotes: 1, piezas_por_lote: 500 });
    P.andar(300, true); P.andar(300, false);
    rg = P.cerrar();
    ok(Math.abs(rg.oee.disponibilidad - 0.5) < 0.02 && Math.abs(rg.tiempos_s.paros - 300) <= 3 && rg.paros.some((p) => p.duracion_s >= 290), 'detenida con una orden vigente, el tiempo es paro y baja la disponibilidad', rg.oee.disponibilidad);
    // 3 · orden cumplida y línea quieta: ya no hay trabajo
    P = planta();
    P.ordenar({ id: 'T-3', lotes: 1, piezas_por_lote: 20 });
    P.andar(132, true); P.andar(600, false);
    rg = P.cerrar();
    ok(rg.tiempos_s.programado <= 140 && rg.tiempos_s.sin_programa >= 590 && rg.oee.disponibilidad > 0.9, 'cumplida la orden, la línea quieta no cuenta como paro', JSON.stringify(rg.tiempos_s));
    // 4 · la orden llega antes de que empiece su ventana
    P = planta();
    P.ordenar({ id: 'T-4', lotes: 1, piezas_por_lote: 500, inicio: new Date(T + 600000).toISOString(), fin: new Date(T + 4000000).toISOString() });
    P.andar(600, false); P.andar(300, true);
    rg = P.cerrar();
    ok(Math.abs(rg.tiempos_s.programado - 300) <= 4, 'antes de la hora de inicio de la ventana la espera no es tiempo programado', rg.tiempos_s.programado);
    // 5 · sin MES (operación manual): no hay programa que seguir y cuenta el turno completo
    P = planta();
    P.andar(300, false); P.andar(300, true);
    rg = P.cerrar();
    ok(rg.oee.base === 'turno_completo' && rg.tiempos_s.sin_programa === 0 && Math.abs(rg.oee.disponibilidad - 0.5) < 0.02 && rg.linea_tiempo.programa === null, 'sin órdenes del MES la base sigue siendo el turno completo', rg.oee.base + ' · ' + rg.oee.disponibilidad);
    // 6 · turno entero sin trabajo cuando la línea sí la programa el MES
    P = planta();
    P.ordenar({ id: 'T-6', lotes: 1, piezas_por_lote: 10 });
    P.andar(72, true); P.cerrar();
    correr('apm.20.foee', { topic: 'reiniciar' }, P.env);
    P.andar(300, false);
    rg = P.cerrar();
    ok(rg.tiempos_s.programado === 0 && rg.oee.oee === null && rg.oee.utilizacion === 0, 'un turno sin trabajo programado no tiene OEE (no es 0 %)', JSON.stringify([rg.tiempos_s.programado, rg.oee.oee]));
    correr('apm.50.fdoc', { payload: rg }, P.env);
    ok(/Turno sin trabajo programado/.test(P.env.global.get('ultimoInforme').html), 'el informe lo dice en el titular');
}

// ───────────────────────── R · el día típico completo ─────────────────────────
console.log('\nR · día típico: dos turnos, relevo con una orden a medias y cambio de producto Q1 → Q2');
{
    const salida = require('child_process').execSync('node scripts/dia_tipico.js', { cwd: raiz, encoding: 'utf8', timeout: 180000 });
    ok(/Día típico/.test(salida) && !/✘/.test(salida), 'el día típico se simula y cumple las invariantes del registro', (salida.match(/✘.*/g) || []).join(' | '));
    const r = JSON.parse(fs.readFileSync(raiz + '/ejemplos_mes/dia_tipico/TURNO-E16-20261125-1200.json', 'utf8'));
    ok(r.ordenes_cerradas.length === 2 && r.automatizacion.cierres_automaticos === 2 && r.automatizacion.inicios_automaticos === 1 && r.automatizacion.decisiones_en_casos_especiales === 1, 'en el turno 2 la doble crema arranca solo cuando el operador lo confirma, y la línea se detiene sola al terminar', JSON.stringify(r.automatizacion));
    const cambioP = r.paros_programados.filter((x) => x.tipo === 'CAMBIO');
    const q2 = r.ordenes_cerradas.find((x) => x.id === 'OP-20261125-Q2');
    ok(cambioP.length === 1 && cambioP[0].duracion_s >= 590 && cambioP[0].duracion_s <= 610 && q2 && Date.parse(q2.inicio_real) >= Date.parse(cambioP[0].fin), 'entre los dos productos queda el paro de cambio y no se produce doble crema antes de terminarlo', JSON.stringify([cambioP, q2 && q2.inicio_real]));
    const q1 = r.ordenes_cerradas.find((x) => x.id === 'OP-20261125-Q1');
    ok(q1 && q1.producido_turno < q1.producido, 'la orden que cruza el relevo reparte lo producido entre los dos turnos', q1 && (q1.producido_turno + ' de ' + q1.producido));
}


// ───────────────────────── S · el lote son sus piezas: buenas + rechazadas ─────────────────────────
console.log('\nS · un lote y la orden se completan con piezas BUENAS; las rechazadas no cuentan');
{
    const env = iniciar(); T += 10000;
    const sc = () => env.global.get('scada');
    correr('apm.60.forden', { topic: 'apm/mes/orden', payload: { id: 'L-1', lotes: ['LA', 'LB'], piezas_por_lote: 5 } }, env);
    let ok_ = 0, rej = 0;
    const pieza = (mala) => { T += 1000; if (mala) rej++; else ok_++; p1(env, { Auto: true, BT01_Run: true, Count_Pick: ok_ + rej, Count_OK: ok_, Count_Reject: rej }); p2(env, [['programa', true]], 'EN_MARCHA'); tick(env); return correr('apm.60.favance', {}, env); };
    p1(env, { Auto: true, BT01_Run: true, Count_Pick: 0, Count_OK: 0, Count_Reject: 0 }); tick(env); correr('apm.60.favance', {}, env);   // línea base del avance
    pieza(false); pieza(true); pieza(false); pieza(false);
    ok(sc().orden.lotes[0].buenas === 3 && sc().orden.lotes[0].rechazadas === 1 && sc().orden.idxLote === 0, 'con 3 buenas y 1 rechazada el lote de 5 sigue abierto', JSON.stringify(sc().orden.lotes[0]));
    pieza(true);
    ok(sc().orden.idxLote === 0 && sc().orden.lotes[0].rechazadas === 2, 'una rechazada no completa el lote: sale de la línea y no llega al empaque');
    pieza(false); const rA = pieza(false);
    ok(sc().orden.idxLote === 1 && sc().orden.lotes[0].buenas === 5 && sc().orden.lotes[0].rechazadas === 2 && sc().orden.lotes[0].t1, 'el lote se completa con 5 buenas; las 2 rechazadas quedan anotadas aparte', JSON.stringify(sc().orden.lotes[0]));
    ok(rA[1].some((e) => /Lote LA completo: 5 piezas buenas .2 rechazadas aparte./.test(e.payload.mensaje)), 'la bitácora anota el lote con sus buenas y rechazadas');
    for (let k = 0; k < 4; k++) pieza(false);
    ok(!sc().orden.cumplidaTs && sc().orden.producido === 9 && sc().orden.procesadas === 11, 'con 11 procesadas pero 9 buenas de 10 la orden sigue abierta', JSON.stringify([sc().orden.procesadas, sc().orden.producido]));
    const r10 = pieza(false);
    ok(sc().orden.cumplidaTs && sc().orden.producido === 10 && sc().orden.procesadas === 12 && sc().orden.rechazadas === 2, 'la orden se cumple con la 10.ª pieza buena', JSON.stringify([sc().orden.procesadas, sc().orden.producido, sc().orden.rechazadas]));
    ok(r10[0].payload.procesadas === 12 && r10[0].payload.producido === 10 && r10[0].payload.rechazadas === 2 && r10[0].payload.lotes.every((l) => l.buenas === 5), 'el aviso CUMPLIDA al MES trae las buenas completas en cada lote');
    pieza(false); pieza(false);
    const cerrar = correr('apm.60.fresp', { payload: { id: 'L-1', decision: 'cerrar', de: 'orden' } }, env);
    const rec = cerrar[0][0].payload;
    ok(rec.procesadas === 14 && rec.producido === 12 && rec.excedente === 2 && rec.cumplimiento === 1.2, 'el excedente son las buenas de más', JSON.stringify([rec.procesadas, rec.producido, rec.excedente, rec.cumplimiento]));
    ok(rec.rendimiento_buenas > 0.85 && rec.rendimiento_buenas < 0.86, 'el registro trae el rendimiento de buenas sobre procesadas', rec.rendimiento_buenas);

    // varias piezas en el mismo segundo que cruzan de un lote al siguiente
    const env2 = iniciar(); T += 10000;
    correr('apm.60.forden', { topic: 'apm/mes/orden', payload: { id: 'L-2', lotes: ['LA', 'LB'], piezas_por_lote: 5 } }, env2);
    p1(env2, { Auto: true, BT01_Run: true, Count_Pick: 0, Count_OK: 0, Count_Reject: 0 }); tick(env2); correr('apm.60.favance', {}, env2);
    for (let k = 1; k <= 4; k++) { T += 1000; p1(env2, { Auto: true, BT01_Run: true, Count_Pick: k, Count_OK: k, Count_Reject: 0 }); p2(env2, [['programa', true]], 'EN_MARCHA'); tick(env2); correr('apm.60.favance', {}, env2); }
    T += 1000; p1(env2, { Auto: true, BT01_Run: true, Count_Pick: 8, Count_OK: 6, Count_Reject: 2 }); p2(env2, [['programa', true]], 'EN_MARCHA'); tick(env2); correr('apm.60.favance', {}, env2);
    const so = env2.global.get('scada').orden;
    ok(so.lotes[0].buenas === 5 && so.lotes[0].rechazadas === 2 && so.lotes[1].buenas === 1 && so.lotes[1].rechazadas === 0 && so.procesadas === 8, 'dos buenas y dos rechazadas en un segundo: el lote A llega a 5 buenas con sus rechazadas y la otra buena pasa al B', JSON.stringify([so.lotes[0].buenas, so.lotes[0].rechazadas, so.lotes[1].buenas, so.lotes[1].rechazadas]));
    const cr = correr('apm.50.fcierre', { payload: 'cerrar' }, env2)[0].payload;
    ok(cr.orden.procesadas === 8 && cr.orden.producido === 6 && cr.orden.rechazadas === 2 && cr.orden.producido_turno + cr.produccion.sin_orden.buenas === cr.produccion.buenas, 'el registro del turno trae procesadas y la conciliación sigue cerrando', JSON.stringify([cr.orden.procesadas, cr.orden.producido_turno, cr.produccion.sin_orden.buenas, cr.produccion.buenas]));
}


// ───────────────────────── T · paros programados ─────────────────────────
console.log('\nT · paros programados: no cuentan en el OEE, pero no sirven para esconder fallas');
{
    const planta = () => {
        const env = iniciar(); T += 10000;
        let n = 0, s = 0, marcha = false, falla = false;
        const ev = [], mq = [];
        const recoger = (r) => { if (!r) return r; for (const m of [].concat(r[0] || [])) mq.push(m); for (const m of [].concat(r[1] || [])) ev.push(m.payload.mensaje); return r; };
        const pp = (msg) => recoger(correr('apm.60.fpp', msg, env));
        const andar = (segundos, m) => {
            marcha = m;
            for (let k = 0; k < segundos; k++) {
                T += 1000; if (marcha && ++s % 6 === 0) n++;
                p1(env, { Auto: marcha, BT01_Run: marcha, Count_Pick: n, Count_OK: n, Count_Reject: 0 });
                p2(env, [['programa', marcha && !falla]], falla ? 'FALLA' : (marcha ? 'EN_MARCHA' : 'DETENIDO'));
                pp(reloj('apm.60.ppt')); tick(env); correr('apm.20.fhist', { topic: 'tick' }, env); correr('apm.60.favance', {}, env);
                if (k % 5 === 0) correr('apm.20.fvig', { topic: 'tick' }, env);
            }
        };
        const operador = (o) => pp({ topic: 'paro_prog', payload: o });
        const mes = (o) => pp({ topic: 'apm/mes/paro', payload: o });
        const ordenar = (o) => correr('apm.60.forden', { topic: 'apm/mes/orden', payload: o || { id: 'P-1', lotes: 1, piezas_por_lote: 1000 } }, env);
        const cerrar = () => correr('apm.50.fcierre', { payload: 'cerrar' }, env)[0].payload;
        return { env, andar, operador, mes, ordenar, cerrar, ev, mq, sc: () => env.global.get('scada'), ponerFalla: (v) => { falla = v; } };
    };
    const iso = (x) => new Date(x).toISOString();

    // 1 · paro declarado por el operador: la parada sale del tiempo programado
    let P = planta(); P.ordenar(); P.andar(300, true);
    P.operador({ accion: 'iniciar', tipo: 'CIP', duracion_min: 10, motivo: 'Lavado entre lotes' });
    P.andar(300, false);
    const panel = correr('apm.40.frender', { payload: 'render' }, P.env);
    ok(panel[2].payload.paroProg && panel[2].payload.paroProg.nombre === 'Lavado CIP' && panel[5].payload.paroProgAhora === true && panel[10].payload.paroProg, 'el panel muestra el paro programado en la franja, en el OEE y en las acciones');
    P.operador({ accion: 'terminar' }); P.andar(300, true);
    let rg = P.cerrar();
    ok(Math.abs(rg.tiempos_s.paro_programado - 300) <= 4 && Math.abs(rg.tiempos_s.programado - 600) <= 5, 'los 5 min del lavado salen del tiempo programado', JSON.stringify(rg.tiempos_s));
    ok(rg.oee.disponibilidad > 0.98 && rg.paros.every((p) => p.duracion_s <= 8), 'no aparece como paro ni baja la disponibilidad', rg.oee.disponibilidad);
    ok(Math.abs(rg.tiempos_s.programado + rg.tiempos_s.paro_programado + rg.tiempos_s.sin_programa - rg.tiempos_s.turno) <= 2, 'programado + paro programado + sin programa = turno');
    ok(rg.paros_programados.length === 1 && rg.paros_programados[0].origen === 'OPERADOR' && rg.paros_programados[0].terminado_por === 'OPERADOR' && rg.paros_programados[0].previsto_min === 10 && rg.paros_programados[0].motivo === 'Lavado entre lotes', 'el registro dice qué paro fue, quién lo declaró, cuánto duró y cuánto estaba previsto', JSON.stringify(rg.paros_programados[0]));
    ok(rg.linea_tiempo.programa.some((x) => x.estado === 'PARO_PROG'), 'la línea de tiempo lo marca');
    correr('apm.50.fdoc', { payload: rg }, P.env);
    let html = P.env.global.get('ultimoInforme').html;
    ok(/Paros programados/.test(html) && /Lavado CIP/.test(html) && /no cuentan en el OEE/.test(html), 'el informe trae la tabla y la observación de paros programados');

    // 2 · lo que se pasa de lo previsto vuelve a contar, y avisa
    P = planta(); P.ordenar(); P.andar(120, true);
    P.operador({ accion: 'iniciar', tipo: 'DESCANSO', duracion_min: 2 });
    P.andar(300, false);
    ok(P.sc().paroProg === null && P.ev.some((m) => /Terminó el tiempo previsto/.test(m)), 'al cumplirse la duración prevista el paro programado termina solo');
    ok(P.sc().alarmas['paro.vencido'] && P.sc().alarmas['paro.vencido'].prioridad === 'MEDIA', 'si la línea sigue parada con trabajo, queda una alarma', JSON.stringify(Object.keys(P.sc().alarmas)));
    P.andar(60, true);
    ok(!P.sc().alarmas['paro.vencido'], 'la alarma se normaliza al arrancar la línea');
    rg = P.cerrar();
    ok(Math.abs(rg.tiempos_s.paro_programado - 120) <= 4 && Math.abs(rg.tiempos_s.paros - 180) <= 6 && rg.paros_programados[0].excedio_lo_previsto === true, 'solo lo previsto queda fuera: el exceso cuenta como paro', JSON.stringify([rg.tiempos_s.paro_programado, rg.tiempos_s.paros]));

    // 3 · lo que el SCADA no deja hacer
    P = planta(); P.ordenar(); P.andar(10, true);
    P.ponerFalla(true); P.andar(10, false);
    P.operador({ accion: 'iniciar', tipo: 'MANTENIMIENTO', duracion_min: 30 });
    ok(P.sc().paroProg === undefined || P.sc().paroProg === null, 'con un equipo en falla el operador no puede declarar un paro programado');
    ok(P.ev.some((m) => /equipo en falla/.test(m)), 'y la bitácora dice por qué');
    P.ponerFalla(false); P.andar(5, true);
    for (const mala of [{ tipo: 'CIP', duracion_min: 0 }, { tipo: 'CIP', duracion_min: 900 }, { tipo: 'XYZ', duracion_min: 10 }, { tipo: 'OTRO', duracion_min: 10 }, { tipo: 'CIP' }]) P.operador(Object.assign({ accion: 'iniciar' }, mala));
    ok(!P.sc().paroProg, 'sin tipo válido, sin duración (o fuera de 1–480 min) u «otro» sin motivo, no se declara');
    P.operador({ accion: 'iniciar', tipo: 'CIP', duracion_min: 10 }); P.operador({ accion: 'iniciar', tipo: 'DESCANSO', duracion_min: 10 });
    ok(P.sc().paroProg.tipo === 'CIP' && P.sc().parosProgHist.length === 1, 'no hay dos paros programados a la vez');

    // 4 · si la línea produce durante el paro programado, ese tiempo sí es programado
    P = planta(); P.ordenar(); P.operador({ accion: 'iniciar', tipo: 'CIP', duracion_min: 10 }); P.andar(300, true);
    rg = P.cerrar();
    ok(rg.tiempos_s.paro_programado <= 3 && Math.abs(rg.tiempos_s.programado - 300) <= 4, 'producir durante un paro programado cuenta como tiempo programado', JSON.stringify(rg.tiempos_s));
    ok(rg.paros_programados[0].en_curso === true, 'un paro en curso al cerrar queda marcado como en curso');
    ok(P.sc().paroProg && P.sc().parosProgHist.length === 1, 'y sigue en el turno siguiente');

    // 5 · sin MES (operación manual) también quedan fuera
    P = planta(); P.andar(300, true); P.operador({ accion: 'iniciar', tipo: 'REUNION', duracion_min: 10 }); P.andar(300, false); P.operador({ accion: 'terminar' }); P.andar(60, true);
    rg = P.cerrar();
    ok(rg.oee.base === 'turno_completo' && Math.abs(rg.tiempos_s.paro_programado - 300) <= 4 && rg.tiempos_s.sin_programa === 0 && rg.oee.disponibilidad > 0.97, 'sin órdenes del MES la base es el turno menos los paros programados', rg.oee.disponibilidad + ' · ' + JSON.stringify(rg.tiempos_s));

    // 6 · programados por el MES
    P = planta(); P.ordenar(); P.andar(30, true);
    const t1 = T + 100000;
    P.mes({ id: 'MP-1', tipo: 'CIP', inicio: iso(t1), duracion_min: 3, motivo: 'CIP programado' });
    ok(!P.sc().paroProg && P.sc().parosProg.length === 1 && P.mq.some((m) => m.topic === 'apm/mes/paro/estado' && m.payload.estado === 'PROGRAMADO'), 'un paro futuro del MES queda programado y se acusa');
    P.andar(60, true); ok(!P.sc().paroProg, 'no empieza antes de su hora');
    P.andar(60, false); ok(P.sc().paroProg && P.sc().paroProg.origen === 'MES' && P.mq.some((m) => m.payload.estado === 'INICIADO'), 'empieza solo a su hora');
    P.andar(200, false);
    ok(!P.sc().paroProg && P.mq.some((m) => m.payload.estado === 'TERMINADO'), 'y termina solo, avisando al MES');
    P.mes({ id: 'MP-2', tipo: 'CIP', inicio: iso(T - 600000), fin: iso(T + 300000) });
    ok(P.sc().paroProg && P.sc().paroProg.inicio === T && /hacia atrás/.test(JSON.stringify(P.mq.filter((m) => m.payload.id === 'MP-2'))), 'una hora de inicio pasada no se aplica hacia atrás: cuenta desde que llega');
    P.mes({ id: 'MP-2', retirar: true });
    ok(!P.sc().paroProg, 'el MES puede retirar el paro en curso');
    for (const mala of [{ id: 'X', tipo: 'CIP', inicio: iso(T - 900000), fin: iso(T - 600000) }, { id: 'X', tipo: 'NADA', duracion_min: 5 }, { id: 'X', tipo: 'CIP' }, { tipo: 'CIP', duracion_min: 5 }, { id: 'X', tipo: 'CIP', duracion_min: 600 }]) P.mes(mala);
    P.mes('texto');
    ok(!P.sc().paroProg && !P.sc().parosProg.length && P.mq.filter((m) => m.payload.estado === 'RECHAZADO').length === 6, 'un paro ya terminado, con tipo desconocido, sin duración, sin id, de más de 8 h o ilegible se rechaza', P.mq.filter((m) => m.payload.estado === 'RECHAZADO').length);
    P.mes({ id: 'MP-3', tipo: 'CIP', inicio: iso(T + 3600000), duracion_min: 5 }); P.mes({ id: 'MP-3', retirar: true });
    ok(!P.sc().parosProg.length, 'el MES puede retirar uno que aún no empieza');

    // 7 · modo automático: durante un paro programado no arranca nada
    P = planta(); P.sc().broker.conectado = true; P.andar(10, false);
    const auto = (msg) => { const r = correr('apm.60.fauto', msg || reloj('apm.60.autot'), P.env); return r; };
    auto({ payload: { de: 'auto', decision: 'activar' } });
    P.operador({ accion: 'iniciar', tipo: 'CIP', duracion_min: 5 });
    P.ordenar({ id: 'P-AUTO', lotes: 1 });
    const cmds = [];
    for (let k = 0; k < 90; k++) { P.andar(1, false); const r = auto(); if (r && r[0]) cmds.push(...[].concat(r[0])); }
    ok(!P.sc().auto.pendiente && cmds.length === 0, 'con un paro programado en curso el modo automático no cuenta ni arranca');
    P.operador({ accion: 'terminar' }); P.andar(1, false); auto();
    ok(P.sc().auto.pendiente && P.sc().auto.pendiente.tipo === 'INICIO', 'al terminar el paro, la orden vuelve a evaluarse y empieza la cuenta regresiva', JSON.stringify(P.sc().auto.pendiente));
}


// ───────────────────────── U · gestión de alarmas: supresión e indicadores ISA-18.2 ─────────────────────────
console.log('\nU · alarmas: supresión con reglas y estadísticas ISA-18.2');
{
    const planta = () => {
        const env = iniciar(); T += 10000;
        let n = 0, s = 0;
        const ev = [];
        const w = { pieza: false, falla: false, broker: true, marcha: true };
        const sc = () => env.global.get('scada');
        const vig = () => { const r = correr('apm.20.fvig', { topic: 'tick' }, env); for (const m of r[1]) ev.push(m.payload.mensaje); };
        const andar = (segundos) => {
            for (let k = 0; k < segundos; k++) {
                T += 1000; if (w.marcha && ++s % 6 === 0) n++;
                sc().broker.conectado = w.broker;
                p1(env, { Auto: w.marcha, BT01_Run: w.marcha, PE01_Detect: w.pieza, Count_Pick: n, Count_OK: n, Count_Reject: 0 });
                p2(env, [['programa', w.marcha && !w.falla]], w.falla ? 'FALLA' : (w.marcha ? 'EN_MARCHA' : 'DETENIDO'));
                vig(); tick(env); correr('apm.20.fhist', { topic: 'tick' }, env);
            }
        };
        const sup = (o) => { const r = correr('apm.40.fsup', { topic: 'solicitud', payload: Object.assign({ de: 'alarma', decision: 'suprimir', clave: 'linea.espera', motivo: 'EN_ATENCION', minutos: 5, por: 'Ana Gómez' }, o) }, env); if (r) ev.push(r.payload.mensaje); return r; };
        const panel = () => correr('apm.40.frender', { payload: 'render' }, env);
        const cerrar = () => correr('apm.50.fcierre', { payload: 'cerrar' }, env)[0].payload;
        const stats = () => sc().alarmasStats;
        return { env, w, andar, sup, panel, cerrar, stats, ev, sc };
    };
    let P = planta(); P.andar(10);
    const base = P.stats().anunciadas;
    P.w.pieza = true; P.andar(20);
    ok(P.sc().alarmas['linea.espera'] && P.sc().alarmas['linea.espera'].prioridad === 'MEDIA' && P.stats().anunciadas === base + 1, 'la pieza esperando levanta una alarma MEDIA y cuenta como anunciada', P.stats().anunciadas - base);
    P.w.falla = true; P.andar(3);
    ok(P.sc().alarmas['abb.falla'] && P.sc().alarmas['abb.falla'].prioridad === 'ALTA', 'la falla del robot es ALTA');
    P.sup({ clave: 'abb.falla' });
    ok(!P.sc().supresiones.length && /ALTA no se suprimen/.test(P.ev[P.ev.length - 1]), 'una ALTA no se puede suprimir');
    for (const mala of [{ clave: 'no.existe' }, { motivo: '' }, { motivo: 'toString' }, { motivo: 'OTRO', detalle: 'ya' }, { minutos: 90 }, { minutos: '' }, { por: '   ' }]) P.sup(mala);
    ok(!P.sc().supresiones.length, 'sin alarma conocida, sin motivo válido, sin explicar «Otro», con otra duración o sin nombre: se rechaza');
    const antesAck = correr('apm.60.fresp', { topic: 'solicitud', payload: { de: 'alarma', decision: 'suprimir', clave: 'linea.espera' } }, P.env);
    ok(antesAck === null && !P.sc().alarmas['linea.espera'].reconocida, 'una orden de suprimir no reconoce las alarmas de paso');

    const anunciadas0 = P.stats().anunciadas, ev0 = P.ev.length;
    P.sup({ detalle: 'Operario retirando la pieza <b>', por: ' Ana   Gómez ' }); P.andar(2);
    ok(!P.sc().alarmas['linea.espera'] && P.sc().alarmasOcultas['linea.espera'] && P.sc().alarmas['abb.falla'], 'suprimida: sale de la franja y del sonido; las demás siguen');
    ok(!P.ev.slice(ev0).some((m) => /Normalizada.*Pieza esperando/.test(m)), 'suprimir no la reporta como normalizada');
    ok(P.sc().supresiones[0].por === 'Ana Gómez' && !/[<>]/.test(P.sc().supresiones[0].detalle), 'guarda quién y el detalle, limpios');
    let v = P.panel();
    ok(v[2].payload.suprimidas === 1 && !v[2].payload.alarmas.some((x) => x.clave === 'linea.espera'), 'la barra avisa que hay 1 suprimida');
    ok(v[11].payload.suprimidas.length === 1 && v[11].payload.suprimidas[0].activa && v[11].payload.suprimidas[0].restanteS > 290, 'la página Alarmas la muestra, con la causa activa y el tiempo que le queda');
    ok(v[3].payload.esperaS > 0, 'el sinóptico sigue mostrando la espera: suprimir no cambia la planta');
    ok(P.stats().anunciadas === anunciadas0 && P.stats().ocultadas === 0, 'suprimir una que ya sonaba no cuenta como otra activación', P.stats().anunciadas + ' · ' + P.stats().ocultadas);
    P.sup({}); ok(P.sc().supresiones.length === 1 && /ya está suprimida/.test(P.ev[P.ev.length - 1]), 'una supresión vigente no se alarga');
    P.w.pieza = false; P.andar(3); P.w.pieza = true; P.andar(20);
    ok(!P.sc().alarmas['linea.espera'] && P.stats().ocultadas === 1 && P.sc().supresiones[0].ocultadas === 1 && P.stats().anunciadas === anunciadas0, 'si vuelve a aparecer suprimida no suena, pero queda contada', P.stats().ocultadas);
    P.andar(300);
    ok(P.sc().alarmas['linea.espera'] && !P.sc().alarmas['linea.espera'].reconocida && P.sc().supresiones[0].finPor === 'VENCIDA' && P.stats().anunciadas === anunciadas0 + 1, 'al vencer, con la causa activa, vuelve sin reconocer y cuenta como anunciada', P.sc().supresiones[0].finPor);
    ok(P.ev.some((m) => /tiempo cumplido\) y la causa sigue/.test(m)), 'la bitácora lo dice');
    P.sup({ motivo: 'OTRO', detalle: 'Cambio de guía en la toma', minutos: 15 }); P.andar(2);
    P.sup({ decision: 'restituir' }); P.andar(2);
    ok(P.sc().alarmas['linea.espera'] && P.sc().supresiones[1].finPor === 'OPERADOR', 'el operador puede restituirla antes');
    correr('apm.60.fresp', { topic: 'solicitud', payload: { de: 'alarma', decision: 'reconocer', clave: 'linea.espera' } }, P.env); P.andar(2);
    ok(P.stats().reconocidas >= 1 && P.stats().medianaReconocerS !== null, 'mide el tiempo hasta reconocer', P.stats().medianaReconocerS);

    // registro e informe
    let rg = P.cerrar();
    const G = rg.gestion_alarmas;
    ok(G && G.supresiones.length === 2 && G.supresiones[0].por === 'Ana Gómez' && G.supresiones[0].motivo === 'Causa conocida y en atención' && G.supresiones[0].terminada_por === 'VENCIDA' && G.supresiones[0].activaciones_ocultadas === 1, 'el registro trae las supresiones con motivo, responsable, final y lo que ocultaron', JSON.stringify(G && G.supresiones[0]));
    ok(rg.eventos.alarmas === G.anunciadas && G.anunciadas === G.por_prioridad.ALTA + G.por_prioridad.MEDIA + G.por_prioridad.BAJA, 'el total de alarmas del registro es el del registro de alarmas', rg.eventos.alarmas);
    ok(G.indicativo === true && G.referencias.pico_en_10min === 10, 'un turno corto se marca como solo indicativo');
    correr('apm.50.fdoc', { payload: rg }, P.env);
    let html = P.env.global.get('ultimoInforme').html;
    fs.writeFileSync(path.join(salidaDir, 'registro_alarmas.json'), JSON.stringify(rg));
    ok(/Desempeño del sistema de alarmas/.test(html) && /Alarmas suprimidas por el operador/.test(html) && /Ana Gómez/.test(html) && /suprimió alarmas 2 veces/.test(html), 'el informe trae indicadores, supresiones y la observación');
    const fi = G.fichas || [];
    ok(fi.length === 2 && fi[0].prioridad === 'ALTA' && fi[0].clave === 'abb.falla' && fi[1].clave === 'linea.espera' && !/hace \d+ s/.test(fi[1].mensaje) && fi.every((x) => x.responder && x.causa_probable.length && x.consecuencia && x.que_hacer.length), 'el registro trae una ficha por cada alarma que sonó, las ALTA primero', JSON.stringify(fi.map((x) => x.clave + ' ' + x.prioridad)));
    ok(/Qué hacer ante las alarmas de este turno/.test(html) && /rearmar en la celda con su procedimiento/.test(html) && /Revisar la pieza y el sensor de la zona de toma/.test(html), 'y el informe las imprime');
    const vf = P.panel();
    const enFranja = vf[2].payload.alarmas.find((x) => x.clave === 'abb.falla');
    ok(enFranja && enFranja.ficha && /celda/.test(enFranja.ficha.accion.join()) && vf[11].payload.activas.every((x) => x.ficha) && vf[11].payload.stats.frecuentes.every((x) => x.ficha), 'la franja y la página Alarmas reciben la ficha de cada una', JSON.stringify(enFranja && enFranja.ficha));

    // turno nuevo: el registro empieza de cero; lo activo se hereda sin volver a contarse
    correr('apm.20.foee', { topic: 'reiniciar' }, P.env); P.andar(5);
    ok(P.stats().anunciadas === 0 && !P.sc().supresiones.length && P.sc().alarmas['linea.espera'], 'en el turno nuevo lo que sigue activo no se cuenta otra vez', P.stats().anunciadas);

    // una supresión vigente pasa al turno siguiente
    P.sup({ minutos: 30 }); P.andar(2); correr('apm.20.foee', { topic: 'reiniciar' }, P.env); P.andar(5);
    ok(P.sc().supresiones.length === 1 && P.sc().supresiones[0].fin === null && !P.sc().alarmas['linea.espera'], 'una supresión vigente sigue en el turno nuevo');

    // si sube a ALTA, vuelve sola
    P = planta(); P.andar(5);
    const turnoEn = (queda) => { const d = T - (7 * 3600 - queda) * 1000; P.sc().oee.inicio = d; P.sc().regAlarmas.turno = d; };
    turnoEn(600); P.andar(2);
    P.sup({ clave: 'turno.limite', minutos: 60 }); P.andar(2);
    ok(!P.sc().alarmas['turno.limite'] && P.sc().alarmasOcultas['turno.limite'], 'el aviso de turno por vencer (BAJA) se puede suprimir');
    turnoEn(-1); P.andar(2);
    ok(P.sc().alarmas['turno.limite'] && P.sc().alarmas['turno.limite'].prioridad === 'ALTA' && P.sc().supresiones[0].finPor === 'ESCALADA', 'al pasar el límite sube a ALTA y la supresión se cae sola');

    // repetitivas y fugaces
    P = planta(); P.andar(10);
    for (let k = 0; k < 4; k++) { P.w.broker = false; P.andar(2); P.w.broker = true; P.andar(5); }
    ok(P.stats().repetitivas.some((x) => x.clave === 'broker' && x.enVentana >= 3) && P.stats().fugaces >= 4, 'cuatro cortes en menos de un minuto: repetitiva y fugaz', JSON.stringify(P.stats().repetitivas.map((x) => x.clave + ':' + x.enVentana)));
    ok(P.stats().sinReconocer >= 4, 'las que se normalizaron sin reconocer quedan contadas', P.stats().sinReconocer);
    // avalancha: más de 10 en 10 minutos
    for (let k = 0; k < 8; k++) { P.w.broker = false; P.andar(2); P.w.broker = true; P.andar(20); }
    ok(P.stats().pico10min > 10 && P.stats().pctAvalancha > 0, 'más de 10 en 10 min cuenta como avalancha', P.stats().pico10min + ' · ' + P.stats().pctAvalancha + ' %');
    rg = P.cerrar(); correr('apm.50.fdoc', { payload: rg }, P.env);
    ok(/Alarma repetitiva/.test(P.env.global.get('ultimoInforme').html), 'el informe señala la alarma repetitiva');
    // obsoleta: activa más de 1 h
    P = planta(); P.andar(5); P.w.falla = true; P.andar(3);
    T += 3600000; P.andar(3);
    ok(P.stats().obsoletas.some((x) => x.clave === 'abb.falla' && x.duracionS >= 3600), 'activa más de una hora: obsoleta', JSON.stringify(P.stats().obsoletas.map((x) => x.clave)));
}


// ───────────────────────── V · B2MML (ISA-95 en XML) en los dos sentidos ─────────────────────────
console.log('\nV · B2MML: desempeño hacia el MES y programa desde el MES');
{
    const b2mml = require(raiz + '/node-red/b2mml.js');
    // el mismo lector que usa el nodo «xml» de Node-RED (xml2js con sus opciones por defecto)
    const rutaXml2js = [process.env.APPDATA + '/npm/node_modules/node-red/node_modules/xml2js', 'xml2js'];
    let xml2js = null; for (const r of rutaXml2js) { try { xml2js = require(r); break; } catch (e) { /* siguiente */ } }
    ok(!!xml2js, 'está el lector de XML que usa Node-RED');
    const leerXml = (x) => { let arbol = null, error = null; new xml2js.Parser().parseString(x, (e, r) => { error = e; arbol = r; }); return { arbol, error }; };

    // secuencias copiadas del esquema B2MML 0701: los hijos deben venir en este orden y no puede haber otros
    const SEC = {
        OperationsPerformance: ['ID', 'Description', 'Version', 'PublishedDate', 'StartTime', 'Endtime', 'HierarchyScope', 'OperationsType', 'OperationsScheduleID', 'PerformanceState', 'OperationsResponse'],
        OperationsResponse: ['ID', 'Description', 'Version', 'StartTime', 'EndTime', 'HierarchyScope', 'OperationsType', 'OperationsRequestID', 'SegmentRequirementID', 'OperationsDefinitionID', 'OperationsSegmentID', 'ResponseState', 'SegmentResponse'],
        SegmentResponse: ['ID', 'Description', 'PublishedDate', 'PostingDate', 'ActualStartTime', 'ActualEndTime', 'HierarchyScope', 'OperationsType', 'ProcessSegmentID', 'OperationsRequestID', 'SegmentRequirementID', 'OperationsDefinitionID', 'OperationsSegmentID', 'WorkResponseID', 'JobResponseID', 'SegmentState', 'SegmentData', 'PersonnelActual', 'EquipmentActual', 'PhysicalAssetActual', 'MaterialActual'],
        SegmentData: ['ID', 'Description', 'HierarchyScope', 'Value', 'SegmentDataChild'],
        SegmentDataChild: ['ID', 'Description', 'HierarchyScope', 'Value', 'SegmentDataChild'],
        PersonnelActual: ['ID', 'PersonnelClassID', 'PersonID', 'Description', 'PersonnelUse', 'Quantity'],
        EquipmentActual: ['ID', 'EquipmentClassID', 'EquipmentID', 'Description', 'EquipmentUse', 'Quantity'],
        MaterialActual: ['ID', 'MaterialClassID', 'MaterialDefinitionID', 'MaterialLotID', 'MaterialSubLotID', 'Description', 'MaterialUse', 'SpatialDefinition', 'StorageLocation', 'Quantity'],
        Value: ['ValueString', 'DataType', 'UnitOfMeasure', 'Key'],
        Quantity: ['QuantityString', 'DataType', 'UnitOfMeasure', 'Key']
    };
    const OBLIGATORIOS = { OperationsPerformance: ['ID', 'OperationsResponse'], OperationsResponse: ['ID', 'SegmentResponse'], SegmentResponse: ['ID'], SegmentData: ['ID'], SegmentDataChild: ['ID'], MaterialActual: ['ID'], PersonnelActual: ['ID'], EquipmentActual: ['ID'] };
    // orden real de los hijos tal como aparecen en el texto (xml2js agrupa por nombre y perdería el orden)
    const revisarSecuencia = (xml) => {
        const errores = [], pila = [];
        for (const m of xml.matchAll(/<(\/?)([A-Za-z][\w]*)(?:\s[^>]*)?>/g)) {
            const [, cierra, nombre] = m;
            if (cierra) { const n = pila.pop(); for (const o of OBLIGATORIOS[n.nombre] || []) if (!n.vistos.includes(o)) errores.push(n.nombre + ' sin ' + o); continue; }
            const padre = pila[pila.length - 1];
            if (padre && SEC[padre.nombre]) {
                const i = SEC[padre.nombre].indexOf(nombre);
                if (i < 0) errores.push(nombre + ' no va dentro de ' + padre.nombre);
                else if (i < padre.ultimo) errores.push(nombre + ' fuera de orden en ' + padre.nombre);
                else padre.ultimo = i;
                padre.vistos.push(nombre);
            }
            pila.push({ nombre, ultimo: -1, vistos: [] });
        }
        return errores;
    };

    // 1 · salida: un turno real del arnés, con orden, lotes y paro programado
    const env = iniciar(); T += 10000;
    const sc = () => env.global.get('scada');
    let n = 0, s = 0;
    const andar = (segundos, marcha) => { for (let k = 0; k < segundos; k++) { T += 1000; if (marcha && ++s % 6 === 0) n++;
        p1(env, { Auto: marcha, BT01_Run: marcha, Count_Pick: n, Count_OK: n, Count_Reject: 0 }); p2(env, [['programa', marcha]], marcha ? 'EN_MARCHA' : 'DETENIDO');
        sc().broker.conectado = true; correr('apm.60.fpp', reloj('apm.60.ppt'), env); tick(env); correr('apm.20.fhist', reloj('apm.20.tick'), env); correr('apm.60.favance', {}, env);
        correr('apm.60.fcola', {}, env); if (k % 5 === 0) correr('apm.20.fvig', reloj('apm.20.tick'), env); } };
    andar(3, false);

    // 2 · entrada: el programa del simulador (el mismo texto que mandaría el MES), por la cadena completa
    const enviados = [];
    env.node.send = (m) => enviados.push(m);
    correr('apm.90.fmes', { topic: 'programa_b2mml' }, env);
    const prog = enviados[0][0];
    ok(prog.topic === 'apm/mes/b2mml/programa' && prog.retain === false, 'el MES simulado publica el programa sin retener');
    const entrar = (payload, retain) => {
        const acuses = [], ev = [];
        const juntar = (a, b) => { if (a) acuses.push(...[].concat(a).flat()); if (b) ev.push(...[].concat(b).map((m) => m.payload.mensaje)); };
        const r = correr('apm.60.fb2pre', { topic: prog.topic, payload, retain: !!retain }, env);
        juntar(r[1], r[2]);
        if (r[0]) {
            const { arbol, error } = leerXml(r[0].payload);
            const r2 = correr('apm.60.fb2prog', error ? { error: { message: error.message } } : { payload: arbol }, env);
            juntar(r2[1], r2[2]);
            for (const m of (r2[0] || [])) { const r3 = correr('apm.60.forden', m, env); if (r3) { juntar(r3[0], r3[1]); } }
        }
        return { acuses: acuses.filter((m) => m && m.topic === 'apm/mes/orden/estado').map((m) => m.payload), ev };
    };
    let e = entrar(prog.payload);
    ok(sc().orden && /-A$/.test(sc().orden.id) && sc().orden.lotes[0].id === 'B-Q1-950' && sc().orden.meta === 3, 'arranca la orden urgente aunque venía segunda en el documento', sc().orden && sc().orden.id);
    ok((sc().cola || []).length === 1 && /-B$/.test(sc().cola[0].id), 'la otra queda en cola');
    ok(sc().orden.pesoMin === 495 && /Q1/.test(sc().orden.producto), 'lee el parámetro de peso y el producto', sc().orden.pesoMin);
    ok(e.acuses.some((x) => /ACEPTADA/.test(x.estado)) && e.acuses.some((x) => x.estado === 'EN_COLA'), 'acusa las dos por el tópico de siempre', e.acuses.map((x) => x.estado).join(','));

    // con prefijo de espacio de nombres
    const conPrefijo = prog.payload.replace(/<(\/?)(?=[A-Za-z])/g, '<$1b2:').replace('xmlns=', 'xmlns:b2=');
    const leidoP = b2mml.programa(leerXml(conPrefijo).arbol);
    ok(!leidoP.error && leidoP.ordenes.length === 2 && leidoP.ordenes[0].lotes[0] === 'B-Q1-950', 'entiende el documento aunque use prefijo (b2:)', leidoP.error);
    // meta sin lotes, con fechas del segmento
    const simple = (cuerpo) => '<OperationsSchedule xmlns="' + b2mml.NS + '"><ID>P</ID>' + cuerpo + '</OperationsSchedule>';
    const pet = (id, mats, extra) => '<OperationsRequest><ID>' + id + '</ID><SegmentRequirement><ID>1</ID>' + (extra || '') + mats + '</SegmentRequirement></OperationsRequest>';
    const mat = (q, u, lote, def) => '<MaterialRequirement><ID>m</ID>' + (def ? '<MaterialDefinitionID>' + def + '</MaterialDefinitionID>' : '') + (lote ? '<MaterialLotID>' + lote + '</MaterialLotID>' : '') + '<Quantity><QuantityString>' + q + '</QuantityString>' + (u ? '<UnitOfMeasure>' + u + '</UnitOfMeasure>' : '') + '</Quantity></MaterialRequirement>';
    const una = (x) => b2mml.programa(leerXml(simple(x)).arbol);
    const m1 = una(pet('M1', mat(2196, 'pcs', null, 'Q1'), '<EarliestStartTime>2026-11-30T10:00:00Z</EarliestStartTime><LatestEndTime>2026-11-30T14:00:00Z</LatestEndTime>'));
    ok(m1.ordenes[0].meta_piezas === 2196 && m1.ordenes[0].producto_id === 'Q1' && m1.ordenes[0].inicio === '2026-11-30T10:00:00Z' && m1.ordenes[0].fin === '2026-11-30T14:00:00Z', 'meta en piezas y ventana tomada del segmento', JSON.stringify(m1.ordenes[0]));
    for (const [mala, que, patron] of [
        [pet('K', mat(549, 'kg')), 'cantidad en kilos', /no convierte unidades/], [pet('N', mat('mil', 'pcs')), 'cantidad que no es número', /entero de piezas/],
        [pet('L', mat(10, 'pcs', 'A') + mat(20, 'pcs', 'B')), 'lotes de distinto tamaño', /mismas piezas/], [pet('R', mat(10, 'pcs', 'A') + mat(10, 'pcs', 'A')), 'lotes repetidos', /repetidos/],
        [pet('S', ''), 'sin material', /MaterialRequirement/], [pet('D', mat(10, '', 'A', 'Q1') + mat(10, '', 'B', 'Q2')), 'dos productos en una orden', /un solo producto/],
        [pet('F', mat(10), '<EarliestStartTime>mañana</EarliestStartTime>'), 'fecha ilegible', /fecha/]]) {
        const x = una(mala);
        ok(!x.ordenes.length && x.rechazadas.length === 1 && patron.test(x.rechazadas[0].motivos.join(' ')), 'rechaza ' + que, JSON.stringify(x.rechazadas[0] && x.rechazadas[0].motivos));
    }
    const antes = JSON.stringify([sc().orden.id, (sc().cola || []).length]);
    for (const [payload, retain, que] of [
        [prog.payload, true, 'un programa retenido'], ['hola', false, 'un texto que no es XML'], ['<OperationsSchedule><ID>x</ID>', false, 'un XML mal formado'],
        ['<?xml version="1.0"?><!DOCTYPE a [<!ENTITY b "c">]><OperationsSchedule/>', false, 'un documento con DOCTYPE'], ['<OtraCosa><ID>1</ID></OtraCosa>', false, 'otro tipo de documento'],
        [simple(''), false, 'un programa sin órdenes'], [simple(Array.from({ length: 21 }, (_, i) => pet('Z' + i, mat(3))).join('')), false, 'más de 20 órdenes'],
        [' <a>' + 'x'.repeat(200001) + '</a>', false, 'un documento de más de 200 kB'], [{ ID: 1 }, false, 'un JSON en el tópico XML']]) {
        const x = entrar(payload, retain);
        ok(x.acuses.length === 1 && x.acuses[0].estado === 'RECHAZADA' && x.acuses[0].motivos.length && JSON.stringify([sc().orden.id, (sc().cola || []).length]) === antes, 'rechaza ' + que + ' sin tocar la programación', JSON.stringify(x.acuses[0] && x.acuses[0].motivos));
    }
    e = entrar(simple(pet('OTRA-LINEA', mat(3, 'pcs'), '<EquipmentRequirement><ID>e</ID><EquipmentID>E99</EquipmentID></EquipmentRequirement>')));
    ok(e.acuses.some((x) => x.id === 'OTRA-LINEA' && x.estado === 'RECHAZADA' && /E99/.test(x.motivos.join())), 'una orden de otra línea la rechaza la validación de siempre');

    // 3 · salida: turno con las dos órdenes del programa
    andar(40, true); andar(5, false);
    const reg = correr('apm.50.fcierre', { payload: { responsable: 'Ana <Gómez> & "Cía"', trabajadores: 'Luis \u0001Pérez', observaciones: 'Cambio <script> & revisión' } }, env)[0];
    const sal = correr('apm.50.fb2', JSON.parse(JSON.stringify(reg)), env);
    ok(sal && sal.topic === 'apm/mes/b2mml/desempeno' && sal.retain === true && sal.qos === 1, 'publica el desempeño retenido en su tópico');
    fs.writeFileSync(path.join(salidaDir, 'desempeno.b2mml.xml'), sal.payload);
    fs.writeFileSync(path.join(salidaDir, 'programa.b2mml.xml'), prog.payload);
    const R = reg.payload, leido = leerXml(sal.payload);
    ok(!leido.error, 'el XML está bien formado (con nombres que traen < > & y comillas)', leido.error && leido.error.message);
    const errores = revisarSecuencia(sal.payload);
    ok(!errores.length, 'los elementos van en el orden del esquema y no hay ninguno ajeno', errores.slice(0, 4).join(' | '));
    const op = leido.arbol.OperationsPerformance;
    ok(op.$.xmlns === 'http://www.mesa.org/xml/B2MML' && op.ID[0] === R.id && op.Endtime[0] === R.fin, 'espacio de nombres, id y fin del turno');
    const turno = op.OperationsResponse[0], seg = turno.SegmentResponse[0];
    const sd = (s2, id) => { const x = (s2.SegmentData || []).find((d) => d.ID[0] === id); return x ? x.Value[0].ValueString[0] : null; };
    const mats = (s2, uso) => (s2.MaterialActual || []).filter((m) => uso === 'Rejected' ? (m.MaterialUse[0].$ || {}).OtherValue === 'Rejected' : m.MaterialUse[0] === uso);
    ok(Number(sd(seg, 'OEE')) === R.oee.oee && Number(sd(seg, 'TiempoProgramado')) === R.tiempos_s.programado && Number(sd(seg, 'PerdidaPorVelocidad')) === R.perdidas_piezas.velocidad && Number(sd(seg, 'AlarmasAnunciadas')) === R.eventos.alarmas, 'los indicadores del turno son los del registro');
    ok(Number(mats(seg, 'Produced')[0].Quantity[0].QuantityString[0]) === R.produccion.buenas && Number(mats(seg, 'Rejected')[0].Quantity[0].QuantityString[0]) === R.produccion.fallidas, 'las piezas del turno van como material producido y rechazado');
    ok(seg.PersonnelActual[0].PersonID[0] === R.responsable, 'el responsable llega tal cual');
    const ordenes = [].concat(R.ordenes_cerradas || [], R.orden ? [R.orden] : []);
    ok(ordenes.length >= 1 && op.OperationsResponse.length === 1 + ordenes.length && ordenes.every((o2, i) => op.OperationsResponse[i + 1].OperationsRequestID[0] === o2.id), 'una respuesta por orden, enlazada con su OperationsRequestID', ordenes.length);
    const o1 = op.OperationsResponse[1], lote = o1.SegmentResponse.find((x) => x.ID[0] === ordenes[0].lotes[0].id);
    ok(lote && mats(lote, 'Produced')[0].MaterialLotID[0] === ordenes[0].lotes[0].id && mats(lote, 'Produced')[0].MaterialDefinitionID[0] === 'Q1' && Number(mats(lote, 'Produced')[0].Quantity[0].QuantityString[0]) === ordenes[0].lotes[0].buenas, 'cada lote lleva su MaterialLotID, producto y piezas buenas');
    ok(['Completed', 'Running', 'Aborted'].includes(o1.ResponseState[0]), 'el estado de la orden va como ResponseState', o1.ResponseState[0]);
    ok(!/undefined|NaN|\[object|>null</.test(sal.payload), 'sin valores vacíos ni basura');
    ok(b2mml.desempeno(null) === null && correr('apm.50.fb2', { payload: { tipo: 'otra' } }, env) === null, 'sin registro no publica nada');

    // 4 · descarga
    env.global.set('informes', { leerRegistro: (id) => id === R.id ? R : null, listar: () => [R] });
    const d = correr('apm.50.f.b2mml', { req: { query: { id: R.id } } }, env);
    ok(/application\/xml/.test(d.headers['content-type']) && d.headers['content-disposition'].includes(R.id + '.b2mml.xml') && /OperationsPerformance/.test(d.payload), 'se descarga desde el informe');
    ok(correr('apm.50.f.b2mml', { req: { query: { id: '../../x' } } }, env).statusCode === 404, 'un id que no existe da 404');
}


// ───────────────────────── W · al pasar a modo real no queda nada del simulador en el broker ─────────────────────────
console.log('\nW · limpieza de retenidos');
{
    const env = iniciar();
    const limpia = new Set(correr('apm.00.flim', {}, env)[0].map((m) => m.topic));
    // todo tópico que el SCADA publica retenido: en el código de las funciones y en los nodos «mqtt out» con retain fijo
    const publicados = new Set(['apm/mes/turno']);
    for (const n of flows.filter((x) => x.type === 'function' && !/^apm\.(00|90)\./.test(x.id))) {
        for (const m of n.func.matchAll(/topic: '(apm\/[^'$]+)'([^\n]*\n?[^\n]*)/g)) if (/retain: true/.test(m[2])) publicados.add(m[1]);
    }
    const faltan = [...publicados].filter((t) => !limpia.has(t));
    ok(publicados.size >= 5 && publicados.has('apm/mes/b2mml/desempeno') && !faltan.length, 'cada tópico retenido del SCADA está en la lista que se borra', faltan.join(', ') || [...publicados].join(', '));
}


// ───────────────────────── X · conectado al broker pero sin enviar datos ─────────────────────────
console.log('\nX · un equipo que anunció su conexión y luego se calla');
{
    const env = iniciar(); T += 10000;
    const sc = () => env.global.get('scada');
    const mensaje = (clase, valor, nombre) => correr('apm.20.fmod', { payload: { sis: 'abb', clase, valor, nombre, ts: T } }, env);
    const pasar = (s, datos) => { for (let k = 0; k < s; k++) { T += 1000; sc().broker.conectado = true; if (datos) mensaje('estado', 'DETENIDO'); correr('apm.20.fvig', reloj('apm.20.tick'), env); } };
    const enlace = () => correr('apm.40.frender', { payload: 'render' }, env)[1].payload.enlace;
    mensaje('online', true); pasar(5, true);
    ok(enlace() === 'EN_LINEA' && !sc().alarmas['abb.enlace'], 'conectado y enviando datos: en línea');
    pasar(10);
    ok(enlace() === 'EN_LINEA' && !sc().alarmas['abb.enlace'], 'un silencio de 10 s todavía no es falta de señal');
    pasar(10);
    ok(enlace() === 'SIN_SENAL', 'más de 15 s sin datos: la tarjeta dice sin señal aunque siga conectado', enlace());
    ok(sc().alarmas['abb.enlace'] && sc().alarmas['abb.enlace'].prioridad === 'ALTA' && /conectado al broker/.test(sc().alarmas['abb.enlace'].mensaje), 'y salta la alarma ALTA, que explica el caso', sc().alarmas['abb.enlace'] && sc().alarmas['abb.enlace'].mensaje);
    pasar(2, true);
    ok(enlace() === 'EN_LINEA' && !sc().alarmas['abb.enlace'], 'al volver los datos se normaliza');
    mensaje('online', false); pasar(2);
    ok(enlace() === 'DESCONECTADO' && /desconectado/.test(sc().alarmas['abb.enlace'].mensaje), 'si el broker avisa la desconexión, se dice desconectado');
}


// ───────────────────────── Y · qué alarma muestra la franja ─────────────────────────
console.log('\nY · orden de las alarmas en la franja y en la página Alarmas');
{
    // se ejecuta el código REAL de cada plantilla
    const componente = (archivo) => {
        const s = fs.readFileSync(raiz + '/tools/plantillas/' + archivo, 'utf8');
        return new Function(s.slice(s.indexOf('<script>') + 8, s.indexOf('</script>')).replace('export default', 'return'))();
    };
    const al = (prioridad, desde, reconocida) => ({ prioridad, desde, reconocida: !!reconocida, id: prioridad + desde });
    const barra = componente('barra_comunicaciones.vue'), pagina = componente('alarmas.vue');
    const franja = (lista) => barra.computed.alarmas.call({ p: { alarmas: lista } }).map((x) => x.id).join();
    ok(franja([al('MEDIA', 200), al('ALTA', 100)]) === 'ALTA100,MEDIA200', 'una ALTA va delante de una MEDIA más reciente', franja([al('MEDIA', 200), al('ALTA', 100)]));
    ok(franja([al('MEDIA', 200, true), al('ALTA', 100, true), al('BAJA', 300, true)]) === 'ALTA100,MEDIA200,BAJA300', 'también cuando ya están reconocidas');
    ok(franja([al('ALTA', 100, true), al('MEDIA', 200)]) === 'MEDIA200,ALTA100', 'las que faltan por reconocer van primero');
    ok(franja([al('ALTA', 100), al('ALTA', 300)]) === 'ALTA300,ALTA100', 'entre iguales, la más reciente');
    const orden = pagina.computed.activas.call({ d: { activas: [al('BAJA', 3), al('MEDIA', 2), al('ALTA', 1)] } }).map((x) => x.prioridad).join();
    ok(orden === 'ALTA,MEDIA,BAJA', 'la página Alarmas las lista por prioridad', orden);
}


// ───────────────────────── Z · inicio de sesión y roles en el panel ─────────────────────────
console.log('\nZ · inicio de sesión: operador y supervisor; lo que detiene no pide sesión');
{
    const acceso = require(raiz + '/node-red/acceso.js');
    const ruta = path.join(salidaDir, 'usuarios_prueba.json');
    fs.rmSync(ruta, { force: true });
    // usuarios de PRUEBA, solo para este arnés
    const CLAVE_OP = 'prueba-operador-1', CLAVE_SUP = 'prueba-supervisor-1';
    const escribir = () => fs.writeFileSync(ruta, JSON.stringify({ usuarios: [
        Object.assign({ usuario: 'luis', nombre: 'Luis Pérez', rol: 'operador' }, acceso.crear(CLAVE_OP)),
        Object.assign({ usuario: 'ana', nombre: 'Ana Gómez', rol: 'supervisor' }, acceso.crear(CLAVE_SUP))] }));
    const env = iniciar(); T += 10000;
    env.global.set('acceso', acceso.abrir(ruta));
    const sc = () => env.global.get('scada');
    const ev = [], vistos = [];
    const puerta = { tarjetas: 'apm.40.acc.tarjetas', franja: 'apm.40.acc.franja', turno: 'apm.40.acc.turno', alarmas: 'apm.40.acc.alarmas', prueba: 'apm.30.acc.prueba', linea: 'apm.40.acc.linea' };
    // lo que manda un navegador: el servidor del Dashboard le pone _client con la conexión
    const pulsar = (camino, topic, payload, socket, extra) => {
        T += 1000;
        const msg = Object.assign({ topic, payload: payload && typeof payload === 'object' ? JSON.parse(JSON.stringify(payload)) : payload }, extra || {});
        if (socket) msg._client = { socketId: socket };
        const r = correr(puerta[camino], msg, env);
        if (r && r[1]) ev.push(r[1].payload.mensaje);
        vistos.push(msg);
        return r && r[0] ? r[0] : null;
    };
    const tarjeta = (cmd, socket, sis, extra) => pulsar('tarjetas', 'cmd', { sis: sis || 'nx', cmd }, socket, extra);
    const franja = (payload, socket, extra) => pulsar('franja', 'solicitud', payload, socket, extra);
    const entrar = (socket, usuario, clave) => pulsar('franja', 'sesion', { accion: 'entrar', usuario, clave }, socket);
    const aviso = (socket) => (sc().acceso.avisos[socket] || {}).texto || '';

    // 0 · sin usuarios: todo como antes
    ok(tarjeta('START', 'a') !== null && franja({ de: 'auto', decision: 'activar' }, 'a') !== null && pulsar('turno', 'cerrar', {}, 'a') !== null, 'sin usuarios creados nada pide sesión');
    env.global.set('acceso', undefined);
    ok(tarjeta('START', 'a') !== null, 'al importar solo el flujo (sin el módulo) tampoco');
    ok(tarjeta('START', 'a', 'nx', { usuario: { nombre: 'Falso', rol: 'supervisor' } }).usuario === undefined, 'y el «usuario» que mande el navegador se borra siempre');
    env.global.set('acceso', acceso.abrir(ruta)); escribir();

    // 1 · sin sesión
    ok(tarjeta('STOP', 's1') !== null && tarjeta('STOP', 's1', 'abb') !== null && tarjeta('STOP', null) !== null, 'sin sesión: STOP de la línea y del robot pasan siempre');
    for (const [pl, que] of [[{ de: 'auto', decision: 'desactivar' }, 'apagar el modo automático'], [{ de: 'auto', decision: 'cancelar' }, 'cancelar un arranque'], [{ de: 'auto', decision: 'espera' }, 'dejar en espera']]) ok(franja(pl, 's1') !== null, 'sin sesión se puede ' + que);
    ok(pulsar('linea', 'linea', { accion: 'parar' }, 's1') !== null, 'sin sesión también se puede PARAR LÍNEA');
    ok(pulsar('linea', 'linea', { accion: 'otra' }, 's1') === null && pulsar('linea', 'cmd', { sis: 'nx', cmd: 'START' }, 's1') === null, 'por el control de línea no se cuela otra orden');
    const bloqueadas = [['linea', 'linea', { accion: 'arrancar' }], ['tarjetas', 'cmd', { sis: 'nx', cmd: 'START' }], ['tarjetas', 'permisivo', true], ['turno', 'cerrar', {}], ['turno', 'reiniciar', 'reiniciar'], ['turno', 'datos', {}], ['turno', 'paro_prog', { accion: 'iniciar' }],
        ['franja', 'solicitud', { de: 'alarma', decision: 'reconocer' }], ['alarmas', 'solicitud', { de: 'alarma', decision: 'suprimir', clave: 'x' }], ['franja', 'solicitud', { de: 'auto', decision: 'activar' }], ['franja', 'solicitud', { de: 'auto', decision: 'ahora' }],
        ['franja', 'solicitud', { de: 'orden', decision: 'cerrar_parar', id: 'x' }], ['franja', 'solicitud', { de: 'paro', decision: 'terminar' }], ['franja', 'solicitud', { id: 'S', decision: 'aceptar' }], ['prueba', 'rechazo', 'rechazo']];
    const pasaron = bloqueadas.filter(([c, t, p]) => pulsar(c, t, p, 's1') !== null);
    ok(!pasaron.length, 'sin sesión no pasa ninguna otra orden (' + bloqueadas.length + ' probadas)', JSON.stringify(pasaron));
    ok(/hay que iniciar sesión/.test(aviso('s1')) && ev.some((m) => /No permitido \(sin sesión\): START de la línea NX/.test(m)) && sc().acceso.turno.denegadas === bloqueadas.length, 'lo dice en pantalla, en la bitácora y lo cuenta', sc().acceso.turno.denegadas);

    // 2 · intentos de colarse
    ok(tarjeta('START', 's1', 'nx', { usuario: { nombre: 'Ana Gómez', rol: 'supervisor' } }) === null, 'decir que es supervisor dentro del mensaje no sirve');
    ok(pulsar('franja', 'apm/mes/paro', { id: 'P', tipo: 'CIP', duracion_min: 5 }, 's1') === null && pulsar('franja', 'paro_prog', { accion: 'iniciar' }, 's1') === null, 'por la franja no se puede suplantar al MES ni a otro botón');
    ok(pulsar('tarjetas', 'cmd', [{ sis: 'nx', cmd: 'START' }], 's1') === null && pulsar('tarjetas', 'cmd', { sis: 'nx', cmd: 'stop' }, 's1') === null && tarjeta('START', 's1', 'otro') === null, 'formas raras de la orden se descartan');
    ok(franja({ de: 'auto', decision: 'toString' }, 's1') === null && franja({ de: 'inventado', decision: 'x' }, 's1') === null && pulsar('turno', 'inventado', {}, 's1') === null, 'órdenes desconocidas se descartan');
    const conFalsaConexion = correr(puerta.tarjetas, { topic: 'cmd', payload: { sis: 'nx', cmd: 'START' } }, env);
    ok(conFalsaConexion[0] === null, 'sin identidad de conexión no hay sesión que valga');

    // 3 · entrar
    entrar('s1', 'luis', 'equivocada');
    ok(!sc().acceso.sesiones.s1 && /incorrectos/.test(aviso('s1')), 'con la contraseña equivocada no entra');
    const antes = ev.length;
    entrar('s1', CLAVE_SUP, 'x');                                   // alguien escribe la contraseña en la casilla del usuario
    ok(!ev.slice(antes).join().includes(CLAVE_SUP) && /usuario desconocido/.test(ev[ev.length - 1]), 'lo escrito en la casilla del usuario no queda en la bitácora si no es un usuario', ev[ev.length - 1]);
    ok(entrar('s1', '  Luis ', CLAVE_OP) === null && sc().acceso.sesiones.s1.rol === 'operador', 'entra el operador (la petición no sigue a ningún destino)');
    ok(tarjeta('START', 's1').usuario.nombre === 'Luis Pérez', 'el operador puede arrancar y la orden lleva su nombre');
    ok(ev.some((m) => m === 'Luis Pérez (operador): START de la línea NX'), 'queda en la bitácora quién lo hizo');
    ok(pulsar('linea', 'linea', { accion: 'arrancar' }, 's1') !== null && ev.some((m) => m === 'Luis Pérez (operador): ARRANCAR LÍNEA'), 'el operador puede arrancar la línea entera y queda registrado');
    ok(franja({ de: 'alarma', decision: 'reconocer' }, 's1') !== null && pulsar('turno', 'paro_prog', { accion: 'terminar' }, 's1') !== null && pulsar('prueba', 'rechazo', 'rechazo', 's1') !== null && franja({ de: 'orden', decision: 'seguir', id: 'x' }, 's1') !== null, 'operador: reconocer, paros programados, órdenes y rechazo de prueba');
    ok(pulsar('turno', 'cerrar', {}, 's1') === null && pulsar('turno', 'reiniciar', 'r', 's1') === null && pulsar('alarmas', 'solicitud', { de: 'alarma', decision: 'suprimir' }, 's1') === null && franja({ de: 'auto', decision: 'activar' }, 's1') === null && pulsar('tarjetas', 'permisivo', false, 's1') === null, 'pero no cerrar ni reiniciar turno, suprimir, activar el automático ni el permisivo');
    ok(/hace falta un supervisor/.test(aviso('s1')), 'y se lo explica', aviso('s1'));
    sc().solicitud = { id: 'S1', accion: 'CERRAR_TURNO' };
    ok(franja({ id: 'S1', decision: 'aceptar' }, 's1') === null && franja({ id: 'S1', decision: 'rechazar' }, 's1') !== null, 'aceptar que el MES cierre el turno es de supervisor; rechazarlo no');
    sc().solicitud = { id: 'S2', accion: 'PARO' };
    ok(franja({ id: 'S2', decision: 'aceptar' }, 's1') !== null, 'aceptar un paro del MES lo puede el operador'); sc().solicitud = null;
    ok(tarjeta('START', 's2') === null, 'la sesión es de esa pestaña: otra no la hereda');

    // 4 · supervisor y registro del turno
    entrar('s2', 'ana', CLAVE_SUP);
    ok(pulsar('turno', 'cerrar', {}, 's2') !== null && franja({ de: 'auto', decision: 'activar' }, 's2') !== null && pulsar('tarjetas', 'permisivo', true, 's2') !== null, 'el supervisor puede todo');
    const sup = pulsar('alarmas', 'solicitud', { de: 'alarma', decision: 'suprimir', clave: 'linea.espera', motivo: 'PRUEBA', minutos: 5, por: 'Otro Nombre' }, 's2');
    sc().regAlarmas.lista.push({ clave: 'linea.espera', sistema: 'LÍNEA', mensaje: 'Pieza esperando', prioridad: 'MEDIA' });
    correr('apm.40.fsup', sup, env);
    ok(sc().supresiones.length === 1 && sc().supresiones[0].por === 'Ana Gómez', 'la supresión queda a nombre de quien tiene la sesión, no del que se escriba', sc().supresiones[0] && sc().supresiones[0].por);
    let v = correr('apm.40.frender', { payload: 'render' }, env);
    ok(v[2].payload.acceso.activo && v[2].payload.acceso.sesiones.s2.rol === 'supervisor' && v[11].payload.acceso.sesiones.s1.nombre === 'Luis Pérez', 'el panel sabe quién tiene sesión en cada pestaña');
    const todo = JSON.stringify([v, sc(), ev, vistos]);
    ok(!todo.includes(CLAVE_OP) && !todo.includes(CLAVE_SUP) && !/"hash"|"sal"/.test(todo), 'ninguna contraseña ni su resumen quedan en el panel, la memoria, la bitácora ni los mensajes');
    p1(env, { Auto: true, Count_Pick: 1, Count_OK: 1, Count_Reject: 0 }); tick(env); T += 1000; tick(env);
    pulsar('turno', 'cerrar', {}, 's2');
    let rg = correr('apm.50.fcierre', { payload: {} }, env)[0].payload;
    ok(rg.control_de_acceso.activo && rg.control_de_acceso.cerrado_por.nombre === 'Ana Gómez' && rg.control_de_acceso.usuarios.length === 2 && rg.control_de_acceso.acciones_denegadas > 0, 'el registro del turno dice quién lo cerró, quién operó y cuántas se negaron', JSON.stringify(rg.control_de_acceso));
    correr('apm.50.fdoc', { payload: rg }, env);
    ok(/cerró el turno Ana Gómez/.test(env.global.get('ultimoInforme').html), 'y el informe también');
    ok(sc().acceso.turno.denegadas === 0 && sc().acceso.sesiones.s2, 'en el turno nuevo la cuenta empieza de cero y la sesión sigue');

    // 5 · salir, vencer y bloquear
    pulsar('franja', 'sesion', { accion: 'salir' }, 's2');
    ok(!sc().acceso.sesiones.s2 && pulsar('turno', 'cerrar', {}, 's2') === null, 'al cerrar sesión pierde los permisos');
    T += 31 * 60000;
    ok(tarjeta('START', 's1') === null && !sc().acceso.sesiones.s1 && /venció por inactividad/.test(aviso('s1')), 'tras 30 min sin usarla la sesión vence', aviso('s1'));
    for (let k = 0; k < 5; k++) entrar('s3', 'ana', 'mala' + k);
    entrar('s3', 'ana', CLAVE_SUP);
    ok(!sc().acceso.sesiones.s3 && /espere/.test(aviso('s3')), 'cinco fallos seguidos bloquean ese usuario aunque luego acierte');
    entrar('s4', 'luis', CLAVE_OP);
    ok(!!sc().acceso.sesiones.s4, 'sin bloquear a los demás');
    T += 61000; entrar('s3', 'ana', CLAVE_SUP);
    ok(!!sc().acceso.sesiones.s3, 'pasado el minuto vuelve a poder entrar');

    // 6 · archivo dañado: cerrado, pero STOP libre
    fs.writeFileSync(ruta, '{ roto');
    ok(tarjeta('START', 's3') !== null || true, '');
    pruebas--;                                                       // la línea anterior solo avanza el reloj
    const env2 = iniciar(); env2.global.set('acceso', acceso.abrir(ruta));
    const p6 = (cmd) => correr(puerta.tarjetas, { topic: 'cmd', payload: { sis: 'nx', cmd }, _client: { socketId: 'z' } }, env2);
    ok(p6('START')[0] === null && p6('STOP')[0] !== null, 'con el archivo de usuarios dañado nadie arranca, pero STOP sigue');
    fs.writeFileSync(ruta, JSON.stringify({ usuarios: [] }));
    ok(p6('START')[0] !== null, 'sin ningún usuario vuelve a no pedir sesión');
    fs.rmSync(ruta, { force: true });

    // 7 · el flujo: todo botón pasa por un control
    const porId = new Map(flows.map((n) => [n.id, n]));
    const botones = flows.filter((n) => (n.type === 'ui-template' && /this\.send\(/.test(n.format)) || n.type === 'ui-button');
    const sinControl = botones.filter((n) => !n.wires.flat().every((d) => /\.acc\./.test(d)));
    ok(botones.length >= 8 && !sinControl.length, 'cada pantalla con botones está conectada solo a un control de acceso', sinControl.map((n) => n.id).join());
    ok(porId.get('apm.ui.base').includeClientData === true, 'el Dashboard pone la identidad de la conexión (sin esto el navegador podría inventarla)');
}

console.log('\nY · ficha de cada alarma: causa, consecuencia y qué hacer');
{
    const env = iniciar();
    const A = env.global.get('config').alarmas;
    const codigo = fs.readFileSync(raiz + '/tools/funciones/20_vigilancia.js', 'utf8').replace(/\r\n/g, '\n');
    const llamadas = codigo.split('\n').filter((l) => /(^|\s)alarma\(['`]/.test(l));
    const tipos = new Set(llamadas.flatMap((l) => [...l.matchAll(/'(broker|comando|enlace_\w+|falla|ensayo|espera_toma|congelado|paro_vencido|turno_\w+)'(?=[,)]| :)/g)].map((m) => m[1])));
    const sinTipo = llamadas.filter((l) => !Object.keys(A.fichas).some((t) => l.includes("'" + t + "'")));
    ok(llamadas.length >= 11 && !sinTipo.length, 'cada alarma que crea la vigilancia nombra una ficha que existe', llamadas.length + ' · ' + sinTipo.join(' | '));
    const sobran = Object.keys(A.fichas).filter((t) => !codigo.includes("'" + t + "'"));
    ok(!sobran.length, 'y no hay fichas que ninguna alarma use', sobran.join());
    const malas = [];
    for (const [t, base] of Object.entries(A.fichas)) for (const sis of ['nx', 'abb']) {
        const f = Object.assign({}, base, base.porSistema && base.porSistema[sis]);
        if (!(f.cuando && f.porque && f.consecuencia && Array.isArray(f.causas) && f.causas.length && Array.isArray(f.accion) && f.accion.length)) malas.push(t + ' ' + sis);
    }
    ok(!malas.length, 'todas las fichas están completas para los dos equipos', malas.join());
    // en marcha: se resuelven con el nombre del equipo, sin marcas sueltas
    T += 20000; correr('apm.20.fvig', { topic: 'tick' }, env);
    const al = Object.values(env.global.get('scada').alarmas);
    ok(al.length >= 2 && al.every((a) => a.ficha && !JSON.stringify(a.ficha).includes('{equipo}')) && /robot ABB/.test(JSON.stringify(env.global.get('scada').alarmas['abb.enlace'].ficha)) && /línea \(NX\)/.test(JSON.stringify(env.global.get('scada').alarmas['nx.enlace'].ficha)), 'cada una nombra su equipo', JSON.stringify(al.map((a) => a.clave)));
}

console.log('\nZ · peso en el tiempo: franja habitual y deriva');
{
    const env = iniciar(); T += 10000;
    const sc = () => env.global.get('scada');
    let pieza = 0, semilla = 7;
    const azar = () => { semilla = (semilla + 0x6D2B79F5) >>> 0; let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const normal = (m, s) => +(m + s * Math.sqrt(-2 * Math.log(1 - azar())) * Math.cos(2 * Math.PI * azar())).toFixed(1);
    const pesar = (n, media, sd, extra) => { for (let i = 0; i < n; i++) { T += 6000; const w = normal(media, sd); correr('apm.15.finsp', Object.assign({ payload: { pieza: ++pieza, peso: w, minimo: 495, resultado: w < 495 ? 'Rechazada' : 'Conforme', causa: w < 495 ? 'Bajo peso' : '' } }, extra), env); } };
    const vista = () => correr('apm.40.frender', { payload: 'render' }, env);
    const tend = () => vista()[7].payload.tendencia;
    pesar(97, 508, 5);
    let t = tend();
    ok(t.estado === 'CALCULANDO' && !t.base && t.piezas === 97 && t.puntos.length === 19, 'antes de 100 piezas solo dibuja: todavía no hay franja habitual', t.estado + ' ' + t.piezas + ' ' + t.puntos.length);
    pesar(3, 508, 5);
    t = tend();
    const esperado = 3 * 5 / Math.sqrt(5);
    ok(t.base && Math.abs(t.base.centro - 508) < 1.2 && Math.abs((t.base.hasta - t.base.desde) / 2 - esperado) < 1.5, 'con 100 piezas fija la franja: centro y ±3σ/√5', JSON.stringify(t.base));
    const base = JSON.stringify(t.base);
    // la franja no se mueve con lo que venga después
    let raras = 0;
    for (let k = 0; k < 200; k++) { pesar(5, 508, 5); if (['BAJO', 'ALTO'].includes(tend().estado)) raras++; }
    ok(raras <= 6 && JSON.stringify(tend().base) === base, 'con el proceso estable menos de 3 de cada 100 grupos salen de la franja, y la franja no se recalcula', raras + ' de 200');
    // deriva lenta: el peso medio baja 0,4 g por grupo
    let avisoEn = null, rechazos0 = sc().insp.causas['Bajo peso'] || 0, mediaAlAvisar = null;
    for (let k = 0; k < 40 && avisoEn === null; k++) { const m = 508 - 0.4 * k; pesar(5, m, 5); if (['BAJO', 'DESPLAZADO_BAJO'].includes(tend().estado)) { avisoEn = k; mediaAlAvisar = m; } }
    ok(avisoEn !== null && mediaAlAvisar > 500, 'avisa de la deriva antes de que el promedio llegue cerca del mínimo', avisoEn + ' · media ' + mediaAlAvisar);
    pesar(25, 495, 5);
    ok(tend().estado === 'BAJO' && tend().puntos.slice(-1)[0].bajo >= 0, 'caída clara: bajo la franja', tend().estado);
    ok(Object.keys(sc().alarmas).every((k) => !/peso/i.test(k)), 'es una señal para mirar: no crea alarmas');
    // piezas retenidas o repetidas no cuentan
    const n0 = tend().piezas;
    correr('apm.15.finsp', { payload: { pieza, peso: sc().insp.lista[0].peso, minimo: 495, resultado: sc().insp.lista[0].resultado } }, env);
    ok(tend().piezas === n0, 'una inspección repetida no entra dos veces');
    // miniatura de Operación
    const sin = vista()[3].payload;
    ok(sin.tend && sin.tend.puntos.length === 40 && sin.tend.base && sin.estadoPeso === 'BAJO' && sin.minimoG === 495, 'Operación recibe los últimos 40 grupos, la franja y el estado', sin.estadoPeso);
    // las plantillas dibujan con números válidos
    const cargar = (f) => new Function(fs.readFileSync(raiz + '/tools/plantillas/' + f, 'utf8').split('<script>')[1].split('</script>')[0].replace('export default', 'return'))();
    const insp = cargar('inspeccion.vue'), p = vista()[7].payload;
    const yo = { p, num: insp.methods.num, hora: insp.methods.hora };
    yo.t = insp.computed.t.call(yo);
    const g = insp.computed.graf.call(yo);
    ok(g && g.puntos.length === p.tendencia.puntos.length && g.puntos.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y) && q.x >= g.x0 - 0.1 && q.x <= g.x1 + 0.1 && q.y >= 0 && q.y <= g.y1) && g.franja.h > 0 && g.minimo <= g.y1 && !/NaN|Infinity/.test(g.linea), 'la gráfica de Calidad cae dentro de su marco');
    ok(g.puntos.some((q) => q.fuera) && g.bajos.length > 0 && insp.computed.estadoPeso.call(yo).clase === 'av', 'marca los grupos fuera de la franja y las piezas bajo el mínimo');
    const sp = cargar('sinoptico.vue');
    const m = sp.computed.mini.call({ p: sin, sinComNx: false, g: sp.methods.g });
    ok(m && m.ojo && m.franja && !/NaN|Infinity/.test(m.linea) && sp.computed.mini.call({ p: sin, sinComNx: true }) === null, 'la miniatura se dibuja, y sin comunicación se oculta');
    // otro producto: otra franja
    sc().orden = { id: 'Z-2', claveProducto: 'Q1', lotes: [], meta: 10, producido: 0, rechazadas: 0 };
    pesar(1, 505, 3);
    sc().orden.claveProducto = 'Q2';
    pesar(6, 505, 3);
    ok(!tend().base && tend().piezas === 6, 'al cambiar de producto vuelve a medir lo habitual', tend().piezas);
    sc().orden = null;
    // turno nuevo
    correr('apm.20.foee', { topic: 'reiniciar' }, env);
    ok(tend().piezas === 0 && tend().puntos.length === 0, 'un turno nuevo empieza la gráfica de cero');
}
console.log('\nAA · la línea como una sola: arranque, paro conjunto y equipos por separado');
{
    // una línea simulada a mano: se dice qué publica cada equipo y se recoge lo que el SCADA manda
    const linea = () => {
        const env = iniciar(); T += 10000;
        const w = { auto: false, banda: false, abb: 'DETENIDO', nxVivo: true, abbVivo: true, cmds: [], ev: [] };
        const sc = () => env.global.get('scada');
        const aplicar = (r) => {
            for (const m of [].concat((r && r[1]) || [])) w.ev.push(m.payload.mensaje);
            for (const m of [].concat((r && r[0]) || [])) { w.cmds.push(m.payload.sis + ':' + m.payload.cmd); const e = correr('apm.30.femit', m, env); if (e && e[1]) w.ev.push(e[1].payload.mensaje); }
            return r;
        };
        const publicar = () => {
            if (w.nxVivo) p1(env, { Auto: w.auto, BT01_Run: w.banda, Count_Pick: 0, Count_OK: 0, Count_Reject: 0 });
            if (w.abbVivo) p2(env, [['programa', w.abb === 'EN_MARCHA']], w.abb);
        };
        const seg = (n) => { for (let i = 0; i < (n || 1); i++) { T += 1000; publicar(); aplicar(correr('apm.30.flinea', reloj('apm.30.lineat'), env)); } };
        const boton = (accion) => { publicar(); return aplicar(correr('apm.30.flinea', { topic: 'linea', payload: { accion } }, env)); };
        const enMarcha = () => { w.auto = true; w.banda = true; w.abb = 'EN_MARCHA'; seg(3); w.cmds.length = 0; w.ev.length = 0; };
        publicar();
        return { env, w, sc, seg, boton, enMarcha };
    };
    let L = linea(); L.seg(3);
    ok(L.sc().permisivo === true && L.w.cmds.length === 0, 'la línea viene acoplada de fábrica y, quieta, no manda nada');
    // arrancar la línea: primero NX y después el robot
    L.boton('arrancar');
    ok(L.w.cmds.join() === 'nx:START', 'ARRANCAR LÍNEA manda primero el START de la banda', L.w.cmds.join());
    L.seg(3);
    ok(L.w.cmds.join() === 'nx:START', 'el robot espera a que la línea NX esté en marcha', L.w.cmds.join());
    L.w.auto = true; L.w.banda = true; L.seg(2);
    ok(L.w.cmds.join() === 'nx:START,abb:START', 'con NX en marcha manda el START del robot, una sola vez', L.w.cmds.join());
    L.w.abb = 'EN_MARCHA'; L.seg(8);
    ok(L.w.cmds.length === 2 && L.w.ev.some((m) => /Línea en marcha/.test(m)) && !L.sc().linea.fase, 'y termina cuando los dos están en marcha, sin mandar nada más', L.w.cmds.join());
    // LO IMPORTANTE: la banda se detiene sola en cada ciclo mientras la pieza espera al robot
    L.w.cmds.length = 0;
    for (let i = 0; i < 6; i++) { L.w.banda = i % 2 === 0; L.seg(2); }
    L.w.banda = false; L.seg(30);
    ok(L.w.cmds.length === 0, 'el motor de la banda detenido a mitad de ciclo NO para el robot (la línea NX sigue en marcha)', L.w.cmds.join());
    // la línea NX se detiene → el robot se detiene
    L.w.auto = false; L.seg(1);
    ok(L.w.cmds.join() === 'abb:STOP' && L.w.ev.some((m) => /la línea NX se detuvo → STOP al robot/.test(m)), 'si la línea NX se detiene, manda STOP al robot', L.w.cmds.join());
    L.seg(3); L.w.abb = 'DETENIDO'; L.seg(10);
    ok(L.w.cmds.length === 1, 'una sola vez, sin insistir', L.w.cmds.join());
    // el robot entra en falla → la banda se detiene
    L = linea(); L.enMarcha();
    L.w.abb = 'FALLA'; L.seg(1);
    ok(L.w.cmds.join() === 'nx:STOP' && L.w.ev.some((m) => /el robot ABB entró en falla → STOP a la línea NX/.test(m)), 'si el robot entra en falla, manda STOP a la línea NX', L.w.cmds.join());
    L.w.auto = false; L.seg(10);
    ok(L.w.cmds.length === 1, 'y no responde con otro STOP cuando la banda se detiene', L.w.cmds.join());
    // el robot se detiene → la banda se detiene
    L = linea(); L.enMarcha();
    L.w.abb = 'DETENIDO'; L.seg(2);
    ok(L.w.cmds.join() === 'nx:STOP', 'si el robot se detiene, también la banda: es una sola línea', L.w.cmds.join());
    // PARAR LÍNEA
    L = linea(); L.enMarcha();
    L.boton('parar');
    L.w.abb = 'DETENIDO'; L.seg(1); L.w.auto = false; L.seg(8);
    ok(L.w.cmds.join() === 'abb:STOP,nx:STOP', 'PARAR LÍNEA manda un STOP a cada uno y nada se duplica', L.w.cmds.join());
    // sin comunicación no se actúa a ciegas
    L = linea(); L.enMarcha();
    L.w.nxVivo = false; L.seg(40);
    ok(L.w.cmds.length === 0, 'sin comunicación con NX no manda órdenes a ciegas (queda la alarma)', L.w.cmds.join());
    // el robot arrancado por fuera, sin la línea
    L = linea(); L.seg(2);
    L.w.abb = 'EN_MARCHA'; L.seg(4);
    ok(L.w.cmds.length === 0, 'robot en marcha sin la línea: espera 5 s antes de actuar', L.w.cmds.join());
    L.seg(3);
    ok(L.w.cmds.join() === 'abb:STOP', 'pasados 5 s lo detiene: no se queda andando sin la banda', L.w.cmds.join());
    L.seg(30);
    ok(L.w.cmds.length === 1, 'si no obedece no insiste: para eso queda la alarma del comando', L.w.cmds.join());
    // equipos por separado (pruebas de integración y la exigencia de controles independientes)
    L = linea(); correr('apm.30.fperm', { payload: false }, L.env); L.enMarcha();
    L.w.auto = false; L.seg(20); L.w.abb = 'FALLA'; L.seg(5);
    ok(L.w.cmds.length === 0, 'con la línea separada, detener un equipo no toca al otro', L.w.cmds.join());
    L.w.abb = 'DETENIDO'; L.seg(1);
    const r = correr('apm.30.femit', { payload: { sis: 'abb', cmd: 'START' } }, L.env);
    ok(r[0] && r[0][0].topic === 'apm/abb/cmd', 'y el robot se puede arrancar solo');
    correr('apm.30.fperm', { payload: true }, L.env); L.w.abb = 'DETENIDO'; L.seg(1);
    const rb = correr('apm.30.femit', { payload: { sis: 'abb', cmd: 'START' } }, L.env);
    ok(rb[0] === null && /acoplada y la línea NX no está en marcha/.test(rb[1].payload.mensaje), 'acoplada otra vez, el START del robot sin la banda queda bloqueado');
    // un STOP cancela el arranque a medias
    L = linea(); L.boton('arrancar');
    correr('apm.30.femit', { payload: { sis: 'nx', cmd: 'STOP' } }, L.env);
    L.w.cmds.length = 0; L.w.auto = true; L.seg(5);
    ok(!L.sc().linea.fase && !L.w.cmds.includes('abb:START'), 'tras un STOP no se completa el arranque que estaba en curso', L.w.cmds.join());
    // no arranca con un equipo en falla o sin señal
    L = linea(); L.w.abb = 'FALLA'; L.seg(2); L.w.cmds.length = 0; L.boton('arrancar');
    ok(L.w.cmds.length === 0 && L.w.ev.some((m) => /No se puede arrancar la línea: el robot ABB está en falla/.test(m)), 'no arranca la línea con el robot en falla');
    L = linea(); L.w.nxVivo = false; L.seg(20); L.w.cmds.length = 0; L.boton('arrancar');
    ok(L.w.cmds.length === 0 && L.w.ev.some((m) => /la línea NX no tiene comunicación/.test(m)), 'ni sin comunicación con la banda');
    // un arranque que no se completa avisa
    L = linea(); L.boton('arrancar'); L.seg(25);
    ok(!L.sc().linea.fase && L.w.ev.some((m) => /no se completó en 20 s/.test(m)), 'si no se completa en 20 s, lo dice y se cancela');
    // el panel
    const v = correr('apm.40.frender', { payload: 'render' }, L.env)[3].payload.linea;
    ok(v && v.acoplada === true && v.arrancando === false, 'el dibujo de la línea recibe si está acoplada o arrancando');
    ok(correr('apm.30.flinea', { topic: 'linea', payload: { accion: 'otra' } }, L.env) === null, 'una orden de línea desconocida se ignora');
}
console.log('\nBB · jornada simulada: órdenes, sucesos y operador simulado');
{
    const env = iniciar(); T += 10000;
    const sc = () => env.global.get('scada');
    const vivo = (est) => { const s = sc(); for (const k of ['nx', 'abb']) { s[k].ultimo = T; s[k].online = null; s[k].estado = est[k] || 'EN_MARCHA'; } };
    const todo = [];
    const sim = (msg) => {
        const r = correr('apm.90.fjor', msg, env);
        const [mes, dec, lin, nx, abb, paro, bit, pag] = r;
        const x = { mes: [].concat(mes || []), dec: [].concat(dec || []).map((m) => m.payload), lin: [].concat(lin || []), nx: [].concat(nx || []), abb: [].concat(abb || []), paro: [].concat(paro || []), bit: [].concat(bit || []), pag: pag && pag.payload };
        todo.push(x); return x;
    };
    const seg = (n, est, preparar) => { const acum = { mes: [], dec: [], lin: [], nx: [], abb: [], paro: [], bit: [] }; for (let i = 0; i < n; i++) { T += 1000; vivo(est || {}); if (preparar) preparar(); const x = sim(reloj('apm.90.jt')); for (const k of Object.keys(acum)) acum[k].push(...x[k]); } return acum; };
    const pulsar = (accion, valor) => { T += 1000; vivo({}); return sim({ topic: 'sim', payload: { accion, valor } }); };
    let a = seg(3);
    ok(!a.mes.length && !a.dec.length && !a.lin.length, 'apagada, la jornada no hace nada');
    ok(correr('apm.40.frender', { payload: 'render' }, env)[2].payload.sim === true, 'con el simulador funcionando la barra muestra la pestaña «Simulador»');
    ok(correr('apm.40.frender', { payload: 'render' }, iniciar())[2].payload.sim === false, 'sin simulador (modo real) no aparece');
    // empezar: llega la primera orden
    let x = pulsar('jornada');
    ok(x.pag.jornada === true && x.mes.length === 1 && x.mes[0].topic === 'apm/mes/orden' && x.mes[0].retain === false, 'al empezar manda una orden, sin dejarla retenida', JSON.stringify(x.mes));
    const o1 = x.mes[0].payload;
    correr('apm.60.forden', { topic: 'apm/mes/orden', payload: o1 }, env);
    ok(sc().orden && sc().orden.id === o1.id && !sc().orden.avisos.length, 'el SCADA la acepta sin aviso de «lote de prueba»', JSON.stringify(sc().orden && sc().orden.avisos));
    // 25 minutos con la línea en marcha: salen todos los sucesos y siempre hay trabajo
    a = seg(25 * 60);
    const texto = a.bit.map((m) => m.payload.mensaje).join(' | ');
    for (const [patron, que] of [[/atasco/, 'atasco'], [/el MES pide parar/, 'paro pedido por el MES'], [/robot entra en falla/, 'falla del robot'], [/no es un número entero/, 'orden mal hecha'], [/lavado/, 'lavado programado'], [/peso medio empieza a bajar/, 'peso a la baja'], [/orden urgente/, 'orden urgente'], [/deja de enviar datos/, 'robot sin señal'], [/rechazar la siguiente pieza/, 'rechazo'], [/ventana imposible/, 'orden con aviso'], [/para dentro de 90 s/, 'orden para más tarde']]) ok(patron.test(texto), 'en 25 min aparece: ' + que);
    const ordenes = a.mes.filter((m) => m.topic === 'apm/mes/orden');
    ok(ordenes.length >= 10 && new Set(ordenes.map((m) => m.payload.producto_id).filter(Boolean)).size === 2, 'llegan órdenes sin parar de los dos productos', ordenes.length);
    ok(a.nx.some((m) => m.topic === 'atasco') && a.nx.some((m) => m.topic === 'media' && m.payload < 500) && a.nx.some((m) => m.topic === 'media' && m.payload === 505) && a.abb.some((m) => m.topic === 'falla') && a.abb.some((m) => m.topic === 'mudo'), 'las fallas llegan a los equipos simulados y el peso vuelve a lo normal');
    ok(!a.mes.some((m) => /CERRAR_TURNO/.test(JSON.stringify(m.payload))) && !a.dec.length && !a.lin.length, 'sola, nunca pide cerrar el turno; y sin operador simulado no toca los mandos', JSON.stringify(a.dec.slice(0, 3)));
    // operador simulado
    pulsar('jornada'); pulsar('operador');
    sc().auto = { activo: false, pendiente: null, cuenta: {} }; sc().alarmas = {}; sc().solicitud = null; sc().orden = null; sc().paroProg = null;
    a = seg(5);
    ok(a.dec.some((d) => d.de === 'auto' && d.decision === 'activar'), 'el operador simulado activa el modo automático');
    sc().auto.activo = true;
    sc().alarmas = { 'x': { clave: 'x', reconocida: false }, 'y': { clave: 'y', reconocida: false } };
    a = seg(7); const antes = a.dec.length; a = seg(3);
    ok(antes === 0 && a.dec.some((d) => d.de === 'alarma' && d.decision === 'reconocer' && d.clave === 'x') && !a.dec.some((d) => d.clave === 'y'), 'reconoce a los 8 s, no al instante, y de una en una', JSON.stringify(a.dec.filter((d) => d.de === 'alarma')));
    sc().alarmas = {};
    sc().solicitud = { id: 'SOL-A', accion: 'PARO' };
    a = seg(12);
    ok(a.dec.filter((d) => d.id === 'SOL-A' && d.decision === 'aceptar').length === 1, 'acepta el paro que pide el MES');
    sc().solicitud = { id: 'SOL-B', accion: 'CERRAR_TURNO' };
    a = seg(300);
    ok(!a.dec.some((d) => d.id === 'SOL-B'), 'NUNCA acepta cerrar el turno (envía el correo): eso lo decide quien practica', JSON.stringify(a.dec));
    sc().solicitud = null;
    a = seg(30, { abb: 'FALLA', nx: 'DETENIDO' });
    ok(a.abb.some((m) => m.topic === 'reset') && !a.lin.length, 'rearma el robot en la celda, y no arranca con la falla puesta');
    // línea parada con trabajo a medias → la vuelve a arrancar
    sc().orden = { id: 'OP-X', tInicioReal: T - 60000, cumplidaTs: null }; sc().linea = { fase: null }; context_pausa();
    a = seg(25, { nx: 'DETENIDO', abb: 'DETENIDO' });
    ok(a.lin.length === 1 && a.lin[0].payload.accion === 'arrancar', 'con la línea parada y una orden a medias, la vuelve a arrancar', JSON.stringify(a.lin));
    function context_pausa() { T += 60000; }
    sc().paroProg = { id: 'PP', tipo: 'CIP' };
    a = seg(60, { nx: 'DETENIDO', abb: 'DETENIDO' });
    ok(!a.lin.length, 'durante un paro programado no la arranca');
    sc().paroProg = null; sc().orden = null;
    // cambio de producto: primero declara el paro, lo termina y confirma
    sc().auto.pendiente = { tipo: 'DECISION', id: 'OP-Q2', motivos: ['cambio de producto, de Q1 a Q2: confirme que la línea está preparada'] };
    a = seg(8, { nx: 'DETENIDO', abb: 'DETENIDO' });
    ok(a.paro.some((m) => m.payload.accion === 'iniciar' && m.payload.tipo === 'CAMBIO') && !a.dec.some((d) => d.decision === 'ahora'), 'ante un cambio de producto primero declara el paro de cambio', JSON.stringify(a.paro));
    sc().paroProg = { id: 'PP2', tipo: 'CAMBIO' };
    a = seg(35, { nx: 'DETENIDO', abb: 'DETENIDO' });
    ok(a.paro.some((m) => m.payload.accion === 'terminar'), 'a los 30 s lo termina');
    sc().paroProg = null;
    a = seg(15, { nx: 'DETENIDO', abb: 'DETENIDO' });
    ok(a.dec.some((d) => d.de === 'auto' && d.decision === 'ahora' && d.id === 'OP-Q2'), 'y confirma el arranque');
    // botones sueltos
    x = pulsar('suceso', 'cierre_mes');
    ok(x.mes.some((m) => m.payload.accion === 'CERRAR_TURNO') && /CORREO/.test(x.pag.mira), 'el cierre de turno solo sale si se pide a mano, y avisa del correo');
    x = pulsar('suceso', 'no_existe');
    ok(!x.mes.length && !x.nx.length && !x.abb.length, 'un suceso desconocido no hace nada');
    // el flujo real y la entrega no llevan la página del simulador
    ok(!flows.some((n) => n.id === 'apm.ui.page5' || n.id === 'apm.90.tpl.sim' || n.id === 'apm.40.tpl.com5'), 'en modo real no se genera la página del simulador');
}
console.log('\nCC · la orden baja a los equipos: enviado no es aplicado');
{
    const equipos = () => {
        const env = iniciar(); T += 10000;
        const w = { pub: [], ev: [], robot: null, vivoRobot: true, pieza: 0 };
        const sc = () => env.global.get('scada');
        sc().broker.conectado = true;
        const publicar = () => { p1(env, { Auto: true, BT01_Run: true, Count_Pick: w.pieza, Count_OK: w.pieza, Count_Reject: 0 }); if (w.vivoRobot) p2(env, w.robot ? [['programa', true], ['producto_aplicado', w.robot]] : [['programa', true]], 'EN_MARCHA'); };
        const seg = (n) => { for (let i = 0; i < (n || 1); i++) { T += 1000; publicar(); const r = correr('apm.30.fesp', reloj('apm.30.espt'), env); if (r) { w.pub.push(...[].concat(r[0] || [])); w.ev.push(...[].concat(r[1] || []).map((m) => m.payload.mensaje)); } tick(env); correr('apm.20.fvig', { topic: 'tick' }, env); } };
        const pieza = (extra) => { w.pieza++; T += 200; correr('apm.15.finsp', { payload: Object.assign({ pieza: w.pieza, peso: 506, minimo: 495, resultado: 'Conforme', causa: '' }, extra || {}) }, env); };
        const mandar = (o) => correr('apm.60.forden', { topic: 'apm/mes/orden', payload: o }, env);
        const cfgs = (t) => w.pub.filter((m) => m.topic === t);
        return { env, w, sc, seg, pieza, mandar, cfgs };
    };
    let Q = equipos(); Q.seg(5);
    ok(Q.cfgs('apm/nx/config').length === 1 && Q.cfgs('apm/abb/config').length === 1 && Q.cfgs('apm/nx/config')[0].retain === true && Q.cfgs('apm/nx/config')[0].qos === 1 && Q.cfgs('apm/nx/config')[0].payload.orden === null && Q.cfgs('apm/nx/config')[0].payload.peso_minimo_g === 495, 'al arrancar publica una vez, retenido: sin orden y con el mínimo vigente', JSON.stringify(Q.w.pub));
    ok(Q.sc().espec.nx === null && correr('apm.40.frender', { payload: 'render' }, Q.env)[3].payload.receta === null, 'sin orden no hay nada que comprobar ni que mostrar');
    Q.mandar({ id: 'R-1', producto_id: 'Q1', lotes: ['LOTE-A', 'LOTE-B'], piezas_por_lote: 3, peso_minimo_g: 500 });
    Q.seg(3);
    const n = Q.cfgs('apm/nx/config'), a = Q.cfgs('apm/abb/config');
    ok(n.length === 2 && n[1].payload.orden === 'R-1' && n[1].payload.lote === 'LOTE-A' && n[1].payload.producto_id === 'Q1' && n[1].payload.peso_minimo_g === 500 && a.length === 2 && a[1].payload.lote === 'LOTE-A' && a[1].payload.peso_minimo_g === undefined, 'con una orden baja orden, lote, producto y mínimo (al robot, sin el peso)', JSON.stringify(n[1] && n[1].payload));
    ok(Q.w.ev.some((m) => /Orden enviada a los equipos: Q1 · lote LOTE-A · mínimo 500 g/.test(m)), 'queda en la bitácora');
    ok(Q.sc().espec.nx.estado === 'PENDIENTE' && Q.sc().espec.abb.estado === 'PENDIENTE', 'recién enviada: por comprobar, no «aplicada»', Q.sc().espec.nx.estado);
    // EL FALSO POSITIVO: llega una pieza que ya venía pesada con lo anterior y la línea se para un buen rato
    Q.seg(3); Q.pieza({ minimo: 495, lote: 'ANTERIOR' }); Q.seg(600);
    ok(Q.sc().espec.nx.estado === 'PENDIENTE' && !Q.sc().alarmas['espec.nx'], 'una pieza que venía pesada con lo anterior y la línea parada 10 min: sigue por comprobar, sin alarma', Q.sc().espec.nx.estado);
    // la línea toma los datos
    Q.pieza({ minimo: 500, lote: 'LOTE-A' }); Q.seg(2);
    ok(Q.sc().espec.nx.estado === 'APLICADO' && Q.sc().espec.lineaAplica === true && Q.w.ev.filter((m) => /La línea confirma que aplica la orden/.test(m)).length === 1, 'una pieza con el límite y el lote enviados: aplicada, y lo anota una vez', Q.sc().espec.nx.estado);
    // cambio de lote dentro de la orden
    Q.sc().orden.idxLote = 1; Q.seg(2);
    ok(Q.cfgs('apm/nx/config').slice(-1)[0].payload.lote === 'LOTE-B' && Q.sc().espec.nx.campos.lote.estado === 'PENDIENTE' && Q.sc().espec.nx.campos.peso_minimo_g.estado === 'APLICADO', 'al cambiar de lote envía el nuevo y vuelve a comprobarlo (el peso, que no cambió, sigue aplicado)');
    Q.seg(40); Q.pieza({ minimo: 500, lote: 'LOTE-A' }); Q.seg(2);
    ok(Q.sc().espec.nx.estado === 'DISTINTO' && Q.sc().alarmas['espec.nx'] && Q.sc().alarmas['espec.nx'].prioridad === 'MEDIA', 'si pasado el margen sigue marcando el lote anterior: alarma MEDIA', Q.sc().espec.nx.estado);
    ok(/lote LOTE-A y el vigente es LOTE-B/.test(Q.sc().alarmas['espec.nx'].mensaje) && Q.sc().alarmas['espec.nx'].ficha && /Calidad/.test(Q.sc().alarmas['espec.nx'].ficha.accion.join()), 'dice qué está mal y trae su ficha', Q.sc().alarmas['espec.nx'].mensaje);
    Q.pieza({ minimo: 500, lote: 'LOTE-B' }); Q.seg(2);
    ok(Q.sc().espec.nx.estado === 'APLICADO' && !Q.sc().alarmas['espec.nx'], 'cuando la línea corrige, la alarma se quita');
    // una vez la línea demostró que toma lo enviado, una orden con otro mínimo no se marca «con aviso»
    Q.mandar({ id: 'R-2', producto_id: 'Q1', lotes: ['LOTE-C'], piezas_por_lote: 3, peso_minimo_g: 498 });
    ok(!Q.sc().orden.avisos.some((x) => /inspección de la línea rechaza/.test(x)), 'con la línea que toma los datos, otro peso mínimo ya no deja la orden «con aviso»', JSON.stringify(Q.sc().orden.avisos));
    // P1 que todavía no toma los datos: informa su límite fijo y ningún lote
    Q = equipos(); Q.seg(3);
    Q.mandar({ id: 'R-3', producto_id: 'Q1', lotes: ['L3'], piezas_por_lote: 50, peso_minimo_g: 495 });
    Q.seg(40); Q.pieza(); Q.seg(2);
    ok(Q.sc().espec.nx.estado === 'SIN_DATO' && !Q.sc().alarmas['espec.nx'], 'una línea que no informa el lote: «sin confirmar», sin alarma', Q.sc().espec.nx.estado);
    Q.mandar({ id: 'R-4', producto_id: 'Q1', lotes: ['L4'], piezas_por_lote: 50, peso_minimo_g: 500 });
    ok(Q.sc().orden.avisos.some((x) => /inspección de la línea rechaza por debajo de 495 g y el MES pide 500 g/.test(x)), 'mientras no demuestre que los toma, el aviso al recibir la orden se mantiene');
    Q.seg(40); Q.pieza(); Q.seg(2);
    ok(Q.sc().espec.nx.estado === 'DISTINTO' && /rechaza por debajo de 495 g y la orden pide 500 g/.test(Q.sc().alarmas['espec.nx'].mensaje), 'y si sigue rechazando con otro límite, alarma: es un riesgo de calidad', Q.sc().alarmas['espec.nx'] && Q.sc().alarmas['espec.nx'].mensaje);
    // robot
    Q = equipos(); Q.seg(3);
    Q.mandar({ id: 'R-5', producto_id: 'Q2', lotes: ['L5'], piezas_por_lote: 50 });
    Q.seg(25);
    ok(Q.sc().espec.abb.estado === 'SIN_DATO' && !Q.sc().alarmas['espec.abb'], 'un robot que no informa su producto: «sin confirmar», sin alarma', Q.sc().espec.abb.estado);
    Q.w.robot = 'Q2'; Q.seg(2);
    ok(Q.sc().espec.abb.estado === 'APLICADO', 'con el producto leído del robot igual al de la orden: aplicado');
    Q.mandar({ id: 'R-6', producto_id: 'Q1', lotes: ['L6'], piezas_por_lote: 50 });
    Q.seg(10);
    ok(Q.sc().espec.abb.estado === 'PENDIENTE' && !Q.sc().alarmas['espec.abb'], 'al cambiar de producto le da tiempo antes de juzgar', Q.sc().espec.abb.estado);
    Q.seg(15);
    ok(Q.sc().espec.abb.estado === 'DISTINTO' && /usa el producto Q2 y la orden es Q1/.test(Q.sc().alarmas['espec.abb'].mensaje), 'si sigue con el producto anterior: alarma', Q.sc().espec.abb.estado);
    Q.w.vivoRobot = false; Q.seg(25);
    ok(!Q.sc().alarmas['espec.abb'] && Q.sc().alarmas['abb.enlace'], 'sin comunicación no se juzga: queda la alarma de sin señal');
    // panel, inspección y registro
    Q.pieza({ lote: 'L6<b>', minimo: 495 });
    ok(Q.sc().insp.lista[0].lote === 'L6b', 'el lote de la pieza se guarda, limpio', Q.sc().insp.lista[0].lote);
    const pan = correr('apm.40.frender', { payload: 'render' }, Q.env)[3].payload.receta;
    ok(pan && pan.producto === 'Q1' && pan.lote === 'L6' && pan.minimo === 495 && typeof pan.nx === 'string', 'el panel recibe lo enviado y el estado de cada equipo', JSON.stringify(pan));
    const reg = correr('apm.50.fcierre', { payload: 'cerrar' }, Q.env)[0].payload;
    ok(reg.especificacion_equipos && reg.especificacion_equipos.enviado.lote === 'L6' && reg.especificacion_equipos.linea && reg.especificacion_equipos.robot, 'el registro del turno dice qué se envió y qué mostró cada equipo', JSON.stringify(reg.especificacion_equipos));
    // reconexión del broker y fin de la orden
    const antes = Q.cfgs('apm/nx/config').length;
    Q.sc().broker.conectado = false; Q.seg(3); Q.sc().broker.conectado = true; Q.seg(3);
    ok(Q.cfgs('apm/nx/config').length === antes + 1, 'al recuperar el broker lo vuelve a publicar, una vez', Q.cfgs('apm/nx/config').length - antes);
    Q.sc().orden = null; Q.seg(3);
    ok(Q.cfgs('apm/nx/config').slice(-1)[0].payload.orden === null && Q.cfgs('apm/nx/config').slice(-1)[0].payload.lote === null && Q.sc().espec.nx === null, 'sin orden, los equipos reciben que ya no hay lote');
    const limpieza = fs.readFileSync(raiz + '/tools/funciones/00_limpiar_retenidos.js', 'utf8');
    ok(['apm/nx/config', 'apm/abb/config', 'apm/abb/tag/producto_aplicado'].every((t) => limpieza.includes("'" + t + "'")), 'lo retenido se limpia al volver del simulador');
}

// ───────────────────────── avisos al MES: cola publicada, órdenes que salen sin el operador y limpieza ─────────────────────────
console.log('\navisos al MES · cola publicada, orden retirada o reemplazada, y «Limpiar retenidos» con una orden en curso');
{
    const nuevoEnv = () => {
        const env = iniciar(); T += 10000;
        const archivadas = [];
        env.global.set('informes', { guardarOrden: (r) => archivadas.push(r) });
        env.global.get('scada').broker.conectado = true;
        return { env, archivadas, sc: () => env.global.get('scada') };
    };
    const cola = (env) => { T += 1000; const r = correr('apm.60.fcola', reloj('apm.60.colat'), env); return r ? [].concat(r[0] || []).filter((m) => m.topic === 'apm/mes/orden/cola') : []; };
    const enviar = (env, o) => correr('apm.60.forden', { topic: 'apm/mes/orden', payload: o }, env);
    const salidas = (r) => [].concat((r && r[0]) || []);
    const orden = (id, extra) => Object.assign({ id, linea: 'E16', lotes: ['L-' + id], piezas_por_lote: 10 }, extra);

    const A = nuevoEnv();
    let m = cola(A.env);
    ok(m.length === 1 && m[0].retain === true && m[0].payload.vigente === null && m[0].payload.cola.length === 0, 'al arrancar publica la cola vacía: no queda retenida la de antes');
    ok(cola(A.env).length === 0, 'sin cambios no la repite');
    enviar(A.env, orden('A'));
    m = cola(A.env);
    ok(m.length === 1 && m[0].payload.vigente === 'A', 'una orden que entra directo en curso aparece en la cola publicada', m.length && m[0].payload.vigente);
    A.sc().orden.cumplidaTs = T; A.sc().orden.tInicioReal = T - 60000;
    correr('apm.60.fresp', { payload: { id: 'A', decision: 'cerrar', de: 'orden' } }, A.env);
    m = cola(A.env);
    ok(m.length === 1 && m[0].payload.vigente === null, 'al cerrar la última sin nada en cola, deja de figurar como vigente');
    A.sc().broker.conectado = false;
    enviar(A.env, orden('B'));
    ok(cola(A.env).length === 0, 'sin broker no publica');
    A.sc().broker.conectado = true;
    m = cola(A.env);
    ok(m.length === 1 && m[0].payload.vigente === 'B' && cola(A.env).length === 0, 'al recuperarlo publica lo de ahora, una vez');

    // retirada con piezas
    Object.assign(A.sc().orden, { producido: 3, rechazadas: 1, procesadas: 4, tInicioReal: T - 30000 });
    let s = salidas(enviar(A.env, ''));
    const reg = s.find((x) => x.topic === 'apm/mes/orden/cierre'), est = s.find((x) => x.topic === 'apm/mes/orden/estado');
    ok(A.sc().orden === null && reg && reg.retain === true && reg.payload.estado === 'RETIRADA' && reg.payload.procesadas === 4 && reg.payload.lotes.length === 1, 'retirar la vigente publica su registro', JSON.stringify(reg && reg.payload).slice(0, 120));
    ok(est && est.retain === true && est.payload.id === 'B' && est.payload.estado === 'RETIRADA' && est.payload.producido === 3, 'y el acuse RETIRADA', JSON.stringify(est && est.payload));
    const de = (id) => A.archivadas.filter((x) => x.id === id).map((x) => x.estado).join();
    ok(de('B') === 'RETIRADA' && A.sc().ordenesCerradas.some((x) => x.id === 'B'), 'queda archivada y en el turno', de('B'));
    m = cola(A.env);
    ok(m.length === 1 && m[0].payload.vigente === null, 'la cola publicada ya no la nombra');
    // retirada sin piezas
    const antes = A.sc().ordenesCerradas.length;
    enviar(A.env, orden('C'));
    s = salidas(enviar(A.env, ''));
    ok(s.length === 2 && s[0].payload.procesadas === 0 && de('C') === 'RETIRADA' && A.sc().ordenesCerradas.length === antes, 'sin piezas también avisa y archiva, sin sumarla al informe del turno');
    ok(enviar(A.env, '') === null, 'un vacío sin orden vigente no hace nada');

    // reemplazada
    const B = nuevoEnv();
    enviar(B.env, orden('D'));
    Object.assign(B.sc().orden, { producido: 2, procesadas: 2 });
    ok(salidas(enviar(B.env, orden('D'))).every((x) => x.topic === 'apm/mes/orden/estado') && B.archivadas.length === 0, 'reenviar la misma orden no es un reemplazo');
    ok(salidas(enviar(B.env, { id: 'MALA', linea: 'E99', lotes: 1 })).length === 1 && B.sc().orden.id === 'D' && B.archivadas.length === 0, 'una orden rechazada no reemplaza ni avisa de reemplazo');
    s = salidas(enviar(B.env, orden('E')));
    const visto = s.map((x) => x.topic.replace('apm/mes/orden/', '') + ' ' + x.payload.id + ' ' + x.payload.estado.replace('_CON_AVISO', '')).join(' | ');
    ok(visto === 'cierre D REEMPLAZADA | estado D REEMPLAZADA | estado E ACEPTADA', 'al reemplazar: registro y acuse de la anterior ANTES que el de la nueva (queda retenido el de la nueva)', visto);
    ok(B.archivadas.length === 1 && B.sc().orden.id === 'E', 'la anterior queda archivada y la nueva en curso');

    // limpieza de retenidos con el SCADA abierto
    const limpiar = (env) => correr('apm.00.flim', {}, env)[0];
    const topicos = (l) => l.map((x) => x.topic);
    const DE_ORDEN = ['apm/mes/orden', 'apm/mes/orden/estado', 'apm/mes/orden/cola', 'apm/nx/config', 'apm/abb/config'];
    const l = limpiar(B.env);
    ok(DE_ORDEN.every((x) => !topicos(l).includes(x)) && topicos(l).includes('apm/mes/turno') && topicos(l).includes('apm/nx/estado'), 'con una orden en curso no borra nada de las órdenes, y sí lo demás');
    for (const x of l.filter((y) => y.topic === 'apm/mes/orden')) enviar(B.env, x.payload);
    ok(B.sc().orden && B.sc().orden.id === 'E', 'la orden en curso sobrevive a la limpieza');
    B.sc().orden = null; B.sc().cola = [{ id: 'F' }];
    ok(DE_ORDEN.every((x) => !topicos(limpiar(B.env)).includes(x)), 'con órdenes en cola tampoco');
    B.sc().cola = [];
    ok(DE_ORDEN.every((x) => topicos(limpiar(B.env)).includes(x)), 'sin órdenes borra todo');
    const solo = new Function('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', fnode('apm.00.flim').func)({}, { status() {} }, null, null, null, null, null)[0];
    ok(DE_ORDEN.every((x) => topicos(solo).includes(x)), 'como la corre «Iniciar SCADA.cmd», sin el SCADA abierto, también borra todo');

    // robot de práctica: los datos de la orden que llegan mientras simula «sin señal» no se pierden
    const memoria = new Map(), contexto = { get: (k) => memoria.get(k), set: (k, v) => memoria.set(k, v) };
    const enviados = [];
    const sim = new Function('msg', 'node', 'context', 'setTimeout', fs.readFileSync(raiz + '/tools/funciones/90_sim_abb.js', 'utf8'));
    const robot = (msg) => sim(msg, { status() {}, send: (x) => enviados.push(x) }, contexto, (fn) => fn());
    robot({ topic: 'mudo', payload: 30 });
    robot({ topic: 'apm/abb/config', payload: { producto_id: 'Q1' } });
    ok(enviados.length === 0, 'simulador: sin señal no publica nada');
    T += 31000;
    const luego = (robot({ topic: 'tick' }) || [[]])[0].find((x) => x.topic === 'apm/abb/tag/producto_aplicado');
    ok(luego && luego.payload === 'Q1', 'simulador: al volver informa el producto que recibió mientras estaba sin señal', luego && luego.payload);
}

// ───────────────────────── pieza esperando al robot: solo avisa con la línea trabajando ─────────────────────────
console.log('\npieza esperando · con la línea detenida a propósito no es una alarma');
{
    const env = iniciar(); T += 10000;
    const sc = () => env.global.get('scada');
    const andar = (segundos, marcha, pieza) => { for (let k = 0; k < segundos; k++) { T += 1000; p1(env, { Auto: marcha, BT01_Run: marcha, PE01_Detect: pieza, Count_Pick: 0, Count_OK: 0, Count_Reject: 0 }); p2(env, [['programa', marcha]], marcha ? 'EN_MARCHA' : 'DETENIDO'); correr('apm.20.fvig', { topic: 'tick' }, env); tick(env); } };
    const sinoptico = () => correr('apm.40.frender', { payload: 'render' }, env).map((m) => m && m.payload).find((x) => x && Object.prototype.hasOwnProperty.call(x, 'esperaS'));
    const alarma = () => sc().alarmas['linea.espera'];
    andar(5, true, false);
    andar(90, false, true);
    ok(!alarma() && sinoptico().esperaS === null, 'línea detenida con una pieza en la toma durante 90 s: ni alarma ni aviso en el dibujo');
    andar(10, true, true);
    ok(!alarma(), 'al volver a andar no avisa de inmediato: el tiempo cuenta desde que la línea trabaja');
    andar(10, true, true);
    const a = alarma(), seg = a && Number((/hace (\d+) s/.exec(a.mensaje) || [])[1]);
    ok(a && a.prioridad === 'MEDIA' && seg >= 15 && seg <= 21, 'con la línea en marcha y la pieza quieta más de 15 s sí avisa, sin sumar lo que estuvo parada', a && a.mensaje);
    ok(sinoptico().esperaS === seg, 'el dibujo muestra el mismo tiempo que la alarma', sinoptico().esperaS + ' / ' + seg);
    andar(2, false, true);
    ok(!alarma() && sinoptico().esperaS === null, 'si la línea se detiene, el aviso se normaliza solo');
}

// ───────────────────────── datos que el broker tenía guardados (retenidos) ─────────────────────────
console.log('\nretenidos · lo que el broker tenía guardado no es un dato en vivo');
{
    const rx = (env, topic, payload, retain) => { const r = correr('apm.10.norm', { topic, payload, retain }, env); return r ? correr('apm.20.fmod', r, env) : null; };
    const confirma = (env, r) => (r && r[3]) ? correr('apm.30.fconf', r[3], env) : null;
    const vig = (env, n) => { for (let k = 0; k < n; k++) { T += 1000; correr('apm.20.fvig', { topic: 'tick' }, env); } };
    const vista = (env, sis) => correr('apm.40.frender', { payload: 'render' }, env).map((m) => m && m.payload).find((x) => x && x.sis === sis);
    {
        const env = iniciar(); T += 100000; const sc = () => env.global.get('scada');
        rx(env, 'apm/abb/estado', 'EN_MARCHA', true); rx(env, 'apm/abb/tag/piezas_cargadas', 40, true);
        ok(!sc().abb.ultimo && sc().abb.soloGuardado === true, 'un retenido no renueva la señal de vida');
        const v = vista(env, 'abb');
        ok(v && v.enlace === 'SIN_SENAL' && v.guardado === true && v.tags.every((x) => x.guardado), 'el panel lo muestra desde el primer momento como sin señal y marcado como guardado', v && v.enlace + ' · ' + v.guardado);
        vig(env, 17);
        ok(!!sc().alarmas['abb.enlace'], 'y sale la alarma de enlace si no llega nada en vivo');
        rx(env, 'apm/abb/tag/programa', true);
        ok(sc().abb.soloGuardado === false && !!sc().abb.ultimo && !sc().abb.tags.programa.guardado, 'con el primer dato en vivo deja de estar «solo guardado»');
    }
    {
        const env = iniciar(); T += 100000; const sc = () => env.global.get('scada');
        rx(env, 'apm/abb/estado', 'DETENIDO');
        T += 40000; rx(env, 'apm/abb/estado', 'DETENIDO', true);
        const antes = sc().abb.ultimo; vig(env, 1);
        ok(antes === sc().abb.ultimo && !!sc().alarmas['abb.enlace'], 'un retenido que llega al reconectar no revive a un equipo callado');
    }
    {
        const env = iniciar(); T += 100000; const sc = () => env.global.get('scada');
        sc().permisivo = false; rx(env, 'apm/abb/estado', 'DETENIDO'); T += 20000;
        correr('apm.30.femit', { payload: { sis: 'abb', cmd: 'START' } }, env);
        T += 800; const r = rx(env, 'apm/abb/estado', 'EN_MARCHA', true);
        ok(!confirma(env, r) && sc().abb.comando.estado === 'ENVIADO', 'un estado retenido no confirma un mando', sc().abb.comando.estado);
        T += 500; const r2 = rx(env, 'apm/abb/estado', 'EN_MARCHA'); confirma(env, r2);
        ok(sc().abb.comando.estado === 'CONFIRMADO', 'el mismo estado, ya en vivo, sí lo confirma', sc().abb.comando.estado);
        ok(rx(env, 'apm/abb/estado', 'EN_MARCHA')[3] === null, 'y después no se vuelve a anunciar el cambio');
    }
    {
        const env = iniciar(); T += 100000; const sc = () => env.global.get('scada');
        rx(env, 'apm/abb/estado', 'EN_MARCHA', true);
        correr('apm.30.femit', { payload: { sis: 'abb', cmd: 'START' } }, env);
        ok(sc().abb.comando.estado === 'BLOQUEADO' || sc().abb.comando.estado === 'ENVIADO', 'con un estado solo guardado, START no se da por «ya estaba en marcha»', sc().abb.comando.estado);
        sc().permisivo = false;
        correr('apm.30.femit', { payload: { sis: 'abb', cmd: 'START' } }, env);
        ok(sc().abb.comando.estado === 'ENVIADO', 'el START sale y espera respuesta del equipo', sc().abb.comando.estado);
    }
    {
        const env = iniciar(); T += 100000; const sc = () => env.global.get('scada');
        p1(env, { Auto: true, BT01_Run: true, Count_Pick: 5 }, true);
        ok(!sc().nx.ultimo && sc().nx.soloGuardado && sc().nx.estado === 'EN_MARCHA', 'el estado retenido de P1 también queda marcado como guardado');
        sc().permisivo = true; rx(env, 'apm/abb/estado', 'DETENIDO');
        correr('apm.30.femit', { payload: { sis: 'abb', cmd: 'START' } }, env);
        ok(sc().abb.comando.estado === 'BLOQUEADO', 'línea acoplada: una marcha de NX solo guardada no deja arrancar el robot', sc().abb.comando.estado);
        ok(correr('apm.15.frob', { topic: 'integramotion5/robot/start', payload: { pieza: 3 }, retain: true }, env) === null, 'un robot/start retenido no cuenta como pieza de ahora');
        rx(env, 'apm/abb/online', '0', true); vig(env, 1);
        ok(/desconectado/i.test((sc().alarmas['abb.enlace'] || {}).mensaje || ''), 'el «desconectado» guardado del testamento se anuncia de inmediato');
    }
}

// ───────────────────────── bandeja de salida: cierres con el broker caído ─────────────────────────
console.log('\nbandeja · informe de turno y cierre de orden con el broker caído');
{
    let disco = [];
    const archivo = { leerPendientes: () => JSON.parse(JSON.stringify(disco)), guardarPendientes: (l) => { disco = JSON.parse(JSON.stringify(l)); return true; } };
    const nuevoEnv = () => { const e = iniciar(); e.global.set('informes', archivo); return e; };
    let env = nuevoEnv(); T += 100000;
    const broker = (si) => { env.global.get('scada').broker = { conectado: si, ts: T }; };
    const enviar = (topic, payload) => correr('apm.60.fbandeja', { topic, payload }, env);
    const tictac = () => { T += 1000; return correr('apm.60.fbandeja', { topic: 'bandeja.tick', payload: T }, env); };
    broker(true);
    let r = enviar('apm/mes/turno', { id: 'T1' });
    ok(r && r[0] && r[0].topic === 'apm/mes/turno' && r[0].retain === true && r[0].qos === 1 && disco.length === 0, 'con broker, el informe sale enseguida, retenido y con QoS 1');
    broker(false);
    const a = enviar('apm/mes/turno', { id: 'T2' }), b = enviar('apm/mes/b2mml/desempeno', '<x/>'), d = enviar('apm/mes/orden/cierre', { id: 'OP-1' }), e2 = enviar('apm/mes/turno', { id: 'T3' });
    ok([a, b, d, e2].every((x) => x[0] === null) && disco.length === 4, 'sin broker no se publica: quedan guardados en disco', disco.length);
    ok(/pendiente de envío/.test(a[1].payload.mensaje) && /T2/.test(a[1].payload.mensaje) && b[1] === null && /OP-1/.test(d[1].payload.mensaje), 'la bitácora dice qué quedó pendiente');
    const otro = enviar('apm/mes/orden/estado', { id: 'OP-1' });
    ok(otro[0] && otro[0].topic === 'apm/mes/orden/estado', 'lo demás pasa sin cambios');
    ok(tictac() === null, 'mientras no hay broker no se intenta');
    env = nuevoEnv(); broker(false);                        // el SCADA se reinicia con pendientes
    ok(tictac() === null && env.global.get('bandejaMes').length === 4, 'los pendientes sobreviven a un reinicio del SCADA');
    broker(true);
    let pronto = null; for (let k = 0; k < 19; k++) pronto = pronto || tictac();
    ok(pronto === null, 'al volver el broker espera antes de publicar, para que el MES alcance a reconectar');
    const detras = enviar('apm/mes/orden/cierre', { id: 'OP-2' });
    ok(detras[0] === null && disco.length === 5, 'un cierre nuevo no se adelanta a los pendientes');
    const salidos = []; for (let k = 0; k < 8; k++) { const x = tictac(); if (x && x[0]) salidos.push(x[0]); }
    ok(salidos.map((m) => (m.payload && m.payload.id) || 'xml').join() === 'T2,xml,OP-1,T3,OP-2' && salidos.every((m) => m.retain === true && m.qos === 1), 'salen todos, uno por segundo y en su orden', salidos.map((m) => (m.payload && m.payload.id) || 'xml').join());
    ok(disco.length === 0 && enviar('apm/mes/turno', { id: 'T4' })[0] !== null, 'la bandeja queda vacía y lo siguiente vuelve a salir directo');

    // el archivo real de pendientes
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'apm-bandeja-'));
    const real = require(raiz + '/node-red/informes.js')(dir);
    ok(Array.isArray(real.leerPendientes()) && real.leerPendientes().length === 0, 'sin archivo no hay pendientes');
    real.guardarPendientes([{ topic: 'apm/mes/turno', payload: { id: 'T9' } }]);
    ok(real.leerPendientes()[0].payload.id === 'T9' && real.listar(5).length === 0 && real.listarOrdenes(5).length === 0, 'el archivo se lee de vuelta y no se confunde con un informe ni con una orden');
    fs.rmSync(dir, { recursive: true, force: true });

    // el mensaje del cierre de turno no dice «publicado» si no salió
    const e3 = iniciar(); T += 100000; e3.global.get('scada').broker = { conectado: false, ts: T }; tick(e3); T += 5000; tick(e3);
    const sinB = correr('apm.50.fcierre', { payload: 'cerrar' }, e3);
    ok(sinB && /pendiente de envío/.test(sinB[2].payload.mensaje) && !/publicado/.test(sinB[2].payload.mensaje), 'sin broker, el cierre no dice «publicado»', sinB && sinB[2].payload.mensaje);
    // cableado: ningún cierre puede saltarse la bandeja
    const destinos = (id) => (fnode(id).wires || []).flat();
    const alBroker = flows.filter((n) => n.id !== 'apm.60.fbandeja' && (n.wires || []).flat().includes('apm.60.out')).map((n) => n.id);
    ok(alBroker.length === 0, 'nada llega al MQTT del MES sin pasar por la bandeja', alBroker.join());
    ok(['apm.60.forden', 'apm.60.fresp'].every((id) => destinos(id).includes('apm.60.fbandeja')) && destinos('apm.50.fcierre').includes('apm.50.lo.bandeja') && destinos('apm.50.fb2').includes('apm.50.lo.bandejab2')
        && !flows.some((n) => n.type === 'mqtt out' && ['apm.50.mout', 'apm.50.moutb2'].includes(n.id)), 'órdenes, informe de turno y B2MML entran por la bandeja');
}

// ───────────────────────── el código del producto en la orden y en B2MML ─────────────────────────
console.log('\nproducto · el código que manda el MES llega al registro y al B2MML');
{
    const b2 = require(raiz + '/node-red/b2mml.js');
    const definiciones = (registro) => [...new Set((b2.desempeno(registro, new Date(T).toISOString()).match(/<MaterialDefinitionID>[^<]*<\/MaterialDefinitionID>/g) || []).map((x) => x.replace(/<[^>]+>/g, '')))];
    const env = iniciar(); T += 100000;
    const orden = (id, extra) => Object.assign({ id, linea: 'E16', meta_piezas: 24, piezas_por_lote: 12, cola: true }, extra);
    enviarOrden(env, orden('OP-P1', { producto_id: 'Q1', producto: 'Queso campesino 500 g' }));
    enviarOrden(env, orden('OP-P2', { producto_id: 'Q2', producto: 'Queso doble crema 500 g' })); tick(env); T += 5000; tick(env);
    const turno = correr('apm.50.fcierre', { payload: 'cerrar' }, env)[0].payload;
    ok(turno.orden && turno.orden.producto_id === 'Q1' && turno.orden.producto === 'Queso campesino 500 g', 'el informe de turno lleva el código y el nombre', turno.orden && turno.orden.producto_id + ' · ' + turno.orden.producto);
    ok(definiciones(turno).join() === 'Q1', 'en B2MML el material es el código, no el nombre', definiciones(turno).join());
    const ci = correr('apm.60.fresp', { payload: { id: 'OP-P1', decision: 'cerrar', de: 'orden' } }, env);
    const cierre = [].concat((ci && ci[0]) || []).find((m) => m.topic === 'apm/mes/orden/cierre');
    ok(cierre && cierre.payload.producto_id === 'Q1', 'el cierre de la orden lleva el código', cierre && cierre.payload.producto_id);
    T += 1000; correr('apm.60.fcola', { payload: T }, env);
    ok(env.global.get('scada').orden && env.global.get('scada').orden.productoId === 'Q2', 'la orden que esperaba en la cola conserva su código al pasar a ejecución');
    const r2 = enviarOrden(env, { id: 'OP-P3', linea: 'E16', meta_piezas: 12, piezas_por_lote: 12, producto_id: 'Q1', producto: 'Queso campesino 500 g' });
    const retirada = [].concat((r2 && r2[0]) || []);
    ok(env.global.get('scada').orden.productoId === 'Q1', 'una orden que reemplaza a la vigente guarda el suyo', env.global.get('scada').orden.productoId + ' · ' + retirada.length);
    ok(definiciones({ id: 'TURNO-E16-20261128-0600', inicio: new Date(T).toISOString(), fin: new Date(T).toISOString(), orden: { id: 'M', producto: 'Q2 · Doble crema', producido: 1, rechazadas: 0, meta_piezas: 12, lotes: [] } }).join() === 'Q2', 'sin código (orden antigua o a mano) se sigue sacando del nombre');
}

console.log('\nmodo automático · no es parte del SCADA final');
{
    ok(SIN_AUTO_EN_REAL, 'el flujo con equipos reales no trae el modo automático ni su reloj');
    const env = iniciar(); T += 1000;
    const barra = correr('apm.40.frender', { payload: 'render' }, env)[2].payload;
    ok(barra.auto.disponible === false && barra.auto.activo === false, 'el panel no ofrece el interruptor', JSON.stringify(barra.auto));
    ok(correr('apm.60.fresp', { payload: { de: 'auto', decision: 'activar' } }, env) === null, 'una orden de activarlo no hace nada');
    ok(!flows.filter((n) => n.id !== 'apm.60.fauto').some((n) => (n.wires || []).flat().includes('apm.60.fauto')), 'nada le envía mensajes');
}

console.log('\nP2 real · habilitado no es lo mismo que cargando una pieza');
{
    const env = iniciar(); T += 100000;
    const sc = () => env.global.get('scada');
    const aplicar = (r) => { const estados = []; if (r) for (const m of r[0]) { const s = correr('apm.20.fmod', m, env); if (s && s[3]) estados.push(s[3]); } return estados.map((e) => correr('apm.30.fconf', e, env)).filter(Boolean); };
    const p2real = (d) => aplicar(correr('apm.15.fabbestado', { topic: 'integramotion5/robot/estado', payload: d }, env));
    const linea = () => correr('apm.30.flinea', { topic: 'tick' }, env);
    const mandos = (r) => ((r && r[0]) || []).map((m) => m.payload.sis + ' ' + m.payload.cmd).join(', ');
    p1(env, { Auto: true, BT01_Run: true });
    p2real({ Habilitado: true, Marcha: false, En_Punto_Fin: false, Puerta_Abierta: false });
    ok(sc().abb.estado === 'EN_MARCHA' && sc().abb.tags.Marcha.v === false, 'habilitado y esperando pieza: el robot está en servicio', sc().abb.estado);
    sc().permisivo = true; linea();
    let parar = '';
    for (const marcha of [true, false, true, false]) { T += 3000; p1(env, { Auto: true, BT01_Run: true }); p2real({ Habilitado: true, Marcha: marcha }); parar += mandos(linea()); }
    ok(parar === '' && sc().abb.estado === 'EN_MARCHA', 'entre pieza y pieza la línea acoplada NO manda STOP a la banda', parar || 'ningún mando');
    T += 1000; p2real({ Habilitado: false, Marcha: false }); p1(env, { Auto: true, BT01_Run: true });
    ok(sc().abb.estado === 'DETENIDO' && /nx STOP/.test(mandos(linea())), 'al deshabilitarse el robot sí se detiene la línea acoplada');
    sc().permisivo = false;
    for (const [cmd, habilitado] of [['START', true], ['STOP', false]]) {
        T += 2000; const r = correr('apm.30.femit', { payload: { sis: 'abb', cmd } }, env);
        const salidas = r[0].map((m) => m.topic + '=' + (typeof m.payload === 'string' ? m.payload : m.payload.cmd));
        ok(salidas.includes('integramotion5/robot/cmd=' + cmd.toLowerCase()) && salidas.includes('apm/abb/cmd=' + cmd), cmd + ' del robot sale donde escucha el P2 real y también por apm/abb/cmd', salidas.join(' '));
        T += 2500; p2real({ Habilitado: habilitado, Marcha: false });
        ok(sc().abb.comando.estado === 'CONFIRMADO', cmd + ' se confirma cuando cambia «Habilitado»', sc().abb.comando.estado);
    }
    const nx = correr('apm.30.femit', { payload: { sis: 'nx', cmd: 'START' } }, env);
    ok(!nx[0].some((m) => /robot\/cmd/.test(m.topic)), 'un mando a la línea no va al robot');
    // sin número de pieza
    correr('apm.15.frob', { topic: 'integramotion5/robot/start', payload: { pieza: 7 } }, env); T += 4000;
    correr('apm.15.frob', { topic: 'integramotion5/robot/start', payload: { pieza: 8 } }, env); T += 1000;
    const d1 = correr('apm.15.frob', { topic: 'integramotion5/robot/done', payload: { ts: T } }, env);
    const tags = Object.fromEntries(d1[0].map((m) => [m.payload.nombre, m.payload.valor]));
    ok(tags.pieza_confirmada === 7 && tags.respuesta_s === 5, 'un done sin número se empareja con el start más antiguo', JSON.stringify(tags));
}

console.log('\npanel · el último informe no se vuelve a leer del disco en cada redibujado');
{
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'apm-ultimo-'));
    const inf = require(raiz + '/node-red/informes.js')(dir);
    ok(inf.ultimo() === null, 'sin informes no hay último');
    inf.guardarRegistro({ id: 'TURNO-E16-20260101-0600', tipo: 'registro_turno', inicio: '2026-01-01T11:00:00Z', fin: '2026-01-01T17:00:00Z' });
    const a = inf.ultimo();
    fs.writeFileSync(path.join(dir, 'informes', 'otro.json'), JSON.stringify({ id: 'X-999', tipo: 'registro_turno', inicio: '2027-01-01T00:00:00Z' }));
    ok(a && a.id === 'TURNO-E16-20260101-0600' && inf.ultimo() === a, 'se recuerda sin volver a leer la carpeta');
    inf.guardarRegistro({ id: 'TURNO-E16-20260102-0600', tipo: 'registro_turno', inicio: '2028-01-02T11:00:00Z', fin: '2028-01-02T17:00:00Z' });
    ok(inf.ultimo().id === 'TURNO-E16-20260102-0600', 'al guardar un informe nuevo se actualiza');
    fs.rmSync(dir, { recursive: true, force: true });
}

console.log('\ndos paneles a la vez · con otro panel mandando, este SCADA no pelea con él');
{
    const env = iniciar(); T += 100000; const sc = () => env.global.get('scada');
    const visto = (topic, payload, retain) => correr('apm.15.fotro', { topic, payload, retain }, env);
    const eco = (r) => r[0].filter((m) => typeof m.payload === 'string').map((m) => visto(m.topic, m.payload)).filter(Boolean);
    const linea = () => correr('apm.30.flinea', { topic: 'tick' }, env);
    const mandos = (r) => ((r && r[0]) || []).map((m) => m.payload.sis + ' ' + m.payload.cmd).join(', ');
    const robot = (h) => correr('apm.20.fmod', { payload: { sis: 'abb', clase: 'estado', valor: h ? 'EN_MARCHA' : 'DETENIDO', ts: T } }, env);
    p1(env, { Auto: false }); robot(false); sc().permisivo = true;
    const propia = correr('apm.30.femit', { payload: { sis: 'nx', cmd: 'START' } }, env);
    ok(eco(propia).length === 0 && sc().permisivo === true, 'la orden propia que devuelve el broker no cuenta como de otro panel');
    const rechazo = correr('apm.30.frech', { payload: 1 }, env);
    ok(!rechazo || !rechazo[0] || (eco([[].concat(rechazo[0])]).length === 0 && sc().permisivo === true), 'tampoco el rechazo de prueba propio');
    ok(visto('integramotion5/linea/cmd', 'stop', true) === null && sc().permisivo === true, 'una orden retenida vieja no cuenta');
    const r = visto('integramotion5/robot/cmd', 'start');
    ok(r && sc().permisivo === false && /Otro panel envió «start» al robot ABB/.test(r[0].payload.mensaje), 'una orden de otro panel separa la línea y queda en la bitácora', r && r[0].payload.mensaje);
    robot(true); let parar = '';
    for (let k = 0; k < 12; k++) { T += 1000; p1(env, { Auto: false }); robot(true); parar += mandos(linea()); }
    ok(parar === '', 'si el otro panel arranca solo el robot, este SCADA no le manda STOP', parar || 'ningún mando');
    sc().linea = { fase: { t0: T, abbEnviado: false }, ambos: false };
    visto('integramotion5/linea/cmd', 'stop');
    ok(!sc().linea.fase, 'un STOP de otro panel cancela el arranque de línea que estuviera a medias');
    ok(correr('apm.30.femit', { payload: { sis: 'abb', cmd: 'STOP' } }, env)[0].length === 2, 'los botones propios siguen mandando');
}

console.log(`\n${pruebas - fallos} de ${pruebas} comprobaciones correctas` + (fallos ? ` · ${fallos} FALLARON` : ''));
process.exit(fallos ? 1 : 0);
