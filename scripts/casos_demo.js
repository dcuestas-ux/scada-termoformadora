// Casos de demostración: tres turnos de 3 horas simulados con las funciones REALES del flujo (node-red/flows.json),
// con el reloj acelerado (1 s de simulación por iteración). Producen lo mismo que el SCADA entrega al MES:
// registro del turno (JSON), documento (PDF) y registros de órdenes.
//
//   node scripts/casos_demo.js        →  ejemplos_mes/  (se borra y se vuelve a crear; es salida regenerable)
//
// Caso A · turno estable: orden de 1 lote cumplida y despachada, segunda orden en curso, peso capaz.
// Caso B · falla del robot de 25 min, un comando sin respuesta, paro pedido por el MES y cierre pedido por el MES, orden de 2 lotes sin completar.
// Caso C · deriva del peso a la baja, ritmo lento, 5 rechazos de metal seguidos, orden reemplazada por el MES con otro peso mínimo.
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
const salida = path.join(raiz, 'ejemplos_mes');
const flows = JSON.parse(fs.readFileSync(path.join(raiz, 'node-red', 'flows.json'), 'utf8'));
// El modo automático solo se genera para practicar (--con-sim); esta demostración es una práctica y lo usa
if (!flows.some((x) => x.id === 'apm.60.fauto')) flows.push({ id: 'apm.60.fauto', func: fs.readFileSync(path.join(raiz, 'tools', 'funciones', '60_modo_automatico.js'), 'utf8') }, { id: 'apm.60.autot', topic: 'tick' });
const fnode = (id) => { const n = flows.find((x) => x.id === id); if (!n) throw new Error('falta el nodo ' + id); return n; };

// ── reloj simulado: Date() sin argumentos y Date.now() devuelven T ──
const FechaReal = Date;
let T = 0;
global.Date = class extends FechaReal {
    constructor(...a) { if (a.length) super(...a); else super(T); }
    static now() { return T; }
};

// ── aleatorio repetible ──
function aleatorio(semilla) {
    let a = semilla >>> 0;
    return () => { a += 0x6D2B79F5; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ── entorno del flujo ──
const compiladas = new Map();
function compilar(id, codigo) {
    const clave = id + (codigo ? '#i' : '');
    if (!compiladas.has(clave)) compiladas.set(clave, new Function('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', codigo || fnode(id).func));
    return compiladas.get(clave);
}
function entorno(informes) {
    const store = new Map([['informes', informes], ['correo', { habilitado: false }]]);
    const ctx = new Map();
    const ctxApi = { get: (k) => ctx.get(k), set: (k, v) => ctx.set(k, v) };
    return {
        global: { get: (k) => store.get(k), set: (k, v) => store.set(k, v) },
        ctx: ctxApi, node: { status() {}, warn() {}, error() {}, send() {}, done() {} }
    };
}
const correr = (S, id, msg, codigo) => compilar(id, codigo)(msg, S.env.node, S.env.ctx, S.env.ctx, S.env.global, { get() {} }, {});

// ── bitácora: todo lo que las funciones emiten como evento va a la función real de la bitácora ──
function volcar(S, salidas) {
    if (!salidas) return;
    for (const o of [].concat(salidas)) {
        for (const m of [].concat(o || [])) {
            const p = m && m.payload;
            if (p && typeof p === 'object' && p.sistema && p.tipo && p.mensaje) correr(S, 'apm.40.fbit', { payload: p });
        }
    }
}

// ── lo que publican P1 y P2 ──
function publicarP1(S) {
    const d = { Auto: S.nx.auto, BT01_Run: S.nx.auto && S.activa, PE01_Detect: false, Count_Pick: S.pick, Count_OK: S.ok, Count_Reject: S.rech, Reject_Req: false };
    const r = correr(S, 'apm.15.fest', { topic: 'integramotion5/linea/estado', payload: d });
    if (!r) return;
    for (const m of r[0]) tratarModelo(S, correr(S, 'apm.20.fmod', m));
}
function publicarP2(S) {
    if (!S.abb.online) return;
    const estado = S.abb.falla ? 'FALLA' : (S.abb.prog ? 'EN_MARCHA' : 'DETENIDO');
    const tags = [['programa', S.abb.prog && !S.abb.falla], ['piezas_cargadas', S.cargadas], ['tomas_fallidas', S.tomasFallidas], ['respuesta_s', +(1.2 + S.rnd() * 0.5).toFixed(2)]];
    for (const [nombre, valor] of tags) tratarModelo(S, correr(S, 'apm.20.fmod', { payload: { sis: 'abb', clase: 'tag', nombre, valor, ts: T } }));
    tratarModelo(S, correr(S, 'apm.20.fmod', { payload: { sis: 'abb', clase: 'estado', valor: estado, ts: T } }));
}
// salidas del modelo: evento (2) y cambio de estado (3) que confirma comandos
function tratarModelo(S, o) {
    if (!o) return;
    volcar(S, [o[2]]);
    if (o[3]) volcar(S, correr(S, 'apm.30.fconf', o[3]));
}
function conectarP2(S, valor) {
    S.abb.online = valor;
    tratarModelo(S, correr(S, 'apm.20.fmod', { payload: { sis: 'abb', clase: 'online', valor, ts: T } }));
}

// ── operador y MES ──
function comando(S, sis, cmd, demoraS) {
    volcar(S, correr(S, 'apm.30.femit', { payload: { sis, cmd } }));
    const aplicar = () => {
        if (sis === 'nx') S.nx.auto = cmd === 'START'; else S.abb.prog = cmd === 'START';
        T += 300; publicarP1(S); publicarP2(S);
    };
    if (demoraS) S.pendientes.push({ en: S.t + demoraS, fn: aplicar }); else aplicar();
}
function mes(S, topico, cuerpo) {
    S.mesMensajes.push({ t_s: S.t, hora: new FechaReal(T).toISOString(), topico, mensaje: cuerpo });
    const id = { 'apm/mes/orden': 'apm.60.forden', 'apm/mes/solicitud': 'apm.60.fsol' }[topico];
    volcar(S, correr(S, id, { topic: topico, payload: JSON.parse(JSON.stringify(cuerpo)) }));
}
// modo automático de órdenes: lo que el operador toca y lo que la función real decide cada segundo
function autoOperador(S, decision, id) { autoPaso(S, { payload: { de: 'auto', decision, id } }); }
function autoPaso(S, msg) {
    const r = correr(S, 'apm.60.fauto', msg || { topic: 'tick' });
    if (!r) return;
    volcar(S, [r[1]]);
    for (const m of [].concat(r[0] || [])) comando(S, m.payload.sis, m.payload.cmd);
    for (const m of [].concat(r[3] || [])) decidir(S, m.payload);
}
function decidir(S, payload) {
    const o = correr(S, 'apm.60.fresp', { payload });
    if (!o) return;
    volcar(S, o);
    for (const m of [].concat(o[3] || [])) if (m && m.payload && m.payload.cmd) comando(S, m.payload.sis, m.payload.cmd);
    if (o[4]) S.cierraPorMes = true;
}
const datosTurno = (S, responsable, trabajadores) => correr(S, 'apm.50.fdatos', { topic: 'datos', payload: { responsable, trabajadores } });

// ── una pieza ──
function normal(S, mu, sd) { const u = S.rnd(), v = S.rnd(); return mu + sd * Math.sqrt(-2 * Math.log(1 - u)) * Math.cos(2 * Math.PI * v); }
function pieza(S) {
    if (S.rnd() < S.def.pTomaFallida) { S.tomasFallidas++; S.sig = 3; return; }
    S.pick++; S.cargadas++; S.nPieza++;
    const peso = +normal(S, S.def.mu(S.t), S.def.sd).toFixed(1);
    let causa = '';
    if (S.forzar.length) causa = S.forzar.shift();
    else if (S.rnd() < S.def.pMetal) causa = 'Metal detectado';
    else if (peso < 495) causa = 'Bajo peso';
    if (causa) S.rech++; else S.ok++;
    correr(S, 'apm.15.finsp', { payload: { pieza: S.nPieza, peso, minimo: 495, resultado: causa ? 'Rechazada' : 'Conforme', causa } });
}

// ── un segundo de simulación ──
function segundo(S) {
    T += 1000; S.t++;
    const h = S.def.eventos[S.t]; if (h) h(S);
    if (S.def.reglas) S.def.reglas(S);
    for (const p of S.pendientes.filter((x) => x.en <= S.t)) p.fn();
    S.pendientes = S.pendientes.filter((x) => x.en > S.t);
    S.activa = S.nx.auto && S.abb.prog && !S.abb.falla && S.abb.online;
    if (S.activa) {
        S.acc += 1;
        if (S.acc >= S.sig) { S.acc = 0; S.sig = S.def.ciclo * (0.96 + 0.1 * S.rnd()); pieza(S); }
    }
    publicarP1(S); publicarP2(S);
    correr(S, 'apm.20.foee', { topic: 'tick' });
    correr(S, 'apm.20.fhist', { topic: 'tick' });
    correr(S, 'apm.20.fritmo', {});
    volcar(S, correr(S, 'apm.60.favance', {}));
    autoPaso(S);
    volcar(S, correr(S, 'apm.60.fcola', {}));                      // cola de órdenes: activa la siguiente cuando la vigente se cierra
    if (S.t % 5 === 0) volcar(S, correr(S, 'apm.20.fvig', { topic: 'tick' }));
}

// ── cierre de turno: registro → documento (PDF) → acuse del MES ──
async function cerrar(S, datos) {
    const msg = S.cierraPorMes ? { payload: 'cerrar' } : { topic: 'cerrar', payload: datos };
    const r = correr(S, 'apm.50.fcierre', msg);
    const registro = r[0].payload;
    await new Promise((ok) => {
        const nodo = { status() {}, warn() {}, error() {}, send() {}, done: ok };
        const f = new Function('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', fnode('apm.50.fdoc').func);
        const ret = f({ payload: registro }, nodo, S.env.ctx, S.env.ctx, S.env.global, { get() {} }, {});
        if (ret !== null) ok();
    });
    T += 4000;
    correr(S, 'apm.60.fack', { payload: { id: registro.id } });
    return registro;
}

// ═════════════════════════ definición de los tres casos ═════════════════════════
const MIN = 60;
const lote = (n) => 'B-Q1-' + n;
const ordenBase = (S, extra) => Object.assign({ linea: 'E16', producto: 'Queso campesino 500 g', receta: 'RM-Q1-v3', tina: 'TQ-301', piezas_por_lote: 1098, ciclo_ideal_s: 6.0, peso_minimo_g: 495, peso_objetivo_g: 510, inicio: new FechaReal(T).toISOString() }, extra);
const finEn = (s) => new FechaReal(T + s * 1000).toISOString();

const CASOS = [
    {
        clave: 'A', titulo: 'Turno estable', inicio: new FechaReal(2026, 10, 23, 6, 0, 0).getTime(), semilla: 11,
        responsable: 'Ana Gómez', trabajadores: 'Luis Pérez, Marta Ruiz, Pedro Díaz',
        observaciones: 'Turno sin novedades relevantes. Dos paros breves por atasco de película en la termoformadora, despejados sin intervención de mantenimiento. Orden OP-20261123-01 despachada; la OP-20261123-02 queda en curso para el turno siguiente.',
        ciclo: 5.85, mu: () => 515, sd: 4.5, pMetal: 0.003, pTomaFallida: 0.004,
        resumen: [
            'Turno de referencia: todo sale bien. Disponibilidad ≈ 99 %, rendimiento ≈ 95 %, calidad ≈ 99 %, OEE ≈ 93 % (por encima de la meta con robot, 70 %).',
            'Dos paros cortos de la línea (40 s a los 40 min y 90 s a la hora 1 h 27 min), ambos por atasco.',
            'Peso medio ≈ 515 g con desviación ≈ 4,5 g: proceso capaz frente al mínimo de 495 g (Cpk > 1,33).',
            'Es el turno con el MODO AUTOMÁTICO activo: el operador lo enciende al empezar y nadie pulsa START. A los 20 s llega la orden OP-20261123-01 (1 lote = 1.098 piezas), la cuenta regresiva de 30 s termina y el SCADA arranca la línea NX y después el robot.',
            'Al cumplirse la orden (≈ 1 h 58 min) el SCADA espera 30 s, la despacha al MES y detiene la línea sola; las piezas de esos 30 s quedan como excedente.',
            'Tres minutos después el MES manda la orden OP-20261123-02 (1 lote): vuelve a arrancar sola tras 30 s y queda en curso al cerrar el turno. El registro del turno cuenta 2 inicios automáticos y 1 cierre automático.',
            'El turno lo cierra el operador con observaciones del supervisor; el MES acusa recibo.'
        ],
        eventos: {
            1: (S) => { datosTurno(S, 'Ana Gómez', 'Luis Pérez, Marta Ruiz, Pedro Díaz'); autoOperador(S, 'activar'); },
            20: (S) => mes(S, 'apm/mes/orden', ordenBase(S, { id: 'OP-20261123-01', lotes: [lote('0231')], fin: finEn(150 * MIN) })),
            2400: (S) => comando(S, 'nx', 'STOP'), 2440: (S) => comando(S, 'nx', 'START'),
            5200: (S) => comando(S, 'nx', 'STOP'), 5290: (S) => comando(S, 'nx', 'START'),
        },
        reglas: (S) => {
            const o = S.env.global.get('scada').orden;
            if (o && o.id === 'OP-20261123-01' && o.cumplidaTs && S.cumplidaT === undefined) S.cumplidaT = S.t;
            if (S.cumplidaT !== undefined && o === null && S.cerradaT === undefined) S.cerradaT = S.t;          // el modo automático ya la despachó
            if (S.cerradaT !== undefined && S.t === S.cerradaT + 180) mes(S, 'apm/mes/orden', ordenBase(S, { id: 'OP-20261123-02', lotes: [lote('0232')], fin: finEn(150 * MIN) }));
        }
    },
    {
        clave: 'B', titulo: 'Falla del robot y paro pedido por el MES', inicio: new FechaReal(2026, 10, 23, 14, 0, 0).getTime(), semilla: 22,
        responsable: 'Carlos Rojas', trabajadores: 'Andrea Mejía, Julián Torres',
        ciclo: 5.95, mu: () => 512, sd: 4.8, pMetal: 0.004, pTomaFallida: 0.012,
        resumen: [
            'Turno con paros largos: OEE bajo por disponibilidad, no por calidad.',
            'A los 25 min el robot ABB entra en FALLA durante 25 min (la línea queda detenida); el operador lo rearma con STOP + START.',
            'A la hora 1 h 10 min el robot pierde comunicación 1 min (sin señal).',
            'A la hora 1 h 30 min un STOP a la línea NX no responde en 5 s (alarma de comando sin respuesta) y el equipo lo obedece 12 s después.',
            'A la hora 1 h 40 min el MES solicita PARO (materia prima en cuarentena); el operador acepta, la línea queda parada 15 min.',
            'Orden OP-20261123-03 de 2 lotes (2.196 piezas) con ventana de 3 h: el primer lote se completa y el segundo queda a medias; la orden NO se cumple.',
            'Al terminar las 3 h el MES solicita CERRAR_TURNO; el operador acepta. Nadie cargó el responsable ni los trabajadores: el registro sale con datos_turno_completos = false (cierre provisional) y sin observaciones del supervisor.'
        ],
        eventos: {
            5: (S) => { comando(S, 'nx', 'START'); comando(S, 'abb', 'START'); },
            30: (S) => mes(S, 'apm/mes/orden', ordenBase(S, { id: 'OP-20261123-03', lotes: [lote('0233'), lote('0234')], fin: finEn(180 * MIN) })),
            1500: (S) => { S.abb.falla = true; },
            3000: (S) => { S.abb.falla = false; comando(S, 'abb', 'STOP'); },
            3010: (S) => comando(S, 'abb', 'START'),
            4200: (S) => conectarP2(S, false),
            4260: (S) => { conectarP2(S, true); },
            5400: (S) => comando(S, 'nx', 'STOP', 12),
            5430: (S) => comando(S, 'nx', 'START'),
            6000: (S) => mes(S, 'apm/mes/solicitud', { id: 'SOL-B-01', accion: 'PARO', motivo: 'Lote de materia prima en cuarentena: revisión de calidad' }),
            6020: (S) => decidir(S, { id: 'SOL-B-01', decision: 'aceptar' }),
            6920: (S) => { comando(S, 'nx', 'START'); comando(S, 'abb', 'START'); },
            10790: (S) => mes(S, 'apm/mes/solicitud', { id: 'SOL-B-02', accion: 'CERRAR_TURNO', motivo: 'Fin de la ventana de turno' }),
            10799: (S) => decidir(S, { id: 'SOL-B-02', decision: 'aceptar' })
        }
    },
    {
        clave: 'C', titulo: 'Deriva del peso, ritmo lento y rechazos por metal', inicio: new FechaReal(2026, 10, 23, 22, 0, 0).getTime(), semilla: 33,
        responsable: 'Sofía Herrera', trabajadores: 'Diego Ramírez, Paula Castro',
        observaciones: 'Deriva a la baja del peso desde la segunda hora: se avisó a mantenimiento para revisar la dosificadora. Cinco rechazos por metal seguidos hacia la hora 2 h 00 min; se revisó el detector y no se encontró falla. Se recomienda revisar proveedor de película.',
        ciclo: 7.2, mu: (t) => 509 - 14 * Math.min(1, t / 10800), sd: 6, pMetal: 0.004, pTomaFallida: 0.006,
        resumen: [
            'Turno de calidad deficiente: la disponibilidad es buena pero el ritmo es lento (ciclo ≈ 7,7 s frente a 6,0 s ideal) y la calidad cae.',
            'El peso medio baja de ≈ 509 g al inicio a ≈ 495 g al final del turno: los rechazos por «Bajo peso» crecen con el tiempo y el Cpk resulta no capaz.',
            'Hacia la hora 2 h 00 min hay 5 rechazos por metal seguidos y a las 2 h 30 min 3 rechazos por pedido del operador.',
            'Al inicio llega la orden OP-20261123-04 (2 lotes); a los 90 min el MES la reemplaza por la OP-20261123-05 (1 lote) con peso mínimo 500 g, distinto del 495 g que aplica la inspección de la línea (la orden se acepta con aviso).',
            'A los 2 h 13 min el enlace con el broker se cae 45 s (alarma ALTA).',
            'El operador cierra el turno con observaciones del supervisor; el MES acusa recibo.'
        ],
        observacionesTexto: true,
        eventos: {
            1: (S) => datosTurno(S, 'Sofía Herrera', 'Diego Ramírez, Paula Castro'),
            5: (S) => { comando(S, 'nx', 'START'); comando(S, 'abb', 'START'); },
            30: (S) => mes(S, 'apm/mes/orden', ordenBase(S, { id: 'OP-20261123-04', lotes: [lote('0235'), lote('0236')], fin: finEn(180 * MIN) })),
            5400: (S) => mes(S, 'apm/mes/orden', ordenBase(S, { id: 'OP-20261123-05', lotes: [lote('0237')], peso_minimo_g: 500, peso_objetivo_g: 512, fin: finEn(100 * MIN) })),
            7200: (S) => { S.forzar.push('Metal detectado', 'Metal detectado', 'Metal detectado', 'Metal detectado', 'Metal detectado'); },
            8000: (S) => { const sc = S.env.global.get('scada'); sc.broker.conectado = false; S.env.global.set('scada', sc); },
            8045: (S) => { const sc = S.env.global.get('scada'); sc.broker.conectado = true; S.env.global.set('scada', sc); },
            9000: (S) => { S.forzar.push('Pedido del operador', 'Pedido del operador', 'Pedido del operador'); }
        }
    }
];

// ── invariantes del registro: lo que el MES puede dar por cierto sin recalcular ──
function verificar(r) {
    const fallos = [], P = r.produccion, L = r.perdidas_piezas, W = r.peso_inspeccion;
    const oeeDirecto = P.buenas * r.ciclo_ideal_s / r.tiempos_s.programado;
    if (Math.abs(r.oee.oee - oeeDirecto) > 0.003) fallos.push('OEE ≠ buenas × ciclo ideal ÷ tiempo programado (' + r.oee.oee + ' vs ' + oeeDirecto.toFixed(4) + ')');
    if (Math.abs(r.tiempos_s.programado + r.tiempos_s.sin_programa + r.tiempos_s.paro_programado - r.tiempos_s.turno) > 2) fallos.push('programado + paro programado + sin programa ≠ turno');
    if (r.paros.some((p) => p.duracion_s > r.tiempos_s.programado + 2)) fallos.push('un paro dura más que todo el tiempo programado');
    if (L.teorico - L.paros - L.velocidad - L.rechazos !== P.buenas && L.velocidad > 0) fallos.push('las pérdidas no suman: ' + JSON.stringify(L) + ' buenas ' + P.buenas);
    if (W && W.tendencia && W.tendencia.reduce((s, b) => s + b.n, 0) !== W.n) fallos.push('la tendencia del peso no suma las piezas pesadas');
    if (W && W.limites_g && W.limites_g.length) {
        const lsl = W.limites_g[W.limites_g.length - 1].minimo_g;
        if (W.minimo_g !== lsl) fallos.push('el límite del Cpk no es el último vigente');
    }
    const asignadas = (r.ordenes_cerradas || []).reduce((s, x) => s + x.producido_turno, 0) + (r.orden ? r.orden.producido_turno : 0);
    if (P.sin_orden.buenas + asignadas !== P.buenas) fallos.push('buenas sin orden + asignadas ≠ buenas del turno (' + P.sin_orden.buenas + ' + ' + asignadas + ' vs ' + P.buenas + ')');
    return fallos;
}

// ═════════════════════════ paquete para compartir ═════════════════════════
// para_ChatGPT/  → lo que se sube (PDF + JSON de cada turno, JSON de las órdenes despachadas y el contexto)
// clave_de_respuestas.md → lo que realmente pasó en cada caso (NO se sube: sirve para comprobar si los datos lo cuentan)
function empaquetar(resultados) {
    const dest = path.join(salida, 'para_ChatGPT');
    fs.mkdirSync(dest, { recursive: true });
    for (const f of fs.readdirSync(path.join(salida, 'informes'))) {
        if (/\.(pdf|json)$/.test(f)) fs.copyFileSync(path.join(salida, 'informes', f), path.join(dest, f));
    }
    fs.copyFileSync(path.join(__dirname, 'contexto_chatgpt.md'), path.join(dest, 'CONTEXTO_para_ChatGPT.md'));
    const pct = (x) => (x * 100).toFixed(1).replace('.', ',') + ' %';
    let k = '# Clave de respuestas (no subir a ChatGPT)\n\nLo que realmente ocurrió en cada caso simulado. Sirve para comprobar si los datos que entrega el SCADA permiten reconstruirlo.\n';
    for (const c of resultados) {
        k += '\n## Caso ' + c.caso + ' · ' + c.titulo + ' (' + c.id + ')\n\n';
        k += 'OEE ' + pct(c.oee.oee) + ' (D ' + pct(c.oee.disponibilidad) + ' · R ' + pct(c.oee.rendimiento) + ' · C ' + pct(c.oee.calidad) + ') · ' + c.buenas + ' buenas · ' + c.rechazadas + ' rechazadas · Cpk ' + c.cpk + '\n\n';
        k += c.que_pasa.map((x) => '- ' + x).join('\n') + '\n\n**Lo que mandó el MES:**\n\n';
        k += c.mensajes_del_mes.map((m) => '- minuto ' + Math.round(m.t_s / 60) + ' · ' + m.topico + ' · ' + JSON.stringify(m.mensaje)).join('\n') + '\n';
    }
    fs.writeFileSync(path.join(salida, 'clave_de_respuestas.md'), k);
}

// ═════════════════════════ ejecución ═════════════════════════
// arranque del SCADA simulado: entorno del flujo, equipos detenidos, broker conectado y tres segundos de reloj
function nuevaSesion(def, informes) {
    T = def.inicio;
    const S = { def, env: entorno(informes), rnd: aleatorio(def.semilla), t: 0, acc: 0, sig: def.ciclo, nPieza: 0, pick: 0, ok: 0, rech: 0, cargadas: 0, tomasFallidas: 0,
                nx: { auto: false }, abb: { prog: false, falla: false, online: true }, activa: false, pendientes: [], forzar: [], mesMensajes: [], cierraPorMes: false };
    correr(S, 'apm.00.fini', {}, fnode('apm.00.fini').initialize);
    { const sc = S.env.global.get('scada'); sc.broker.conectado = true; S.env.global.set('scada', sc); }
    T += 10000;
    for (let i = 0; i < 3; i++) segundo(S);
    S.t = 0;
    return S;
}

async function principal() {
    fs.rmSync(salida, { recursive: true, force: true });
    fs.mkdirSync(salida, { recursive: true });
    const informes = require(path.join(raiz, 'node-red', 'informes.js'))(salida);
    const resultados = [];
    for (const def of CASOS) {
        const t0 = FechaReal.now();
        const S = nuevaSesion(def, informes);
        // el cierre por MES de B ocurre en el segundo 10799: se ejecuta el cierre en cuanto el MES lo acepta
        while (S.t < 10800 && !S.cierraPorMes) segundo(S);
        for (let i = 0; i < 2; i++) segundo(S);
        const registro = await cerrar(S, { responsable: def.responsable, trabajadores: def.trabajadores, observaciones: def.observaciones || '' });
        const resumen = {
            caso: def.clave, titulo: def.titulo, id: registro.id, duracion_s: registro.tiempos_s.turno, oee: registro.oee,
            buenas: registro.produccion.buenas, rechazadas: registro.produccion.fallidas, paros: registro.paros_total, alarmas: registro.eventos.alarmas,
            cpk: registro.peso_inspeccion ? registro.peso_inspeccion.cpk_inferior : null,
            ordenes: [].concat(registro.orden ? [{ id: registro.orden.id, estado: 'en curso', producido: registro.orden.producido, meta: registro.orden.meta_piezas }] : [],
                              (registro.ordenes_cerradas || []).map((o) => ({ id: o.id, estado: o.estado, producido: o.producido, meta: o.meta_piezas }))),
            mensajes_del_mes: S.mesMensajes, que_pasa: def.resumen
        };
        resumen.invariantes_incumplidas = verificar(registro);
        resultados.push(resumen);
        for (const x of resumen.invariantes_incumplidas) console.log('  ✘ ' + x);
        console.log(`✔ Caso ${def.clave} · ${def.titulo} · ${registro.id} · OEE ${(registro.oee.oee * 100).toFixed(1)} % · ${registro.produccion.buenas} buenas · ${((FechaReal.now() - t0) / 1000).toFixed(0)} s de cálculo`);
    }
    empaquetar(resultados);
    console.log('Salida en', salida);
}
if (require.main === module) principal().catch((e) => { console.error(e); process.exit(1); });
module.exports = { FechaReal, nuevaSesion, segundo, cerrar, comando, mes, decidir, autoOperador, datosTurno, correr, volcar, conectarP2, verificar, fijarT: (x) => { T = x; }, leerT: () => T,
                    lote, MIN, ordenBase, finEn, raiz };
