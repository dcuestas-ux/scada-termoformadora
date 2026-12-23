// Cada segundo: vence los comandos sin respuesta, evalúa las alarmas y refresca el panel.
// Incluye el paro programado que se pasó de su tiempo con la línea todavía parada y trabajo pendiente.
// Salidas: 1 refrescar panel · 2 eventos de bitácora (alarmas que aparecen o se normalizan)
// Además aplica las SUPRESIONES del operador y lleva el REGISTRO DE ALARMAS del que salen los indicadores ISA-18.2.
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
const activas = {};
// Cada alarma lleva PRIORIDAD (ALTA · MEDIA · BAJA) y estado de RECONOCIMIENTO, como pide la ISA-18.2: el operador la
// reconoce una vez, y sigue activa hasta que la condición vuelve a lo normal.
const ocultasAntes = scada.alarmasOcultas || {};
// la ficha del tipo de alarma, con las líneas propias del equipo y su nombre
const fichaDe = (tipo, sis) => {
    const base = cfg.alarmas.fichas && cfg.alarmas.fichas[tipo];
    if (!base) return null;
    const f = Object.assign({}, base, base.porSistema && base.porSistema[sis]);
    const nombre = (cfg.alarmas.equipos || {})[sis] || 'el equipo';
    const poner = (x) => { const t = x.replace(/\{equipo\}/g, nombre); return t.charAt(0).toUpperCase() + t.slice(1); };
    return { cuando: f.cuando, porque: f.porque, causas: f.causas.map(poner), consecuencia: poner(f.consecuencia), accion: f.accion.map(poner) };
};
const alarma = (clave, sistema, mensaje, prioridad, tipo, sis) => {
    const previa = scada.alarmas[clave];
    activas[clave] = { clave, sistema, mensaje, prioridad, tipo, ficha: fichaDe(tipo, sis), desde: previa ? previa.desde : ahora,
                       reconocida: previa && previa.prioridad === prioridad ? !!previa.reconocida : false,
                       reconocidaTs: previa && previa.prioridad === prioridad ? previa.reconocidaTs || null : null };
};

if (!scada.broker.conectado) alarma('broker', 'SCADA', 'Sin conexión con el broker MQTT', 'ALTA', 'broker');

for (const sis of ['nx', 'abb']) {
    const s = scada[sis];
    const E = sis.toUpperCase();

    // Confirmación de comando: ¿el sistema cambió de estado dentro del plazo?
    const plazo = sis === 'abb' && cfg.brokerInternet ? cfg.timeoutAbbInternetMs : cfg.timeoutComandoMs;
    const c = s.comando;
    if (c && c.estado === 'ENVIADO' && ahora - c.t0 > plazo) {
        c.estado = 'SIN_RESPUESTA';
        c.detalle = `sin confirmación de ${c.esperado} en ${plazo / 1000} s`;
    }
    if (c && c.estado === 'SIN_RESPUESTA') {
        alarma(`${sis}.comando`, E, `${c.cmd} sin respuesta observable: ${c.detalle}`, 'ALTA', 'comando', sis);
    }

    // Enlace con el portátil
    // Que el equipo haya anunciado su conexión no basta: puede seguir conectado al broker y haber dejado de leer su
    // equipo. Sin datos recientes es «sin señal», igual que para el OEE y el modo automático.
    if (s.online === false) {
        alarma(`${sis}.enlace`, E, 'Equipo desconectado (sin señal)', 'ALTA', 'enlace_desconectado', sis);
    } else if (ahora - (s.ultimo || scada.arranque) > cfg.sinSenalMs) {
        alarma(`${sis}.enlace`, E, s.online === true ? 'Sin señal: sigue conectado al broker pero no envía datos' : 'Sin señal: no llegan datos', 'ALTA', s.online === true ? 'enlace_mudo' : 'enlace_sin_datos', sis);
    }

    if (s.estado === 'FALLA') alarma(`${sis}.falla`, E, 'El sistema reporta FALLA', 'ALTA', 'falla', sis);
    // el flujo de ejemplo de P2 puede inventar datos para probar la conexión: que nunca pasen por reales
    if (s.tags.ensayo && s.tags.ensayo.v === true) alarma(`${sis}.ensayo`, E, 'Modo ENSAYO: los datos de este equipo son inventados', 'BAJA', 'ensayo', sis);

    // Alarma de proceso: la pieza espera al robot en la zona de toma (la línea se acumula). Solo con la línea EN MARCHA y
    // comunicada: con la línea detenida (parada, paro programado, orden cumplida) una pieza quieta es lo normal, y avisar
    // sería una falsa alarma. El tiempo cuenta desde lo último que pase: que llegue la pieza o que la línea vuelva a andar.
    const toma = sis === 'nx' && cfg.mapa ? s.tags[cfg.mapa.nx.piezaEnToma] : null;
    const trabajando = s.estado === 'EN_MARCHA' && s.online !== false && !!s.ultimo && ahora - s.ultimo <= cfg.sinSenalMs;
    if (toma && toma.v === true && trabajando) {
        const desde = Math.max(toma.desde, s.estadoTs || 0);
        if (ahora - desde > cfg.esperaTomaMs) {
            alarma('linea.espera', 'LÍNEA', `Pieza esperando al robot en la zona de toma hace ${Math.round((ahora - desde) / 1000)} s`, 'MEDIA', 'espera_toma', 'abb');
            activas['linea.espera'].esperaDesde = desde;             // el sinóptico muestra el mismo tiempo
        }
    }

    // En marcha, pero sin datos nuevos
    const tiempos = Object.values(s.tags).map(t => t.ts);
    if (cfg.vigilarCongelados && s.estado === 'EN_MARCHA' && tiempos.length) {
        const ultimo = Math.max(s.estadoTs || 0, ...tiempos);
        if (ahora - ultimo > cfg.datosCongeladosMs) {
            alarma(`${sis}.congelado`, E, 'En marcha pero sin datos nuevos', 'MEDIA', 'congelado', sis);
        }
    }
}

// La orden bajó a los equipos y uno muestra que está haciendo otra cosa (lo juzga «La orden baja a los equipos»)
if (scada.orden && scada.espec) {
    for (const sis of ['nx', 'abb']) {
        const s = scada[sis], e = scada.espec[sis];
        if (!e || e.estado !== 'DISTINTO' || s.online === false || !(s.ultimo && ahora - s.ultimo < cfg.sinSenalMs)) continue;
        const partes = [], c = e.campos;
        if (c.peso_minimo_g && c.peso_minimo_g.estado === 'DISTINTO') partes.push(`rechaza por debajo de ${c.peso_minimo_g.aplicado} g y la orden pide ${c.peso_minimo_g.enviado} g`);
        if (c.lote && c.lote.estado === 'DISTINTO') partes.push(`marca las piezas con el lote ${c.lote.aplicado} y el vigente es ${c.lote.enviado}`);
        if (c.producto_id && c.producto_id.estado === 'DISTINTO') partes.push(`usa el producto ${c.producto_id.aplicado} y la orden es ${c.producto_id.enviado}`);
        alarma(`espec.${sis}`, sis.toUpperCase(), 'No está aplicando la orden: ' + partes.join('; '), 'MEDIA', 'especificacion', sis);
    }
}

// Paro programado vencido: la línea sigue parada y hay una orden esperando
if (scada.ppVencido) {
    const o2 = scada.orden;
    if ((scada.nx.estado === 'EN_MARCHA' && scada.abb.estado === 'EN_MARCHA') || !o2 || o2.cumplidaTs || scada.paroProg) scada.ppVencido = null;
    else if (ahora - scada.ppVencido.desde > 30000) alarma('paro.vencido', 'SCADA', `Terminó el paro programado «${scada.ppVencido.nombre}» y la línea sigue parada`, 'MEDIA', 'paro_vencido');
}

// Límite del turno (7 h): aviso 30 min antes y alarma al pasarlo
if (scada.oee && scada.oee.inicio && cfg.turno) {
    const edad = (ahora - scada.oee.inicio) / 1000;
    const h = (s) => { const hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60); return `${hh} h ${mm} min`; };
    if (edad >= cfg.turno.maxS) alarma('turno.limite', 'TURNO', `El turno lleva ${h(edad)} y pasó el límite de ${cfg.turno.maxS / 3600} h: hay que cerrarlo`, 'ALTA', 'turno_pasado');
    else if (edad >= cfg.turno.maxS - cfg.turno.avisoS) alarma('turno.limite', 'TURNO', `Al turno le quedan ${Math.ceil((cfg.turno.maxS - edad) / 60)} min para el límite de ${cfg.turno.maxS / 3600} h`, 'BAJA', 'turno_aviso');
}

const eventos = [];
const AL = cfg.alarmas;
const titulo = (m) => String(m).replace(/ hace \d+ s$/, '');    // en los resúmenes sobra el cronómetro del mensaje
const supresiones = scada.supresiones || (scada.supresiones = []);
const reg = scada.regAlarmas || (scada.regAlarmas = { turno: null, lista: [] });

// 1 · registro: el reconocimiento queda anotado en la activación abierta
const abierta = {};
for (const e of reg.lista) if (e.fin === null) abierta[e.clave] = e;
for (const a of Object.values(scada.alarmas)) {
    if (a.reconocidaTs && abierta[a.clave] && !abierta[a.clave].reconocidaTs) abierta[a.clave].reconocidaTs = a.reconocidaTs;
}

// 2 · turno nuevo: el registro es del turno; lo que sigue activo pasa como heredado y no se vuelve a contar
const inicioTurno = scada.oee && scada.oee.inicio;
if (inicioTurno && reg.turno !== inicioTurno) {
    if (reg.turno !== null) {
        reg.lista = reg.lista.filter(e => e.fin === null);
        scada.supresiones = supresiones.filter(s => s.fin === null);
    }
    for (const e of reg.lista) if (e.inicio < inicioTurno - 2000) e.heredada = true;
    reg.turno = inicioTurno;
}

// 3 · supresiones: terminan por tiempo, o solas si la alarma sube a ALTA (una ALTA nunca queda escondida)
const suprimidas = {};
for (const s of scada.supresiones) {
    if (s.fin !== null) continue;
    const sube = activas[s.clave] && activas[s.clave].prioridad === 'ALTA';
    if (sube || ahora >= s.vence) {
        s.fin = ahora; s.finPor = sube ? 'ESCALADA' : 'VENCIDA';
        eventos.push({ sistema: s.sistema, tipo: 'OPERACIÓN', mensaje: sube
            ? `Fin de la supresión: la alarma subió a prioridad ALTA · ${activas[s.clave].mensaje}`
            : `Fin de la supresión (tiempo cumplido)${activas[s.clave] ? ' y la causa sigue' : ''} · ${s.mensaje}` });
    } else suprimidas[s.clave] = s;
}

const visibles = {}, ocultas = {};
for (const k of Object.keys(activas)) {
    if (suprimidas[k]) {
        const antes = ocultasAntes[k];
        if (antes) activas[k].desde = antes.desde;
        ocultas[k] = activas[k];
        suprimidas[k].mensaje = titulo(activas[k].mensaje);
    } else visibles[k] = activas[k];
}

// 4 · registro de activaciones: una entrada por cada vez que la alarma aparece. Pasar de anunciada a suprimida
// (o volver) parte la entrada. Al suprimirla se marca «continuacion» (ya había sonado: no cuenta otra vez). Al volver
// de una supresión se marca «reanunciada»: suena de nuevo (cuenta como anunciada), pero la causa no se activó otra vez.
for (const k of new Set(Object.keys(abierta).concat(Object.keys(activas)))) {
    const e = abierta[k], a = activas[k], oculta = !!ocultas[k];
    if (e && a && e.suprimida === oculta && e.prioridad === a.prioridad) { e.mensaje = a.mensaje; e.tipo = a.tipo; e.ficha = a.ficha; continue; }
    if (e) { e.fin = ahora; e.cerradaPor = a ? 'CAMBIO' : 'NORMAL'; }
    if (!a) continue;
    const mismaCondicion = !!e && e.prioridad === a.prioridad;
    const continuacion = mismaCondicion && oculta, reanunciada = mismaCondicion && !oculta;
    reg.lista.push({ clave: k, sistema: a.sistema, mensaje: a.mensaje, prioridad: a.prioridad, tipo: a.tipo, ficha: a.ficha, inicio: ahora, fin: null,
                     reconocidaTs: null, suprimida: oculta, continuacion, reanunciada, heredada: false, cerradaPor: null });
    if (oculta && !continuacion && suprimidas[k]) suprimidas[k].ocultadas = (suprimidas[k].ocultadas || 0) + 1;
}
if (reg.lista.length > 3000) reg.lista.splice(0, reg.lista.length - 3000);

for (const k of Object.keys(visibles)) {
    if (!scada.alarmas[k]) eventos.push({ sistema: visibles[k].sistema, tipo: 'ALARMA', mensaje: `Activa · [${visibles[k].prioridad}] ${visibles[k].mensaje}` });
    else if (scada.alarmas[k].prioridad !== visibles[k].prioridad) eventos.push({ sistema: visibles[k].sistema, tipo: 'ALARMA', mensaje: `Escala a [${visibles[k].prioridad}] · ${visibles[k].mensaje}` });
}
for (const k of Object.keys(scada.alarmas)) {
    if (!activas[k]) eventos.push({ sistema: scada.alarmas[k].sistema, tipo: 'NORMAL', mensaje: `Normalizada · ${scada.alarmas[k].mensaje}` });
}
scada.alarmas = visibles;
scada.alarmasOcultas = ocultas;

// 5 · indicadores de desempeño del sistema de alarmas (ISA-18.2 / EEMUA 191) sobre el turno en curso
const desde = reg.turno || scada.arranque;
const ventanaS = Math.max(0, (ahora - desde) / 1000);
const delTurno = reg.lista.filter(e => !e.heredada && !e.continuacion);
const anunciadas = delTurno.filter(e => !e.suprimida);                    // veces que algo sonó
const nuevas = delTurno.filter(e => !e.reanunciada);                      // veces que la causa apareció
const r1 = (x) => +x.toFixed(1);
const maximoEnVentana = (tiempos, ms) => {
    let max = 0, j = 0;
    for (let n = 0; n < tiempos.length; n++) { while (tiempos[n] - tiempos[j] >= ms) j++; max = Math.max(max, n - j + 1); }
    return max;
};
const instantes = anunciadas.map(e => e.inicio).sort((x, y) => x - y);
const periodos = Math.max(1, Math.ceil(ventanaS / 600));
const porPeriodo = {};
for (const t of instantes) { const p = Math.floor((t - desde) / 600000); porPeriodo[p] = (porPeriodo[p] || 0) + 1; }
const porClave = {};
for (const e of nuevas) {
    const g = porClave[e.clave] || (porClave[e.clave] = { clave: e.clave, sistema: e.sistema, mensaje: e.mensaje, prioridad: e.prioridad, veces: 0, suprimidas: 0, instantes: [] });
    g.ficha = e.ficha;
    g.veces++; if (e.suprimida) g.suprimidas++;
    g.mensaje = titulo(e.mensaje); g.prioridad = e.prioridad; g.instantes.push(e.inicio);
}
const grupos = Object.values(porClave).sort((x, y) => y.veces - x.veces);
// fichas de lo que sonó en el turno (para el informe): una por alarma y tipo, las de mayor prioridad primero
const vistas = {};
for (const e of reg.lista) if (e.ficha) vistas[e.clave + '|' + e.tipo] = { clave: e.clave, sistema: e.sistema, mensaje: titulo(e.mensaje), prioridad: e.prioridad, ficha: e.ficha };
const rangoPrio = { ALTA: 1, MEDIA: 2, BAJA: 3 };
const fichasTurno = Object.values(vistas).sort((x, y) => rangoPrio[x.prioridad] - rangoPrio[y.prioridad]);
const repetitivas = grupos.map(g => ({ clave: g.clave, sistema: g.sistema, mensaje: g.mensaje, veces: g.veces,
        enVentana: maximoEnVentana(g.instantes.sort((x, y) => x - y), AL.repetitivaVentanaS * 1000) }))
    .filter(g => g.enVentana >= AL.repetitivaVeces);
const largas = {};
for (const e of reg.lista) {
    if (!e.suprimida && ((e.fin || ahora) - e.inicio) / 1000 >= AL.obsoletaS) {
        largas[e.clave] = { clave: e.clave, sistema: e.sistema, mensaje: titulo(e.mensaje), activa: e.fin === null, duracionS: Math.round(((e.fin || ahora) - e.inicio) / 1000) };
    }
}
const tiemposAck = anunciadas.filter(e => e.reconocidaTs).map(e => (e.reconocidaTs - e.inicio) / 1000).sort((x, y) => x - y);
const mediana = tiemposAck.length ? (tiemposAck[Math.floor((tiemposAck.length - 1) / 2)] + tiemposAck[Math.ceil((tiemposAck.length - 1) / 2)]) / 2 : null;
const porPrioridad = { ALTA: 0, MEDIA: 0, BAJA: 0 };
for (const e of anunciadas) porPrioridad[e.prioridad] = (porPrioridad[e.prioridad] || 0) + 1;
const por10min = anunciadas.length / Math.max(1, ventanaS / 600);      // en turnos de menos de 10 min no se extrapola
scada.alarmasStats = {
    desde, ventanaS: Math.round(ventanaS), indicativo: ventanaS < 1800,
    anunciadas: anunciadas.length, por10min: +por10min.toFixed(2), porHora: r1(por10min * 6),
    pico10min: maximoEnVentana(instantes, 600000),
    pctAvalancha: r1(100 * Object.values(porPeriodo).filter(n => n > 10).length / periodos),
    repetitivas, fugaces: nuevas.filter(e => e.cerradaPor === 'NORMAL' && (e.fin - e.inicio) / 1000 < AL.fugazS).length,
    obsoletas: Object.values(largas), porPrioridad,
    frecuentes: grupos.slice(0, 5).map(g => ({ clave: g.clave, sistema: g.sistema, mensaje: g.mensaje, prioridad: g.prioridad, veces: g.veces, suprimidas: g.suprimidas, ficha: g.ficha })),
    fichas: fichasTurno,
    reconocidas: tiemposAck.length,
    sinReconocer: anunciadas.filter(e => !e.reconocidaTs && e.fin !== null && e.cerradaPor === 'NORMAL').length,
    medianaReconocerS: mediana === null ? null : r1(mediana),
    ocultadas: nuevas.filter(e => e.suprimida).length
};

global.set('scada', scada);
const n = Object.keys(visibles).length, m = Object.keys(ocultas).length;
node.status({ fill: n ? 'red' : 'green', shape: 'dot', text: (n ? `${n} alarma(s) activa(s)` : 'sin alarmas') + (m ? ` · ${m} suprimida(s)` : '') });
return [{ payload: 'render' }, eventos.map(e => ({ payload: e }))];
