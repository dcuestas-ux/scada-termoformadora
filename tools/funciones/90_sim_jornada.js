// JORNADA SIMULADA (solo en la pestaña del simulador): una planta con movimiento para explorar todo lo que hace el SCADA.
// Dos interruptores en la página «Simulador»:
//   · JORNADA: el MES manda órdenes sin parar (campesino y doble crema) y cada cierto tiempo pasa algo (atasco, falla del
//     robot, solicitud de paro, lavado, peso a la baja, robot sin señal, orden mal hecha…). Van en orden, para que en unos
//     20 minutos salgan todos.
//   · OPERADOR SIMULADO: reconoce alarmas, responde al MES, confirma cambios de producto, rearma y vuelve a arrancar.
//     Apagado, el operador es usted.
// Además, cada suceso se puede lanzar a mano. Todo entra por las mismas puertas que un MES y un operador reales.
// NUNCA cierra el turno: cerrar el turno envía el correo de verdad. Eso lo decide quien está practicando.
// Entradas: topic 'tick' (1 s) · topic 'sim' {accion, valor} (la página)
// Salidas: 1 mensajes del MES (MQTT) · 2 decisiones del operador · 3 botones de línea · 4 simulador de P1 · 5 simulador de P2
//          · 6 paros programados del operador · 7 bitácora · 8 la página
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
global.set('simulador', true);                             // la barra muestra la pestaña «Simulador»
const J = context.get('J') || { jornada: false, operador: false, proximoTs: 0, turnoSuceso: 0, ordenes: 0, ultimaOrdenTs: 0,
                                relojes: {}, historia: [], mira: '', mudoHasta: 0 };
const sal = [[], [], [], [], [], [], []];
const MES = 0, DECIDE = 1, LINEA = 2, P1 = 3, P2 = 4, PARO = 5, BIT = 6;
// nada queda retenido: una orden simulada vieja no debe volver a aparecer al reconectar
const mqtt = (topic, payload) => sal[MES].push({ topic, payload, retain: false, qos: 1 });
const decide = (d) => sal[DECIDE].push({ topic: 'solicitud', payload: d });
const anotar = (texto, mira) => {
    J.historia.unshift({ ts: ahora, texto, mira: mira || '' }); J.historia = J.historia.slice(0, 8);
    if (mira) J.mira = mira;
    sal[BIT].push({ payload: { sistema: 'SIM', tipo: 'OPERACIÓN', mensaje: 'Simulación: ' + texto } });
};
const dos = (n) => String(n).padStart(2, '0');
const hoy = new Date(ahora);
const idDia = `${hoy.getFullYear()}${dos(hoy.getMonth() + 1)}${dos(hoy.getDate())}`;
const sufijo = () => (ahora % 1000000).toString(36).toUpperCase();

// ── órdenes: lotes cortos (unos 2 a 3 minutos cada uno) ──
const PIEZAS = 24;
const PRODUCTOS = { Q1: { nombre: 'Q1 campesino 500 g', receta: 'RM-Q1-v3', tina: 'TQ-301' },
                    Q2: { nombre: 'Q2 doble crema 500 g', receta: 'RM-Q2-v1', tina: 'TQ-302' } };
const SECUENCIA = ['Q1', 'Q1', 'Q2', 'Q2', 'Q1'];           // dos del mismo producto (sigue de largo) y luego cambio
const ultimaQ = () => J.ultimoProducto || 'Q1';
function orden(extra, producto) {
    const q = producto || SECUENCIA[J.ordenes % SECUENCIA.length];
    J.ordenes++; J.ultimaOrdenTs = ahora; J.ultimoProducto = q;
    if (!cfg.mes) cfg.mes = {};
    cfg.mes.loteSimulado = PIEZAS; global.set('config', cfg);      // el lote corto de la simulación no cuenta como «de prueba»
    const id = `OP-${idDia}-${q}-${sufijo()}`;
    const o = Object.assign({ id, linea: 'E16', producto_id: q, lotes: [`B-${q}-${sufijo()}`], piezas_por_lote: PIEZAS,
        producto: PRODUCTOS[q].nombre, receta: PRODUCTOS[q].receta, tina: PRODUCTOS[q].tina, ciclo_ideal_s: 6.0,
        peso_minimo_g: 495, peso_objetivo_g: 506, inicio: new Date(ahora).toISOString(), fin: new Date(ahora + 25 * 60000).toISOString(),       // con margen para esperar turno en la cola
        nota: 'Orden de la jornada simulada' }, extra || {});
    mqtt('apm/mes/orden', o);
    return o;
}
const otroProducto = () => (ultimaQ() === 'Q1' ? 'Q2' : 'Q1');

// ── sucesos: lo que se puede lanzar a mano o aparece solo ──
const solicitud = (accion, motivo) => mqtt('apm/mes/solicitud', { id: `SOL-${sufijo()}`, accion, motivo, origen: 'MES' });
const SUCESOS = {
    orden: { nombre: 'Orden del MES', mira: 'Página Turno: avance de la orden y su lote. Si el modo automático está activo, cuenta 30 s y arranca la línea.',
        hacer: () => { const o = orden(scada.orden ? { cola: true } : null); return `el MES manda la orden ${o.id} (${o.producto_id}, ${PIEZAS} piezas)${o.cola ? ' a la cola' : ''}`; } },
    orden_otro: { nombre: 'Orden de otro producto', mira: 'Al terminar la orden actual la línea se detiene y el producto nuevo no arranca solo: pide confirmar el cambio.',
        hacer: () => { const o = orden(scada.orden ? { cola: true } : null, otroProducto()); return `el MES manda una orden de otro producto (${o.producto_id})`; } },
    urgente: { nombre: 'Orden urgente', mira: 'Entra a la cola con prioridad 1: pasa delante de las demás en espera.',
        hacer: () => { const o = orden({ cola: true, prioridad: 1, nota: 'Pedido urgente' }); return `el MES mete una orden urgente en la cola (${o.id})`; } },
    aviso: { nombre: 'Orden con aviso', mira: 'La ventana no alcanza: el SCADA la acepta con aviso y, en modo automático, no arranca sola.',
        hacer: () => { const o = orden({ lotes: 1, piezas_por_lote: PIEZAS, fin: new Date(ahora + 60000).toISOString(), cola: !!scada.orden }); return `el MES manda una orden con una ventana imposible (${o.id})`; } },
    futura: { nombre: 'Orden para más tarde', mira: 'No arranca antes de su hora (aquí, dentro de 90 s). La franja lo anuncia y permite adelantarla.',
        hacer: () => { const o = orden({ inicio: new Date(ahora + 90000).toISOString(), cola: !!scada.orden }); return `el MES manda una orden para dentro de 90 s (${o.id})`; } },
    mala: { nombre: 'Orden mal hecha', mira: 'El SCADA la rechaza y le sugiere al MES las metas válidas (ver la bitácora).',
        hacer: () => { mqtt('apm/mes/orden', { id: `OP-${idDia}-MAL-${sufijo()}`, linea: 'E16', meta_piezas: 150, cola: true }); return 'el MES manda una orden que no es un número entero de lotes'; } },
    paro_mes: { nombre: 'El MES pide parar', mira: 'Franja cian: el MES pide, el operador decide. Al aceptar, STOP a la línea y al robot.',
        hacer: () => { solicitud('PARO', 'Calidad retiene el lote de materia prima'); return 'el MES pide parar la línea'; } },
    cierre_mes: { nombre: 'El MES pide cerrar turno', mira: 'Si lo acepta, se genera el informe y SE ENVÍA EL CORREO DE VERDAD.',
        hacer: () => { solicitud('CERRAR_TURNO', 'Fin del turno programado'); return 'el MES pide cerrar el turno (aceptarlo envía el correo)'; } },
    pp_mes: { nombre: 'Lavado programado', mira: 'Paro programado: sale del tiempo con el que se calcula el OEE. Se ve en la franja y en la línea de tiempo.',
        hacer: () => { mqtt('apm/mes/paro', { id: `PP-${idDia}-${sufijo()}`, tipo: 'CIP', duracion_min: 1, motivo: 'Lavado entre lotes' }); return 'el MES programa un lavado de 1 minuto'; } },
    atasco: { nombre: 'Atasco en la banda', mira: 'La línea NX se detiene y, por el acople, el SCADA manda STOP al robot. Luego se arranca con «Arrancar línea».',
        hacer: () => { sal[P1].push({ topic: 'atasco' }); return 'atasco: la línea NX se detiene en el equipo'; } },
    falla_robot: { nombre: 'Falla del robot', mira: 'Alarma ALTA (abra «Qué hacer»). Por el acople se detiene también la banda. Hay que «Rearmar robot».',
        hacer: () => { sal[P2].push({ topic: 'falla' }); return 'se abre la puerta de la celda: el robot entra en falla'; } },
    rearmar: { nombre: 'Rearmar robot', mira: 'El rearme se hace en la celda, no desde el SCADA. Después ya se puede arrancar la línea.',
        hacer: () => { sal[P2].push({ topic: 'reset' }); return 'rearman el robot en la celda'; } },
    sin_senal: { nombre: 'Robot sin señal', mira: 'A los 15 s sin datos: alarma «sin señal» y el robot en violeta. El SCADA no manda órdenes a ciegas.',
        hacer: () => { sal[P2].push({ topic: 'mudo', payload: 30 }); return 'el robot deja de enviar datos durante 30 s'; } },
    deriva: { nombre: 'Peso a la baja', mira: 'Calidad: la línea del peso en el tiempo baja y avisa (en ocre) antes de que suban los rechazos. Necesita las primeras 100 piezas para la franja.',
        hacer: () => { sal[P1].push({ topic: 'media', payload: 497 }); J.derivaHasta = ahora + 5 * 60000; return 'el peso medio empieza a bajar (unos 5 minutos)'; } },
    peso_normal: { nombre: 'Peso normal', mira: 'El peso vuelve poco a poco a lo habitual.',
        hacer: () => { sal[P1].push({ topic: 'media', payload: 505 }); J.derivaHasta = 0; return 'ajustan la porcionadora: el peso vuelve a lo normal'; } },
    minimo: { nombre: 'Orden con mínimo 500 g', mira: 'Cuando entre en ejecución, el límite baja a la línea: suben los rechazos. En Operación debe quedar «Línea: aplicada».',
        hacer: () => { const o = orden({ peso_minimo_g: 500, cola: !!scada.orden, nota: 'Orden con peso mínimo más exigente' }); return `el MES manda una orden con peso mínimo de 500 g (${o.id})`; } },
    ignora: { nombre: 'La línea no toma la orden', mira: 'Con la línea produciendo, en cuanto salga una pieza con el dato viejo (si la orden se envió hace más de 30 s): alarma MEDIA «no está aplicando la orden» (abra «Qué hacer») y en Operación «NO la aplica».',
        hacer: () => { sal[P1].push({ topic: 'ignora_receta', payload: 90 }); return 'durante 90 s la línea se queda con un lote y un límite viejos'; } },
    rechazo: { nombre: 'Rechazar una pieza', mira: 'Calidad: la siguiente pieza sale rechazada por «pedido del operador».',
        hacer: () => { sal[P1].push({ topic: 'integramotion5/linea/cmd', payload: 'reject' }); return 'se pide rechazar la siguiente pieza'; } }
};
// orden en que aparecen solos durante la jornada (todos caben en unos 20 minutos); «cierre» nunca va solo
const RONDA = ['atasco', 'paro_mes', 'falla_robot', 'mala', 'pp_mes', 'deriva', 'urgente', 'sin_senal', 'rechazo', 'aviso', 'futura', 'minimo', 'ignora'];   // el peso vuelve solo a los 5 min
const NECESITA_MARCHA = ['atasco', 'paro_mes', 'falla_robot', 'sin_senal', 'rechazo', 'ignora'];
const lanzar = (clave) => { const s = SUCESOS[clave]; if (s) anotar(s.hacer(), s.mira); };
const enMarcha = scada.nx.estado === 'EN_MARCHA' && scada.abb.estado === 'EN_MARCHA';

// ── 1 · lo que se pulsa en la página ──
if (msg.topic === 'sim' && msg.payload) {
    const a = msg.payload.accion;
    if (a === 'jornada') {
        J.jornada = !J.jornada; J.proximoTs = ahora + 75000;
        anotar(J.jornada ? 'empieza la jornada: llegan órdenes y van pasando cosas' : 'se detiene la jornada (no llegan más órdenes ni sucesos)',
               J.jornada ? 'Con el operador simulado encendido, la planta se maneja sola; apagado, el operador es usted.' : '');
        if (J.jornada && !scada.orden) { lanzar('orden'); }
    } else if (a === 'operador') {
        J.operador = !J.operador; J.relojes = {};
        anotar(J.operador ? 'el operador simulado toma los mandos' : 'los mandos son suyos');
    } else if (a === 'suceso') lanzar(msg.payload.valor);
}

// ── 2 · cada segundo: la jornada ──
if (msg.topic === 'tick' && J.derivaHasta && ahora >= J.derivaHasta) lanzar('peso_normal');
if (msg.topic === 'tick' && J.jornada) {
    const cola = (scada.cola || []).length;
    if (!scada.orden && !cola && ahora - J.ultimaOrdenTs > 20000) lanzar('orden');          // nunca falta trabajo
    else if (scada.orden && !cola && ahora - J.ultimaOrdenTs > 60000) lanzar('orden');      // y siempre hay una en espera
    if (ahora >= J.proximoTs) {
        const clave = RONDA[J.turnoSuceso % RONDA.length];
        const libre = !scada.solicitud && !scada.paroProg && scada.nx.estado !== 'FALLA' && scada.abb.estado !== 'FALLA' && ahora > J.mudoHasta;
        if (!NECESITA_MARCHA.includes(clave) || (enMarcha && libre)) {
            lanzar(clave); J.turnoSuceso++; J.proximoTs = ahora + 100000;
            if (clave === 'sin_senal') J.mudoHasta = ahora + 60000;
        } else J.proximoTs = ahora + 10000;                    // la línea está ocupada con otra cosa: se espera
    }
}

// ── 3 · cada segundo: el operador simulado (mira lo mismo que se ve en el panel y espera como una persona) ──
if (msg.topic === 'tick' && J.operador) {
    const R = J.relojes;
    // devuelve true una vez, cuando la condición lleva «s» segundos seguidos; si se repite, vuelve a esperar
    const tras = (clave, condicion, s) => {
        if (!condicion) { delete R[clave]; return false; }
        if (!R[clave]) R[clave] = ahora;
        if (ahora - R[clave] < s * 1000) return false;
        delete R[clave]; return true;
    };
    const A = scada.auto;
    if (tras('auto', !(A && A.activo), 3)) { decide({ de: 'auto', decision: 'activar' }); anotar('el operador activa el modo automático'); }
    const sinVer = Object.values(scada.alarmas || {}).find(x => !x.reconocida);                  // de una en una, como una persona
    if (tras('ack', !!sinVer, 8)) decide({ de: 'alarma', decision: 'reconocer', clave: sinVer.clave });
    const sol = scada.solicitud;
    if (tras('mes', !!sol && sol.accion === 'PARO', 10)) { decide({ id: sol.id, decision: 'aceptar' }); J.pausaHasta = ahora + 40000; anotar('el operador acepta el paro que pide el MES'); }
    if (tras('falla', scada.abb.estado === 'FALLA', 25)) lanzar('rearmar');
    // decisiones del modo automático
    const p = A && A.pendiente;
    const porFalla = !!p && (p.motivos || []).some(m => /falla|comunicación/.test(m));
    const porCambio = !!p && p.tipo === 'DECISION' && (p.motivos || []).some(m => /^cambio de producto/.test(m));
    if (porCambio && J.cambioPara !== p.id) {                       // primero declara el paro de cambio
        if (tras('cambio', !scada.paroProg, 6)) { sal[PARO].push({ topic: 'paro_prog', payload: { accion: 'iniciar', tipo: 'CAMBIO', duracion_min: 2, motivo: 'Cambio de producto' } }); J.cambioPara = p.id; J.cambioTs = ahora; anotar('el operador declara el paro de cambio de producto'); }
    }
    if (J.cambioPara && scada.paroProg && scada.paroProg.tipo === 'CAMBIO' && ahora - J.cambioTs > 30000) { sal[PARO].push({ topic: 'paro_prog', payload: { accion: 'terminar' } }); J.cambioTs = ahora; }
    if (tras('decision', !!p && p.tipo === 'DECISION' && !porFalla && !scada.paroProg && !scada.solicitud && (!porCambio || J.cambioPara === p.id), 12)) {
        decide({ de: 'auto', decision: 'ahora', id: p.id }); anotar('el operador confirma el arranque de la orden');
    }
    // la línea quedó parada (atasco, paro, falla ya resuelta) y hay trabajo: la vuelve a arrancar
    const sinSenal = ['nx', 'abb'].some(s => scada.alarmas && scada.alarmas[s + '.enlace']);
    const parada = !enMarcha && !!scada.orden && !scada.orden.cumplidaTs && !!scada.orden.tInicioReal && !p && !sol && !scada.paroProg
        && scada.nx.estado !== 'FALLA' && scada.abb.estado !== 'FALLA' && !sinSenal && !(scada.linea && scada.linea.fase) && !(A && A.fase) && ahora > (J.pausaHasta || 0);
    if (tras('parada', parada, 20)) { sal[LINEA].push({ topic: 'linea', payload: { accion: 'arrancar' } }); anotar('el operador revisa y vuelve a arrancar la línea'); }
}

context.set('J', J);
node.status({ fill: J.jornada ? 'blue' : 'grey', shape: J.operador ? 'dot' : 'ring', text: (J.jornada ? 'jornada en curso' : 'jornada detenida') + (J.operador ? ' · operador simulado' : '') });
const pagina = { payload: {
    jornada: J.jornada, operador: J.operador, ahora,
    proximo: J.jornada ? { nombre: SUCESOS[RONDA[J.turnoSuceso % RONDA.length]].nombre, enS: Math.max(0, Math.ceil((J.proximoTs - ahora) / 1000)) } : null,
    sucesos: Object.entries(SUCESOS).map(([clave, s]) => ({ clave, nombre: s.nombre })),
    mira: J.mira, historia: J.historia
} };
return sal.map(x => (x.length ? x : null)).concat([pagina]);
