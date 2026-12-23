// Bitácora de eventos: los más recientes arriba.
const ev = msg.payload;
const cfg = global.get('config') || { maxEventos: 100 };
const lista = global.get('eventos') || [];
const ahora = Date.now();
lista.unshift({
    hora: new Date(ahora).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }),
    sistema: ev.sistema, tipo: ev.tipo, mensaje: ev.mensaje,
    ts: ahora   // para contar los eventos de un turno en el cierre (la tabla no lo muestra)
});
if (lista.length > cfg.maxEventos) lista.length = cfg.maxEventos;
global.set('eventos', lista);
node.status({ fill: 'grey', shape: 'dot', text: `${lista.length} eventos` });
return { payload: lista };
