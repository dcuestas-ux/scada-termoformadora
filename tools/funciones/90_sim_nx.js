// SIMULADOR de P1 · PLC de la línea (solo para desarrollo: esta pestaña se DESACTIVA en la demo).
// Habla con el protocolo que P1 YA usa:
//   publica  integramotion5/linea/estado      JSON del PLC: Auto, BT01_Run, BT02_Run, PE01..04_Detect,
//                                             R0–R9 · S0–S4 · I0–I5 (Grafcet), Count_OK/Reject/Pick, Reject_Req
//   publica  integramotion5/linea/inspeccion  una pieza por mensaje: {pieza, peso, minimo, resultado, causa}
//   escucha  integramotion5/linea/cmd         «start» · «stop» · «reject»
// El gemelo de P1 mueve su PROPIO robot (R0–R9); el robot ABB de P2 es otro y arranca con integramotion5/robot/start (flanco de R2).
// Un reloj de 0,5 s avanza la simulación: robot 8 pasos (≈ 4 s), una pieza cada ≈ 6 s, inspección con peso normal(505, 7) g
// (rechazo bajo 495 g ≈ 8 %) y 1 % de metal, como la controladora de peso de P1. Como el P1 real, publica cíclicamente y sin nacimiento ni LWT.
const T_ESTADO = 'integramotion5/linea/estado';
const T_INSP = 'integramotion5/linea/inspeccion';
const T_ROBOT = 'integramotion5/robot/start';
const MINIMO_G = 495;
const st = context.get('st') || {
    auto: false, pe01: false, llegada: 8, r: 0, s: 0, sT: 0, sCola: 0, i: 0, iT: 0, iCola: 0,
    ok: 0, rej: 0, pick: 0, pieza: 0, rechazoPend: false
};
if (st.media === undefined) { st.media = 505; st.mediaObj = 505; }   // peso medio de la porcionadora (la jornada lo puede mover)
const out = [];

function instantanea() {
    const d = {
        Auto: st.auto, BT01_Run: st.auto, BT02_Run: st.auto,
        PE01_Detect: st.pe01, PE02_Detect: false, PE03_Detect: st.i === 2, PE04_Detect: false,
        Reject_Req: st.rechazoPend, Count_OK: st.ok, Count_Reject: st.rej, Count_Pick: st.pick, ts: Date.now()
    };
    for (let k = 0; k <= 9; k++) d['R' + k] = st.r === k;
    for (let k = 0; k <= 4; k++) d['S' + k] = st.s === k;
    for (let k = 0; k <= 5; k++) d['I' + k] = st.i === k;
    return { topic: T_ESTADO, payload: d, retain: false, qos: 0 };
}

// La inspección decide: peso bajo, metal, o un rechazo pedido desde el SCADA
function decidir() {
    st.pieza++;
    const u = 1 - Math.random(), v = Math.random();
    st.media += Math.max(-0.2, Math.min(0.2, st.mediaObj - st.media));         // cambia poco a poco, como una deriva
    let peso = +(st.media + 7 * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)).toFixed(1);   // normal(505, 7), como P1
    // como debe hacer P1: usa el límite y el lote que le envió el SCADA (o los suyos de fábrica si no llegó nada)
    const receta = Date.now() < (st.ignoraHasta || 0) ? { lote: 'B-ANTERIOR', minimo: MINIMO_G } : (st.receta || {});
    const minimo = receta.minimo || MINIMO_G;
    let causa = '';
    if (Math.random() < 0.01) causa = 'Metal detectado';
    else if (peso < minimo) causa = 'Bajo peso';
    if (st.rechazoPend) { causa = 'Pedido del operador'; st.rechazoPend = false; }
    const rechazada = causa !== '';
    if (rechazada) st.rej++; else st.ok++;
    out.push({ topic: T_INSP, retain: false, qos: 0,
               payload: { pieza: st.pieza, peso, minimo, lote: receta.lote || '',
                          resultado: rechazada ? 'Rechazada' : 'Conforme', causa, ts: Date.now() } });
    return rechazada;
}

function avanzar() {
    if (!st.auto) return;                                   // con la línea detenida todo queda congelado
    // Llegada de la siguiente pieza al sensor PE01: la banda la trae mientras el robot trabaja con la anterior
    if (!st.pe01) { st.llegada -= 1; if (st.llegada <= 0) st.pe01 = true; }
    // Robot del gemelo: R1 espera pieza · R2 baja · R3 agarra · … · R9 regresa
    if (st.r === 0) st.r = 1;
    if (st.r === 1 && st.pe01) { st.r = 2; out.push({ topic: T_ROBOT, payload: { pieza: st.pick + 1, ts: Date.now() }, retain: false, qos: 0 }); }
    else if (st.r >= 2) st.r = st.r < 9 ? st.r + 1 : 1;
    if (st.r === 3) { st.pe01 = false; st.pick++; st.llegada = 10 + Math.floor(Math.random() * 3); }
    if (st.r === 7) st.sCola++;                             // suelta la pieza en el molde de E16
    // Termoformadora E16: S1 molde avanza · S2 sellador baja · S3 sube · S4 descarga
    if (st.s === 0 && st.sCola > 0) { st.sCola--; st.s = 1; st.sT = 2; }
    else if (st.s > 0) {
        st.sT--;
        if (st.sT <= 0) { if (st.s < 4) { st.s++; st.sT = 2; } else { st.s = 0; st.iCola++; } }
    }
    // Inspección E18: I1 transporta · I2 decide · I3/I4 cilindro rechaza · I5 deja pasar
    if (st.i === 0 && st.iCola > 0) { st.iCola--; st.i = 1; st.iT = 4; }
    else if (st.i > 0) {
        st.iT--;
        if (st.iT <= 0) {
            if (st.i === 1) { st.i = 2; st.iT = 1; }
            else if (st.i === 2) { st.i = decidir() ? 3 : 5; st.iT = 2; }
            else if (st.i === 3) { st.i = 4; st.iT = 2; }
            else st.i = 0;
        }
    }
}

if (msg.topic === T_ESTADO.replace('estado', 'cmd')) {
    const orden = String(msg.payload === undefined ? '' : msg.payload).trim().toLowerCase();
    if (orden === 'start') st.auto = true;
    else if (orden === 'stop') st.auto = false;
    else if (orden === 'reject') st.rechazoPend = true;
    context.set('st', st);
    node.status({ fill: st.auto ? 'green' : 'grey', shape: 'dot', text: `orden «${orden}» → Auto ${st.auto ? 'sí' : 'no'}` });
    return null;                                            // el estado sale en la siguiente publicación cíclica
}
// datos de la orden que envía el SCADA: se validan antes de usarlos
if (msg.topic === 'apm/nx/config') {
    const c = msg.payload && typeof msg.payload === 'object' ? msg.payload : null;
    if (!c) return null;                                     // retenido borrado
    const m = Number(c.peso_minimo_g);
    st.receta = { lote: typeof c.lote === 'string' ? c.lote : '', minimo: m >= 300 && m <= 800 ? m : ((st.receta && st.receta.minimo) || MINIMO_G) };
    context.set('st', st);
    return null;
}
// desde la jornada simulada
if (msg.topic === 'ignora_receta') { st.ignoraHasta = Date.now() + Math.max(1, Number(msg.payload) || 90) * 1000; context.set('st', st); return null; }
if (msg.topic === 'atasco') { st.auto = false; context.set('st', st); node.status({ fill: 'red', shape: 'ring', text: 'atasco: línea detenida' }); return null; }
if (msg.topic === 'media') { const m = Number(msg.payload); if (m >= 480 && m <= 530) st.mediaObj = m; context.set('st', st); return null; }
if (msg.topic === 'tick') avanzar();
out.push(instantanea());
context.set('st', st);
node.status({ fill: st.auto ? 'green' : 'grey', shape: 'dot',
              text: `${st.auto ? 'AUTO' : 'DETENIDA'} · R${st.r} S${st.s} I${st.i} · ok ${st.ok} · rech ${st.rej}` });
return [out];
