// Solo en el modo por internet: estado de la conexión con el broker del MES (el Mosquitto de este PC). La bandeja de salida
// y la cola de órdenes miran este, no el broker público de los equipos.
// Salidas: 1 bitácora
const scada = global.get('scada');
if (!scada) return null;
const conectado = !!(msg.status && msg.status.fill === 'green');
if (scada.brokerMes && scada.brokerMes.conectado === conectado) return null;
scada.brokerMes = { conectado, ts: Date.now() };
global.set('scada', scada);
return { payload: { sistema: 'MES', tipo: conectado ? 'ENLACE' : 'ALARMA',
                    mensaje: conectado ? 'Conectado al broker del MES (en este PC)' : 'Conexión con el broker del MES perdida' } };
