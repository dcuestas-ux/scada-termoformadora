// Salidas: 1 evento de bitácora · 2 estado real del permisivo hacia su interruptor del panel
// El Dashboard recuerda el último estado del interruptor entre despliegues; el modelo arranca de
// nuevo. Sin esta sincronización, el panel podía mostrar un permisivo ACTIVO que no se aplicaba.
const scada = global.get('scada');
node.status({ fill: 'green', shape: 'dot', text: 'modelo inicializado' });
return [
    { payload: { sistema: 'SCADA', tipo: 'INFO', mensaje: 'SCADA de la línea E16 iniciado' } },
    { payload: scada ? scada.permisivo === true : false }
];
