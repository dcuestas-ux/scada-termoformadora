// LA LÍNEA COMO UNA SOLA (cada 1 s y con los botones «Arrancar línea» / «Parar línea»).
// La banda de entrada (NX) y el robot (ABB) son dos equipos de una misma línea. Con el ACOPLE activado (es lo normal):
//   · estando los dos en marcha, si uno se detiene o entra en falla, se manda STOP al otro;
//   · el robot no se queda en marcha sin la línea: si lo está durante 5 s con NX detenida o en falla, se le manda STOP;
//   · START del robot sin la línea NX en marcha queda bloqueado (lo hace «Permisivo y emisión»).
// Se mira el ESTADO DE LA LÍNEA (el modo automático del PLC), nunca el motor de la banda: la banda se detiene sola en cada
// ciclo cuando la pieza llega al robot, y ahí el robot es justamente quien debe trabajar.
// SIN COMUNICACIÓN no se actúa: no se sabe qué está haciendo ese equipo; para eso está la alarma.
// Con el acople desactivado cada equipo se opera por separado (pruebas de integración).
// Es coordinación operativa por la red. NO es un enclavamiento de seguridad: en planta ese enclavamiento va cableado o
// programado entre el PLC y el controlador del robot, y el SCADA solo lo supervisa.
// Entradas: topic 'tick' · topic 'linea' {accion: 'arrancar' | 'parar'}
// Salidas: 1 comandos START/STOP · 2 bitácora · 3 refrescar panel
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
const ARRANQUE_MS = 20000, SOLO_MS = 5000;
const L = scada.linea || (scada.linea = { fase: null, ambos: false, soloDesde: null, soloAvisado: false });
const cmds = [], ev = [];
const evento = (mensaje, tipo) => ev.push({ payload: { sistema: 'SCADA', tipo: tipo || 'OPERACIÓN', mensaje } });
const mandar = (sis, cmd) => cmds.push({ payload: { sis, cmd } });
const sinSenal = (s) => s.online === false || !(s.ultimo && ahora - s.ultimo < cfg.sinSenalMs);
const enMarcha = (sis) => !sinSenal(scada[sis]) && scada[sis].estado === 'EN_MARCHA';
const parado = (sis) => !sinSenal(scada[sis]) && ['DETENIDO', 'FALLA'].includes(scada[sis].estado);   // lo dice el propio equipo
const yaSeLePidioParar = (sis) => { const c = scada[sis].comando; return !!c && c.cmd === 'STOP' && c.estado === 'ENVIADO'; };
const NOMBRE = { nx: 'la línea NX', abb: 'el robot ABB' };
const AL = { nx: 'a la línea NX', abb: 'al robot ABB' };
let cambio = false;

// ── 1 · botones de línea ──
if (msg.topic === 'linea') {
    const accion = msg.payload && msg.payload.accion;
    if (accion === 'parar') {
        L.fase = null; L.ambos = false;
        if (scada.auto) scada.auto.fase = null;
        evento('PARAR LÍNEA: STOP a la línea NX y al robot ABB');
        mandar('abb', 'STOP'); mandar('nx', 'STOP');
        cambio = true;
    } else if (accion === 'arrancar') {
        const motivos = [];
        for (const sis of ['nx', 'abb']) {
            if (sinSenal(scada[sis])) motivos.push(`${NOMBRE[sis]} no tiene comunicación`);
            else if (scada[sis].estado === 'FALLA') motivos.push(`${NOMBRE[sis]} está en falla`);
        }
        if (motivos.length) evento('No se puede arrancar la línea: ' + motivos.join(' y '), 'BLOQUEO');
        else if (enMarcha('nx') && enMarcha('abb')) evento('La línea ya está en marcha');
        else if (!L.fase) {
            L.fase = { t0: ahora, abbEnviado: false };
            evento('ARRANCAR LÍNEA: primero la línea NX y, cuando esté en marcha, el robot ABB');
            if (!enMarcha('nx')) mandar('nx', 'START');
        }
        cambio = true;
    } else return null;
}

// ── 2 · secuencia de arranque de la línea ──
if (L.fase) {
    const f = L.fase;
    if (scada.nx.estado === 'FALLA' || scada.abb.estado === 'FALLA') {
        evento('Arranque de línea cancelado: un equipo entró en falla', 'ALARMA'); L.fase = null; cambio = true;
    } else if (enMarcha('nx') && enMarcha('abb')) {
        evento('Línea en marcha: banda NX y robot ABB'); L.fase = null; cambio = true;
    } else if (ahora - f.t0 > ARRANQUE_MS) {
        evento('El arranque de la línea no se completó en 20 s: revisar el equipo que no respondió', 'ALARMA'); L.fase = null; cambio = true;
    } else if (enMarcha('nx') && !f.abbEnviado && !enMarcha('abb')) {
        mandar('abb', 'START'); f.abbEnviado = true; cambio = true;
    }
}

// ── 3 · acople: si uno deja de trabajar, el otro no se queda andando solo ──
if (scada.permisivo) {
    if (enMarcha('nx') && enMarcha('abb')) L.ambos = true;
    else if (L.ambos) {
        for (const [quien, otro] of [['nx', 'abb'], ['abb', 'nx']]) {
            if (parado(quien) && enMarcha(otro) && !yaSeLePidioParar(otro)) {
                evento(`Línea acoplada: ${NOMBRE[quien]} ${scada[quien].estado === 'FALLA' ? 'entró en falla' : 'se detuvo'} → STOP ${AL[otro]}`);
                mandar(otro, 'STOP');
                if (otro === 'abb') L.soloAvisado = true;
                cambio = true;
            }
        }
        L.ambos = false;
    }
    // el robot en marcha sin la línea (por ejemplo, arrancado desde su propio equipo)
    if (enMarcha('abb') && parado('nx') && !L.fase && !(scada.auto && scada.auto.fase)) {
        if (!L.soloDesde) L.soloDesde = ahora;
        else if (!L.soloAvisado && ahora - L.soloDesde >= SOLO_MS && !yaSeLePidioParar('abb')) {
            evento('Línea acoplada: el robot ABB está en marcha y la línea NX no → STOP al robot ABB');
            mandar('abb', 'STOP'); L.soloAvisado = true; cambio = true;       // una vez: si no obedece, lo dice la alarma del comando
        }
    } else { L.soloDesde = null; L.soloAvisado = false; }
} else { L.ambos = false; L.soloDesde = null; L.soloAvisado = false; }

global.set('scada', scada);
node.status({ fill: L.fase ? 'blue' : (scada.permisivo ? 'green' : 'grey'), shape: 'dot', text: L.fase ? 'arrancando la línea' : (scada.permisivo ? 'línea acoplada' : 'equipos por separado') });
return [cmds.length ? cmds : null, ev.length ? ev : null, cambio ? { payload: 'render' } : null];
