// TRADUCTOR de P1 · resultado de la inspección E18.
// P1 ya publica en integramotion5/linea/inspeccion una pieza por mensaje:
//   { pieza, peso, minimo, resultado: «Conforme» / «Rechazada», causa }
// El rechazo es por peso (menos de 495 g) o por metal detectado; ambos los SIMULA el gemelo de P1.
// Guarda la pieza en el historial de inspección (scada.insp), cuenta los rechazos del turno por causa
// y anota cada rechazo en la bitácora.
// Salidas: 1 evento de bitácora · 2 refrescar panel
const r = msg.payload;
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
if (!r || typeof r !== 'object' || Array.isArray(r)) {
    node.status({ fill: 'red', shape: 'ring', text: 'la inspección de P1 no es un objeto JSON' });
    return null;
}
const ahora = Date.now();
const n = (x) => (x !== '' && x !== null && x !== undefined && Number.isFinite(Number(x))) ? Number(x) : null;
const i = scada.insp || (scada.insp = { lista: [], causas: {} });

const reg = {
    ts: ahora,
    pieza: (r.pieza !== undefined && r.pieza !== null) ? String(r.pieza) : '—',
    peso: n(r.peso),
    minimo: n(r.minimo) !== null ? n(r.minimo) : cfg.inspeccion.minimoG,
    resultado: String(r.resultado !== undefined && r.resultado !== null ? r.resultado : ''),
    causa: String(r.causa || ''),
    lote: typeof r.lote === 'string' ? r.lote.replace(/[^\w.\-]/g, '').slice(0, 40) : ''   // el que P1 le puso a la pieza
};
reg.rechazada = /rechaz/i.test(reg.resultado);
if (n(r.minimo) !== null) i.minimoP1 = n(r.minimo);   // el límite que P1 aplica de verdad (para avisar al MES si pide otro)

// P1 puede republicar el último resultado: la misma pieza con el mismo resultado no se cuenta dos veces
const ult = i.lista[0];
if (ult && ult.pieza === reg.pieza && ult.resultado === reg.resultado && ult.peso === reg.peso) return null;

// Un resultado RETENIDO que llega al conectar es historia, no un rechazo nuevo: entra a la lista, no a la cuenta
const previa = msg.retain === true && ahora - scada.arranque < 5000;

if (!msg.retain && reg.peso !== null && reg.resultado) scada.nx.etapaTransferencia = 'EN_E18';
i.lista.unshift(reg);
i.lista = i.lista.slice(0, 30);

// Estadística del peso del turno (todas las piezas pesadas, no solo las 30 de la lista)
if (!previa && reg.peso !== null) {
    const e = i.stats || (i.stats = { n: 0, suma: 0, suma2: 0, min: null, max: null, bajo: 0, bajoLSL: 0, limites: [], bloques: {}, bins: {} });
    if (!e.bloques) { e.bloques = {}; e.limites = []; e.bajoLSL = 0; }
    e.n++; e.suma += reg.peso; e.suma2 += reg.peso * reg.peso;
    if (reg.peso < reg.minimo) e.bajo++;                       // bajo el límite que aplicó la inspección (P1)
    const lsl = cfg.inspeccion.minimoG;                        // límite vigente (el del MES si mandó uno): el del Cpk
    if (reg.peso < lsl) { e.bajoLSL++; if (!reg.rechazada) e.aceptBajoLSL = (e.aceptBajoLSL || 0) + 1; }   // aceptada por la inspección pero bajo el límite de la orden
    if (!e.limites.length || e.limites[e.limites.length - 1].g !== lsl) e.limites.push({ ts: ahora, g: lsl });
    // tendencia: bloques de 15 min desde que empezó el turno (se agrupan al cerrar)
    const k = Math.max(0, Math.floor((ahora - ((scada.oee && scada.oee.inicio) || ahora)) / 900000));
    const b = e.bloques[k] || (e.bloques[k] = { n: 0, suma: 0, suma2: 0, bajo: 0, rechPeso: 0 });
    b.n++; b.suma += reg.peso; b.suma2 += reg.peso * reg.peso;
    if (reg.peso < lsl) b.bajo++;
    if (reg.rechazada && /peso/i.test(reg.causa)) b.rechPeso++;
    // tendencia en el tiempo: grupos de piezas seguidas; la franja habitual se fija con los primeros grupos
    const C = cfg.inspeccion.tendencia;
    const producto = (scada.orden && scada.orden.claveProducto) || null;
    if (!e.tend || (producto && e.tend.producto && producto !== e.tend.producto)) e.tend = { grupo: [], puntos: [], base: null, producto };   // otro producto: otra franja
    const T = e.tend;
    if (producto) T.producto = producto;
    T.grupo.push({ g: reg.peso, bajo: reg.peso < lsl });
    if (T.grupo.length >= C.grupo) {
        const media = T.grupo.reduce((s, x) => s + x.g, 0) / T.grupo.length;
        const s2 = T.grupo.reduce((s, x) => s + (x.g - media) * (x.g - media), 0) / (T.grupo.length - 1);
        T.puntos.push({ ts: ahora, media: +media.toFixed(2), s2, bajo: T.grupo.filter(x => x.bajo).length });
        T.grupo = [];
        if (T.puntos.length > C.maximo) T.puntos.splice(0, T.puntos.length - C.maximo);
        if (!T.base && T.puntos.length >= C.base) {
            const prim = T.puntos.slice(0, C.base);
            const centro = prim.reduce((s, x) => s + x.media, 0) / prim.length;
            const medio = 3 * Math.sqrt(prim.reduce((s, x) => s + x.s2, 0) / prim.length) / Math.sqrt(C.grupo);
            T.base = { centro: +centro.toFixed(2), desde: +(centro - medio).toFixed(2), hasta: +(centro + medio).toFixed(2), piezas: C.base * C.grupo, ts: ahora };
        }
    }
    const bin = Math.floor(reg.peso / 2) * 2;                 // histograma: bins de 2 g
    e.bins[bin] = (e.bins[bin] || 0) + 1;
    e.min = e.min === null ? reg.peso : Math.min(e.min, reg.peso);
    e.max = e.max === null ? reg.peso : Math.max(e.max, reg.peso);
}

let evento = null;
if (reg.rechazada && !previa) {
    const causa = reg.causa || 'sin causa';
    i.causas[causa] = (i.causas[causa] || 0) + 1;
    evento = { payload: { sistema: 'E18', tipo: 'RECHAZO',
        mensaje: `Pieza ${reg.pieza} rechazada: ${causa.toLowerCase()}${reg.peso !== null ? ' (' + reg.peso + ' g)' : ''}` } };
}
global.set('scada', scada);
node.status({ fill: reg.rechazada ? 'yellow' : 'green', shape: 'dot', text: `${reg.pieza} · ${reg.resultado}` });
return [evento, { payload: 'render' }];
