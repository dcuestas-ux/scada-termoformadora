// Interruptor del panel: LÍNEA ACOPLADA (permisivo NX → ABB y paro conjunto; ver 30_linea.js).
// Salidas: 1 refrescar panel · 2 evento de bitácora
const scada = global.get('scada');
if (!scada) return null;
scada.permisivo = msg.payload === true;
global.set('scada', scada);
return [{ payload: 'render' },
        { payload: { sistema: 'SCADA', tipo: 'OPERACIÓN',
                     mensaje: scada.permisivo ? 'Línea acoplada: la banda NX y el robot ABB trabajan como una sola'
                                              : 'Línea desacoplada: cada equipo se opera por separado' } }];
