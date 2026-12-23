// CONVIVIR CON OTRO PANEL (por ejemplo, el flujo del Portátil 1 abierto al mismo tiempo). El SCADA escucha los tópicos de
// órdenes. Si llega una que NO envió él, hay otro mandando: separa la línea para no mandar STOP por su cuenta (la línea
// acoplada pelearía con el otro panel) y cancela un arranque de línea a medias. Los botones propios siguen funcionando.
// Un supervisor puede volver a acoplarla; si el otro vuelve a mandar, se separa de nuevo.
// Salidas: 1 bitácora · 2 refrescar panel
const scada = global.get('scada');
if (!scada || msg.retain === true) return null;
const texto = String(Buffer.isBuffer(msg.payload) ? msg.payload.toString() : msg.payload).trim().toLowerCase();
if (texto !== 'start' && texto !== 'stop' && texto !== 'reject') return null;
const ahora = Date.now();
const ecos = (scada.ecos || []).filter((x) => ahora - x.ts < 60000);
const mia = ecos.findIndex((x) => x.tema === msg.topic && x.texto === texto);
if (mia >= 0) { ecos.splice(mia, 1); scada.ecos = ecos; global.set('scada', scada); return null; }
scada.ecos = ecos;
if (texto === 'reject') return null;                      // un rechazo de prueba de otro panel no mueve la línea
const quien = /robot/.test(msg.topic) ? 'al robot ABB' : 'a la línea NX';
if (scada.linea) { scada.linea.fase = null; scada.linea.ambos = false; }
const separaba = !!scada.permisivo;
scada.permisivo = false;
global.set('scada', scada);
node.status({ fill: 'blue', shape: 'ring', text: 'otro panel: ' + texto + ' ' + quien });
return [{ payload: { sistema: 'SCADA', tipo: 'OPERACIÓN', mensaje: `Otro panel envió «${texto}» ${quien}` +
    (separaba ? ': se separa la línea para que este SCADA no mande órdenes por su cuenta' : '') } },
    { payload: 'render' }];
