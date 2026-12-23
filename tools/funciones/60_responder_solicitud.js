// El operador responde desde la franja amarilla del panel. Llegan dos clases de decisión:
//
// 1. SOLICITUD DEL MES  {id, decision: 'aceptar' | 'rechazar'}
//      PARO          aceptar → STOP a NX y a ABB (por el flujo normal de comandos: confirmación y bitácora incluidas)
//      CERRAR_TURNO  aceptar → cierre de turno (registro al MES, informe y turno nuevo)
//    En los dos casos se responde al MES (apm/mes/solicitud/resp).
//
// 2. ORDEN CUMPLIDA     {id, de: 'orden', decision: 'cerrar' | 'cerrar_parar' | 'seguir'}
//      cerrar        → se DESPACHA la orden: registro de la orden (lotes, tiempos, piezas) al MES en apm/mes/orden/cierre
//                      y acuse COMPLETADA; la orden deja de estar vigente y la línea sigue como está
//      cerrar_parar  → lo mismo y además STOP a NX y a ABB
//      seguir        → se oculta el aviso y se sigue contando como excedente (la orden sigue abierta)
//
// El STOP operativo no sustituye la seguridad de la celda.
// Salidas: 1 MQTT hacia el MES (uno o varios) · 2 bitácora · 3 refrescar panel · 4 órdenes STOP · 5 cierre de turno
const scada = global.get('scada');
if (!scada) return null;
const inf = global.get('informes');
const d = msg.payload;
if (!d || typeof d !== 'object') return null;
if (d.de === 'paro') return null;                 // «Terminar paro programado» lo atiende «Paros programados»
if (d.de === 'auto') return null;                 // las decisiones del modo automático las atiende «Modo automático de órdenes»
const ahora = Date.now();
const iso = (t) => t ? new Date(t).toISOString() : null;
const evento = (mensaje) => ({ payload: { sistema: d.de === 'alarma' ? 'SCADA' : 'MES', tipo: 'OPERACIÓN', mensaje } });
const dur = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), z = Math.round(s % 60); return h ? `${h} h ${m} min` : (m ? `${m} min ${z} s` : `${z} s`); };
const STOPS = [{ payload: { sis: 'nx', cmd: 'STOP' } }, { payload: { sis: 'abb', cmd: 'STOP' } }];

// ── 0 · reconocimiento de alarmas (ISA-18.2): UNA por una. El operador reconoce la que está viendo, no «todas» ──
if (d.de === 'alarma') {
    if (d.decision !== 'reconocer') return null;      // suprimir y restituir las atiende «Supresión de alarmas»
    const clave = typeof d.clave === 'string' ? d.clave : '';
    const a = Object.prototype.hasOwnProperty.call(scada.alarmas || {}, clave) ? scada.alarmas[clave] : null;
    if (!a || a.reconocida) return null;              // sin clave, desconocida o ya reconocida: no cambia nada
    a.reconocida = true; a.reconocidaTs = ahora;
    global.set('scada', scada);
    return [null, evento(`El operador reconoció la alarma [${a.prioridad}] ${a.mensaje.slice(0, 160)}`),
            { payload: 'render' }, null, null];
}

// ── 2 · orden cumplida ──
if (d.de === 'orden') {
    const ord = scada.orden;
    if (!ord || ord.id !== d.id || !['cerrar', 'cerrar_parar', 'seguir'].includes(d.decision)) return null;   // respuesta vieja o ajena
    if (d.decision === 'seguir') {
        ord.avisoDescartado = true;
        global.set('scada', scada);
        return [null, evento(`El operador sigue produciendo tras cumplir la orden ${ord.id}: lo que salga cuenta como excedente`), { payload: 'render' }, null, null];
    }
    const fin = ord.cumplidaTs || ahora;
    const dS = ord.tInicioReal ? Math.round((fin - ord.tInicioReal) / 1000) : null;
    const rec = {
        tipo: 'registro_orden', version: 1, id: ord.id, estado: ord.cumplidaTs ? 'COMPLETADA' : 'CERRADA_INCOMPLETA', origen: 'P3-SCADA', linea: 'E16',
        producto_id: ord.productoId || undefined, producto: ord.producto, receta: ord.receta, tina: ord.tina, meta_piezas: ord.meta, piezas_por_lote: ord.piezasPorLote,
        producido: ord.producido, procesadas: (ord.procesadas !== undefined ? ord.procesadas : ord.producido + ord.rechazadas), excedente: Math.max(0, ord.producido - ord.meta), rechazadas: ord.rechazadas,
        producido_turno: ord.tBuenas || 0, rechazadas_turno: ord.tRech || 0,
        cumplimiento: ord.meta ? +(ord.producido / ord.meta).toFixed(4) : null,
        rendimiento_buenas: (ord.procesadas !== undefined ? ord.procesadas : ord.producido + ord.rechazadas) ? +(ord.producido / (ord.procesadas !== undefined ? ord.procesadas : ord.producido + ord.rechazadas)).toFixed(4) : null,
        recibida: iso(ord.recibida), inicio_real: iso(ord.tInicioReal), cumplida: iso(ord.cumplidaTs), cierre: iso(ahora),
        duracion_s: dS, duracion_hasta_cierre_s: ord.tInicioReal ? Math.round((ahora - ord.tInicioReal) / 1000) : null,
        ventana_programada_s: ord.inicio && ord.fin ? Math.round((ord.fin - ord.inicio) / 1000) : null,
        a_tiempo: ord.fin && ord.cumplidaTs ? ord.cumplidaTs <= ord.fin : null,
        ritmo_piezas_h: dS ? +(ord.producido / (dS / 3600)).toFixed(1) : null,
        ciclo_medio_s: dS && (ord.procesadas !== undefined ? ord.procesadas : ord.producido + ord.rechazadas) ? +(dS / (ord.procesadas !== undefined ? ord.procesadas : ord.producido + ord.rechazadas)).toFixed(2) : null,
        lotes: ord.lotes.map(l => ({ id: l.id, piezas: l.piezas, buenas: l.buenas, rechazadas: l.rechazadas, inicio: iso(l.t0), fin: iso(l.t1),
                                      duracion_s: l.t0 ? Math.round(((l.t1 || ahora) - l.t0) / 1000) : null }))
    };
    (scada.ordenesCerradas = scada.ordenesCerradas || []).push(rec);
    scada.orden = null; scada.ordenPrev = null;
    global.set('scada', scada);
    if (inf) inf.guardarOrden(rec);
    const para = d.decision === 'cerrar_parar';
    node.status({ fill: 'green', shape: 'dot', text: `orden ${ord.id} ${rec.estado}` });
    return [
        [{ topic: 'apm/mes/orden/cierre', retain: true, qos: 1, payload: rec },
         { topic: 'apm/mes/orden/estado', retain: true, qos: 1, payload: { id: ord.id, estado: rec.estado, ts: iso(ahora), producido: ord.producido, meta_piezas: ord.meta } }],
        evento(`Orden ${ord.id} ${rec.estado === 'COMPLETADA' ? 'despachada' : 'cerrada sin completar'}: ${rec.producido} de ${rec.meta_piezas} piezas buenas (${rec.procesadas} procesadas)` +
               (dS ? ` en ${dur(dS)}` : '') + ` · ${rec.lotes.length} lote(s) · ${(scada.brokerMes || scada.broker).conectado && !(global.get('bandejaMes') || []).length ? 'registro enviado al MES' : 'registro pendiente de envío al MES'}${para ? ' · línea detenida' : ''}`),
        { payload: 'render' }, para ? STOPS : null, null
    ];
}

// ── 1 · solicitud del MES ──
const sol = scada.solicitud;
if (!sol || d.id !== sol.id || !['aceptar', 'rechazar'].includes(d.decision)) return null;   // respuesta vieja o ajena
const acepta = d.decision === 'aceptar';
scada.solicitud = null;
global.set('scada', scada);
const respuesta = {
    topic: 'apm/mes/solicitud/resp', retain: false, qos: 1,
    payload: { id: sol.id, accion: sol.accion, respuesta: acepta ? 'ACEPTADA' : 'RECHAZADA', por: 'operador', ts: iso(ahora) }
};
const que = sol.accion === 'PARO' ? 'paro de la línea' : 'cierre de turno';
node.status({ fill: acepta ? 'green' : 'grey', shape: 'dot', text: `${sol.accion} ${acepta ? 'aceptada' : 'rechazada'}` });
return [
    respuesta, evento(`El operador ${acepta ? 'aceptó' : 'rechazó'} la solicitud del MES de ${que} (${sol.id})`), { payload: 'render' },
    acepta && sol.accion === 'PARO' ? STOPS : null,
    acepta && sol.accion === 'CERRAR_TURNO' ? { payload: 'cerrar' } : null
];
