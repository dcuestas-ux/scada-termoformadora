// Orden de PRUEBA a P1: «rechazar la siguiente pieza» (Reject_Req). Sirve para provocar en la inspección E18
// un rechazo a voluntad y ver su efecto (cilindro, contador de rechazadas, calidad del OEE).
// No es una orden de operación: no tiene confirmación de estado, el efecto se ve en la inspección.
// Salidas: 1 MQTT hacia P1 · 2 evento de bitácora
const cfg = global.get('config');
if (!cfg || !cfg.p1) return null;
node.status({ fill: 'blue', shape: 'dot', text: 'rechazo de prueba enviado' });
{   // para reconocer nuestra propia orden cuando el broker la devuelva
    const s = global.get('scada');
    if (s) { s.ecos = (s.ecos || []).concat([{ tema: cfg.p1.cmd, texto: 'reject', ts: Date.now() }]).slice(-40); global.set('scada', s); }
}
return [
    { topic: cfg.p1.cmd, payload: 'reject' },
    { payload: { sistema: 'NX', tipo: 'COMANDO', mensaje: 'Rechazo de prueba solicitado a la línea: se rechazará la siguiente pieza' } }
];
