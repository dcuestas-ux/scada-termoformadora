// MODO AUTOMÁTICO DE ÓRDENES (cada 1 s y cuando el operador toca el interruptor o los botones de la franja).
// El operador lo ACTIVA al empezar el turno (siempre arranca apagado): esa es la autorización. Con el modo activo:
//   · llega una orden LIMPIA (sin avisos) y la línea está libre y sana  → cuenta regresiva de 30 s y START (NX y luego ABB)
//   · la orden se cumple                                                  → cuenta regresiva de 30 s, despacho al MES y paro
//   · cualquier caso especial (orden con aviso, equipo en falla o sin señal, alarma ALTA, solicitud del MES pendiente,
//     turno cerca del límite) NO arranca solo: queda en la franja para que decida el operador.
// HORA DE LA ORDEN: antes de la hora «inicio» no arranca nada solo. Queda anunciada (pendiente HORA) y el operador puede
// adelantarla o dejarla en manual. Tampoco sigue de largo hacia una orden en cola cuya hora no ha llegado: detiene la línea.
// CAMBIO DE PRODUCTO: si la orden en cola es de otro producto, la línea también se detiene; y una orden de un producto
// distinto al que venía corriendo no arranca sola: el operador confirma que la línea está preparada.
// El operador puede cancelar o adelantar cualquier cuenta regresiva. Los START/STOP salen por el flujo normal de comandos
// (permisivo NX→ABB, confirmación, alarma si no responden). PARO y CERRAR_TURNO del MES siguen siendo SIEMPRE del operador.
// El STOP operativo y este arranque NO sustituyen la seguridad de la celda.
// Entradas: topic 'tick' (1 s) · {de:'auto', decision: activar | desactivar | cancelar | ahora | espera | seguir, id}
// Salidas: 1 comandos START/STOP · 2 bitácora · 3 refrescar panel · 4 decisión sobre la orden (hacia «Responder solicitud»)
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
const ESPERA_MS = 30000, ARRANQUE_MS = 20000;
const A = scada.auto || (scada.auto = { activo: false, pendiente: null, intentada: null, fase: null,
                                       cuenta: { inicios: 0, cierres: 0, cancelados: 0, decisiones: 0 } });
const ev = [], cmds = [], decisiones = [];
const evento = (mensaje, tipo) => ev.push({ payload: { sistema: 'SCADA', tipo: tipo || 'OPERACIÓN', mensaje } });
const orden = scada.orden;
let cambio = false;

// ── bloqueos: DUROS (el equipo no puede arrancar) y BLANDOS (el operador puede decidir seguir) ──
const duros = () => {
    const r = [];
    for (const [sis, nombre] of [['nx', 'la línea NX'], ['abb', 'el robot ABB']]) {
        const s = scada[sis];
        const sinSenal = s.online === false || !(s.ultimo && ahora - s.ultimo < cfg.sinSenalMs);
        if (sinSenal) r.push(`${nombre} no tiene comunicación`);
        else if (s.estado === 'FALLA') r.push(`${nombre} está en falla`);
    }
    return r;
};
const blandos = (conAvisos) => {
    const r = [];
    if (orden && orden.cambioProducto) r.push(`cambio de producto, de ${orden.cambioProducto} a ${orden.producto}: confirme que la línea está preparada`);
    if (conAvisos && orden && orden.avisos && orden.avisos.length) r.push('la orden se aceptó con aviso: ' + orden.avisos[orden.avisos.length - 1]);
    if (Object.values(scada.alarmas || {}).some(a => a.prioridad === 'ALTA')) r.push('hay alarmas ALTA activas');
    if (scada.solicitud) r.push('hay una solicitud del MES esperando al operador');
    const o = scada.oee, maxS = (cfg.turno && cfg.turno.maxS) || 25200, avisoS = (cfg.turno && cfg.turno.avisoS) || 1800;
    if (o && o.inicio && (ahora - o.inicio) / 1000 > maxS - avisoS) r.push('el turno está cerca de su límite de 7 h');
    return r;
};
const enMarcha = (sis) => scada[sis].estado === 'EN_MARCHA';
const iniciarArranque = (motivo) => {
    A.fase = { t0: ahora, abbEnviado: false };
    if (!enMarcha('nx')) cmds.push({ payload: { sis: 'nx', cmd: 'START' } });
    evento(`Arranque automático de la orden ${orden.id}${motivo ? ' (' + motivo + ')' : ''}: START a la línea NX y después al robot ABB`);
    A.cuenta.inicios++;
    A.intentada = orden.id; A.pendiente = null; cambio = true;
};
// ¿puede la línea seguir sin parar con la primera orden en cola? No, si su hora no ha llegado o es de otro producto
const continuacion = () => {
    const q = scada.cola && scada.cola[0];
    if (!q) return { sigue: null, motivoParo: null, proxima: null };
    const otro = !!(orden && orden.claveProducto && q.claveProducto && q.claveProducto !== orden.claveProducto);
    const motivoParo = otro ? 'PRODUCTO' : (q.inicio && q.inicio > ahora ? 'HORA' : null);
    return { sigue: motivoParo ? null : q.id, motivoParo, proxima: q };
};
const porQuePara = (c) => c.motivoParo === 'PRODUCTO' ? `la orden siguiente ${c.proxima.id} es de otro producto (${c.proxima.producto})`
    : `la orden siguiente ${c.proxima.id} está programada para las ${horaTexto(c.proxima.inicio)}`;
const horaTexto = (t) => {
    const f = new Date(t), h = f.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return f.toDateString() === new Date(ahora).toDateString() ? h : `${h} del ${f.toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}`;
};
const cerrarYParar = () => {
    const c = continuacion();                                      // con otra orden que pueda seguir, la línea SIGUE
    decisiones.push({ payload: { id: orden.id, decision: c.sigue ? 'cerrar' : 'cerrar_parar', de: 'orden' } });
    evento(`Cierre automático de la orden ${orden.id}: se despacha al MES y ` + (c.sigue ? `la línea sigue con la orden ${c.sigue}`
        : 'se detiene la línea' + (c.proxima ? `: ${porQuePara(c)}` : '')));
    if (!c.sigue) { A.paradaTs = ahora; A.paradaAntesDe = c.proxima ? c.proxima.id : null; }
    A.cuenta.cierres++; A.pendiente = null; cambio = true;
};

// ── 1 · lo que hace el operador ──
const d = msg.topic === 'tick' ? null : msg.payload;
if (d && d.de === 'auto') {
    if (d.decision === 'activar' && !A.activo) {
        A.activo = true; A.intentada = null; cambio = true;
        evento('Modo automático de órdenes ACTIVADO por el operador: las órdenes limpias arrancan solas tras 30 s; los casos especiales esperan su decisión');
    } else if (d.decision === 'desactivar' && A.activo) {
        A.activo = false; A.pendiente = null; A.fase = null; cambio = true;
        evento('Modo automático de órdenes DESACTIVADO por el operador: todo vuelve a ser manual');
    } else if (A.pendiente && orden && A.pendiente.id === orden.id) {
        const p = A.pendiente;
        if (p.tipo === 'INICIO' && d.decision === 'cancelar') {
            A.intentada = orden.id; A.pendiente = null; A.cuenta.cancelados++; cambio = true;
            evento(`El operador canceló el arranque automático de la orden ${orden.id}: el START queda en manual`);
        } else if (p.tipo === 'INICIO' && d.decision === 'ahora') {
            iniciarArranque('adelantado por el operador');
        } else if (p.tipo === 'DECISION' && d.decision === 'ahora') {
            const bloqueo = duros();
            if (bloqueo.length) { evento('No se puede arrancar: ' + bloqueo.join(' y ')); }
            else { A.cuenta.decisiones++; iniciarArranque('decidido por el operador'); }
        } else if (p.tipo === 'HORA' && d.decision === 'ahora') {
            const bloqueo = duros();
            if (bloqueo.length) { evento('No se puede arrancar: ' + bloqueo.join(' y ')); }
            else { A.cuenta.decisiones++; iniciarArranque('adelantado por el operador, antes de la hora programada'); }
        } else if ((p.tipo === 'DECISION' || p.tipo === 'HORA') && d.decision === 'espera') {
            A.intentada = orden.id; A.pendiente = null; A.cuenta.decisiones++; cambio = true;
            evento(`El operador dejó en espera la orden ${orden.id}: el START queda en manual`);
        } else if (p.tipo === 'CIERRE' && d.decision === 'seguir') {
            decisiones.push({ payload: { id: orden.id, decision: 'seguir', de: 'orden' } });
            A.pendiente = null; A.cuenta.cancelados++; cambio = true;
        } else if (p.tipo === 'CIERRE' && d.decision === 'ahora') {
            cerrarYParar();
        }
    }
}

// ── 2 · cada segundo ──
if (A.pendiente && (!orden || orden.id !== A.pendiente.id)) { A.pendiente = null; cambio = true; }          // la orden cambió: se descarta
if (A.pendiente && A.pendiente.tipo === 'CIERRE' && orden && orden.avisoDescartado) { A.pendiente = null; cambio = true; }
if (!A.activo) {
    if (A.pendiente) { A.pendiente = null; cambio = true; }
} else if (scada.paroProg && (!A.pendiente || A.pendiente.tipo !== 'CIERRE') && !(orden && orden.cumplidaTs)) {
    // paro programado en curso: ni cuenta regresiva ni preguntas; al terminar se vuelve a evaluar
    if (A.pendiente) { A.pendiente = null; cambio = true; evento('Paro programado: el arranque automático espera a que termine'); }
} else if (orden) {
    const antesDeHora = !!(orden.inicio && ahora < orden.inicio);
    // llegó la hora: se evalúa como una orden recién llegada · el MES movió la hora hacia adelante: lo pendiente se descarta
    if (A.pendiente && A.pendiente.tipo !== 'CIERRE' && (A.pendiente.tipo === 'HORA') !== antesDeHora) { A.pendiente = null; cambio = true; }
    const p = A.pendiente;
    // la línea todavía frena tras un paro pedido aquí: se espera a que pare antes de evaluar la orden siguiente
    const frenando = !!(A.paradaTs && ahora - A.paradaTs < ARRANQUE_MS && (enMarcha('nx') || enMarcha('abb')));
    if (p && p.tipo === 'CIERRE') { const c = continuacion(); p.sigue = c.sigue; p.motivoParo = c.motivoParo; }
    if (p && p.tipo !== 'CIERRE' && enMarcha('nx') && enMarcha('abb')) {   // el operador arrancó a mano: no hay nada que decidir
        A.pendiente = null; cambio = true;
        if (p.tipo !== 'HORA') A.intentada = orden.id;         // antes de su hora no se da por arrancada: la línea puede estar frenando
    } else if (p && p.tipo === 'INICIO') {
        const bloqueo = duros().concat(blandos(false));
        if (bloqueo.length) {                                       // algo cambió durante la cuenta: pasa a decisión del operador
            A.pendiente = { tipo: 'DECISION', id: orden.id, motivos: bloqueo, desde: ahora }; cambio = true;
            evento(`El arranque automático de la orden ${orden.id} se detuvo: ${bloqueo.join('; ')}. Decide el operador`);
        } else if (ahora >= p.vence) iniciarArranque('');
    } else if (p && p.tipo === 'CIERRE') {
        if (ahora >= p.vence) cerrarYParar();
    } else if (!p) {
        if (orden.cumplidaTs && !orden.avisoDescartado) {
            const c = continuacion();
            A.pendiente = { tipo: 'CIERRE', id: orden.id, desde: ahora, vence: ahora + ESPERA_MS, sigue: c.sigue, motivoParo: c.motivoParo }; cambio = true;
            evento(c.sigue ? `Orden ${orden.id} cumplida: se despachará al MES y la línea seguirá con la orden ${c.sigue} en 30 s`
                : `Orden ${orden.id} cumplida: se despachará al MES y se detendrá la línea en 30 s` + (c.proxima ? `: ${porQuePara(c)}` : '') + ' (el operador puede seguir produciendo)');
            // una pieza que salga mientras la línea frena cuenta en la orden recién activada: no por eso se da por iniciada
        } else if (!orden.cumplidaTs && (!orden.tInicioReal || A.paradaAntesDe === orden.id) && A.intentada !== orden.id && !A.fase) {
            if (frenando) {
                // nada todavía
            } else if (enMarcha('nx') && enMarcha('abb')) {
                if (!antesDeHora) A.intentada = orden.id;            // la línea ya está en marcha: no hay nada que arrancar
            } else if (antesDeHora) {
                A.pendiente = { tipo: 'HORA', id: orden.id, motivos: blandos(false).filter(m => /^cambio de producto/.test(m)), desde: ahora }; cambio = true;
                evento(`Orden ${orden.id} programada para las ${horaTexto(orden.inicio)}: el modo automático no la arranca antes`);
            } else {
                const bloqueo = duros().concat(blandos(true));
                if (bloqueo.length) {
                    A.pendiente = { tipo: 'DECISION', id: orden.id, motivos: bloqueo, desde: ahora }; cambio = true;
                    evento(`La orden ${orden.id} no arranca sola: ${bloqueo.join('; ')}. Decide el operador`);
                } else {
                    A.pendiente = { tipo: 'INICIO', id: orden.id, desde: ahora, vence: ahora + ESPERA_MS }; cambio = true;
                    evento(`Orden ${orden.id} lista: arranque automático en 30 s (el operador puede cancelar)`);
                }
            }
        }
    }
}

// ── 3 · secuencia de arranque: primero NX y, cuando está en marcha, ABB (el permisivo bloquea el START del robot sin la banda) ──
if (A.fase) {
    const f = A.fase;
    if (enMarcha('nx') && !enMarcha('abb') && !f.abbEnviado) { cmds.push({ payload: { sis: 'abb', cmd: 'START' } }); f.abbEnviado = true; }
    if (enMarcha('nx') && enMarcha('abb')) {
        evento('Arranque automático completo: línea NX y robot ABB en marcha'); A.fase = null; cambio = true;
    } else if (ahora - f.t0 > ARRANQUE_MS) {
        evento('El arranque automático no se completó en 20 s: revisar la línea y arrancar a mano', 'ALARMA'); A.fase = null; cambio = true;
    }
}

global.set('scada', scada);
node.status({ fill: A.activo ? 'green' : 'grey', shape: A.pendiente ? 'dot' : 'ring', text: A.activo ? (A.pendiente ? A.pendiente.tipo : 'automático activo') : 'manual' });
const refrescar = cambio || A.pendiente || A.fase ? { payload: 'render' } : null;
return [cmds.length ? cmds : null, ev.length ? ev : null, refrescar, decisiones.length ? decisiones : null];
