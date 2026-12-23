// PUENTE ENTRE EL ROBOT (P2) Y EL SCADA DEL PORTÁTIL 3. No hace falta tocar este nodo.
// Reglas que cumple:
//   · el estado sale SOLO de lo que se lee del robot, nunca de la orden recibida (si no, el «CONFIRMADO» sería falso)
//   · publica cada segundo; si deja de llegar la lectura del robot, DEJA de publicar (el SCADA dirá «sin señal»):
//     nunca repite como actual un dato viejo
//   · una orden retenida en el broker no se obedece
//   · el modo ENSAYO inventa un robot para probar la conexión: no mueve el real, y se anuncia como ensayo
// Entradas (msg.topic): apm/abb/cmd · apm/abb/config · integramotion5/robot/start · tick (cada 1 s) · ensayo
//   lecturas del robot: estado · programa · falla · piezas_cargadas · tomas_fallidas · carga_ok · carga_fallida · pieza_tomada
//   · cavidad_llena · producto_robot (el programa que el robot tiene cargado: se lee de él, nunca se copia de lo recibido)
// Salidas: 1 MQTT hacia el SCADA · 2 ARRANCAR el robot · 3 DETENER el robot · 4 CARGAR una pieza · 5 PRODUCTO a cargar
const CADUCA_S = 5;               // segundos sin lectura del robot para dejar de publicar (no subirlo para tapar un problema)
const ahora = Date.now();
const nuevo = (ensayo) => ({ datos: {}, leido: null, cuenta: { piezas_cargadas: 0, tomas_fallidas: 0 }, externo: {}, flanco: {}, pendientes: [],
                             ensayo: !!ensayo, sim: ensayo ? { marcha: false, orden: null } : null, avisoEnsayo: false });
let m = context.get('m') || nuevo(false);

const mqtt = [];
const publicar = (topic, payload, qos) => mqtt.push({ topic, payload, qos: qos || 0, retain: false });
const tag = (nombre, v) => publicar('apm/abb/tag/' + nombre, v);
const salida = (arrancar, detener, cargar, producto) => {
    context.set('m', m);
    return [mqtt.length ? mqtt : null, arrancar || null, detener || null, cargar || null, producto || null];
};

// estado que se publica: la falla manda; si no, lo que diga «estado»; si no, el programa en ejecución
const estadoActual = () => {
    const d = m.datos;
    if (d.falla === true) return 'FALLA';
    if (d.estado !== undefined) return d.estado;
    if (d.programa !== undefined) return d.programa ? 'EN_MARCHA' : 'DETENIDO';
    return null;
};
const vigente = () => m.ensayo || (m.leido !== null && ahora - m.leido <= CADUCA_S * 1000);
// contador que se publica: el del robot si lo entrega; si no, el que cuenta este nodo con carga_ok / carga_fallida
const contador = (nombre, senal) => m.externo[nombre] ? m.datos[nombre] : (m.flanco[senal] !== undefined ? m.cuenta[nombre] : undefined);

const foto = () => {
    const estado = estadoActual();
    if (estado) publicar('apm/abb/estado', estado);
    if (m.datos.programa !== undefined) tag('programa', m.datos.programa);
    const cargadas = contador('piezas_cargadas', 'carga_ok'), fallidas = contador('tomas_fallidas', 'carga_fallida');
    if (cargadas !== undefined) tag('piezas_cargadas', cargadas);
    if (fallidas !== undefined) tag('tomas_fallidas', fallidas);
    for (const n of ['pieza_tomada', 'cavidad_llena']) if (m.datos[n] !== undefined) tag(n, m.datos[n]);
    if (m.datos.producto_aplicado !== undefined) tag('producto_aplicado', m.datos.producto_aplicado);
    // una vez en datos reales: borra en el SCADA un «ensayo» que hubiera quedado encendido
    if (m.ensayo) tag('ensayo', true); else if (!m.avisoEnsayo && estado) { tag('ensayo', false); m.avisoEnsayo = true; }
};

// terminó una carga: se avisa a P1 con el número de la pieza pendiente más antigua
const terminar = (ok) => {
    const p = m.pendientes.shift();
    if (p) publicar('integramotion5/robot/done', { pieza: p.pieza, ok, ts: ahora }, 1);
};

const mostrar = () => {
    if (m.ensayo) node.status({ fill: 'yellow', shape: 'dot', text: `ENSAYO (datos inventados) · ${estadoActual()}` });
    else if (m.leido === null) node.status({ fill: 'grey', shape: 'ring', text: 'esperando lecturas del robot' });
    else if (!vigente()) node.status({ fill: 'red', shape: 'ring', text: `sin lectura del robot hace ${Math.round((ahora - m.leido) / 1000)} s: no se publica` });
    else node.status({ fill: 'green', shape: 'dot', text: `${estadoActual()} · publicando` });
};

const tema = msg.topic;
let v = msg.payload;

// ── modo ensayo ──
if (tema === 'ensayo') {
    const encender = v === true || v === 'true';
    if (encender === m.ensayo) return salida();
    m = nuevo(encender);                                     // al entrar o salir se borra todo: no se mezclan datos
    const pedido = context.get('pedido');
    if (encender) { m.datos = Object.assign({ estado: 'DETENIDO', programa: false, piezas_cargadas: 0, tomas_fallidas: 0, pieza_tomada: false, cavidad_llena: false }, pedido ? { producto_aplicado: pedido } : {}); m.externo = { piezas_cargadas: true, tomas_fallidas: true }; foto(); }
    else { tag('ensayo', false); m.avisoEnsayo = true; }
    mostrar();
    return salida();
}

// ── datos de la orden que envía el SCADA (retenidos: valen aunque lleguen al conectarse) ──
if (tema === 'apm/abb/config') {
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return salida(); } }
    const id = v && typeof v.producto_id === 'string' ? v.producto_id.replace(/[^\w.\-]/g, '').slice(0, 20) : '';
    if (!id || id === context.get('pedido')) return salida();            // sin orden, o el mismo producto: no hay que cambiar nada
    context.set('pedido', id);
    if (m.ensayo) { m.datos.producto_aplicado = id; tag('producto_aplicado', id); return salida(); }    // el ensayo nunca toca el robot real
    return salida(null, null, null, { topic: 'producto', payload: id, lote: v.lote, orden: v.orden });
}

// ── órdenes del SCADA ──
if (tema === 'apm/abb/cmd') {
    if (msg.retain) { node.warn('Se ignora una orden RETENIDA en apm/abb/cmd (es vieja)'); return salida(); }
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return salida(); } }
    const cmd = v && v.cmd;
    if (cmd !== 'START' && cmd !== 'STOP') return salida();
    if (m.ensayo) { m.sim.orden = { marcha: cmd === 'START', desde: ahora + 500 }; return salida(); }     // el ensayo nunca toca el robot real
    const orden = { topic: cmd, payload: cmd, id: v.id };
    return cmd === 'START' ? salida(orden) : salida(null, orden);
}

// ── P1 pide cargar una pieza ──
if (tema === 'integramotion5/robot/start') {
    const pieza = Number(v && typeof v === 'object' ? v.pieza : v);
    if (msg.retain || !Number.isInteger(pieza)) return salida();
    if (!vigente() || estadoActual() !== 'EN_MARCHA') return salida();                     // robot detenido: no toma nada
    if (m.pendientes.some((p) => p.pieza === pieza)) return salida();                     // aviso repetido: no se carga dos veces
    m.pendientes.push({ pieza, t: ahora });
    if (m.pendientes.length > 20) m.pendientes.shift();
    if (m.ensayo) { m.datos.pieza_tomada = true; tag('pieza_tomada', true); return salida(); }
    return salida(null, null, { topic: 'cargar', payload: pieza, pieza });
}

// ── cada segundo ──
if (tema === 'tick') {
    m.pendientes = m.pendientes.filter((p) => ahora - p.t < 60000);
    if (m.ensayo) {
        const s = m.sim;
        if (s.orden && ahora >= s.orden.desde) { s.marcha = s.orden.marcha; s.orden = null; m.datos.estado = s.marcha ? 'EN_MARCHA' : 'DETENIDO'; m.datos.programa = s.marcha; if (!s.marcha) { m.pendientes = []; m.datos.pieza_tomada = false; } }
        m.datos.cavidad_llena = false;
        if (s.marcha && m.pendientes.length && ahora - m.pendientes[0].t >= 1500) {
            m.datos.piezas_cargadas++; m.datos.pieza_tomada = false; m.datos.cavidad_llena = true; terminar(true);
        }
    }
    if (vigente()) foto();
    mostrar();
    return salida();
}

// ── lecturas del robot ──
const BOOLEANAS = ['programa', 'falla', 'pieza_tomada', 'cavidad_llena', 'carga_ok', 'carga_fallida'];
const CONTADORES = ['piezas_cargadas', 'tomas_fallidas'];
if (tema === 'producto_robot') {                           // el programa que el robot tiene cargado, leído de él
    if (m.ensayo) return salida();
    const id = String(v === null || v === undefined ? '' : v).trim().toUpperCase().replace(/[^\w.\-]/g, '').slice(0, 20);
    if (!id) return salida();
    const cambia = m.datos.producto_aplicado !== id;
    m.datos.producto_aplicado = id;
    if (cambia && vigente()) tag('producto_aplicado', id);
    mostrar();
    return salida();
}
if (!BOOLEANAS.includes(tema) && !CONTADORES.includes(tema) && tema !== 'estado') return salida();
if (m.ensayo) return salida();                               // en ensayo no se mezclan lecturas reales
const antes = estadoActual(), estabaVigente = vigente();
let cambio = false;

if (tema === 'estado') {
    const s = String(v).trim().toUpperCase().replace(/\s+/g, '_');
    const e = ['EN_MARCHA', 'RUN', 'RUNNING', 'STARTED'].includes(s) ? 'EN_MARCHA' : (['DETENIDO', 'PARADO', 'STOP', 'STOPPED', 'IDLE', 'READY'].includes(s) ? 'DETENIDO'
        : (['FALLA', 'FAULT', 'ERROR', 'EMERGENCIA', 'ESTOP'].includes(s) ? 'FALLA' : null));
    if (!e) { node.warn(`«estado» no reconocido: ${s}. Use EN_MARCHA, DETENIDO o FALLA`); return salida(); }
    m.datos.estado = e; m.leido = ahora;
} else if (BOOLEANAS.includes(tema)) {
    const b = (v === true || v === 1 || v === '1' || v === 'true') ? true : ((v === false || v === 0 || v === '0' || v === 'false') ? false : null);
    if (b === null) { node.warn(`«${tema}» debe ser true o false y llegó: ${v}`); return salida(); }
    if (tema === 'programa') m.leido = ahora;
    if (tema === 'carga_ok' || tema === 'carga_fallida') {
        const nombre = tema === 'carga_ok' ? 'piezas_cargadas' : 'tomas_fallidas';
        const subida = m.flanco[tema] === false && b === true;      // solo cuenta el paso de false a true
        m.flanco[tema] = b;
        if (subida && !m.externo[nombre]) { m.cuenta[nombre]++; terminar(tema === 'carga_ok'); if (vigente()) tag(nombre, m.cuenta[nombre]); }
    } else {
        cambio = m.datos[tema] !== b;
        m.datos[tema] = b;
    }
} else {
    const n = Number(v);
    if (v === '' || v === null || !Number.isInteger(n) || n < 0) { node.warn(`«${tema}» debe ser un número entero y llegó: ${v}`); return salida(); }
    const previo = m.externo[tema] ? m.datos[tema] : null;       // la primera lectura es solo el punto de partida
    m.externo[tema] = true; m.datos[tema] = n; cambio = previo !== n;
    if (previo !== null && n > previo) for (let i = 0; i < Math.min(n - previo, 20); i++) terminar(tema === 'piezas_cargadas');
}

// lo que cambia se publica al momento (el SCADA espera la respuesta a START/STOP en menos de 5 s)
if (vigente()) {
    if (estadoActual() && (estadoActual() !== antes || !estabaVigente)) publicar('apm/abb/estado', estadoActual());
    if (cambio && tema !== 'falla') tag(tema, m.datos[tema]);
}
mostrar();
return salida();
