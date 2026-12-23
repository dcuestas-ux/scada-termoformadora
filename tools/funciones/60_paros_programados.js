// PAROS PROGRAMADOS (lavado CIP, cambio de formato, mantenimiento, descansos). Mientras dura uno, estar detenida NO cuenta
// contra el OEE: ese tiempo sale del tiempo programado y se informa aparte. Si la línea produce durante el paro, ese tiempo
// sí es programado. El SCADA NO detiene equipos por un paro programado: solo cambia cómo cuenta el tiempo.
// Los declara el OPERADOR (panel) o los programa el MES (apm/mes/paro). Reglas para que no sirvan para esconder fallas:
//   · solo cuentan desde que se declaran o desde su hora de inicio, nunca hacia atrás
//   · llevan duración prevista (1 a 480 min): lo que se pase vuelve a contar como paro y queda una alarma
//   · el operador no puede declarar uno con un equipo en falla
//   · todos quedan en el registro del turno, con quién lo declaró
// MES:  {id, tipo, inicio?, fin? | duracion_min, motivo?}   ·   {id, retirar: true}   →   acuse en apm/mes/paro/estado
// Panel: topic 'paro_prog' {accion: 'iniciar', tipo, duracion_min, motivo} | {accion: 'terminar'}  ·  franja {de:'paro', decision:'terminar'}
// Entradas además: topic 'tick' (1 s)  ·  Salidas: 1 MQTT hacia el MES · 2 bitácora · 3 refrescar panel
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
const iso = (t) => t ? new Date(t).toISOString() : null;
const TIPOS = { CIP: 'Lavado CIP', CAMBIO: 'Cambio de formato o producto', MANTENIMIENTO: 'Mantenimiento preventivo',
                DESCANSO: 'Descanso o alimentación', REUNION: 'Reunión de turno', OTRO: 'Otro paro planeado' };
const MAX_MIN = 480;
const limpio = (t, n) => String(t === undefined || t === null ? '' : t).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const idLimpio = (t) => limpio(t, 60).replace(/[^\w.\-]/g, '').slice(0, 40);
const hhmm = (t) => new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
if (!scada.parosProg) scada.parosProg = [];          // programados por el MES, aún sin empezar
if (!scada.parosProgHist) scada.parosProgHist = [];  // los del turno en curso
const mqtt = [], ev = [];
const evento = (mensaje, sistema) => ev.push({ payload: { sistema: sistema || 'SCADA', tipo: 'OPERACIÓN', mensaje } });
const acuse = (id, estado, extra) => mqtt.push({ topic: 'apm/mes/paro/estado', retain: false, qos: 1, payload: Object.assign({ id, estado, ts: iso(ahora) }, extra || {}) });
let cambio = false;

const iniciar = (p) => {
    const x = { id: p.id, tipo: p.tipo, nombre: TIPOS[p.tipo], origen: p.origen, motivo: p.motivo, inicio: ahora, finPrevisto: p.finPrevisto,
                previstoMin: Math.round((p.finPrevisto - ahora) / 60000), fin: null, terminadoPor: null };
    scada.paroProg = x; scada.parosProgHist.push(x); scada.ppVencido = null; cambio = true;
    evento(`Paro programado en curso: ${x.nombre} hasta las ${hhmm(x.finPrevisto)}${x.motivo ? ' (' + x.motivo + ')' : ''} · declarado por ${x.origen === 'MES' ? 'el MES' : 'el operador'} · no cuenta en el OEE`, x.origen === 'MES' ? 'MES' : 'SCADA');
    if (x.origen === 'MES') acuse(x.id, 'INICIADO', { tipo: x.tipo, fin_previsto: iso(x.finPrevisto) });
};
const terminar = (por) => {
    const x = scada.paroProg;
    if (!x) return;
    // la copia del historial es la que va al registro (puede ser el mismo objeto o uno restaurado)
    const h = scada.parosProgHist.find(e => e.id === x.id && e.fin === null) || x;
    h.fin = x.fin = ahora; h.terminadoPor = x.terminadoPor = por;
    scada.paroProg = null; cambio = true;
    const marcha = scada.nx.estado === 'EN_MARCHA' && scada.abb.estado === 'EN_MARCHA';
    if (por === 'TIEMPO_PREVISTO' && !marcha) {
        h.excedido = true; scada.ppVencido = { nombre: x.nombre, desde: ahora };   // «Vigilancia» avisa mientras la línea siga parada con trabajo
        evento(`Terminó el tiempo previsto de «${x.nombre}» y la línea sigue parada: desde ahora cuenta como paro`);
    } else {
        const min = Math.round((ahora - x.inicio) / 60000);
        evento(`Fin del paro programado «${x.nombre}» (${min} min de ${x.previstoMin} previstos)${por === 'OPERADOR' ? ', terminado por el operador' : (por === 'MES' ? ', retirado por el MES' : '')}`);
    }
    if (x.origen === 'MES') acuse(x.id, 'TERMINADO', { por, duracion_s: Math.round((ahora - x.inicio) / 1000) });
};

const d = msg.payload;
if (msg.topic === 'apm/mes/paro') {
    // ── MES ──
    if (!d || typeof d !== 'object' || Array.isArray(d)) {
        acuse(null, 'RECHAZADO', { motivos: ['el paro programado no es un objeto JSON'] });
        evento('Paro programado del MES rechazado: no es un objeto JSON', 'MES');
    } else {
        const id = idLimpio(d.id);
        if (d.retirar === true) {
            const i = scada.parosProg.findIndex(x => x.id === id);
            if (i >= 0) { scada.parosProg.splice(i, 1); cambio = true; acuse(id, 'RETIRADO'); evento(`El MES retiró el paro programado ${id}`, 'MES'); }
            else if (scada.paroProg && scada.paroProg.id === id && scada.paroProg.origen === 'MES') { terminar('MES'); }
            else acuse(id || null, 'RECHAZADO', { motivos: ['ese paro programado no existe'] });
        } else {
            const motivos = [], avisos = [];
            const tipo = limpio(d.tipo, 20).toUpperCase();
            if (!id) motivos.push('falta el id');
            if (!TIPOS[tipo]) motivos.push('tipo debe ser uno de: ' + Object.keys(TIPOS).join(', '));
            let inicio = d.inicio === undefined ? ahora : Date.parse(d.inicio);
            let fin = d.fin !== undefined ? Date.parse(d.fin) : (Number.isFinite(Number(d.duracion_min)) ? inicio + Number(d.duracion_min) * 60000 : NaN);
            if (!Number.isFinite(inicio) || !Number.isFinite(fin)) motivos.push('faltan «fin» o «duracion_min» (o las fechas no se entienden)');
            else {
                const min = (fin - inicio) / 60000;
                if (min < 1 || min > MAX_MIN) motivos.push(`la duración debe estar entre 1 y ${MAX_MIN} min`);
                if (fin <= ahora) motivos.push('el paro ya terminó: no se registra hacia atrás');
                else if (inicio < ahora - 60000) { avisos.push('la hora de inicio ya pasó: cuenta desde ahora, no hacia atrás'); inicio = ahora; }
            }
            if (motivos.length) {
                acuse(id || null, 'RECHAZADO', { motivos });
                evento(`Paro programado del MES rechazado: ${motivos.join('; ')}`, 'MES');
            } else if (scada.paroProg && scada.paroProg.id === id) {
                scada.paroProg.finPrevisto = fin; scada.paroProg.previstoMin = Math.round((fin - scada.paroProg.inicio) / 60000);   // el MES lo alarga o lo acorta
                cambio = true; acuse(id, 'INICIADO', { fin_previsto: iso(fin), avisos });
                evento(`El MES cambió el fin del paro programado «${scada.paroProg.nombre}»: ahora ${hhmm(fin)}`, 'MES');
            } else {
                const p = { id, tipo, origen: 'MES', motivo: limpio(d.motivo, 140), inicio, finPrevisto: fin };
                const i = scada.parosProg.findIndex(x => x.id === id);
                if (i >= 0) scada.parosProg[i] = p; else scada.parosProg.push(p);
                scada.parosProg.sort((a, b) => a.inicio - b.inicio);
                if (scada.parosProg.length > 20) scada.parosProg.length = 20;
                cambio = true;
                acuse(id, 'PROGRAMADO', { tipo, inicio: iso(inicio), fin: iso(fin), avisos });
                if (inicio > ahora + 1000) evento(`El MES programó «${TIPOS[tipo]}» de ${hhmm(inicio)} a ${hhmm(fin)}`, 'MES');
            }
        }
    }
} else if (msg.topic === 'paro_prog' && d && typeof d === 'object') {
    // ── operador ──
    if (d.accion === 'terminar') terminar('OPERADOR');
    else if (d.accion === 'iniciar') {
        const tipo = limpio(d.tipo, 20).toUpperCase(), min = Math.round(Number(d.duracion_min)), motivo = limpio(d.motivo, 140);
        let no = null;
        if (scada.paroProg) no = 'ya hay un paro programado en curso';
        else if (!TIPOS[tipo]) no = 'falta el tipo de paro';
        else if (!(min >= 1 && min <= MAX_MIN)) no = `la duración prevista debe estar entre 1 y ${MAX_MIN} min`;
        else if (tipo === 'OTRO' && !motivo) no = 'para «Otro paro planeado» hay que escribir el motivo';
        else if (scada.nx.estado === 'FALLA' || scada.abb.estado === 'FALLA') no = 'hay un equipo en falla: eso es un paro no programado';
        if (no) { evento('No se declaró el paro programado: ' + no); cambio = true; }
        else iniciar({ id: 'PP-' + ahora.toString(36).toUpperCase(), tipo, origen: 'OPERADOR', motivo, finPrevisto: ahora + min * 60000 });
    }
} else if (d && typeof d === 'object' && d.de === 'paro') {
    if (d.decision === 'terminar') terminar('OPERADOR');
} else if (msg.topic !== 'tick') {
    return null;
}

// ── cada segundo (y después de cualquier mensaje): vence el que está en curso y activa el del MES al que le llegó la hora ──
if (scada.paroProg && ahora >= scada.paroProg.finPrevisto) terminar('TIEMPO_PREVISTO');
while (scada.parosProg.length && scada.parosProg[0].finPrevisto <= ahora) {
    const p = scada.parosProg.shift(); cambio = true;
    acuse(p.id, 'TERMINADO', { por: 'NO_APLICADO', duracion_s: 0 });
    evento(`El paro programado ${p.id} del MES venció sin aplicarse (había otro en curso)`, 'MES');
}
if (!scada.paroProg && scada.parosProg.length && scada.parosProg[0].inicio <= ahora) iniciar(scada.parosProg.shift());

global.set('scada', scada);
node.status({ fill: scada.paroProg ? 'blue' : 'grey', shape: scada.paroProg ? 'dot' : 'ring',
              text: scada.paroProg ? `${scada.paroProg.nombre} hasta ${hhmm(scada.paroProg.finPrevisto)}` : (scada.parosProg.length ? `${scada.parosProg.length} programado(s)` : 'sin paro programado') });
return [mqtt.length ? mqtt : null, ev.length ? ev : null, cambio ? { payload: 'render' } : null];
