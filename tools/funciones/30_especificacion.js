// LA ORDEN BAJA A LOS EQUIPOS (cada 1 s). El SCADA envía a la línea y al robot QUÉ deben estar haciendo:
//   apm/nx/config   {orden, lote, producto_id, producto, receta, peso_minimo_g, version, ts}   (retenido)
//   apm/abb/config  {orden, lote, producto_id, producto, version, ts}                           (retenido)
// No es una orden de movimiento: no arranca ni detiene nada. Quien recibe decide cómo usarlo y debe validar lo que llega.
// ENVIADO NO ES APLICADO. Un dato solo se da por aplicado cuando el equipo lo devuelve en lo que hace:
//   · línea: cada pieza inspeccionada llega con el límite usado («minimo») y su lote («lote»);
//   · robot: el tag «producto_aplicado», leído del controlador (nunca copiado de lo recibido).
// Estados por dato: PENDIENTE (aún no hay con qué comprobarlo) · APLICADO · DISTINTO (el equipo hace otra cosa: alarma en
// «Vigilancia») · SIN_DATO (el equipo no informa ese dato: no hay alarma, se ve «sin confirmar»).
// Las piezas que ya estaban pesadas cuando cambió el dato llegan con el anterior: por eso hay un margen antes de juzgar.
// Entradas: topic 'tick' · Salidas: 1 MQTT hacia P1 y P2 · 2 bitácora · 3 refrescar panel
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
const MARGEN_NX = 30000, MARGEN_ABB = 20000;
const E = scada.espec || (scada.espec = { datos: null, ts: 0, version: 0, desde: {}, nx: null, abb: null, conectado: false, lineaAplica: false, avisado: {} });
const ev = [], mqtt = [];
const evento = (mensaje) => ev.push({ payload: { sistema: 'SCADA', tipo: 'OPERACIÓN', mensaje } });
const miles = (x) => String(x).replace('.', ',');

// ── 1 · lo que deben estar haciendo ahora ──
const o = scada.orden;
const lote = o && o.lotes && o.lotes.length ? o.lotes[Math.min(o.idxLote || 0, o.lotes.length - 1)].id : null;
const datos = { orden: o ? o.id : null, lote, producto_id: o ? (o.claveProducto || null) : null,
                producto: o ? o.producto : null, receta: o ? o.receta : null, peso_minimo_g: cfg.inspeccion.minimoG };
const cambioDatos = !E.datos || JSON.stringify(E.datos) !== JSON.stringify(datos);
const reconectado = !!scada.broker.conectado && !E.conectado;
E.conectado = !!scada.broker.conectado;

if (cambioDatos) {
    for (const k of ['peso_minimo_g', 'lote', 'producto_id']) if (!E.datos || E.datos[k] !== datos[k]) E.desde[k] = ahora;
    E.datos = datos; E.ts = ahora; E.version++; E.avisado = {};
    if (datos.orden) evento(`Orden enviada a los equipos: ${datos.producto_id || '—'} · lote ${datos.lote} · mínimo ${miles(datos.peso_minimo_g)} g`);
}
if ((cambioDatos || reconectado) && scada.broker.conectado) {
    const base = { orden: datos.orden, lote: datos.lote, producto_id: datos.producto_id, producto: datos.producto, version: E.version, ts: new Date(ahora).toISOString(), origen: 'P3-SCADA' };
    mqtt.push({ topic: 'apm/nx/config', retain: true, qos: 1, payload: Object.assign({ receta: datos.receta, peso_minimo_g: datos.peso_minimo_g }, base) });
    mqtt.push({ topic: 'apm/abb/config', retain: true, qos: 1, payload: base });
} else if (cambioDatos) E.conectado = false;                       // sin broker: se envía al reconectar

// ── 2 · lo que los equipos muestran que están haciendo ──
const juzgar = (campo, enviado, visto, tVisto, margen) => {
    // visto: lo que el equipo muestra (undefined: no informa) · tVisto: cuándo lo mostró (null: todavía nada)
    if (enviado === null || enviado === undefined) return null;
    const desde = E.desde[campo] || E.ts;
    if (tVisto === null || tVisto < desde) return { estado: 'PENDIENTE', enviado, aplicado: null };
    if (visto !== undefined && String(visto).toUpperCase() === String(enviado).toUpperCase()) return { estado: 'APLICADO', enviado, aplicado: visto };
    if (tVisto < desde + margen) return { estado: 'PENDIENTE', enviado, aplicado: null };
    return visto === undefined ? { estado: 'SIN_DATO', enviado, aplicado: null } : { estado: 'DISTINTO', enviado, aplicado: visto };
};
const resumen = (campos) => {
    const e = Object.values(campos).filter(Boolean).map(c => c.estado);
    if (!e.length) return null;
    return ['DISTINTO', 'PENDIENTE', 'SIN_DATO'].find(x => e.includes(x)) || 'APLICADO';
};
const ult = scada.insp && scada.insp.lista && scada.insp.lista[0];
const nx = {
    peso_minimo_g: juzgar('peso_minimo_g', datos.peso_minimo_g, ult ? ult.minimo : undefined, ult ? ult.ts : null, MARGEN_NX),
    lote: juzgar('lote', datos.lote, ult && ult.lote ? ult.lote : undefined, ult ? ult.ts : null, MARGEN_NX)
};
const tagRobot = scada.abb.tags && scada.abb.tags.producto_aplicado;
// el robot informa por un tag, que es su valor ACTUAL mientras esté comunicado; si no lo informa, pasado el margen es «sin confirmar»
const robotVivo = scada.abb.online !== false && !!scada.abb.ultimo && ahora - scada.abb.ultimo < cfg.sinSenalMs;
const tRobot = robotVivo && (tagRobot || ahora - (E.desde.producto_id || E.ts) >= MARGEN_ABB) ? ahora : null;
const abb = { producto_id: juzgar('producto_id', datos.producto_id, tagRobot ? tagRobot.v : undefined, tRobot, MARGEN_ABB) };

const antes = JSON.stringify([E.nx && E.nx.estado, E.abb && E.abb.estado]);
E.nx = datos.orden ? { estado: resumen(nx), campos: nx } : null;
E.abb = datos.orden ? { estado: resumen(abb), campos: abb } : null;
// la línea demostró que toma lo que se le envía (el lote solo lo puede saber por aquí)
if (nx.lote && nx.lote.estado === 'APLICADO') E.lineaAplica = true;
for (const [sis, nombre] of [['nx', 'La línea'], ['abb', 'El robot']]) {
    if (E[sis] && E[sis].estado === 'APLICADO' && !E.avisado[sis]) { E.avisado[sis] = true; evento(`${nombre} confirma que aplica la orden (${datos.producto_id || '—'}, lote ${datos.lote})`); }
}

global.set('scada', scada);
const cambioEstado = antes !== JSON.stringify([E.nx && E.nx.estado, E.abb && E.abb.estado]);
node.status({ fill: (E.nx && E.nx.estado === 'DISTINTO') || (E.abb && E.abb.estado === 'DISTINTO') ? 'yellow' : 'green', shape: 'dot',
              text: datos.orden ? `${datos.producto_id} · ${datos.lote} · línea ${E.nx.estado} · robot ${E.abb.estado}` : 'sin orden' });
return [mqtt.length ? mqtt : null, ev.length ? ev : null, cambioDatos || cambioEstado ? { payload: 'render' } : null];
