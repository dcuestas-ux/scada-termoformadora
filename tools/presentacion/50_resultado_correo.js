// PRESENTACIÓN: traduce el estado del nodo de correo a un evento de la bitácora.
// El nodo e-mail no tiene salida: informa por su estado (vacío = enviado, rojo = falló).
const s = msg.status || {};
if (s.fill === 'red') {
    const detalle = s.response || s.text || 'error desconocido';
    return { payload: { sistema: 'SCADA', tipo: 'ALARMA', mensaje: `Correo del cierre de turno NO enviado: ${detalle}` } };
}
if (s.response && !s.fill) {
    const para = s.msg && s.msg.to ? ` a ${s.msg.to}` : '';
    return { payload: { sistema: 'SCADA', tipo: 'CONFIRMADO', mensaje: `Informe del turno enviado por correo${para}` } };
}
return null;
