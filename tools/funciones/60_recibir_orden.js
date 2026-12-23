// ENLACE MES → SCADA · orden de producción (apm/mes/orden, QoS 1, retenida).
// El MES dice QUÉ producir y con qué condiciones; el SCADA decide CÓMO aplicarlo sin romper el turno en curso.
//
// LOTES. La quesería produce por LOTES de tina, no por pieza suelta. Dato del proyecto (IntegraMotion, módulo 4 §2.3):
// un lote de campesino son 4.500 L de leche → 549 kg de queso → 1.098 piezas de 500 g. La orden se expresa en lotes:
//   lotes            lista de ids (["B-Q1-001", …]) o un número entero
//   piezas_por_lote  opcional: el lote del MES (para pruebas con lotes chicos); si difiere del de referencia se avisa
//   meta_piezas      opcional: tiene que ser un número ENTERO de lotes (regla mes.regla = 'multiplo'); si no lo es, se
//                    rechaza y se sugieren las metas válidas más cercanas. Con regla 'aviso' se acepta con aviso.
// Otros campos: ciclo_ideal_s (se aplica al empezar un turno), peso_minimo_g y peso_objetivo_g (el rechazo lo decide P1),
// producto, receta, tina, inicio, fin, nota, producto_id (Q1 | Q2: elige el lote de referencia; por defecto Q1).
// COLA. Con «cola»: true la orden NO reemplaza a la vigente: espera su turno (orden de «prioridad» 1–9, 1 = más urgente, y de llegada)
// y pasa a ejecución cuando la vigente se cierra (función «Cola de órdenes»). Si no hay orden vigente, arranca como siempre.
// {id, retirar: true} saca una orden de la cola. Las órdenes en cola se acusan con estado EN_COLA (sin retener) y el estado de la
// cola se publica retenido en apm/mes/orden/cola.
// Todo lo que llega por MQTT es entrada no confiable: se valida, se acota y se acusa recibo al MES
// (apm/mes/orden/estado, retenido) con ACEPTADA / ACEPTADA_CON_AVISO / RECHAZADA y los motivos.
// SALIDA DE LA VIGENTE sin pasar por el operador. Retirada (mensaje vacío) o reemplazada por otra: se publica su registro
// en apm/mes/orden/cierre, se archiva en informes/ORDEN-<id>.json y se acusa RETIRADA o REEMPLAZADA, aunque no haya
// producido nada. En el informe del turno solo aparece si produjo algo.
// Salidas: 1 acuse al MES (MQTT) · 2 evento(s) de bitácora · 3 refrescar panel
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
const o = msg.payload;
const evento = (mensaje) => ({ payload: { sistema: 'MES', tipo: 'OPERACIÓN', mensaje } });
const iso = (t) => t ? new Date(t).toISOString() : null;
const vacio = o === '' || o === null || o === undefined || (Buffer.isBuffer(o) && o.length === 0);
const ref = (o && typeof o === 'object' && !Array.isArray(o) && cfg.caso.productos && cfg.caso.productos[String(o.producto_id)]) || cfg.caso.lote;
const regla = (cfg.mes && cfg.mes.regla) || 'multiplo';

// Registro de una orden que deja de estar vigente (misma forma que el que arma «Responder solicitud»)
const registroOrden = (d, estado) => {
    const fin = d.cumplidaTs || ahora;
    const dur = d.tInicioReal ? Math.round((fin - d.tInicioReal) / 1000) : null;
    return {
        tipo: 'registro_orden', version: 1, id: d.id, estado, origen: 'P3-SCADA', linea: 'E16',
        producto_id: d.productoId || undefined, producto: d.producto, receta: d.receta, tina: d.tina, meta_piezas: d.meta, piezas_por_lote: d.piezasPorLote,
        producido: d.producido, procesadas: (d.procesadas !== undefined ? d.procesadas : d.producido + d.rechazadas), excedente: Math.max(0, d.producido - d.meta), rechazadas: d.rechazadas,
        producido_turno: d.tBuenas || 0, rechazadas_turno: d.tRech || 0,
        cumplimiento: d.meta ? +(d.producido / d.meta).toFixed(4) : null,         // piezas del lote consumidas ÷ meta
        rendimiento_buenas: (d.procesadas !== undefined ? d.procesadas : d.producido + d.rechazadas) ? +(d.producido / (d.procesadas !== undefined ? d.procesadas : d.producido + d.rechazadas)).toFixed(4) : null,   // buenas ÷ procesadas
        recibida: iso(d.recibida), inicio_real: iso(d.tInicioReal), cumplida: iso(d.cumplidaTs), cierre: iso(ahora),
        duracion_s: dur, duracion_hasta_cierre_s: d.tInicioReal ? Math.round((ahora - d.tInicioReal) / 1000) : null,   // duracion_s llega hasta que se cumplió la meta (o hasta el cierre si no se cumplió)
        ventana_programada_s: d.inicio && d.fin ? Math.round((d.fin - d.inicio) / 1000) : null,
        a_tiempo: d.fin && d.cumplidaTs ? d.cumplidaTs <= d.fin : null,
        ritmo_piezas_h: dur ? +(d.producido / (dur / 3600)).toFixed(1) : null,
        ciclo_medio_s: dur && (d.procesadas !== undefined ? d.procesadas : d.producido + d.rechazadas) ? +(dur / (d.procesadas !== undefined ? d.procesadas : d.producido + d.rechazadas)).toFixed(2) : null,
        lotes: d.lotes.map(l => ({
            id: l.id, piezas: l.piezas, buenas: l.buenas, rechazadas: l.rechazadas, inicio: iso(l.t0), fin: iso(l.t1),
            duracion_s: l.t0 ? Math.round(((l.t1 || ahora) - l.t0) / 1000) : null }))
    };
};

// La vigente deja de estarlo: archivo y avisos al MES. El aviso va ANTES que el de la orden nueva (los dos son retenidos)
const despedir = (d) => {
    const rec = registroOrden(d, d.estadoFinal);
    if (rec.procesadas > 0) (scada.ordenesCerradas = scada.ordenesCerradas || []).push(rec);
    const inf = global.get('informes');
    if (inf && inf.guardarOrden) inf.guardarOrden(rec);
    return [
        { topic: 'apm/mes/orden/cierre', retain: true, qos: 1, payload: rec },
        { topic: 'apm/mes/orden/estado', retain: true, qos: 1, payload: { id: rec.id, estado: rec.estado, ts: iso(ahora), producido: rec.producido, meta_piezas: rec.meta_piezas } }
    ];
};

// Mensaje vacío (el MES borra la orden retenida): el MES retiró la orden
if (vacio) {
    if (!scada.orden) return null;
    const d = scada.orden;
    scada.orden = null; scada.ordenPrev = null;
    const avisosMes = despedir(Object.assign({}, d, { estadoFinal: 'RETIRADA' }));
    global.set('scada', scada);
    return [avisosMes, evento(`El MES retiró la orden ${d.id} (${d.producido} de ${d.meta} piezas buenas)`), { payload: 'render' }];
}
const acuse = (id, estado, extra) => ({
    topic: 'apm/mes/orden/estado', retain: true, qos: 1,
    payload: Object.assign({ id, estado, ts: iso(ahora) }, extra || {})
});
const estadoCola = () => ({ topic: 'apm/mes/orden/cola', retain: true, qos: 1,
    payload: { ts: iso(ahora), vigente: scada.orden ? scada.orden.id : null,
               cola: (scada.cola || []).map((x, i) => ({ id: x.id, posicion: i + 1, meta_piezas: x.meta, prioridad: x.prioridad })) } });
const num = (x) => (x !== '' && x !== null && x !== undefined && Number.isFinite(Number(x))) ? Number(x) : null;
const limpio = (t, n) => String(t).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);
const idLimpio = (t) => String(t).replace(/[^\w.\-]/g, '').slice(0, 40);
const miles = (x) => Number(x).toLocaleString('es-CO');
const claveProducto = (nombre) => {
    const codigo = o.producto_id ? idLimpio(o.producto_id) : ((/^(Q\d+)\b/i.exec(nombre) || [])[1] || String(nombre).trim());
    return codigo.toUpperCase();
};

if (typeof o !== 'object' || Array.isArray(o)) {
    node.status({ fill: 'red', shape: 'ring', text: 'la orden no es un objeto JSON' });
    return [acuse(null, 'RECHAZADA', { motivos: ['la orden no es un objeto JSON'] }),
            evento('Orden del MES rechazada: no es un objeto JSON'), { payload: 'render' }];
}
const id = (typeof o.id === 'string' || typeof o.id === 'number') ? idLimpio(o.id) : '';
if (o.retirar === true) {
    const cola = scada.cola || [];
    const i = cola.findIndex(x => x.id === id);
    if (i < 0) {
        return [acuse(id || null, 'RECHAZADA', { motivos: [scada.orden && scada.orden.id === id ? 'la orden vigente no está en la cola: se retira con un mensaje retenido vacío' : 'esa orden no está en la cola'] }), null, { payload: 'render' }];
    }
    cola.splice(i, 1); scada.cola = cola; global.set('scada', scada);
    return [[Object.assign(acuse(id, 'RETIRADA_DE_COLA', { en_cola: cola.length }), { retain: false }), estadoCola()],
            evento(`El MES retiró la orden ${id} de la cola (quedan ${cola.length})`), { payload: 'render' }];
}
const ciclo = o.ciclo_ideal_s === undefined ? null : num(o.ciclo_ideal_s);
const pMin = o.peso_minimo_g === undefined ? null : num(o.peso_minimo_g);
const pObj = o.peso_objetivo_g === undefined ? null : num(o.peso_objetivo_g);
const t0 = o.inicio ? Date.parse(o.inicio) : NaN, t1 = o.fin ? Date.parse(o.fin) : NaN;
const P = o.piezas_por_lote === undefined ? ref.piezas : num(o.piezas_por_lote);
const metaDada = o.meta_piezas === undefined ? null : num(o.meta_piezas);

const motivos = [], avisos = [];
let sugerencia = null;
if (!id) motivos.push('falta el id de la orden');
if (o.linea !== undefined && String(o.linea) !== 'E16') motivos.push(`la orden es para la línea ${limpio(o.linea, 20)}, esta es la E16`);
if (o.ciclo_ideal_s !== undefined && (ciclo === null || ciclo < 1 || ciclo > 60)) motivos.push('ciclo_ideal_s debe estar entre 1 y 60 s');
if (o.peso_minimo_g !== undefined && (pMin === null || pMin < 300 || pMin > 800)) motivos.push('peso_minimo_g debe estar entre 300 y 800 g');
if (o.peso_objetivo_g !== undefined && (pObj === null || pObj < 300 || pObj > 800)) motivos.push('peso_objetivo_g debe estar entre 300 y 800 g');
if (P === null || !Number.isInteger(P) || P < 1 || P > 5000) motivos.push('piezas_por_lote debe ser un entero entre 1 y 5000');

// ── lotes y meta ──
let ids = null, n = null, meta = null;
if (!motivos.length) {
    if (Array.isArray(o.lotes)) {
        ids = [...new Set(o.lotes.filter(x => typeof x === 'string' || typeof x === 'number').map(idLimpio).filter(Boolean))];
        n = ids.length;
    } else if (o.lotes !== undefined) n = num(o.lotes);
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 50)) { motivos.push('lotes debe ser una lista de ids o un entero entre 1 y 50'); n = null; }
    else if (n !== null) {
        meta = n * P;
        if (metaDada !== null && metaDada !== meta) motivos.push(`meta_piezas (${miles(metaDada)}) no coincide con ${n} lote(s) de ${miles(P)} piezas = ${miles(meta)}`);
    } else if (metaDada !== null) {
        if (metaDada < 1 || metaDada > 100000) motivos.push('meta_piezas debe estar entre 1 y 100000');
        else if (metaDada % P === 0) { n = metaDada / P; meta = metaDada; }
        else {
            const abajo = Math.floor(metaDada / P), arriba = Math.ceil(metaDada / P);
            const opciones = [abajo, arriba].filter(l => l >= 1 && l <= 50).map(l => ({ lotes: l, meta_piezas: l * P }));
            sugerencia = { piezas_por_lote: P, litros_por_lote: P === ref.piezas ? ref.litros : null, opciones };
            const texto = `${miles(metaDada)} piezas no es un número entero de lotes (1 lote = ${miles(P)} piezas)` +
                (opciones.length ? `: pide ${opciones.map(x => `${x.lotes} lote(s) = ${miles(x.meta_piezas)}`).join(' o ')}` : '');
            if (regla === 'multiplo') motivos.push(texto);
            else { n = arriba; meta = metaDada; avisos.push(texto + ' (se acepta por la regla «aviso»; el último lote queda incompleto)'); }
        }
    } else motivos.push('falta «lotes» o «meta_piezas»');
}
if (n !== null && ids === null && !motivos.length) ids = Array.from({ length: n }, (_, i) => `${id}-L${String(i + 1).padStart(2, '0')}`);

if (motivos.length) {
    node.status({ fill: 'red', shape: 'ring', text: 'orden rechazada' });
    return [acuse(id || null, 'RECHAZADA', Object.assign({ motivos }, sugerencia ? { sugerencia } : {})),
            evento(`Orden ${id || '(sin id)'} del MES rechazada: ${motivos.join('; ')}`), { payload: 'render' }];
}
if (P !== ref.piezas && !(cfg.mes && cfg.mes.loteSimulado === P)) avisos.push(`lote de ${miles(P)} piezas, distinto del de referencia (${miles(ref.piezas)} piezas = ${miles(ref.litros)} L = ${ref.kg} kg): lote de prueba`);

const aplica = {};
const previa = scada.orden && scada.orden.id === id ? scada.orden : null;
const mismaLista = previa && previa.piezasPorLote === P && previa.lotes.map(l => l.id).join() === ids.join();

// Capacidad: ¿alcanza la ventana programada, aun sin una sola pérdida?
if (Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0) {
    const cicloRef = ciclo !== null ? ciclo : cfg.caso.cicloMetaS;
    const minimoS = Math.ceil(meta * cicloRef), ventanaS = Math.round((t1 - t0) / 1000);
    if (minimoS > ventanaS) {
        avisos.push(`la ventana de ${Math.round(ventanaS / 60)} min no alcanza: a ${String(cicloRef).replace('.', ',')} s por pieza, ${miles(meta)} piezas necesitan al menos ${Math.ceil(minimoS / 60)} min sin ninguna pérdida`);
    }
}

// Cola: con otra orden vigente y «cola»: true, la orden espera su turno (no reemplaza a nadie)
if ((o.cola === true || o.encolar === true) && scada.orden && !previa) {
    const cola = scada.cola || (scada.cola = []);
    const pr = num(o.prioridad);
    const prioridad = pr !== null && Number.isInteger(pr) && pr >= 1 && pr <= 9 ? pr : 5;
    const i = cola.findIndex(x => x.id === id);
    const entrada = {
        id, meta, piezasPorLote: P, productoId: o.producto_id ? idLimpio(o.producto_id) : null,
        producto: o.producto ? limpio(o.producto, 60) : ref.producto, receta: o.receta ? limpio(o.receta, 30) : ref.receta, tina: o.tina ? limpio(o.tina, 20) : ref.tina,
        lotes: ids.map((lid, k) => ({ id: lid, piezas: Math.min(P, meta - k * P), buenas: 0, rechazadas: 0, t0: null, t1: null })),
        idxLote: 0, producido: 0, procesadas: 0, rechazadas: 0, tBuenas: 0, tRech: 0, tInicioReal: null, cumplidaTs: null, estado: 'EN_COLA', avisoDescartado: false,
        cicloIdeal: ciclo, pesoMin: pMin, pesoObj: pObj, inicio: Number.isFinite(t0) ? t0 : null, fin: Number.isFinite(t1) ? t1 : null,
        nota: o.nota ? limpio(o.nota, 140) : '', recibida: i >= 0 ? cola[i].recibida : ahora, avisos, pendienteCiclo: null,
        claveProducto: claveProducto(o.producto ? limpio(o.producto, 60) : ref.producto),
        prioridad, llegada: i >= 0 ? cola[i].llegada : ahora
    };
    if (i >= 0) cola[i] = entrada; else cola.push(entrada);
    cola.sort((a, b) => (a.prioridad - b.prioridad) || (a.llegada - b.llegada));
    global.set('scada', scada);
    const pos = cola.findIndex(x => x.id === id) + 1;
    node.status({ fill: 'blue', shape: 'dot', text: `${id} en cola · puesto ${pos}` });
    return [[Object.assign(acuse(id, 'EN_COLA', { posicion: pos, en_cola: cola.length, prioridad, avisos, lotes: ids, meta_piezas: meta, piezas_por_lote: P }), { retain: false }), estadoCola()],
            i >= 0 ? null : evento(`Orden ${id} en cola (puesto ${pos} de ${cola.length}): ${ids.length} lote(s) = ${miles(meta)} piezas` + (avisos.length ? ` · AVISO: ${avisos[avisos.length - 1]}` : '')),
            { payload: 'render' }];
}

// Otra orden sin cerrar: queda registrada como reemplazada (lo producido no se pierde)
let reemplazo = null;
if (scada.orden && !previa) {
    reemplazo = despedir(Object.assign({}, scada.orden, { estadoFinal: 'REEMPLAZADA' }));
    if (scada.orden.producido > 0 || scada.orden.rechazadas > 0) avisos.push(`reemplaza a la orden ${scada.orden.id}, que iba en ${scada.orden.producido} de ${scada.orden.meta} piezas buenas`);
}

// Ciclo ideal: solo al empezar un turno
let pendienteCiclo = previa ? previa.pendienteCiclo : null;
if (ciclo !== null && ciclo !== cfg.caso.cicloMetaS) {
    const edad = scada.oee && scada.oee.inicio ? ahora - scada.oee.inicio : 0;
    if (edad < 60000) {
        cfg.caso.cicloMetaS = ciclo; global.set('config', cfg);
        aplica.ciclo_ideal_s = 'ahora'; pendienteCiclo = null;
    } else {
        pendienteCiclo = ciclo; aplica.ciclo_ideal_s = 'proximo_turno';
        avisos.push(`el ciclo ideal de ${ciclo} s aplica desde el próximo turno (no se cambia la base del OEE a mitad de turno)`);
    }
}
// Límite de peso: se muestra el del MES; el rechazo lo decide P1
if (pMin !== null) {
    cfg.inspeccion.minimoG = pMin; global.set('config', cfg);
    aplica.peso_minimo_g = 'ahora';
    const p1 = scada.insp ? scada.insp.minimoP1 : null;
    if (typeof p1 === 'number' && p1 !== pMin && !(scada.espec && scada.espec.lineaAplica)) {
        avisos.push(`La inspección de la línea rechaza por debajo de ${p1} g y el MES pide ${pMin} g: el SCADA muestra el límite del MES, pero el rechazo lo aplica la línea (hay que cambiarlo allí)`);
    }
}

const nueva = {
    id, meta, piezasPorLote: P, productoId: o.producto_id ? idLimpio(o.producto_id) : null,
    producto: o.producto ? limpio(o.producto, 60) : ref.producto, receta: o.receta ? limpio(o.receta, 30) : ref.receta, tina: o.tina ? limpio(o.tina, 20) : ref.tina,
    lotes: mismaLista ? previa.lotes : ids.map((lid, i) => ({ id: lid, piezas: Math.min(P, meta - i * P), buenas: 0, rechazadas: 0, t0: null, t1: null })),
    producido: mismaLista ? previa.producido : 0, rechazadas: mismaLista ? previa.rechazadas : 0,
    idxLote: mismaLista ? previa.idxLote : 0, producido: mismaLista ? previa.producido : 0, procesadas: mismaLista ? (previa.procesadas || 0) : 0, rechazadas: mismaLista ? previa.rechazadas : 0,
    tBuenas: mismaLista ? (previa.tBuenas || 0) : 0, tRech: mismaLista ? (previa.tRech || 0) : 0,
    tInicioReal: mismaLista ? previa.tInicioReal : null, cumplidaTs: mismaLista ? previa.cumplidaTs : null,
    estado: mismaLista ? previa.estado : 'EN_CURSO', avisoDescartado: mismaLista ? previa.avisoDescartado : false,
    cicloIdeal: ciclo, pesoMin: pMin, pesoObj: pObj,
    inicio: Number.isFinite(t0) ? t0 : null, fin: Number.isFinite(t1) ? t1 : null,
    nota: o.nota ? limpio(o.nota, 140) : '', recibida: previa ? previa.recibida : ahora, avisos, pendienteCiclo
};
// Producto: se identifica por «producto_id»; sin él, por el código (Q1, Q2…) o el nombre. «cambioProducto» guarda con qué
// venía la línea cuando es distinto: el modo automático no arranca solo un producto nuevo.
nueva.claveProducto = claveProducto(nueva.producto);
const antes = scada.productoLinea;
nueva.cambioProducto = previa && previa.claveProducto === nueva.claveProducto ? (previa.cambioProducto || null)
    : (antes && antes.clave !== nueva.claveProducto ? antes.nombre : null);
if (!mismaLista) scada.ordenPrev = null;                       // el avance cuenta desde ahora, no desde antes de la orden
const igual = mismaLista && JSON.stringify(Object.assign({}, previa, { recibida: 0 })) === JSON.stringify(Object.assign({}, nueva, { recibida: 0 }));
scada.orden = nueva;
global.set('scada', scada);
node.status({ fill: avisos.length ? 'yellow' : 'green', shape: 'dot', text: `${id} · ${n} lote(s) · meta ${meta}` });

const estado = avisos.length ? 'ACEPTADA_CON_AVISO' : 'ACEPTADA';
const nuevoAcuse = acuse(id, estado, { avisos, aplica, lotes: ids, meta_piezas: meta, piezas_por_lote: P });
const salida = [reemplazo ? reemplazo.concat(nuevoAcuse) : nuevoAcuse, null, { payload: 'render' }];
if (!igual) {   // un reenvío idéntico (p. ej. el retenido al reconectar) no llena la bitácora
    salida[1] = evento(`Orden ${id} aceptada: ${n} lote(s) de ${miles(P)} piezas = meta ${miles(meta)}` +
        (ciclo !== null ? ` · ciclo ideal ${ciclo} s (${aplica.ciclo_ideal_s === 'proximo_turno' ? 'desde el próximo turno' : 'aplicado'})` : '') +
        (pMin !== null ? ` · peso mínimo ${pMin} g` : '') + (avisos.length ? ` · AVISO: ${avisos[avisos.length - 1]}` : ''));
}
return salida;
