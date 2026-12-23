// TRADUCTOR del enlace P1 ↔ P2 (lo que P1 ya tiene previsto para el robot ABB):
//   integramotion5/robot/start  P1 → P2   {pieza, ts}   cuando su celda inicia un ciclo de carga (flanco de R2)
//   integramotion5/robot/done   P2 → P1   {pieza, ok}   P2 avisa que terminó de cargar esa pieza (formato libre: se tolera)
// El SCADA escucha los dos y mide la respuesta de P2: es la prueba de que el robot ABB trabaja con la línea NX.
//   start → tag de NX  pieza_para_robot
//   done  → tags de ABB  pieza_confirmada · respuesta_s (de start a done) · y, si ok es falso, evento en la bitácora
// Salidas: 1 mensajes internos hacia el modelo · 2 evento de bitácora
const cfg = global.get('config');
if (!cfg) return null;
// robot/start y robot/done son avisos de un momento: uno guardado en el broker es historia, no una pieza de ahora
if (msg.retain === true) return null;
const ahora = Date.now();
const d = msg.payload;
const num = (x) => (x !== '' && x !== null && x !== undefined && Number.isFinite(Number(x))) ? Number(x) : null;
const pieza = (d && typeof d === 'object') ? num(d.pieza) : num(d);
const pend = context.get('pend') || {};
for (const k of Object.keys(pend)) if (ahora - pend[k] > 60000) delete pend[k];   // sin respuesta tras 1 min: se olvida

const tag = (sis, nombre, valor) => ({ payload: { sis, clase: 'tag', nombre, valor, ts: ahora } });
const sal = [];
let evento = null;

if (/\/robot\/start$/.test(msg.topic || '')) {
    if (pieza === null) { node.status({ fill: 'yellow', shape: 'ring', text: 'robot/start sin número de pieza' }); return null; }
    pend[pieza] = ahora;
    sal.push(tag('nx', 'pieza_para_robot', pieza));
    node.status({ fill: 'blue', shape: 'dot', text: `start pieza ${pieza} → espera a P2` });
} else {
    // «ok» explícito, o un texto de resultado/estado; sin ninguno de los dos se da por buena
    const texto = (d && typeof d === 'object') ? String(d.resultado || d.estado || d.status || '') : '';
    const ok = !(d && typeof d === 'object' && (d.ok === false || d.ok === 0 || d.ok === 'false')) && !/fall|error|fail|nok|no ok|^ko$/i.test(texto.trim());
    // el P2 real manda solo la hora, sin número: se toma el start más antiguo que sigue esperando
    const cual = pieza !== null ? pieza : (Object.keys(pend).length ? Number(Object.keys(pend).sort((a, b) => pend[a] - pend[b])[0]) : null);
    const t0 = cual !== null ? pend[cual] : undefined;
    if (cual !== null) {
        sal.push(tag('abb', 'pieza_confirmada', cual));
        delete pend[cual];
    }
    if (t0) sal.push(tag('abb', 'respuesta_s', +((ahora - t0) / 1000).toFixed(2)));
    if (!ok) evento = { payload: { sistema: 'ABB', tipo: 'TOMA_FALLIDA', mensaje: `El robot avisa que no cargó la pieza ${pieza !== null ? pieza : '?'}` } };
    node.status({ fill: ok ? 'green' : 'yellow', shape: 'dot',
                  text: `done pieza ${pieza !== null ? pieza : '?'}${t0 ? ' · ' + ((ahora - t0) / 1000).toFixed(1) + ' s' : ''}${ok ? '' : ' · FALLÓ'}` });
}
context.set('pend', pend);
return [sal.length ? sal : null, evento];
