// SIMULADOR de P2 · robot IRB 360 cargando la termoformadora E16 (solo para desarrollo: esta pestaña
// se DESACTIVA en la demo). Escucha integramotion5/robot/start (P1 lo manda al iniciar su ciclo de carga) y contesta
// integramotion5/robot/done {pieza, ok} al terminar, como haría P2. Con el robot detenido no toma nada.
// Tiempos del módulo 4: ciclo 1,1 / 1,28 / 1,6 s (mín / más probable / máx) y 1 % de tomas fallidas.
const st = context.get('st') || { marcha: false, falla: false, ocupado: false, enToma: false,
                                  cargadas: 0, fallidas: 0, ciclo: 0 };
const pub = (t, v, qos = 0) => ({ topic: `apm/abb/${t}`, payload: String(v), retain: true, qos });
const estado = () => st.falla ? 'FALLA' : (st.marcha ? 'EN_MARCHA' : 'DETENIDO');
const out = [];
// «sin señal» de la jornada simulada: mientras dura, el robot no publica ni atiende órdenes
if (msg.topic === 'mudo') { st.mudoHasta = Date.now() + Math.max(1, Number(msg.payload) || 30) * 1000; context.set('st', st); node.status({ fill: 'grey', shape: 'ring', text: 'sin señal' }); return null; }
const mudo = () => Date.now() < ((context.get('st') || st).mudoHasta || 0);
// (se atienden también estando «sin señal»: el mensaje llega igual y no se vuelve a enviar)
// datos de la orden: el robot cambia de programa y después informa el que tiene cargado (leído de él, no de lo recibido al instante)
if (msg.topic === 'apm/abb/config') {
    const id = msg.payload && typeof msg.payload === 'object' && typeof msg.payload.producto_id === 'string' ? msg.payload.producto_id : null;
    if (!id) return null;
    setTimeout(() => { const z = context.get('st') || st; z.producto = id; context.set('st', z); if (!mudo()) node.send([[pub('tag/producto_aplicado', id)]]); }, 1500);
    return null;
}
if (mudo()) return null;
if (msg.topic === 'apm/abb/cmd') {
    const cmd = msg.payload && msg.payload.cmd;
    if (cmd === 'START' && !st.falla) st.marcha = true;
    if (cmd === 'STOP') st.marcha = false;          // termina el movimiento en curso y se detiene
    context.set('st', st);
    const e = estado(), m = st.marcha;
    setTimeout(() => { if (mudo()) return; node.send([[pub('estado', e, 1), pub('tag/programa', m)]]); intentarToma(); }, 500 + Math.random() * 700);
    node.status({ fill: m ? 'green' : 'grey', shape: 'dot', text: `${cmd} recibido → ${e}` });
    return null;
}
if (msg.topic === 'integramotion5/robot/start') {
    // Solo atiende si está en marcha y libre: con el robot detenido la pieza se queda sin cargar
    if (st.marcha && !st.falla && !st.ocupado) { st.enToma = true; st.pieza = msg.payload && msg.payload.pieza; }
}
// «Puerta de la celda abierta»: la seguridad de la celda detiene el robot por su cuenta
if (msg.topic === 'falla') { st.falla = true; st.marcha = false; out.push(pub('estado', 'FALLA', 1), pub('tag/programa', false)); }
if (msg.topic === 'reset') { st.falla = false; out.push(pub('estado', estado(), 1)); }
if (msg.topic === 'inicio') { out.push(pub('estado', estado(), 1), pub('tag/pieza_tomada', false), pub('tag/cavidad_llena', false)); }
if (msg.topic === 'tick') {
    out.push(pub('tag/programa', st.marcha), pub('tag/piezas_cargadas', st.cargadas),
             pub('tag/tomas_fallidas', st.fallidas), pub('tag/ciclo_robot', st.ciclo));
    if (st.producto) out.push(pub('tag/producto_aplicado', st.producto));
}
context.set('st', st);
intentarToma();
node.status({ fill: st.falla ? 'red' : (st.marcha ? 'green' : 'grey'), shape: 'dot',
              text: `${estado()} · ${st.cargadas} cargadas · ${st.fallidas} fallidas` });
return [out];

function intentarToma() {
    const s = context.get('st');
    if (!s || !s.marcha || !s.enToma || s.ocupado) return;
    s.ocupado = true;
    s.enToma = false;
    const pieza = s.pieza;
    s.ciclo = +triangular(1.1, 1.28, 1.6).toFixed(2);
    context.set('st', s);
    // Baja, sigue la pieza y cierra la pinza (0,4 s): la pieza sale de la zona de toma
    setTimeout(() => node.send([[pub('tag/pieza_tomada', true)]]), 400);
    // Recorre hasta el alvéolo y la deja; regresa a la banda
    setTimeout(() => {
        const z = context.get('st');
        const falla = Math.random() < 0.01;
        if (falla) z.fallidas++; else z.cargadas++;
        z.ocupado = false;
        context.set('st', z);
        node.send([[{ topic: 'integramotion5/robot/done', payload: { pieza, ok: !falla, ts: Date.now() }, retain: false, qos: 1 },
                    pub('tag/pieza_tomada', false), pub('tag/cavidad_llena', !falla),
                    pub('tag/piezas_cargadas', z.cargadas), pub('tag/tomas_fallidas', z.fallidas),
                    pub('tag/ciclo_robot', z.ciclo)]]);
        setTimeout(() => node.send([[pub('tag/cavidad_llena', false)]]), 500);
    }, s.ciclo * 1000);
}

function triangular(a, m, b) {
    const u = Math.random(), c = (m - a) / (b - a);
    return u < c ? a + Math.sqrt(u * (b - a) * (m - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - m));
}
