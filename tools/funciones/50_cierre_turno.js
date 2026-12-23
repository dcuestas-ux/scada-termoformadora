// Cierre de turno: arma el REGISTRO DEL TURNO (lo que el SCADA le entrega al MES, nivel 3 de ISA-95),
// lo publica y reinicia el turno. Se ejecuta solo tras confirmar en el panel.
// Salidas: 1 MQTT apm/mes/turno (retenido) · 2 informe (presentación: correo y página)
//          3 evento de bitácora · 4 «reiniciar» hacia el OEE (empieza un turno nuevo)
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const o = scada.oee;
if (!o || !o.inicio) {
    return [null, null, { payload: { sistema: 'SCADA', tipo: 'OPERACIÓN',
        mensaje: 'Cierre de turno: el turno todavía no ha empezado (espera un segundo)' } }, null];
}
const ahora = Date.now();
// Datos que escribe el operador al cerrar (entrada no confiable: se limpian y se acotan). Un cierre pedido por el MES
// no trae datos: se usan el responsable y los trabajadores guardados; las observaciones quedan vacías para escribirlas a mano.
const limpio = (t, n) => String(t === undefined || t === null ? '' : t).replace(/[\u0000-\u0009\u000b-\u001f<>]/g, ' ').trim().slice(0, n);
const entrada = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};
const guardados = global.get('datosTurno') || {};
const responsable = entrada.responsable !== undefined ? limpio(entrada.responsable, 60).replace(/\s+/g, ' ') : (guardados.responsable || '');
const listaTrab = (entrada.trabajadores !== undefined ? String(entrada.trabajadores) : (guardados.trabajadores || ''))
    .split(/[,;\n]/).map((x) => limpio(x, 60).replace(/\s+/g, ' ')).filter(Boolean).slice(0, 20);
const observaciones = limpio(entrada.observaciones, 800);
global.set('datosTurno', { responsable, trabajadores: listaTrab.join(', ') });   // para el turno siguiente
const r = o.calculo || {};
const ideal = cfg.caso.cicloMetaS;
const ref = cfg.caso.oeeRef;
const iso = (t) => new Date(t).toISOString();
const r4 = (x) => (x === null || x === undefined) ? null : +x.toFixed(4);
const porPrograma = !!r.porPrograma;
const tPP = o.tParoProg || 0;
const base = porPrograma ? (o.tProg || 0) : Math.max(0, o.tTurno - tPP);   // tiempo programado (o turno sin paros programados si no hay MES)
// paros programados del turno: los terminados dentro de él y el que siga en curso
const parosPlan = (scada.parosProgHist || []).filter(x => x.fin === null || x.fin >= o.inicio).map(x => ({
    id: x.id, tipo: x.tipo, nombre: x.nombre, origen: x.origen, motivo: x.motivo || '',
    inicio: iso(Math.max(x.inicio, o.inicio)), fin: iso(x.fin || ahora), previsto_min: x.previstoMin,
    duracion_s: Math.max(0, Math.round(((x.fin || ahora) - Math.max(x.inicio, o.inicio)) / 1000)),
    terminado_por: x.terminadoPor, excedio_lo_previsto: !!x.excedido, en_curso: x.fin === null
}));
const plan = base / (ideal * 1000);

// Paros por equipo, desde la línea de tiempo (tramos que no son «en marcha», de 2 s o más). Solo cuenta la parte que cae en
// tiempo programado: con la línea sin trabajo asignado, estar detenida no es un paro
const paros = [];
const h = scada.historial;
if (h) {
    for (const [clave, equipo] of [['nx', 'Banda NX'], ['abb', 'Robot ABB']]) {
        // con MES solo lo programado; sin MES todo menos los paros programados
        const programado = porPrograma ? (h.filas.programa || []).filter(p => p.estado === 'PROGRAMADO')
            : (tPP > 0 ? (h.filas.programa || []).filter(p => p.estado !== 'PARO_PROG') : [{ desde: h.inicio, hasta: ahora }]);
        for (const s of h.filas[clave]) {
            if (s.estado === 'EN_MARCHA') continue;
            for (const p of programado) {
                const a = Math.max(s.desde, p.desde), b = Math.min(s.hasta, p.hasta), d = (b - a) / 1000;
                if (d >= 2) paros.push({ equipo, estado: s.estado, desde: iso(a), hasta: iso(b), duracion_s: Math.round(d) });
            }
        }
    }
}
paros.sort((a, b) => b.duracion_s - a.duracion_s);

// Eventos del turno (la bitácora guarda los últimos 100)
const enTurno = (global.get('eventos') || []).filter(e => e.ts && e.ts >= o.inicio);
const contar = (tipo) => enTurno.filter(e => e.tipo === tipo).length;

const f = new Date(o.inicio);
const dos = (n) => String(n).padStart(2, '0');
const id = `TURNO-E16-${f.getFullYear()}${dos(f.getMonth() + 1)}${dos(f.getDate())}-${dos(f.getHours())}${dos(f.getMinutes())}`;

// Dónde se perdió la producción, en piezas: capacidad teórica (todo el turno al ciclo ideal) menos paros,
// menos rechazos reales; la velocidad es lo que falta para llegar a las piezas buenas
const teorico = plan;
const pPar = r.D === null || r.D === undefined ? 0 : teorico * (1 - r.D);
const pRech = o.malas;
const pParN = Math.round(pPar);
const pVel = Math.max(0, Math.floor(teorico) - pParN - pRech - o.buenas);     // residual con enteros: las cuatro cifras suman exacto
// producción del turno que quedó asignada a alguna orden (la vigente y las cerradas en el turno), contra el total: la diferencia no tiene orden
const cerradasTurno = (scada.ordenesCerradas || []).filter(x => Date.parse(x.cierre) >= o.inicio);
const asignadas = { buenas: cerradasTurno.reduce((s, x) => s + (x.producido_turno || 0), 0) + (scada.orden ? scada.orden.tBuenas || 0 : 0),
                    rech: cerradasTurno.reduce((s, x) => s + (x.rechazadas_turno || 0), 0) + (scada.orden ? scada.orden.tRech || 0 : 0) };
const E = scada.insp && scada.insp.stats;
// tendencia del peso: bloques de 15 min agrupados de a 30 min (turnos de hasta 4 h) o de a 60 min
const tendenciaPeso = (E) => {
    const grupo = o.tTurno > 4 * 3600000 ? 4 : 2, a = {};
    for (const k of Object.keys(E.bloques || {}).map(Number)) {
        const g = Math.floor(k / grupo), b = E.bloques[k];
        const x = a[g] || (a[g] = { n: 0, suma: 0, suma2: 0, bajo: 0, rechPeso: 0 });
        x.n += b.n; x.suma += b.suma; x.suma2 += b.suma2; x.bajo += b.bajo; x.rechPeso += b.rechPeso;
    }
    return Object.keys(a).map(Number).sort((p, q) => p - q).map((g) => {
        const x = a[g], m = x.suma / x.n;
        return { desde: iso(o.inicio + g * grupo * 900000), n: x.n, medio_g: +m.toFixed(1),
                 desviacion_g: x.n > 1 ? +Math.sqrt(Math.max(0, (x.suma2 - x.n * m * m) / (x.n - 1))).toFixed(1) : null,
                 bajo_minimo: x.bajo, rechazadas_peso: x.rechPeso };
    });
};
const peso = E && E.n ? (() => {
    const medio = E.suma / E.n;
    const desv = E.n > 1 ? Math.sqrt(Math.max(0, (E.suma2 - E.n * medio * medio) / (E.n - 1))) : null;
    const LSL = cfg.inspeccion.minimoG;
    // Φ(z) con la aproximación de Abramowitz-Stegun (error < 1e-7): % esperado de piezas bajo el mínimo si el peso es normal
    const Phi = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2);
        const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
    const capaz = desv !== null && desv > 0;
    return { n: E.n, medio_g: +medio.toFixed(1), desviacion_g: desv === null ? null : +desv.toFixed(1),
             min_g: E.min, max_g: E.max, minimo_g: LSL, margen_g: +(medio - LSL).toFixed(1),
             bajo_minimo: E.bajoLSL !== undefined ? E.bajoLSL : (E.bajo || 0),          // piezas bajo el mismo límite del Cpk
             limite_aplicado_g: scada.insp && typeof scada.insp.minimoP1 === 'number' ? scada.insp.minimoP1 : null,   // el que aplicó la inspección
             bajo_limite_aplicado: E.bajo || 0,
             aceptadas_bajo_limite_orden: E.aceptBajoLSL || 0,      // piezas que la inspección dejó pasar pero que incumplen el límite vigente de la orden
             especificaciones_sincronizadas: scada.insp && typeof scada.insp.minimoP1 === 'number' ? scada.insp.minimoP1 === LSL : null,
             limites_g: (E.limites || []).map(l => ({ desde: iso(l.ts), minimo_g: l.g })),
             tendencia: tendenciaPeso(E),
             cpk_inferior: capaz ? +((medio - LSL) / (3 * desv)).toFixed(2) : null,
             pct_bajo_minimo_esperado: capaz ? +(100 * Phi((LSL - medio) / desv)).toFixed(2) : null,
             peso_objetivo_g: capaz ? +(LSL + 4 * desv).toFixed(1) : null,       // peso medio para Cpk = 1,33
             histograma: Object.keys(E.bins || {}).map(Number).sort((a, b) => a - b).map(b => ({ desde_g: b, n: E.bins[b] })) };
})() : null;
const recorte = (fila) => (fila || []).slice(-60).map(s => ({ estado: s.estado, desde: iso(s.desde), hasta: iso(s.hasta) }));
const alarmasLista = enTurno.filter(e => e.tipo === 'ALARMA').slice(0, 8)
    .map(e => ({ hora: e.hora, sistema: e.sistema, mensaje: e.mensaje }));

// Desempeño del sistema de alarmas (ISA-18.2): lo calcula la vigilancia cada segundo; aquí se le da la forma del registro
const gestionAlarmas = (() => {
    const A = scada.alarmasStats;
    if (!A) return null;
    return {
        norma: 'ANSI/ISA-18.2 · referencias por operador de ISA-18.2 y EEMUA 191',
        indicativo: A.indicativo,                        // con menos de 30 min las tasas solo orientan
        anunciadas: A.anunciadas, promedio_por_10min: A.por10min, pico_en_10min: A.pico10min, pct_periodos_en_avalancha: A.pctAvalancha,
        por_prioridad: A.porPrioridad,
        repetitivas: A.repetitivas.map(x => ({ clave: x.clave, sistema: x.sistema, mensaje: x.mensaje, veces: x.veces, max_en_60s: x.enVentana })),
        fugaces: A.fugaces,
        obsoletas: A.obsoletas.map(x => ({ clave: x.clave, sistema: x.sistema, mensaje: x.mensaje, duracion_s: x.duracionS, sigue_activa: x.activa })),
        umbral_obsoleta_s: cfg.alarmas.obsoletaS,
        mas_frecuentes: A.frecuentes.map(x => ({ clave: x.clave, sistema: x.sistema, mensaje: x.mensaje, prioridad: x.prioridad, veces: x.veces, mientras_suprimida: x.suprimidas })),
        reconocidas: A.reconocidas, normalizadas_sin_reconocer: A.sinReconocer, mediana_reconocer_s: A.medianaReconocerS,
        activaciones_ocultadas: A.ocultadas,
        fichas: (A.fichas || []).map(x => ({ clave: x.clave, sistema: x.sistema, mensaje: x.mensaje, prioridad: x.prioridad,
            responder: x.ficha.cuando, causa_probable: x.ficha.causas, consecuencia: x.ficha.consecuencia, que_hacer: x.ficha.accion })),
        supresiones: (scada.supresiones || []).filter(s => s.fin === null || s.fin >= o.inicio).map(s => ({
            clave: s.clave, sistema: s.sistema, mensaje: s.mensaje, prioridad: s.prioridad, motivo: s.motivoTexto, detalle: s.detalle, por: s.por,
            desde: iso(Math.max(s.desde, o.inicio)), hasta: iso(s.fin || ahora), prevista_min: s.minutos,
            terminada_por: s.finPor, en_curso: s.fin === null, activaciones_ocultadas: s.ocultadas || 0 })),
        referencias: { promedio_por_10min: cfg.alarmas.ref.por10min, maximo_manejable_por_10min: cfg.alarmas.ref.por10minMax,
            pico_en_10min: cfg.alarmas.ref.pico10min, pct_periodos_en_avalancha: cfg.alarmas.ref.pctAvalancha,
            obsoletas: cfg.alarmas.ref.obsoletas, reparto_prioridad_pct: cfg.alarmas.ref.prioridad }
    };
})();

// Control de acceso del turno: quién operó y quién cerró (solo si el panel pide iniciar sesión)
const controlAcceso = (() => {
    const m = global.get('acceso'), A = scada.acceso;
    const activo = !!(m && m.estado().activo);
    const cierre = A && A.cierre && ahora - A.cierre.ts < 15000 ? { nombre: A.cierre.nombre, rol: A.cierre.rol } : null;
    return { activo, cerrado_por: activo ? cierre : null,
             usuarios: activo && A ? Object.values(A.turno.usuarios).map(u => ({ nombre: u.nombre, rol: u.rol, acciones: u.acciones })) : [],
             acciones_denegadas: activo && A ? A.turno.denegadas : 0 };
})();

const registro = {
    tipo: 'registro_turno', version: 2, id, origen: 'P3-SCADA',
    responsable, trabajadores: listaTrab, observaciones_supervisor: observaciones,
    datos_turno_completos: !!(responsable && listaTrab.length),    // false = cierre provisional: falta el responsable o los trabajadores
    planta: 'Lácteos Fúquene S.A.S. · Quesería', linea: 'E16 · carga de la termoformadora',
    inicio: iso(o.inicio), fin: iso(ahora),
    tiempos_s: {
        turno: Math.round(o.tTurno / 1000),
        en_marcha: Math.round(o.tMarcha / 1000),
        programado: Math.round(base / 1000),                 // base del OEE (turno completo si no hay MES)
        paro_programado: Math.round(tPP / 1000),             // detenida en un paro programado: no cuenta en el OEE
        sin_programa: porPrograma ? Math.max(0, Math.round((o.tTurno - base - tPP) / 1000)) : 0,
        paros: Math.max(0, Math.round((base - o.tMarcha) / 1000))      // tiempo programado sin la línea en marcha
    },
    oee: { disponibilidad: r4(r.D), rendimiento: r4(r.R), calidad: r4(r.C), oee: r4(r.oee),
           base: porPrograma ? 'tiempo_programado' : 'turno_completo',
           utilizacion: o.tTurno > 0 ? r4(Math.min(1, base / o.tTurno)) : null,             // tiempo programado ÷ turno
           oee_turno_completo: o.tTurno > 0 && r.R !== null && r.C !== null ? r4(Math.min(1, o.tMarcha / o.tTurno) * r.R * r.C) : null },
    // buenas / fallidas = base de la calidad: inspección E18 de P1 (conformes / rechazadas por peso o metal)
    // o, si P1 no la publica, las tomas del robot (cargadas / fallidas). Ver calidad_origen.
    produccion: {
        buenas: o.buenas, fallidas: o.malas, plan: Math.floor(plan),
        cumplimiento_plan: plan > 0 ? r4(o.buenas / plan) : null,
        procesadas: o.conInsp ? o.cargadas : (o.cargadas || 0) + (o.fallidasRobot || 0),
        sin_orden: { buenas: Math.max(0, o.buenas - asignadas.buenas), rechazadas: Math.max(0, o.malas - asignadas.rech) },
        calidad_origen: o.conInsp ? 'inspeccion_E18' : 'tomas_robot',
        rechazos_por_causa: Object.assign({}, (scada.insp && scada.insp.causas) || {})
    },
    perdidas_piezas: { teorico: Math.floor(teorico), paros: pParN, velocidad: pVel, rechazos: pRech },
    piezas_hora: base > 0 ? +(o.buenas / (base / 3600000)).toFixed(1) : null,       // por hora programada
    peso_inspeccion: peso,
    robot: { tomas: o.cargadas, fallidas: o.fallidasRobot, fuente: r.fuente || null },
    alarmas_turno: alarmasLista,
    gestion_alarmas: gestionAlarmas,
    control_de_acceso: controlAcceso,
    datos_de_ensayo: ((scada.regAlarmas && scada.regAlarmas.lista) || []).some(e => /\.ensayo$/.test(e.clave)),   // true: parte de los datos fueron inventados
    // lo último que se les envió a los equipos y qué mostraron estar aplicando
    especificacion_equipos: scada.espec && scada.espec.datos && scada.espec.datos.orden ? {
        enviado: scada.espec.datos, version: scada.espec.version,
        linea: scada.espec.nx, robot: scada.espec.abb } : null,
    paros_programados: parosPlan,
    linea_tiempo: h ? { programa: porPrograma || tPP > 0 ? recorte(porPrograma ? h.filas.programa : (h.filas.programa || []).map(s => s.estado === 'SIN_PROGRAMA' ? Object.assign({}, s, { estado: 'PROGRAMADO' }) : s)) : null, linea: recorte(h.filas.linea), nx: recorte(h.filas.nx), abb: recorte(h.filas.abb) } : null,
    // orden vigente (con el avance de sus lotes) y las que se despacharon, retiraron o reemplazaron durante este turno
    orden: scada.orden ? (() => {
        const d = scada.orden;
        return { id: d.id, estado: d.cumplidaTs ? 'CUMPLIDA' : 'EN_CURSO', producto_id: d.productoId || undefined, producto: d.producto, receta: d.receta, tina: d.tina,
                 meta_piezas: d.meta, piezas_por_lote: d.piezasPorLote, producido: d.producido, procesadas: (d.procesadas !== undefined ? d.procesadas : d.producido + d.rechazadas), excedente: Math.max(0, d.producido - d.meta),
                 rechazadas: d.rechazadas, producido_turno: d.tBuenas || 0, rechazadas_turno: d.tRech || 0,
                 cumplimiento: d.meta ? r4(d.producido / d.meta) : null,
                 inicio_real: d.tInicioReal ? iso(d.tInicioReal) : null, cumplida: d.cumplidaTs ? iso(d.cumplidaTs) : null,
                 ventana_programada_s: d.inicio && d.fin ? Math.round((d.fin - d.inicio) / 1000) : null,
                 peso_minimo_g: d.pesoMin, peso_objetivo_g: d.pesoObj,
                 lotes: d.lotes.map(l => ({ id: l.id, piezas: l.piezas, buenas: l.buenas, rechazadas: l.rechazadas,
                                            inicio: l.t0 ? iso(l.t0) : null, fin: l.t1 ? iso(l.t1) : null,
                                            duracion_s: l.t0 ? Math.round(((l.t1 || ahora) - l.t0) / 1000) : null })) };
    })() : null,
    ordenes_cerradas: cerradasTurno,
    automatizacion: (() => { const A = scada.auto; const c = (A && A.cuenta) || {};
        return { modo_automatico_al_cierre: !!(A && A.activo), inicios_automaticos: c.inicios || 0, cierres_automaticos: c.cierres || 0,
                 cancelados_por_operador: c.cancelados || 0, decisiones_en_casos_especiales: c.decisiones || 0 }; })(),
    zona_horaria: 'America/Bogota',                  // las marcas de tiempo del registro van en UTC
    ciclo_ideal_s: ideal,
    ciclo_medio_turno_s: (o.conInsp ? o.cargadas : (o.cargadas || 0) + (o.fallidasRobot || 0)) > 0 ? +((o.tMarcha / 1000) / (o.conInsp ? o.cargadas : (o.cargadas || 0) + (o.fallidasRobot || 0))).toFixed(2) : null,   // tiempo en marcha ÷ piezas procesadas
    ciclo_medido_s: scada.kpi && scada.kpi.ciclo ? +scada.kpi.ciclo.toFixed(2) : null,
    referencia_caso: {
        fuente: 'Caso de estudio, módulo 4 (termoformadora E16)',
        oee_carga_manual: r4(ref.disponibilidad * ref.rendManual * ref.calidad),
        oee_con_robot: r4(ref.disponibilidad * ref.rendRobot * ref.calidad)
    },
    paros: paros.slice(0, 20),
    paros_total: paros.length,
    eventos: {
        comandos: contar('COMANDO'), confirmados: contar('CONFIRMADO'), bloqueos: contar('BLOQUEO'),
        alarmas: gestionAlarmas ? gestionAlarmas.anunciadas : contar('ALARMA'),
        sin_respuesta: enTurno.filter(e => e.tipo === 'ALARMA' && /sin respuesta/i.test(e.mensaje)).length
    }
};
if (scada.orden) { scada.orden.tBuenas = 0; scada.orden.tRech = 0; }
if (scada.acceso) { scada.acceso.turno = { usuarios: {}, denegadas: 0 }; scada.acceso.cierre = null; }
if (scada.auto) scada.auto.cuenta = { inicios: 0, cierres: 0, cancelados: 0, decisiones: 0 };   // los contadores son del turno
if (scada.parosProgHist) scada.parosProgHist = scada.parosProgHist.filter(x => x.fin === null);   // el que siga en curso pasa al turno nuevo
global.set('scada', scada);   // el próximo turno cuenta desde cero
global.set('ultimoRegistro', registro);

const pct = (x) => x === null ? '—' : (x * 100).toFixed(1).replace('.', ',') + ' %';
node.status({ fill: 'green', shape: 'dot', text: `${id} · OEE ${pct(registro.oee.oee)}` });
return [
    { topic: 'apm/mes/turno', payload: registro },
    { payload: registro },
    { payload: { sistema: 'SCADA', tipo: 'OPERACIÓN',
                 mensaje: `Turno cerrado (${id}): OEE ${pct(registro.oee.oee)} · ` + ((scada.brokerMes || scada.broker).conectado && !(global.get('bandejaMes') || []).length
                     ? 'registro publicado para el MES en apm/mes/turno' : 'sin conexión con el broker: el registro queda pendiente de envío al MES') } },
    { topic: 'reiniciar', payload: 'reiniciar' }
];
