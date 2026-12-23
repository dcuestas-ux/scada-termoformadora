// ENLACE MES → SCADA · acuse de recibo del registro de turno (apm/mes/turno/ack, QoS 1): {id: "TURNO-E16-…"}.
// Cierra el lazo del cierre de turno: el panel y el historial muestran que el MES recibió el registro.
// El acuse se guarda también en el archivo de informes (sobrevive a un reinicio del SCADA).
// Salidas: 1 bitácora · 2 refrescar panel
const inf = global.get('informes');
const p = msg.payload;
const id = typeof p === 'string' ? p.trim() : (p && typeof p === 'object' ? p.id : null);
if (typeof id !== 'string' || !/^TURNO-E16-\d{8}-\d{4}$/.test(id)) {
    node.status({ fill: 'yellow', shape: 'ring', text: 'acuse sin un id de turno válido' });
    return null;
}
const ahora = Date.now();
const acks = global.get('mesAcks') || {};
if (acks[id]) return null;                                    // ya estaba acusado
acks[id] = ahora;
global.set('mesAcks', acks);
const reg = inf ? inf.leerRegistro(id) : null;
if (reg) { reg.mes_ack = new Date(ahora).toISOString(); inf.guardarRegistro(reg); }
node.status({ fill: 'green', shape: 'dot', text: `MES recibió ${id}` });
return [{ payload: { sistema: 'MES', tipo: 'ENLACE', mensaje: `El MES acusó recibo del registro del turno ${id}` } }, { payload: 'render' }];
