// OEE de la línea de carga (banda NX + robot ABB), acumulado del turno y actualizado cada segundo.
//   Disponibilidad = tiempo con la línea en marcha / tiempo del turno
//   Rendimiento    = piezas procesadas × ciclo ideal / tiempo en marcha   (máximo 100 %)
//                    «procesadas» = piezas cargadas por el robot (contador de P2, o Count_Pick de P1). Una toma
//                    FALLIDA no es una pieza: con la inspección E18 solo resta tiempo (rendimiento); sin ella,
//                    resta en la calidad y por eso cuenta como intento. Así resta una sola vez y OEE = buenas × ciclo ideal / turno.
//   Calidad        = conformes / (conformes + rechazadas) de la INSPECCIÓN E18 de P1 (peso y metal);
//                    si P1 no publica esos contadores: cargadas / (cargadas + tomas fallidas) del robot
//   OEE            = Disponibilidad × Rendimiento × Calidad
// «En marcha» = banda Y robot EN_MARCHA y los dos comunicados. Ciclo ideal = meta del caso (6,0 s).
// El turno empieza en cuanto abre el SCADA, al pulsar «Reiniciar turno» o al cerrar el anterior.
// BASE DEL OEE = TIEMPO PROGRAMADO (como en el OEE estándar: el tiempo sin trabajo asignado no es pérdida de la línea).
// Un segundo está programado si hay una orden del MES vigente, sin cumplir y cuya ventana ya empezó, o si la línea está
// en marcha. Si el MES nunca ha mandado una orden desde que abrió el SCADA (operación manual, sin MES), no hay programa
// que seguir y la base es el turno completo. Lo que queda fuera se informa aparte: utilización = programado ÷ turno.
// PARO PROGRAMADO (función «Paros programados»): mientras dura, estar detenida sale de la base (con o sin MES).
// Entradas: tick (cada 1 s) · topic 'reiniciar' (botón del panel)
// Salidas: 1 evento de bitácora · 2 punto de la gráfica de OEE (cada 10 s)
//          3 producción real frente al plan (cada 5 s). Real = piezas buenas del turno;
//            plan = tiempo del turno / ciclo ideal. Real ÷ plan es exactamente el OEE.
// Al reiniciar o empezar un turno se envía [] a las gráficas, que así se vacían.
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
// buenas / malas: las piezas de la CALIDAD (inspección E18, o robot si no hay inspección); las lee el panel,
// la gráfica frente al plan y el cierre de turno. cargadas / fallidasRobot / conformes / rechazadas: incrementos
// de cada contador desde que empezó el turno.
const nuevo = () => ({ inicio: null, tTurno: 0, tMarcha: 0, tProg: 0, tParoProg: 0, programadoAhora: false, estadoPrograma: 'SIN_PROGRAMA', buenas: 0, malas: 0,
                       cargadas: 0, fallidasRobot: 0, conformes: 0, rechazadas: 0, conInsp: false,
                       prev: null, ultimo: ahora, ultimoPunto: 0, ultimoPlan: 0, calculo: null });
const vaciar = { payload: [] };

if (msg.topic === 'reiniciar') {
    if (scada.orden && scada.orden.pendienteCiclo) {          // ciclo ideal del MES que esperaba al próximo turno
        cfg.caso.cicloMetaS = scada.orden.pendienteCiclo; scada.orden.cicloIdeal = scada.orden.pendienteCiclo; scada.orden.pendienteCiclo = null;
        global.set('config', cfg);
    }
    scada.oee = nuevo();
    if (scada.acceso) scada.acceso.turno = { usuarios: {}, denegadas: 0 };   // el registro de accesos es del turno
    if (scada.insp) { scada.insp.causas = {}; scada.insp.stats = null; }   // los rechazos por causa son del turno
    global.set('scada', scada);
    node.status({ fill: 'grey', shape: 'ring', text: 'turno reiniciado' });
    return [{ payload: { sistema: 'SCADA', tipo: 'OPERACIÓN',
                         mensaje: 'Turno de OEE reiniciado' } }, vaciar, vaciar];
}

if (!scada.oee) scada.oee = nuevo();
const o = scada.oee;
const contador = (sis, clave) => {
    const t = scada[sis].tags[cfg.mapa[sis][clave]];
    return t && typeof t.v === 'number' ? t.v : null;
};
const comunica = (s) => s.online !== false && s.ultimo && ahora - s.ultimo < cfg.sinSenalMs;
const enMarcha = scada.nx.estado === 'EN_MARCHA' && scada.abb.estado === 'EN_MARCHA'
              && comunica(scada.nx) && comunica(scada.abb);
const dt = Math.min(5000, ahora - o.ultimo);   // un hueco largo (p. ej. Node-RED pausado) no cuenta
o.ultimo = ahora;

// Piezas: se suman los INCREMENTOS de los contadores. Si un equipo reinicia su contador, se cuenta desde
// cero en lugar de restar; si un contador aún no ha llegado, solo se toma como línea base. Al cambiar la
// fuente del contador de cargadas (P1 → P2) tampoco se suma nada: es otro contador, otra línea base.
const fuente = scada.fuente;                                    // 'abb' | 'nx' | null
const c = fuente ? contador(fuente, 'cargadas') : null;         // piezas que toma el robot
const f = contador('abb', 'fallidas');                          // tomas fallidas (solo P2)
const ok = contador('nx', 'conformes');                         // inspección E18 (P1)
const rej = contador('nx', 'rechazadas');
const sumar = (actual, previo) => (actual === null || previo === null || previo === undefined) ? 0 : (actual >= previo ? actual - previo : actual);
const pv = o.prev || {};
if (o.inicio && o.prev) {
    if (pv.fuente === fuente) o.cargadas += sumar(c, pv.c);
    o.fallidasRobot += sumar(f, pv.f);
    o.conformes += sumar(ok, pv.ok);
    o.rechazadas += sumar(rej, pv.rej);
}
const mantener = (nuevoValor, previo) => nuevoValor !== null ? nuevoValor : (previo === undefined ? null : previo);
o.prev = { fuente, c: c !== null ? c : (pv.fuente === fuente && pv.c !== undefined ? pv.c : null),
           f: mantener(f, pv.f), ok: mantener(ok, pv.ok), rej: mantener(rej, pv.rej) };
if (ok !== null && rej !== null) o.conInsp = true;              // P1 publica la inspección: la calidad sale de ahí

if (scada.orden) scada.usaPrograma = true;                      // desde que el MES programa la línea, la base es el tiempo programado
// ¿este segundo está programado? (orden vigente, sin cumplir y con la ventana ya empezada, o línea en marcha)
const od = scada.orden;
const conOrden = !!(od && !od.cumplidaTs && (!od.inicio || ahora >= od.inicio));
o.estadoPrograma = (scada.paroProg && !enMarcha) ? 'PARO_PROG' : (conOrden || enMarcha ? 'PROGRAMADO' : 'SIN_PROGRAMA');
o.programadoAhora = o.estadoPrograma === 'PROGRAMADO';
let evento = null;
let inicioTurno = false;
if (!o.inicio) {
    // El turno empieza ya, esté o no la línea en marcha
    o.inicio = ahora;
    inicioTurno = true;
    evento = { payload: { sistema: 'SCADA', tipo: 'OPERACIÓN',
        mensaje: enMarcha ? 'Turno de OEE iniciado (línea en marcha)'
                          : 'Turno de OEE iniciado: hasta que la línea arranque, el tiempo cuenta como paro' } };
} else {
    o.tTurno += dt;
    if (enMarcha) o.tMarcha += dt;
    if (o.estadoPrograma === 'PROGRAMADO') o.tProg = (o.tProg || 0) + dt;
    else if (o.estadoPrograma === 'PARO_PROG') o.tParoProg = (o.tParoProg || 0) + dt;
}

const ideal = cfg.caso.cicloMetaS * 1000;
const procesadas = o.conInsp ? o.cargadas : o.cargadas + o.fallidasRobot;   // base del rendimiento (ver arriba)
o.buenas = o.conInsp ? o.conformes : o.cargadas;                // base de la calidad
o.malas = o.conInsp ? o.rechazadas : o.fallidasRobot;
const piezasCalidad = o.buenas + o.malas;
const porPrograma = !!scada.usaPrograma;
const base = porPrograma ? (o.tProg || 0) : Math.max(0, o.tTurno - (o.tParoProg || 0));   // sin MES: el turno menos los paros programados
const D = base > 0 ? Math.min(1, o.tMarcha / base) : null;
const R = o.tMarcha > 0 ? Math.min(1, procesadas * ideal / o.tMarcha) : null;
const C = piezasCalidad > 0 ? o.buenas / piezasCalidad : null;
const oee = D !== null && R !== null && C !== null ? D * R * C : null;
o.calculo = { D, R, C, oee, piezas: procesadas, enMarcha, origen: o.conInsp ? 'inspeccion' : 'robot', fuente,
              porPrograma, baseMs: base, programadoAhora: o.programadoAhora, estadoPrograma: o.estadoPrograma,
              utilizacion: o.tTurno > 0 ? Math.min(1, base / o.tTurno) : null,
              oeeTurno: o.tTurno > 0 && R !== null && C !== null ? Math.min(1, o.tMarcha / o.tTurno) * R * C : null };
global.set('scada', scada);

node.status({ fill: enMarcha ? 'green' : 'yellow', shape: 'dot',
              text: oee !== null ? `OEE ${(oee * 100).toFixed(1)} %` : 'acumulando datos' });

const graficaOee = inicioTurno ? [vaciar] : [];
if (oee !== null && ahora - o.ultimoPunto >= 10000) {
    o.ultimoPunto = ahora;
    graficaOee.push({ topic: 'OEE', payload: +(oee * 100).toFixed(1) });
}

const graficaPlan = inicioTurno ? [vaciar] : [];
if (inicioTurno || ahora - o.ultimoPlan >= 5000) {
    o.ultimoPlan = ahora;
    graficaPlan.push(
        { topic: 'Real · piezas buenas', payload: o.buenas },
        { topic: `Plan · 1 pieza cada ${cfg.caso.cicloMetaS.toFixed(1).replace('.', ',')} s`, payload: +(base / ideal).toFixed(2) }
    );
}
return [evento, graficaOee.length ? graficaOee : null, graficaPlan.length ? graficaPlan : null];
