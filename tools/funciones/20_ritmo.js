// RITMO DE PRODUCCIÓN (cada 1 s): piezas buenas por minuto, para la tarjeta «Ritmo» de la página Turno.
// Una gráfica acumulada de real frente a plan siempre es una recta de punta a punta; lo que sirve para decidir es el
// ritmo minuto a minuto frente al ideal (ciclo ideal) y, si hay una orden del MES, frente al ritmo que hace falta
// para cumplirla dentro de su ventana. Se guardan los últimos 60 minutos del turno en curso.
const scada = global.get('scada');
if (!scada || !scada.oee || !scada.oee.inicio) return null;
const o = scada.oee;
const ahora = Date.now();
if (scada.ritmoTurno !== o.inicio) { scada.ritmoTurno = o.inicio; scada.ritmo = []; scada.ritmoPrev = null; }   // turno nuevo: historia nueva
const prev = scada.ritmoPrev;
scada.ritmoPrev = o.buenas || 0;
if (prev === null || prev === undefined) { global.set('scada', scada); return null; }
const d = o.buenas >= prev ? o.buenas - prev : o.buenas;        // contador reiniciado: se cuenta desde cero
if (d > 0) {
    const t = Math.floor(ahora / 60000) * 60000;
    const r = scada.ritmo = scada.ritmo || [];
    const ult = r[r.length - 1];
    if (ult && ult.t === t) ult.n += d; else r.push({ t, n: d });
    if (r.length > 60) r.shift();
}
global.set('scada', scada);
return null;
