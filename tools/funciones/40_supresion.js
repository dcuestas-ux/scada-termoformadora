// SUPRESIÓN DE ALARMAS por el operador (ISA-18.2, «shelving»). Reglas:
//   · las de prioridad ALTA no se suprimen: se atienden (y si una suprimida sube a ALTA, vuelve sola)
//   · siempre por tiempo limitado, con motivo y con el nombre de quien la suprime
//   · no se alarga una supresión vigente: al vencer, la alarma vuelve y habrá que decidir otra vez
//   · queda registrada (bitácora, registro del turno e informe), igual que las veces que habría sonado
// Entrada: {de:'alarma', decision:'suprimir'|'restituir', clave, motivo, detalle, minutos, por}
// La vigilancia (cada segundo) aplica el cambio. Salidas: 1 evento de bitácora
const scada = global.get('scada');
const cfg = global.get('config');
const d = msg.payload;
if (!scada || !cfg || !d || typeof d !== 'object' || d.de !== 'alarma' || !['suprimir', 'restituir'].includes(d.decision)) return null;
const ahora = Date.now();
const limpio = (t, n) => String(t === undefined || t === null ? '' : t).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const clave = String(d.clave || '');
const lista = scada.supresiones || (scada.supresiones = []);
const vigente = lista.find(s => s.clave === clave && s.fin === null);
const evento = (sistema, mensaje) => ({ payload: { sistema, tipo: 'OPERACIÓN', mensaje } });
const rechazar = (texto) => { node.status({ fill: 'yellow', shape: 'ring', text: texto }); return evento('SCADA', 'Supresión rechazada: ' + texto); };

if (d.decision === 'restituir') {
    if (!vigente) return null;
    vigente.fin = ahora; vigente.finPor = 'OPERADOR';
    global.set('scada', scada);
    return evento(vigente.sistema, 'El operador quitó la supresión · ' + vigente.mensaje);
}

// la alarma tiene que existir: activa ahora o aparecida en este turno
const anotada = ((scada.regAlarmas && scada.regAlarmas.lista) || []).filter(e => e.clave === clave).pop();
const alarma = (scada.alarmas || {})[clave] || anotada;
if (!alarma) return rechazar('esa alarma no ha aparecido en este turno');
if (alarma.prioridad === 'ALTA') return rechazar('las alarmas de prioridad ALTA no se suprimen (' + alarma.mensaje + ')');
if (vigente) return rechazar('esa alarma ya está suprimida');
const op = cfg.alarmas.supresion;
const motivo = String(d.motivo || '');
const detalle = limpio(d.detalle, 140);
const por = msg.usuario ? msg.usuario.nombre : limpio(d.por, 60);   // con sesión iniciada manda el nombre del usuario
const minutos = Number(d.minutos);
if (!Object.prototype.hasOwnProperty.call(op.motivos, motivo)) return rechazar('falta el motivo');
if (motivo === 'OTRO' && detalle.length < 5) return rechazar('con «Otro motivo» hay que explicar cuál');
if (!op.minutos.includes(minutos)) return rechazar('la duración debe ser ' + op.minutos.join(', ') + ' min');
if (!por) return rechazar('falta el nombre de quien suprime');

lista.push({ id: 'SUP-' + ahora.toString(36) + '-' + lista.length, clave, sistema: alarma.sistema, mensaje: alarma.mensaje.replace(/ hace \d+ s$/, ''), prioridad: alarma.prioridad,
             motivo, motivoTexto: op.motivos[motivo], detalle, por, desde: ahora, vence: ahora + minutos * 60000, minutos,
             fin: null, finPor: null, ocultadas: 0 });
global.set('scada', scada);
node.status({ fill: 'blue', shape: 'dot', text: 'suprimida ' + minutos + ' min: ' + clave });
return evento(alarma.sistema, `${por} suprimió ${minutos} min la alarma [${alarma.prioridad}] ${alarma.mensaje} · motivo: ${op.motivos[motivo]}${detalle ? ' (' + detalle + ')' : ''}`);
