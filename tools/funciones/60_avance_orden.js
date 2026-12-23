// AVANCE DE LA ORDEN DEL MES (cada 1 s). Suma las piezas buenas y rechazadas que van saliendo (incrementos de los
// contadores del turno, así sobrevive a un «Reiniciar turno»: una orden puede abarcar varios turnos), las reparte entre
// los lotes de la orden en orden y avisa. UN LOTE SE LLENA CON PIEZAS BUENAS: las rechazadas salen de la línea y no llegan
// al empaque, así que no cuentan para completarlo (quedan anotadas en el lote que se estaba llenando). La orden se cumple
// cuando tiene todas sus piezas buenas (`producido`); la merma queda en `rechazadas` y `procesadas` es la suma.
//   · lote completo      → bitácora
//   · orden cumplida     → bitácora, acuse CUMPLIDA al MES (con duración y lotes) y franja en el panel para que el
//                          operador decida: «Cerrar orden» · «Cerrar orden y parar línea» · «Seguir»
// Sin decisión del operador, la línea NO se detiene sola: lo que se produzca después cuenta como excedente.
// Salidas: 1 MQTT hacia el MES · 2 eventos de bitácora · 3 refrescar panel
const scada = global.get('scada');
if (!scada) return null;
const ord = scada.orden, o = scada.oee;
if (ord && ord.procesadas === undefined) ord.procesadas = ord.producido + ord.rechazadas;   // órdenes de versiones anteriores
if (!ord || !o) { if (scada.ordenPrev) { scada.ordenPrev = null; global.set('scada', scada); } return null; }
const ahora = Date.now();
const iso = (t) => t ? new Date(t).toISOString() : null;
const dur = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), z = Math.round(s % 60); return h ? `${h} h ${m} min` : (m ? `${m} min ${z} s` : `${z} s`); };

// línea base: lo que ya había contado el turno cuando llegó la orden no es de la orden
const prev = scada.ordenPrev;
scada.ordenPrev = { b: o.buenas || 0, m: o.malas || 0 };
if (!prev) { global.set('scada', scada); return null; }
let db = o.buenas >= prev.b ? o.buenas - prev.b : o.buenas;      // contador reiniciado: se cuenta desde cero
const dm = o.malas >= prev.m ? o.malas - prev.m : o.malas;
if (db <= 0 && dm <= 0) { global.set('scada', scada); return null; }

const eventos = [];
if (!ord.tInicioReal) ord.tInicioReal = ahora;
if (ord.claveProducto) scada.productoLinea = { clave: ord.claveProducto, nombre: ord.producto };   // con qué está corriendo la línea
ord.tBuenas = (ord.tBuenas || 0) + Math.max(0, db);          // incremento del TURNO en curso (se pone en cero al cerrar el turno)
ord.tRech = (ord.tRech || 0) + dm;
// las rechazadas se anotan en el lote que se está llenando; no lo completan
if (dm > 0) {
    const l = ord.lotes[ord.idxLote];
    if (l) { if (!l.t0) l.t0 = ahora; l.rechazadas += dm; }
    ord.rechazadas += dm; ord.procesadas += dm;
}
let n = Math.max(0, db);
while (n > 0) {
    const l = ord.lotes[ord.idxLote];
    if (!l) { ord.producido += n; ord.procesadas += n; break; }       // pasada la meta: excedente
    const toma = Math.min(n, l.piezas - l.buenas);
    if (!l.t0) l.t0 = ahora;
    l.buenas += toma; ord.producido += toma; ord.procesadas += toma; n -= toma;
    if (l.buenas >= l.piezas) {
        l.t1 = ahora; ord.idxLote++;
        eventos.push({ payload: { sistema: 'MES', tipo: 'OPERACIÓN',
            mensaje: `Lote ${l.id} completo: ${l.buenas} piezas buenas (${l.rechazadas} rechazadas aparte) en ${dur((l.t1 - l.t0) / 1000)} (orden ${ord.id}, lote ${ord.idxLote} de ${ord.lotes.length})` } });
    }
}

let mqtt = null;
if (!ord.cumplidaTs && ord.producido >= ord.meta) {
    ord.cumplidaTs = ahora; ord.estado = 'CUMPLIDA';
    const d = Math.round((ahora - ord.tInicioReal) / 1000);
    eventos.push({ payload: { sistema: 'MES', tipo: 'OPERACIÓN',
        mensaje: `ORDEN ${ord.id} CUMPLIDA: ${ord.producido} de ${ord.meta} piezas buenas (${ord.procesadas} procesadas, ${ord.rechazadas} rechazadas) en ${dur(d)} · espera la decisión del operador (cerrar la orden o seguir)` } });
    mqtt = { topic: 'apm/mes/orden/estado', retain: true, qos: 1, payload: {
        id: ord.id, estado: 'CUMPLIDA', ts: iso(ahora), producido: ord.producido, procesadas: ord.procesadas, rechazadas: ord.rechazadas, meta_piezas: ord.meta, duracion_s: d,
        lotes: ord.lotes.map(l => ({ id: l.id, buenas: l.buenas, rechazadas: l.rechazadas, inicio: iso(l.t0), fin: iso(l.t1) })) } };
}
global.set('scada', scada);
node.status({ fill: ord.cumplidaTs ? 'green' : 'blue', shape: 'dot', text: `${ord.id} · ${ord.producido}/${ord.meta} buenas` });
return [mqtt, eventos.length ? eventos : null, { payload: 'render' }];
