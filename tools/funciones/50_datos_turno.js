// Datos del turno que escribe el operador: responsable y trabajadores (ventana «Datos del turno»).
// Se guardan para los turnos siguientes (el responsable no cambia a cada cierre) y salen en el registro del turno y en el informe.
// Entrada no confiable: se limpian y se acotan antes de guardarlos.
// Salidas: 1 evento de bitácora · 2 refrescar panel
const d = msg.payload;
if (!d || typeof d !== 'object') return null;
const limpio = (t, n) => String(t === undefined || t === null ? '' : t).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const responsable = limpio(d.responsable, 60);
const trabajadores = String(d.trabajadores === undefined || d.trabajadores === null ? '' : d.trabajadores)
    .split(/[,;\n]/).map((x) => limpio(x, 60)).filter(Boolean).slice(0, 20).join(', ');
global.set('datosTurno', { responsable, trabajadores });
node.status({ fill: 'green', shape: 'dot', text: responsable || 'sin responsable' });
return [
    { payload: { sistema: 'SCADA', tipo: 'OPERACIÓN',
        mensaje: `Datos del turno: responsable ${responsable || '—'}${trabajadores ? ' · trabajadores: ' + trabajadores : ''}` } },
    { payload: 'render' }
];
