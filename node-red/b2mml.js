// B2MML (la versión XML de ISA-95, de MESA International · versión 0701) para la interfaz con el MES.
// Se expone al flujo como functionGlobalContext.b2mml. Son funciones puras: no leen ni escriben nada.
//   desempeno(registro, publicado)  registro de turno del SCADA → XML OperationsPerformance
//   programa(arbol)                 XML OperationsSchedule ya leído por el nodo «xml» → órdenes en el formato del SCADA
// El orden de los elementos sigue la secuencia del esquema oficial. Correspondencia: docs/B2MML.md
const NS = 'http://www.mesa.org/xml/B2MML';

// ───────────────────────── escritura ─────────────────────────
// XML 1.0 no admite la mayoría de los caracteres de control ni medias parejas de caracteres
const valido = (t) => String(t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, ' ')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, ' ');
const esc = (t) => valido(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hay = (v) => v !== undefined && v !== null && v !== '';

// Un elemento es [nombre, contenido, atributos]. Lo que no tiene contenido no se escribe.
function escribir(el, sangria) {
    if (!el) return '';
    const [nombre, contenido, atributos] = el;
    const attrs = Object.entries(atributos || {}).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
    if (Array.isArray(contenido)) {
        const hijos = contenido.map((h) => escribir(h, sangria + '  ')).filter(Boolean);
        return hijos.length ? `${sangria}<${nombre}${attrs}>\n${hijos.join('\n')}\n${sangria}</${nombre}>` : '';
    }
    return hay(contenido) ? `${sangria}<${nombre}${attrs}>${esc(contenido)}</${nombre}>` : '';
}

const tipoDe = (v) => typeof v === 'boolean' ? 'boolean' : (typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'decimal') : 'string');
const valor = (v, unidad, tipo) => hay(v) ? ['Value', [['ValueString', String(v)], ['DataType', tipo || tipoDe(v)], ['UnitOfMeasure', unidad]]] : null;
// dato de un segmento: SegmentData { ID, Description, Value, SegmentDataChild }
// razones y magnitudes físicas: «decimal» siempre, aunque ese turno el valor caiga en un número entero
const DECIMALES = ['OEE', 'Disponibilidad', 'Rendimiento', 'Calidad', 'Utilizacion', 'OEESobreTurnoCompleto', 'Cumplimiento', 'CicloIdeal', 'CicloMedio',
    'PesoMedio', 'PesoDesviacion', 'PesoMinimoExigido', 'CpkInferior'];
const dato = (id, v, unidad, tipo) => hay(v) ? ['SegmentData', [['ID', id], valor(v, unidad, tipo || (DECIMALES.includes(id) ? 'decimal' : undefined))]] : null;
const datoCompuesto = (id, descripcion, hijos) => ['SegmentData', [['ID', id], ['Description', descripcion],
    ...hijos.filter((h) => hay(h[1])).map(([k, v, u, t]) => ['SegmentDataChild', [['ID', k], valor(v, u, t)]])]];
const cantidad = (n) => ['Quantity', [['QuantityString', String(n)], ['DataType', 'integer'], ['UnitOfMeasure', 'pieza']]];
// «Rechazada» no está en la lista del estándar: se usa Other con OtherValue, que es lo que el esquema prevé
const material = (id, uso, n, extra) => ['MaterialActual', [['ID', id], ['MaterialDefinitionID', extra && extra.definicion], ['MaterialLotID', extra && extra.lote],
    uso === 'Rejected' ? ['MaterialUse', 'Other', { OtherValue: 'Rejected' }] : ['MaterialUse', uso], cantidad(n)]];

const codigoProducto = (texto) => { const m = /^(Q\d+)\b/.exec(String(texto || '')); return m ? m[1] : (texto || null); };
const ESTADO_ORDEN = { COMPLETADA: 'Completed', CUMPLIDA: 'Completed', EN_CURSO: 'Running', CERRADA_INCOMPLETA: 'Aborted', RETIRADA: 'Aborted', REEMPLAZADA: 'Aborted' };

function respuestaTurno(R) {
    const T = R.tiempos_s || {}, O = R.oee || {}, P = R.produccion || {}, L = R.perdidas_piezas || {}, W = R.peso_inspeccion, G = R.gestion_alarmas, E = R.eventos || {};
    const datos = [
        dato('OEE', O.oee), dato('Disponibilidad', O.disponibilidad), dato('Rendimiento', O.rendimiento), dato('Calidad', O.calidad),
        dato('BaseDelOEE', O.base), dato('Utilizacion', O.utilizacion), dato('OEESobreTurnoCompleto', O.oee_turno_completo),
        dato('TiempoTurno', T.turno, 's'), dato('TiempoProgramado', T.programado, 's'), dato('TiempoEnMarcha', T.en_marcha, 's'),
        dato('TiempoParos', T.paros, 's'), dato('TiempoParoProgramado', T.paro_programado, 's'), dato('TiempoSinPrograma', T.sin_programa, 's'),
        dato('PiezasPosibles', L.teorico, 'pieza'), dato('PerdidaPorParos', L.paros, 'pieza'), dato('PerdidaPorVelocidad', L.velocidad, 'pieza'), dato('PerdidaPorRechazos', L.rechazos, 'pieza'),
        dato('OrigenDeLaCalidad', P.calidad_origen),
        dato('CicloIdeal', R.ciclo_ideal_s, 's'), dato('CicloMedio', R.ciclo_medio_turno_s, 's'),
        W ? dato('PesoMedio', W.medio_g, 'g') : null, W ? dato('PesoDesviacion', W.desviacion_g, 'g') : null,
        W ? dato('PesoMinimoExigido', W.minimo_g, 'g') : null, W ? dato('CpkInferior', W.cpk_inferior) : null,
        dato('ParosNoProgramados', R.paros_total), dato('AlarmasAnunciadas', E.alarmas),
        G ? dato('AlarmasPicoEn10min', G.pico_en_10min) : null, G ? dato('SupresionesDeAlarma', (G.supresiones || []).length) : null,
        dato('DatosDelTurnoCompletos', R.datos_turno_completos),
        R.datos_de_ensayo ? dato('IncluyeDatosDeEnsayo', true) : null,
        dato('ObservacionesDelSupervisor', R.observaciones_supervisor),
        ...(R.paros_programados || []).map((p) => datoCompuesto('ParoProgramado', p.nombre, [
            ['Tipo', p.tipo], ['Origen', p.origen], ['Inicio', p.inicio, null, 'dateTime'], ['Fin', p.en_curso ? null : p.fin, null, 'dateTime'], ['Duracion', p.duracion_s, 's'], ['Motivo', p.motivo]])),
        ...Object.entries((P.rechazos_por_causa) || {}).map(([causa, n]) => datoCompuesto('RechazosPorCausa', causa, [['Cantidad', n, 'pieza']]))
    ];
    const personal = [R.responsable ? ['PersonnelActual', [['ID', 'Responsable'], ['PersonID', R.responsable]]] : null,
        ...(R.trabajadores || []).map((n, i) => ['PersonnelActual', [['ID', 'Trabajador-' + (i + 1)], ['PersonID', n]]])];
    return ['OperationsResponse', [['ID', R.id + '-TURNO'], ['Description', 'Totales del turno'], ['StartTime', R.inicio], ['EndTime', R.fin],
        ['OperationsType', 'Production'], ['ResponseState', 'Completed'],
        ['SegmentResponse', [['ID', 'E16-TURNO'], ['ActualStartTime', R.inicio], ['ActualEndTime', R.fin], ...datos, ...personal,
            ['EquipmentActual', [['ID', 'E16'], ['EquipmentID', 'E16']]],
            material('PIEZAS-BUENAS', 'Produced', P.buenas || 0), material('PIEZAS-RECHAZADAS', 'Rejected', P.fallidas || 0)]]]];
}

function respuestaOrden(R, x) {
    const estado = x.estado || 'EN_CURSO';
    const procesadas = x.procesadas !== undefined ? x.procesadas : (x.producido || 0) + (x.rechazadas || 0);
    // el código del producto es el que mandó el MES; sin él (orden hecha a mano) se toma del nombre, como antes
    const definicion = x.producto_id || codigoProducto(x.producto);
    const resumen = ['SegmentResponse', [['ID', 'RESUMEN-ORDEN'],
        ['Description', 'Cantidades ACUMULADAS de la orden (pueden venir de varios turnos). Para sumar por turno use la respuesta de totales del turno'],
        ['ActualStartTime', x.inicio_real], ['ActualEndTime', x.cumplida || x.cierre],
        dato('EstadoEnElSCADA', estado), dato('MetaPiezas', x.meta_piezas, 'pieza'), dato('Procesadas', procesadas, 'pieza'),
        dato('Cumplimiento', x.cumplimiento), dato('Excedente', x.excedente, 'pieza'),
        dato('BuenasEnEsteTurno', x.producido_turno, 'pieza'), dato('RechazadasEnEsteTurno', x.rechazadas_turno, 'pieza'),
        dato('Producto', x.producto), dato('Receta', x.receta), dato('Tina', x.tina),
        material('ORDEN-BUENAS', 'Produced', x.producido || 0, { definicion }), material('ORDEN-RECHAZADAS', 'Rejected', x.rechazadas || 0, { definicion })]];
    const lotes = (x.lotes || []).map((l) => ['SegmentResponse', [['ID', l.id], ['ActualStartTime', l.inicio], ['ActualEndTime', l.fin],
        dato('PiezasDelLote', l.piezas, 'pieza'), dato('Duracion', l.duracion_s, 's'),
        material(l.id + '-BUENAS', 'Produced', l.buenas || 0, { definicion, lote: l.id }),
        material(l.id + '-RECHAZADAS', 'Rejected', l.rechazadas || 0, { definicion, lote: l.id })]]);
    return ['OperationsResponse', [['ID', R.id + '-' + x.id], ['Description', 'Orden de producción'], ['StartTime', x.inicio_real], ['EndTime', x.cumplida || x.cierre],
        ['OperationsType', 'Production'], ['OperationsRequestID', x.id], ['ResponseState', ESTADO_ORDEN[estado] || 'Other'], resumen, ...lotes]];
}

function desempeno(R, publicado) {
    if (!R || !R.id) return null;
    const ordenes = [].concat(R.ordenes_cerradas || [], R.orden ? [R.orden] : []);
    const raiz = ['OperationsPerformance', [
        ['ID', R.id], ['Description', `Desempeño del turno · línea E16 · ${R.planta || ''}`.trim()],
        ['PublishedDate', publicado || R.fin], ['StartTime', R.inicio], ['Endtime', R.fin],      // «Endtime»: así está escrito en el esquema
        ['OperationsType', 'Production'], respuestaTurno(R), ...ordenes.map((x) => respuestaOrden(R, x))], { xmlns: NS }];
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + escribir(raiz, '') + '\n';
}

// ───────────────────────── lectura ─────────────────────────
// El árbol es el que entrega el nodo «xml» de Node-RED (xml2js): cada hijo es una lista; el texto puede venir solo o en «_».
const sinPrefijo = (k) => k.slice(k.indexOf(':') + 1);
const hijos = (nodo, nombre) => {
    if (!nodo || typeof nodo !== 'object') return [];
    return Object.keys(nodo).filter((k) => k !== '$' && k !== '_' && sinPrefijo(k) === nombre).flatMap((k) => [].concat(nodo[k]));
};
const texto = (nodo) => {
    if (nodo === undefined || nodo === null) return null;
    const t = typeof nodo === 'object' ? nodo._ : nodo;
    return typeof t === 'string' && t.trim() !== '' ? t.trim() : null;
};
const de = (nodo, ...ruta) => texto(ruta.reduce((n, nombre) => hijos(n, nombre)[0], nodo));

const UNIDADES_PIEZA = ['pieza', 'piezas', 'pcs', 'piece', 'pieces', 'unit', 'units', 'ea', 'c62', 'h87'];
const PARAMETROS = { cicloideal_s: 'ciclo_ideal_s', pesominimo_g: 'peso_minimo_g', pesoobjetivo_g: 'peso_objetivo_g', receta: 'receta', tina: 'tina', producto: 'producto', nota: 'nota' };
const NUMERICOS = ['ciclo_ideal_s', 'peso_minimo_g', 'peso_objetivo_g'];
const MAX_ORDENES = 20;

function leerPeticion(p, comun) {
    const motivos = [];
    const orden = { id: de(p, 'ID'), cola: true };               // un programa nunca pisa la orden en curso: se encola
    const segmentos = hijos(p, 'SegmentRequirement');
    const lineas = [comun, de(p, 'HierarchyScope', 'EquipmentID'),
        ...segmentos.flatMap((s) => hijos(s, 'EquipmentRequirement').flatMap((e) => hijos(e, 'EquipmentID').map(texto)))].filter(Boolean);
    const ajena = lineas.find((l) => l !== 'E16');
    if (lineas.length) orden.linea = ajena || 'E16';
    const fechas = (propia, delSegmento, elegir) => de(p, propia) || segmentos.map((s) => de(s, delSegmento)).filter(Boolean).sort()[elegir === 'primera' ? 'shift' : 'pop']() || null;
    const inicio = fechas('StartTime', 'EarliestStartTime', 'primera'), fin = fechas('EndTime', 'LatestEndTime', 'ultima');
    for (const [nombre, v] of [['inicio', inicio], ['fin', fin]]) {
        if (v === null) continue;
        if (Number.isNaN(Date.parse(v))) motivos.push(`la fecha de ${nombre} no se entiende: ${v}`); else orden[nombre] = v;
    }
    const prioridad = de(p, 'Priority');
    if (prioridad !== null) orden.prioridad = Number(prioridad);

    for (const s of segmentos) {
        for (const q of hijos(s, 'SegmentParameter')) {
            const campo = PARAMETROS[String(de(q, 'ID') || '').toLowerCase()];
            const v = de(q, 'Value', 'ValueString');
            if (campo && v !== null) orden[campo] = NUMERICOS.includes(campo) ? Number(v.replace(',', '.')) : v;
        }
    }

    // material a producir: o un material por lote (MaterialLotID + piezas), o uno solo con la meta en piezas
    const materiales = segmentos.flatMap((s) => hijos(s, 'MaterialRequirement'))
        .filter((m) => { const uso = de(m, 'MaterialUse'); return uso === null || /produced/i.test(uso); });
    if (!materiales.length) motivos.push('no hay ningún MaterialRequirement a producir');
    const partes = [];
    for (const m of materiales) {
        const q = hijos(m, 'Quantity')[0];
        const n = Number(de(q, 'QuantityString'));
        const unidad = de(q, 'UnitOfMeasure');
        if (unidad !== null && !UNIDADES_PIEZA.includes(unidad.toLowerCase())) motivos.push(`la cantidad viene en «${unidad}»: el SCADA solo entiende piezas y no convierte unidades`);
        else if (!(Number.isInteger(n) && n > 0)) motivos.push('cada MaterialRequirement necesita Quantity/QuantityString con un número entero de piezas');
        const definicion = de(m, 'MaterialDefinitionID');
        if (definicion) orden.producto_id = definicion;
        partes.push({ lote: de(m, 'MaterialLotID'), n });
    }
    const definiciones = new Set(materiales.map((m) => de(m, 'MaterialDefinitionID')).filter(Boolean));
    if (definiciones.size > 1) motivos.push('una orden es de un solo producto: llegan varios MaterialDefinitionID');
    if (partes.length && partes.every((x) => x.lote)) {
        orden.lotes = partes.map((x) => x.lote);
        if (new Set(orden.lotes).size !== orden.lotes.length) motivos.push('hay MaterialLotID repetidos');
        if (new Set(partes.map((x) => x.n)).size > 1) motivos.push('todos los lotes de una orden deben tener las mismas piezas');
        orden.piezas_por_lote = partes[0].n;
    } else if (partes.length === 1) orden.meta_piezas = partes[0].n;
    else if (partes.length) motivos.push('con varios MaterialRequirement cada uno necesita su MaterialLotID');
    return { orden, motivos };
}

// Devuelve { id, ordenes: [...], rechazadas: [{id, motivos}], error }
function programa(arbol) {
    const clave = arbol && typeof arbol === 'object' ? Object.keys(arbol)[0] : null;
    if (!clave || sinPrefijo(clave) !== 'OperationsSchedule') {
        return { id: null, ordenes: [], rechazadas: [], error: 'se esperaba un documento OperationsSchedule de B2MML' };
    }
    const raiz = arbol[clave];
    const id = de(raiz, 'ID');
    const peticiones = hijos(raiz, 'OperationsRequest');
    if (!peticiones.length) return { id, ordenes: [], rechazadas: [], error: 'el programa no trae ningún OperationsRequest' };
    if (peticiones.length > MAX_ORDENES) return { id, ordenes: [], rechazadas: [], error: `el programa trae más de ${MAX_ORDENES} órdenes` };
    const comun = de(raiz, 'HierarchyScope', 'EquipmentID');
    const ordenes = [], rechazadas = [];
    for (const p of peticiones) {
        const { orden, motivos } = leerPeticion(p, comun);
        if (!orden.id) motivos.unshift('falta el ID de un OperationsRequest');
        if (motivos.length) rechazadas.push({ id: orden.id, motivos }); else ordenes.push(orden);
    }
    // la más urgente primero (1 = más urgente); si no hay orden en curso, esa es la que arranca
    const rango = (o) => (o.prioridad >= 1 && o.prioridad <= 9 ? o.prioridad : 5);
    ordenes.sort((a, b) => (rango(a) - rango(b)) || String(a.inicio || '').localeCompare(String(b.inicio || '')));
    return { id, ordenes, rechazadas, error: null };
}

module.exports = { desempeno, programa, NS };
