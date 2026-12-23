// Historial de estados del turno, para la línea de tiempo (cada 1 s).
// Tres filas: la LÍNEA (en marcha solo si banda Y robot lo están, igual que la disponibilidad del
// OEE), la banda NX y el robot ABB. Cada fila es una lista de tramos {estado, desde, hasta}.
// El turno es el del OEE: empieza cuando la línea arranca y se borra con «Reiniciar turno».
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
const o = scada.oee;

if (!o || !o.inicio) {                       // sin turno en curso: no hay historial
    if (scada.historial) { scada.historial = null; global.set('scada', scada); }
    node.status({ fill: 'grey', shape: 'ring', text: 'sin turno' });
    return null;
}
let h = scada.historial;
if (!h || h.inicio !== o.inicio) {           // turno nuevo
    h = scada.historial = { inicio: o.inicio, filas: { programa: [], linea: [], nx: [], abb: [] } };
}
if (!h.filas.programa) h.filas.programa = [];

const comunica = (s) => s.online !== false && s.ultimo && ahora - s.ultimo < cfg.sinSenalMs;
const visual = (s) => !comunica(s) ? 'SIN_COM' : (s.estado || 'SIN_DATO');
const nx = visual(scada.nx);
const abb = visual(scada.abb);
let linea;
if (nx === 'EN_MARCHA' && abb === 'EN_MARCHA') linea = 'EN_MARCHA';
else if (nx === 'FALLA' || abb === 'FALLA') linea = 'FALLA';
else if (nx === 'SIN_COM' || abb === 'SIN_COM') linea = 'SIN_COM';
else linea = 'DETENIDO';

const MAX_TRAMOS = 3000;                      // un turno largo con muchos cambios no crece sin límite
function registrar(fila, estado) {
    const ultimo = fila[fila.length - 1];
    if (ultimo && ultimo.estado === estado) { ultimo.hasta = ahora; return; }
    fila.push({ estado, desde: ultimo ? ultimo.hasta : h.inicio, hasta: ahora });
    if (fila.length > MAX_TRAMOS) fila.shift();
}
registrar(h.filas.programa, o.estadoPrograma || 'SIN_PROGRAMA');
registrar(h.filas.linea, linea);
registrar(h.filas.nx, nx);
registrar(h.filas.abb, abb);
global.set('scada', scada);
node.status({ fill: linea === 'EN_MARCHA' ? 'green' : 'yellow', shape: 'dot',
              text: `línea ${linea} · ${h.filas.linea.length} tramos` });
return null;
