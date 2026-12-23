// Publicación de START/STOP hacia P1 (nx) o P2 (abb), con permisivo operativo.
// Salidas: 1 MQTT · 2 evento de bitácora · 3 refrescar panel
const { sis, cmd } = msg.payload || {};
if (!['nx', 'abb'].includes(sis) || !['START', 'STOP'].includes(cmd)) return null;
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const s = scada[sis];
const E = sis.toUpperCase();
const ahora = Date.now();
const esperado = cmd === 'START' ? 'EN_MARCHA' : 'DETENIDO';

// Un STOP cancela cualquier arranque de línea que esté a medias: no se manda un START después de pedir parar.
if (cmd === 'STOP') {
    if (scada.linea) scada.linea.fase = null;
    if (scada.auto) scada.auto.fase = null;
}

// Línea acoplada (operativo, no de seguridad): solo puede bloquear un START de ABB.
// Un STOP nunca se bloquea.
if (cmd === 'START' && sis === 'abb' && scada.permisivo && (scada.nx.estado !== 'EN_MARCHA' || scada.nx.soloGuardado)) {
    s.comando = { cmd, id: null, estado: 'BLOQUEADO', t0: ahora, esperado,
                  detalle: 'línea acoplada y la línea NX no está en marcha' };
    global.set('scada', scada);
    return [null,
        { payload: { sistema: E, tipo: 'BLOQUEO', mensaje: 'START del robot bloqueado: la línea está acoplada y la línea NX no está en marcha' } },
        { payload: 'render' }];
}

const id = `${sis}-${ahora.toString(36)}`;
const yaEstaba = s.estado === esperado && !s.soloGuardado;   // un estado guardado en el broker no cuenta como respuesta
s.comando = {
    cmd, id, t0: ahora, esperado,
    estado: yaEstaba ? 'SIN_CAMBIO' : 'ENVIADO',
    detalle: yaEstaba ? `ya estaba ${esperado}` : `esperando ${esperado}`
};
global.set('scada', scada);
node.status({ fill: 'blue', shape: 'dot', text: `${E} ${cmd} · ${id}` });
const ordenes = [{ topic: `apm/${sis}/cmd`, payload: { cmd, id, origen: 'P3-SCADA', ts: ahora } }];
// P1 ya escucha sus órdenes en su propio tópico, como texto plano («start» / «stop»)
if (sis === 'nx' && cfg.p1) ordenes.push({ topic: cfg.p1.cmd, payload: cmd.toLowerCase() });
// el P2 real escucha igual, START y STOP como texto plano
if (sis === 'abb' && cfg.p2) ordenes.push({ topic: cfg.p2.cmd, payload: cmd.toLowerCase() });
// el broker nos devuelve lo que publicamos: se anota para no confundirlo con una orden de otro panel
scada.ecos = (scada.ecos || []).filter((x) => ahora - x.ts < 60000).concat(
    ordenes.filter((o) => typeof o.payload === 'string').map((o) => ({ tema: o.topic, texto: o.payload, ts: ahora }))).slice(-40);
global.set('scada', scada);
return [
    ordenes,
    { payload: { sistema: E, tipo: 'COMANDO', mensaje: `P3 emitió ${cmd} para ${E} (id ${id})${yaEstaba ? ' · ya estaba ' + esperado : ''}` } },
    { payload: 'render' }
];
