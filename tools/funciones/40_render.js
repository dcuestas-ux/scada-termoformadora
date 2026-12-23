// Vista para el panel: tarjetas por sistema, barra de comunicaciones, sinóptico e indicadores.
// Salidas: 1 tarjeta NX · 2 tarjeta ABB · 3 barra de comunicaciones · 4 sinóptico · 5 indicadores
//          6 OEE de la línea · 7 línea de tiempo del turno · 8 inspección E18 (página Calidad)
//          9 pérdidas de producción del turno (cascada en vivo, página Turno) · 10 ritmo de producción · 11 acciones del turno
//          12 página Alarmas (activas, suprimidas e indicadores ISA-18.2)
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
const seg = (t) => Math.max(0, Math.round((ahora - t) / 1000));

function vista(sis) {
    const s = scada[sis];
    let enlace;
    if (s.online === false) enlace = 'DESCONECTADO';
    else if (!(s.ultimo && ahora - s.ultimo < cfg.sinSenalMs)) enlace = 'SIN_SENAL';      // aunque haya anunciado su conexión
    else enlace = s.online === true ? 'EN_LINEA' : 'ACTIVO';
    const tags = Object.entries(s.tags)
        .filter(([nombre, t]) => !(cfg.tagsOcultos || []).includes(nombre) && !(nombre === 'ensayo' && t.v === false))
        .map(([nombre, t]) => ({ nombre, valor: t.v, haceS: seg(t.ts), guardado: !!t.guardado }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre));
    return {
        sis, nombre: s.nombre, estado: s.estado || 'SIN_DATO', enlace,
        haceS: s.ultimo ? seg(s.ultimo) : null, tags, guardado: !!s.soloGuardado,
        comando: s.comando ? Object.assign({}, s.comando, { haceS: seg(s.comando.t0) }) : null,
        permisivo: sis === 'abb' ? !!scada.permisivo : undefined      // solo ABB: lo dibuja el interruptor de su tarjeta
    };
}
// inicio de sesión: quién tiene sesión (por conexión) y el aviso reciente de cada pantalla
const control = (() => {
    const m = global.get('acceso'), A = scada.acceso;
    const est = m ? m.estado() : { activo: false, error: null };
    if (!est.activo || !A) return { activo: false, error: null, sesiones: {}, avisos: {} };
    const sesiones = {}, avisos = {};
    for (const [k, v] of Object.entries(A.sesiones)) if (ahora - v.ultima <= cfg.acceso.inactividadMin * 60000) sesiones[k] = { nombre: v.nombre, rol: v.rol };
    for (const [k, v] of Object.entries(A.avisos)) if (ahora - v.ts < 7000) avisos[k] = v;
    return { activo: true, error: est.error, sesiones, avisos };
})();
const nx = vista('nx');
const abb = vista('abb');
const valor = (sis, clave) => {
    const t = scada[sis].tags[cfg.mapa[sis][clave]];
    return t ? t.v : null;
};

// Indicadores del caso
const k = scada.kpi;
const caso = cfg.caso;
const cargadas = valor(scada.fuente || 'abb', 'cargadas');   // P2 si publica el contador; si no, P1
const fallidas = valor('abb', 'fallidas');
const intentos = (typeof cargadas === 'number' ? cargadas : 0) + (typeof fallidas === 'number' ? fallidas : 0);
// Sin cargas en 3 ciclos (mínimo 20 s), la línea no está cargando: el ciclo medido deja de ser actual
const vigente = k.ciclo && k.ultimaCarga && (ahora - k.ultimaCarga) < Math.max(20000, 3000 * k.ciclo);
const indicadores = {
    ciclo: vigente ? +k.ciclo.toFixed(2) : null,
    cicloUltimo: k.ciclo ? +k.ciclo.toFixed(2) : null,
    piezasHora: vigente ? Math.round(3600 / k.ciclo) : null,
    mejoraManual: vigente ? Math.round((1 - k.ciclo / caso.cicloManualS) * 100) : null,
    cargadas, fallidas,
    pctFallidas: (typeof fallidas === 'number' && intentos) ? +(100 * fallidas / intentos).toFixed(1) : null,
    haceUltimaS: k.ultimaCarga ? seg(k.ultimaCarga) : null,
    meta: caso.cicloMetaS, manual: caso.cicloManualS
};

const sinoptico = {
    receta: scada.orden && scada.espec && scada.espec.datos && scada.espec.datos.orden ? {
        producto: scada.espec.datos.producto_id, lote: scada.espec.datos.lote, minimo: scada.espec.datos.peso_minimo_g,
        nx: scada.espec.nx ? scada.espec.nx.estado : null, abb: scada.espec.abb ? scada.espec.abb.estado : null } : null,
    linea: { acoplada: !!scada.permisivo, arrancando: !!(scada.linea && scada.linea.fase) || !!(scada.auto && scada.auto.fase) },
    nx: { estado: nx.estado, enlace: nx.enlace, banda: valor('nx', 'banda'),
          piezaEnToma: valor('nx', 'piezaEnToma'), entrada: valor('nx', 'entrada'),
          posicion: valor('nx', 'posicion'), pasoRobot: valor('nx', 'pasoRobot'), pasoE16: valor('nx', 'pasoE16'),
          // aguas abajo de la termoformadora (lo que P1 ya publica): transferencia, inspección E18 y encajado
          transferencia: valor('nx', 'transferencia'), etapaTransferencia: scada.nx.etapaTransferencia, pasoE18: valor('nx', 'pasoE18'),
          conformes: valor('nx', 'conformes') },
    insp: (scada.insp && scada.insp.lista[0]) || null,     // última pieza inspeccionada
    // miniatura del peso en el tiempo (los últimos 20 min a ritmo normal)
    tend: (() => { const T = scada.insp && scada.insp.stats && scada.insp.stats.tend; return T ? Object.assign({}, T.base ? { base: T.base } : { base: null }, { puntos: T.puntos.slice(-40).map(x => ({ ts: x.ts, media: x.media })) }) : null; })(),
    minimoG: cfg.inspeccion.minimoG, objetivoG: scada.orden && typeof scada.orden.pesoObj === 'number' ? scada.orden.pesoObj : null,
    abb: { estado: abb.estado, enlace: abb.enlace, programa: valor('abb', 'programa'),
           piezaTomada: valor('abb', 'piezaTomada'), cavidadLlena: valor('abb', 'cavidadLlena'),
           cargadas },
    cavidades: caso.cavidades,
    // Tiempo desde que llegó la pieza (no desde que saltó la alarma), igual que en la barra de alarmas
    esperaS: (() => { const a = scada.alarmas['linea.espera'] || (scada.alarmasOcultas || {})['linea.espera'];      // suprimirla no cambia lo que pasa en la planta
        return a && a.esperaDesde ? seg(a.esperaDesde) : null; })(),
    ciclo: indicadores.ciclo
};

// OEE acumulado del turno (lo calcula «OEE de la línea»; aquí solo se presenta)
const o = scada.oee;
const r = o && o.calculo;
const ref = cfg.caso.oeeRef;
const oee = {
    iniciado: !!(o && o.inicio),
    enMarcha: r ? r.enMarcha : false,
    D: r ? r.D : null, R: r ? r.R : null, C: r ? r.C : null, oee: r ? r.oee : null,
    turnoS: o ? Math.round(o.tTurno / 1000) : 0,
    porPrograma: !!(r && r.porPrograma), programadoAhora: !!(r && r.programadoAhora),
    paroProgAhora: !!(r && r.estadoPrograma === 'PARO_PROG'), paroProgS: o ? Math.round((o.tParoProg || 0) / 1000) : 0,
    progS: o ? Math.round((r && r.porPrograma ? (o.tProg || 0) : Math.max(0, o.tTurno - (o.tParoProg || 0))) / 1000) : 0,
    utilizacion: r ? r.utilizacion : null, oeeTurno: r ? r.oeeTurno : null,
    maxTurnoS: cfg.turno ? cfg.turno.maxS : 25200,
    marchaS: o ? Math.round(o.tMarcha / 1000) : 0,
    buenas: o ? o.buenas : 0, malas: o ? o.malas : 0,
    origen: r ? r.origen : null,                  // 'inspeccion' (E18 de P1) o 'robot' (tomas fallidas de P2)
    cicloIdeal: cfg.caso.cicloMetaS,
    refManual: ref.disponibilidad * ref.rendManual * ref.calidad,
    refRobot: ref.disponibilidad * ref.rendRobot * ref.calidad,
    // último cierre de turno (lo guarda el informe): para el enlace a /informe/turno
    ultimoCierre: (() => {
        const i = global.get('ultimoInforme');
        if (i) return { id: i.id, ts: i.ts, pdf: i.pdf === true };
        const inf = global.get('informes');                    // tras reiniciar el SCADA: el último turno archivado
        const l = inf ? [inf.ultimo ? inf.ultimo() : inf.listar(1)[0]].filter(Boolean) : [];
        return l.length ? { id: l[0].id, ts: new Date(l[0].fin).getTime(), pdf: inf.tienePdf(l[0].id) } : null;
    })(),
    correo: !!(global.get('correo') || {}).habilitado,
    // orden de producción del MES: piezas buenas desde que llegó, lote en curso y proyección al final de la ventana
    orden: (() => {
        const d = scada.orden;
        if (!d) return null;
        const proc = (d.procesadas !== undefined ? d.procesadas : d.producido + d.rechazadas);                      // piezas del lote consumidas (buenas + rechazadas)
        const ritmo = d.tInicioReal && d.producido > 0 ? d.producido / Math.max(1, ahora - d.tInicioReal) : 0;     // buenas por ms
        const proy = d.fin && ritmo > 0 && d.fin > ahora && !d.cumplidaTs ? Math.round(d.producido + ritmo * (d.fin - ahora)) : null;
        return { id: d.id, meta: d.meta, producido: d.producido, procesadas: proc, buenas: d.producido, rechazadas: d.rechazadas, avance: d.meta ? d.producido / d.meta : 0, proyeccion: proy,
                 riesgo: proy !== null && proy < d.meta * 0.98, cumplida: !!d.cumplidaTs, excedente: Math.max(0, d.producido - d.meta),
                 lote: Math.min(d.idxLote + 1, d.lotes.length), lotes: d.lotes.length, avisos: d.avisos || [], pendienteCiclo: d.pendienteCiclo || null };
    })(),
    cola: (scada.cola || []).map(x => ({ id: x.id, meta: x.meta, prioridad: x.prioridad })),
    mesAck: (() => {            // ¿el MES acusó recibo del último registro de turno?
        const i = global.get('ultimoInforme');
        const inf = global.get('informes');
        const acks = global.get('mesAcks') || {};
        if (i) return acks[i.id] || null;
        const l = inf ? [inf.ultimo ? inf.ultimo() : inf.listar(1)[0]].filter(Boolean) : [];
        return l.length && l[0].mes_ack ? Date.parse(l[0].mes_ack) : null;
    })()
};

// Línea de tiempo del turno (la arma «Historial de estados»; aquí solo se presenta)
const h = scada.historial;
const lineaDeTiempo = {
    inicio: h ? h.inicio : null, ahora,
    filas: h ? ((r && r.porPrograma) || (o && o.tParoProg > 0) ? [{ clave: 'programa', nombre: 'Programa',
        segmentos: r && r.porPrograma ? (h.filas.programa || []) : (h.filas.programa || []).map(s => s.estado === 'SIN_PROGRAMA' ? Object.assign({}, s, { estado: 'PROGRAMADO' }) : s) }] : []).concat([
        { clave: 'linea', nombre: 'Línea', segmentos: h.filas.linea },
        { clave: 'nx', nombre: 'Banda NX', segmentos: h.filas.nx },
        { clave: 'abb', nombre: 'Robot ABB', segmentos: h.filas.abb }
    ]) : []
};

// Inspección E18 (peso y metal): la arman los traductores de P1; aquí solo se presenta
const I = scada.insp || { lista: [], causas: {} };
const conf = valor('nx', 'conformes');
const rech = valor('nx', 'rechazadas');
const totalInsp = (typeof conf === 'number' ? conf : 0) + (typeof rech === 'number' ? rech : 0);
// Capacidad del peso frente al mínimo (Cpk inferior). Mismo cálculo que el registro del turno; con menos de 30 piezas es solo indicativo
const Phi = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
const Es = I.stats;
const peso = Es && Es.n ? (() => {
    const LSL = cfg.inspeccion.minimoG, medio = Es.suma / Es.n;
    const desv = Es.n > 1 ? Math.sqrt(Math.max(0, (Es.suma2 - Es.n * medio * medio) / (Es.n - 1))) : null;
    const capaz = desv !== null && desv > 0;
    return { n: Es.n, medio: +medio.toFixed(1), desv: desv === null ? null : +desv.toFixed(1), min: Es.min, max: Es.max, lsl: LSL,
             bajo: Es.bajo || 0,
             cpk: capaz ? +((medio - LSL) / (3 * desv)).toFixed(2) : null,
             pctEsperado: capaz ? +(100 * Phi((LSL - medio) / desv)).toFixed(1) : null,
             objetivo: capaz ? +(LSL + 4 * desv).toFixed(1) : null,
             bins: Object.keys(Es.bins || {}).map(Number).sort((a, b) => a - b).map(b => ({ desde: b, n: Es.bins[b] })) };
})() : null;
// ── peso en el tiempo ──
const tendencia = (() => {
    const C = cfg.inspeccion.tendencia;
    const T = (I.stats && I.stats.tend) || { grupo: [], puntos: [], base: null };
    const B = T.base, ultimos = T.puntos.slice(-120);
    let estado = 'CALCULANDO';
    if (B) {
        const ult = T.puntos[T.puntos.length - 1];
        const cola = T.puntos.slice(-C.corrida);
        if (ult.media < B.desde) estado = 'BAJO';
        else if (ult.media > B.hasta) estado = 'ALTO';
        else if (cola.length === C.corrida && cola.every(x => x.media < B.centro)) estado = 'DESPLAZADO_BAJO';
        else if (cola.length === C.corrida && cola.every(x => x.media > B.centro)) estado = 'DESPLAZADO_ALTO';
        else estado = 'ESTABLE';
    }
    return { estado, base: B ? { centro: B.centro, desde: B.desde, hasta: B.hasta, piezas: B.piezas } : null,
             puntos: ultimos.map(x => ({ ts: x.ts, media: x.media, bajo: x.bajo })),
             grupo: C.grupo, corrida: C.corrida, piezas: T.puntos.length * C.grupo + T.grupo.length, necesarias: C.base * C.grupo,
             minimo: cfg.inspeccion.minimoG, objetivo: scada.orden && typeof scada.orden.pesoObj === 'number' ? scada.orden.pesoObj : null };
})();

sinoptico.estadoPeso = tendencia.estado;

const inspeccion = {
    tendencia,
    peso,
    hora: ahora, enlace: nx.enlace, minimo: cfg.inspeccion.minimoG,
    ultima: I.lista[0] || null, lista: I.lista.slice(0, 12), causas: I.causas,
    conformes: conf, rechazadas: rech,
    calidad: (typeof conf === 'number' && typeof rech === 'number' && totalInsp > 0) ? conf / totalInsp : null,
    pendiente: valor('nx', 'rechazoPendiente')
};

// Pérdidas de producción del turno, en piezas: posibles (turno a ciclo ideal) − paros − velocidad − rechazos = buenas
const baseMs = o ? (r && r.porPrograma ? (o.tProg || 0) : Math.max(0, o.tTurno - (o.tParoProg || 0))) : 0;
const teorico = baseMs ? baseMs / (cfg.caso.cicloMetaS * 1000) : 0;
const pPar = r && r.D !== null && r.D !== undefined ? teorico * (1 - r.D) : 0;
const pRech = o ? o.malas : 0, pBuenas = o ? o.buenas : 0;
const pVel = Math.max(0, teorico - pPar - pRech - pBuenas);
const perdidas = { iniciado: !!(o && o.inicio), porPrograma: !!(r && r.porPrograma), teorico: Math.round(teorico), paros: Math.round(pPar), velocidad: Math.round(pVel),
                   rechazos: pRech, buenas: pBuenas, ideal: cfg.caso.cicloMetaS, origen: o && r ? r.origen : null };

// Ritmo de producción: piezas buenas por minuto (12 minutos), frente al ideal y al ritmo que pide la orden del MES
const mapaR = {};
for (const b of (scada.ritmo || [])) mapaR[b.t] = b.n;
const minAhora = Math.floor(ahora / 60000) * 60000;
const barrasR = [];
for (let i = 11; i >= 0; i--) { const t = minAhora - i * 60000; barrasR.push({ t, n: mapaR[t] || 0, parcial: i === 0 }); }
const ventana = o && o.inicio ? Math.min(5 * 60000, ahora - o.inicio) : 0;
let en5 = 0;
for (const b of (scada.ritmo || [])) if (b.t + 60000 > ahora - 5 * 60000) en5 += b.n;
const actualR = ventana >= 30000 ? en5 / (ventana / 60000) : 0;
const idealR = 60 / cfg.caso.cicloMetaS;
const dOrd = scada.orden;
const restanteR = dOrd ? Math.max(0, dOrd.meta - dOrd.producido) : 0;          // lo que falta en piezas buenas
const minsFin = dOrd && dOrd.fin ? (dOrd.fin - ahora) / 60000 : null;
const etaR = dOrd && actualR > 0 ? restanteR / actualR : null;
const ritmo = {
    iniciado: !!(o && o.inicio), barras: barrasR, actual: +actualR.toFixed(1), ideal: +idealR.toFixed(1),
    requerido: dOrd && restanteR > 0 && minsFin !== null && minsFin > 0 ? +(restanteR / minsFin).toFixed(1) : null,
    etaMin: etaR, minsHastaFin: minsFin, restante: restanteR, orden: !!dOrd,
    llega: etaR !== null && minsFin !== null ? etaR <= minsFin : null
};

return [
    { payload: nx },
    { payload: abb },
    { payload: { broker: scada.broker.conectado, internet: !!cfg.brokerInternet, nx: nx.enlace, abb: abb.enlace,
                 alarmas: Object.values(scada.alarmas), permisivo: scada.permisivo, hora: ahora,
                 suprimidas: (scada.supresiones || []).filter(s => s.fin === null).length,
                 acceso: control,
                 sim: !!global.get('simulador'),
                 solicitud: scada.solicitud || null,
                 // paro programado en curso (franja informativa con «Terminar»)
                 paroProg: scada.paroProg ? { id: scada.paroProg.id, nombre: scada.paroProg.nombre, motivo: scada.paroProg.motivo, origen: scada.paroProg.origen, desde: scada.paroProg.inicio, hasta: scada.paroProg.finPrevisto } : null,
                 // modo automático de órdenes: interruptor y, si hay una cuenta regresiva o un caso especial, qué decidir
                 auto: (() => {
                     const A = scada.auto, disponible = !!cfg.modoAutomatico; if (!A) return { disponible, activo: false, pendiente: null };
                     const p = A.pendiente;
                     return { disponible, activo: !!A.activo, pendiente: p ? { tipo: p.tipo, id: p.id, motivos: p.motivos || [], siguiente: p.sigue || null, motivoParo: p.motivoParo || null,
                         hora: p.tipo === 'HORA' && scada.orden ? scada.orden.inicio : null, restanteS: p.vence ? Math.max(0, Math.ceil((p.vence - ahora) / 1000)) : null } : null };
                 })(),
                 // orden cumplida: el operador decide si la despacha (cierra) o sigue (con el modo automático lo anuncia su propia franja)
                 ordenCumplida: scada.orden && scada.orden.cumplidaTs && !scada.orden.avisoDescartado && !(scada.auto && scada.auto.activo)
                     ? { id: scada.orden.id, producido: (scada.orden.procesadas !== undefined ? scada.orden.procesadas : scada.orden.producido + scada.orden.rechazadas), buenas: scada.orden.producido, rechazadas: scada.orden.rechazadas, meta: scada.orden.meta,
                         excedente: Math.max(0, scada.orden.producido - scada.orden.meta),
                         duracionS: Math.round((scada.orden.cumplidaTs - scada.orden.tInicioReal) / 1000),
                         otroProducto: scada.cola && scada.cola[0] && scada.cola[0].claveProducto && scada.orden.claveProducto && scada.cola[0].claveProducto !== scada.orden.claveProducto ? scada.cola[0].producto : null } : null } },
    { payload: sinoptico },
    { payload: indicadores },
    { payload: oee },
    { payload: lineaDeTiempo },
    { payload: inspeccion },
    { payload: perdidas },
    { payload: ritmo },
    // acciones del turno: quién es el responsable (se muestra y se propone al cerrar)
    { payload: { datos: global.get('datosTurno') || { responsable: '', trabajadores: '' }, iniciado: !!(o && o.inicio),
                 paroProg: scada.paroProg ? { nombre: scada.paroProg.nombre, hasta: scada.paroProg.finPrevisto } : null,
                 parosMes: (scada.parosProg || []).slice(0, 1).map(x => ({ tipo: x.tipo, inicio: x.inicio })),
                 enFalla: scada.nx.estado === 'FALLA' || scada.abb.estado === 'FALLA' } },
    { payload: {
        ahora,
        activas: Object.values(scada.alarmas),
        suprimidas: (scada.supresiones || []).filter(s => s.fin === null).map(s => ({
            clave: s.clave, sistema: s.sistema, mensaje: s.mensaje, prioridad: s.prioridad, motivo: s.motivoTexto, detalle: s.detalle, por: s.por, desde: s.desde,
            restanteS: Math.max(0, Math.round((s.vence - ahora) / 1000)), activa: !!(scada.alarmasOcultas || {})[s.clave], ocultadas: s.ocultadas || 0 })),
        supresionesTurno: (scada.supresiones || []).length,
        stats: scada.alarmasStats || null,
        ref: cfg.alarmas.ref, obsoletaS: cfg.alarmas.obsoletaS,
        opciones: cfg.alarmas.supresion,
        responsable: (global.get('datosTurno') || {}).responsable || '',
        acceso: { activo: control.activo, sesiones: control.sesiones }
    } }
];
