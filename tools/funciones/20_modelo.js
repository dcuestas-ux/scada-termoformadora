// Modelo de planta: estado vivo de la banda (NX) y del robot (ABB) a partir de lo que publican P1 y P2,
// y los indicadores del caso (ciclo por pieza frente a la meta con robot y a la carga a mano).
// Salidas: 1 refrescar panel · 2 producción (gráfica) · 3 evento de bitácora · 4 cambio de estado
//          5 ciclo por pieza (gráfica)
const d = msg.payload;
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg || !scada[d.sis]) return null;
const s = scada[d.sis];
const E = d.sis.toUpperCase();
const mapa = cfg.mapa;
// Señal de vida: solo la dan los mensajes EN VIVO. Lo que el broker tenía guardado se muestra, pero no demuestra que el
// equipo esté funcionando ahora, no confirma un mando y queda marcado hasta que llegue un dato en vivo.
const guardado = d.guardado === true;
if (!guardado) s.ultimo = d.ts;
const enVivo = !!s.ultimo && d.ts - s.ultimo < cfg.sinSenalMs;
if (d.clase !== 'online') {
    if (!guardado) s.soloGuardado = false;
    else if (!enVivo) s.soloGuardado = true;
}
let produccion = null, evento = null, cambio = null, ciclo = null;

if (d.clase === 'tag') {
    const previo = s.tags[d.nombre];
    const cambia = !previo || previo.v !== d.valor;
    s.tags[d.nombre] = { v: d.valor, ts: d.ts, desde: cambia ? d.ts : previo.desde };
    if (guardado && !enVivo) s.tags[d.nombre].guardado = true;

    // Último paso observado en la transferencia. El motor y las estaciones llegan por separado.
    if (d.sis === 'nx' && !guardado && (cambia || previo.guardado)) {
        if (d.nombre === mapa.nx.pasoE16 && /^S4\b/.test(d.valor)) s.etapaTransferencia = 'DESCARGA';
        if (d.nombre === mapa.nx.pasoE18) {
            if (/^I1\b/.test(d.valor)) s.etapaTransferencia = 'TRANSPORTE';
            if (/^I[2-5]\b/.test(d.valor)) s.etapaTransferencia = 'EN_E18';
        }
    }
    if (!previo) {
        evento = { sistema: E, tipo: 'INFO', mensaje: `Tag nuevo: ${d.nombre} = ${fmt(d.valor)}` };
    } else if (typeof d.valor === 'boolean' && cambia && !cfg.tagsPulso.includes(d.nombre)) {
        evento = { sistema: E, tipo: 'TAG', mensaje: `${d.nombre}: ${fmt(previo.v)} → ${fmt(d.valor)}` };
    }

    // Producción acumulada: entrada a la banda frente a piezas cargadas en la termoformadora
    if (d.sis === 'nx' && d.nombre === mapa.nx.entrada && typeof d.valor === 'number') {
        produccion = { topic: 'Entrada a la banda (NX)', payload: d.valor };
    }
    if (d.sis === 'abb' && d.nombre === mapa.abb.cargadas && typeof d.valor === 'number') {
        produccion = { topic: 'Cargadas en E16 (ABB)', payload: d.valor };
    }

    // Contador de piezas cargadas: el del robot de P2 es el preferido; si P2 no lo publica, se usa el
    // Count_Pick de P1. Al cambiar de fuente el ciclo medido empieza de cero (no se mezclan los dos relojes).
    if (d.sis === 'abb' && d.nombre === mapa.abb.cargadas) cambiarFuente('abb');
    else if (d.sis === 'nx' && d.nombre === mapa.nx.cargadas && scada.fuente !== 'abb') cambiarFuente('nx');
    if (!guardado && d.sis === scada.fuente && d.nombre === mapa[d.sis].cargadas && typeof d.valor === 'number') {
        ciclo = registrarCarga(previo ? previo.v : null, d.valor, d.ts);
    }
} else if (d.clase === 'estado') {
    const confirmaGuardado = !guardado && s.estadoGuardado === true;      // primera vez EN VIVO de un estado que solo estaba guardado
    if (s.estado !== d.valor) {
        evento = { sistema: E, tipo: d.valor === 'FALLA' ? 'ALARMA' : 'ESTADO',
                   mensaje: `Estado observado en ${E}: ${s.estado || '—'} → ${d.valor}` + (guardado ? ' (último valor guardado en el broker)' : '') };
        s.estado = d.valor;
        s.estadoTs = d.ts;
        if (guardado) s.estadoGuardado = true;
        else cambio = { payload: { sis: d.sis, estado: d.valor, ts: d.ts, soloTelemetria: d.soloTelemetria } };
    } else {
        if (confirmaGuardado) cambio = { payload: { sis: d.sis, estado: d.valor, ts: d.ts, soloTelemetria: d.soloTelemetria } };
        if (guardado && !enVivo) s.estadoGuardado = true;
    }
    if (!guardado) s.estadoGuardado = false;
} else if (d.clase === 'online') {
    if (s.online !== d.valor) {
        evento = { sistema: E, tipo: d.valor ? 'ENLACE' : 'ALARMA',
                   mensaje: d.valor ? 'Equipo en línea' : 'Equipo desconectado (sin señal)' };
    }
    s.online = d.valor;
    s.onlineTs = d.ts;
}
global.set('scada', scada);
return [{ payload: 'render' }, produccion, evento ? { payload: evento } : null, cambio, ciclo];

function cambiarFuente(f) {
    if (scada.fuente === f) return;
    scada.fuente = f;
    scada.kpi.cargas = [];
    scada.kpi.ciclo = null;
    scada.kpi.ultimaCarga = null;
}

// El contador de piezas cargadas sube: una pieza más en la termoformadora.
// El ciclo por pieza es el intervalo medio entre las últimas cargas.
function registrarCarga(antes, ahora, ts) {
    const k = scada.kpi;
    if (antes === null) return null;                      // primera lectura: solo línea base
    if (ahora < antes) { k.cargas = []; k.ciclo = null; return null; }   // contador reiniciado
    if (ahora === antes) return null;
    k.cargas.push(ts);
    if (k.cargas.length > cfg.caso.ventanaCiclo) k.cargas.shift();
    k.ultimaCarga = ts;
    if (k.cargas.length < 2) return null;
    k.ciclo = (k.cargas[k.cargas.length - 1] - k.cargas[0]) / (k.cargas.length - 1) / 1000;
    return [
        { topic: 'Medido', payload: +k.ciclo.toFixed(2) },
        { topic: `Meta con robot (${cfg.caso.cicloMetaS} s)`, payload: cfg.caso.cicloMetaS },
        { topic: `Carga a mano (${cfg.caso.cicloManualS} s)`, payload: cfg.caso.cicloManualS }
    ];
}

function fmt(v) {
    if (typeof v === 'boolean') return v ? 'SÍ' : 'NO';
    if (typeof v === 'number' && !Number.isInteger(v)) return v.toFixed(2);
    return String(v);
}
