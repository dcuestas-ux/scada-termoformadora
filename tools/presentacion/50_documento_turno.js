// PRESENTACIÓN (no lógica): DOCUMENTO DE TURNO en formato A4, para archivar, imprimir y firmar.
// Toma el registro del turno (el mismo que va al MES), lo guarda en el archivo de informes (histórico),
// arma el documento HTML con gráficas SVG (cascada de pérdidas, diagrama de estados, histograma de peso
// con límite y capacidad) y lo convierte a PDF con el navegador del equipo (informes/<id>.pdf).
// El HTML queda también en /informe/turno. Sin scripts: la política de seguridad del documento lo impide.
// Salidas: 1 registro hacia el correo (con la marca de si hay PDF) · 2 evento de bitácora
const R = msg.payload;
const inf = global.get('informes');
if (!R || !R.id) return null;
// registros de versiones anteriores traían la orden sin lotes: no se puede detallar, se omite
if (R.orden && !Array.isArray(R.orden.lotes)) R.orden = null;

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x, d = 1) => x === null || x === undefined ? '—' : (x * 100).toFixed(d).replace('.', ',') + ' %';
const coma = (x, d = 1) => x === null || x === undefined ? '—' : Number(x).toFixed(d).replace('.', ',');
const hora = (iso) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const fecha = (iso) => new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dur = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), z = Math.round(s % 60); return h ? `${h} h ${m} min` : (m ? `${m} min ${z} s` : `${z} s`); };
const texto = { PARO_PROG: 'Paro programado', PROGRAMADO: 'Programado', SIN_PROGRAMA: 'Sin programa', EN_MARCHA: 'En marcha', DETENIDO: 'Detenido', FALLA: 'Falla', SIN_COM: 'Sin comunicación', SIN_DATO: 'Sin dato' };
const colorEstado = { PARO_PROG: '#00BCD4', PROGRAMADO: '#007AA9', SIN_PROGRAMA: '#F3F6F9', EN_MARCHA: '#137A52', DETENIDO: '#A9B6C4', FALLA: '#B42318', SIN_COM: '#6A4FA8', SIN_DATO: '#D3DCE6' };
const K = { tinta: '#0F2137', sec: '#4A5C72', rejilla: '#8A9AAD', suave: '#E4EAF1', fondo: '#F3F6F9', acento: '#007AA9',
            ok: '#137A52', alerta: '#9A4B16', mal: '#B42318', oscuro: '#0D305A' };

const P = R.produccion, T = R.tiempos_s, O = R.oee;
const L = R.perdidas_piezas || { teorico: P.plan, paros: 0, velocidad: 0, rechazos: P.fallidas };
const W = R.peso_inspeccion;
const porInspeccion = P.calidad_origen === 'inspeccion_E18';
const refManual = R.referencia_caso.oee_carga_manual, refRobot = R.referencia_caso.oee_con_robot;
const codigo = 'LF-E16-RT-' + R.id.replace('TURNO-E16-', '');
const emision = new Date().toISOString();
const paros = R.paros || [];
const parosPlan = R.paros_programados || [];                 // CIP, cambios, mantenimiento, descansos: fuera del OEE
const causas = Object.entries(P.rechazos_por_causa || {}).sort((a, b) => b[1] - a[1]);
const totalCausas = causas.reduce((s, [, k]) => s + k, 0);

// ── archivo e histórico ──
if (inf) inf.guardarRegistro(R);
const hist = inf ? inf.listar(6) : [];

// ── semáforo: el color solo marca lo que requiere atención (ISA-101) ──
// La base del OEE es el tiempo PROGRAMADO cuando el MES programa la línea (los registros anteriores usaban el turno completo)
const porProg = O.base === 'tiempo_programado';
const Tp = T.programado !== undefined ? T.programado : T.turno;
const sinProgGrande = porProg && T.sin_programa >= 0.05 * T.turno;
const colorOee = O.oee === null ? K.sec : (O.oee >= refRobot ? K.ok : (O.oee >= refManual ? K.alerta : K.mal));
const colorFactor = (x) => x === null || x === undefined ? K.sec : (x < 0.7 ? K.mal : (x < 0.85 ? K.alerta : K.tinta));

// ── gráfica 1 · cascada de pérdidas (piezas) ──
function cascada() {
    const w = 700, h = 190, pl = 40, pr = 12, pt = 18, pb = 40, ph = h - pt - pb, pw = w - pl - pr;
    const t = Math.max(1, L.teorico);
    const y = (v) => pt + ph * (1 - v / t);
    const pasos = [
        { et: 'Posibles', a: 0, b: t, c: '#A9B6C4', v: t },
        { et: '− Paros', a: t - L.paros, b: t, c: '#4A5C72', v: L.paros },
        { et: '− Velocidad', a: t - L.paros - L.velocidad, b: t - L.paros, c: '#4A5C72', v: L.velocidad },
        { et: '− Rechazos', a: Math.max(0, t - L.paros - L.velocidad - L.rechazos), b: t - L.paros - L.velocidad, c: K.alerta, v: L.rechazos },
        { et: '= Buenas', a: 0, b: P.buenas, c: K.acento, v: P.buenas }
    ];
    const bw = pw / pasos.length * 0.56, paso = pw / pasos.length;
    let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Cascada de pérdidas de producción en piezas">`;
    for (let i = 0; i <= 4; i++) {
        const v = t * i / 4;
        s += `<line x1="${pl}" x2="${w - pr}" y1="${y(v)}" y2="${y(v)}" stroke="${i === 0 ? K.rejilla : '#D3DCE6'}" stroke-width="${i === 0 ? 1 : 0.6}"/>` +
             `<text x="${pl - 5}" y="${y(v) + 3}" text-anchor="end" font-size="9" fill="${K.sec}">${Math.round(v)}</text>`;
    }
    pasos.forEach((p, i) => {
        const x = pl + paso * i + (paso - bw) / 2;
        const top = y(Math.max(p.a, p.b)), alto = Math.max(1.5, Math.abs(y(p.a) - y(p.b)));
        s += `<rect x="${x}" y="${top}" width="${bw}" height="${alto}" fill="${p.c}"/>` +
             `<text x="${x + bw / 2}" y="${top - 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${K.tinta}">${p.v}</text>` +
             `<text x="${x + bw / 2}" y="${h - 22}" text-anchor="middle" font-size="10" fill="${K.tinta}">${p.et}</text>`;
        if (i < pasos.length - 1) s += `<line x1="${x + bw}" x2="${x + paso}" y1="${y(i === 0 ? t : pasos[i].a)}" y2="${y(i === 0 ? t : pasos[i].a)}" stroke="${K.rejilla}" stroke-width="0.6" stroke-dasharray="3 2"/>`;
    });
    return s + `<text x="${pl}" y="${h - 6}" font-size="8.5" fill="${K.sec}">Piezas posibles = ${porProg ? 'tiempo programado' : 'turno completo'} a ${coma(R.ciclo_ideal_s, 1)} s por pieza</text></svg>`;
}

// ── gráfica 2 · diagrama de estados del turno ──
function gantt() {
    const lt = R.linea_tiempo;
    if (!lt) return '<div class="nota">Sin historial de estados en este turno.</div>';
    const filas = (lt.programa ? [['Programa', lt.programa]] : []).concat([['Línea', lt.linea], ['Banda NX', lt.nx], ['Robot ABB', lt.abb]]);
    const w = 700, pl = 74, pr = 8, fh = 20, gap = 8, h = filas.length * (fh + gap) + 28;
    const t0 = new Date(R.inicio).getTime(), t1 = new Date(R.fin).getTime(), dt = Math.max(1, t1 - t0);
    const x = (t) => pl + (w - pl - pr) * (t - t0) / dt;
    let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Diagrama de estados de la línea, la banda y el robot durante el turno">`;
    filas.forEach(([nombre, segs], i) => {
        const yy = 4 + i * (fh + gap);
        s += `<text x="${pl - 8}" y="${yy + fh / 2 + 3.5}" text-anchor="end" font-size="10" font-weight="${nombre === 'Línea' ? 700 : 400}" fill="${K.tinta}">${nombre}</text>` +
             `<rect x="${pl}" y="${yy}" width="${w - pl - pr}" height="${fh}" fill="${K.fondo}" stroke="${K.rejilla}" stroke-width="0.6"/>`;
        for (const g of (segs || [])) {
            const a = x(new Date(g.desde).getTime()), b = x(new Date(g.hasta).getTime());
            if (b - a < 0.3) continue;
            s += `<rect x="${a.toFixed(1)}" y="${yy}" width="${(b - a).toFixed(1)}" height="${fh}" fill="${colorEstado[g.estado] || '#D3DCE6'}"/>`;
        }
    });
    const ya = 4 + filas.length * (fh + gap) - 2;
    for (let i = 0; i <= 4; i++) {
        const t = t0 + dt * i / 4, xx = x(t);
        s += `<line x1="${xx}" x2="${xx}" y1="${ya - 4}" y2="${ya + 2}" stroke="${K.rejilla}" stroke-width="0.8"/>` +
             `<text x="${xx}" y="${ya + 14}" text-anchor="${i === 0 ? 'start' : (i === 4 ? 'end' : 'middle')}" font-size="9" fill="${K.sec}">${hora(new Date(t).toISOString())}</text>`;
    }
    const claves = (lt.programa ? ['PROGRAMADO'].concat(lt.programa.some(x => x.estado === 'PARO_PROG') ? ['PARO_PROG'] : []) : []).concat(['EN_MARCHA', 'DETENIDO', 'FALLA', 'SIN_COM']);
    const ley = claves.map((e, i) =>
        `<rect x="${pl + i * 106}" y="${h - 9}" width="9" height="9" fill="${colorEstado[e]}"/><text x="${pl + i * 106 + 13}" y="${h - 1.5}" font-size="9" fill="${K.sec}">${texto[e]}</text>`).join('');
    return s + ley + '</svg>';
}

// ── gráfica 3 · histograma de peso con el límite y la curva normal ──
function histograma() {
    if (!W || !W.histograma || !W.histograma.length) return '<div class="nota">Sin pesos registrados en este turno.</div>';
    const w = 700, h = 200, pl = 38, pr = 14, pt = 22, pb = 34, ph = h - pt - pb, pw = w - pl - pr;
    const LSL = W.minimo_g, bin = 2;
    const mapa = {}; W.histograma.forEach(b => { mapa[b.desde_g] = b.n; });
    const desde = Math.min(Math.min(...W.histograma.map(b => b.desde_g)), LSL - 8) - 2;
    const hasta = Math.max(Math.max(...W.histograma.map(b => b.desde_g)) + bin, W.medio_g + 3 * (W.desviacion_g || 5)) + 2;
    const nb = Math.ceil((hasta - desde) / bin);
    const maxN = Math.max(1, ...W.histograma.map(b => b.n));
    const sigma = W.desviacion_g;
    const pdf = (g) => sigma ? W.n * bin * Math.exp(-0.5 * Math.pow((g - W.medio_g) / sigma, 2)) / (sigma * Math.sqrt(2 * Math.PI)) : 0;
    let curvaMax = 0; if (sigma) for (let g = desde; g <= hasta; g += 0.5) curvaMax = Math.max(curvaMax, pdf(g));
    const ymax = Math.max(maxN, curvaMax) * 1.12;
    const X = (g) => pl + pw * (g - desde) / (hasta - desde), Y = (n) => pt + ph * (1 - n / ymax);
    let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Histograma del peso de las piezas inspeccionadas con el límite mínimo">`;
    const paso = Math.max(1, Math.ceil(ymax / 4));
    for (let n = 0; n <= ymax; n += paso) {
        s += `<line x1="${pl}" x2="${w - pr}" y1="${Y(n)}" y2="${Y(n)}" stroke="${n === 0 ? K.rejilla : '#D3DCE6'}" stroke-width="${n === 0 ? 1 : 0.6}"/>` +
             `<text x="${pl - 5}" y="${Y(n) + 3}" text-anchor="end" font-size="9" fill="${K.sec}">${n}</text>`;
    }
    for (let i = 0; i < nb; i++) {
        const g0 = desde + i * bin, n = mapa[Math.floor(g0 / bin) * bin] || 0;
        if (!n) continue;
        const bajo = g0 + bin <= LSL;
        s += `<rect x="${X(g0) + 0.5}" y="${Y(n)}" width="${X(g0 + bin) - X(g0) - 1}" height="${Y(0) - Y(n)}" fill="${bajo ? K.mal : '#4E93B8'}" opacity="${bajo ? 0.85 : 0.9}"/>`;
    }
    if (sigma) {
        let d = ''; for (let g = desde; g <= hasta; g += 0.5) d += (d ? ' L' : 'M') + X(g).toFixed(1) + ' ' + Y(pdf(g)).toFixed(1);
        s += `<path d="${d}" fill="none" stroke="${K.oscuro}" stroke-width="1.2" stroke-dasharray="4 2"/>`;
    }
    s += `<line x1="${X(LSL)}" x2="${X(LSL)}" y1="${pt - 6}" y2="${Y(0)}" stroke="${K.mal}" stroke-width="1.6"/>` +
         `<text x="${X(LSL) - 4}" y="${pt - 9}" text-anchor="end" font-size="9.5" font-weight="700" fill="${K.mal}">Mínimo ${coma(LSL, 0)} g</text>` +
         `<line x1="${X(W.medio_g)}" x2="${X(W.medio_g)}" y1="${pt - 6}" y2="${Y(0)}" stroke="${K.tinta}" stroke-width="1.2"/>` +
         `<text x="${X(W.medio_g) + 4}" y="${pt - 9}" font-size="9.5" font-weight="700" fill="${K.tinta}">Promedio ${coma(W.medio_g)} g</text>`;
    for (let g = Math.ceil(desde / 5) * 5; g <= hasta; g += 5) {
        s += `<line x1="${X(g)}" x2="${X(g)}" y1="${Y(0)}" y2="${Y(0) + 3}" stroke="${K.rejilla}"/><text x="${X(g)}" y="${Y(0) + 13}" text-anchor="middle" font-size="9" fill="${K.sec}">${g}</text>`;
    }
    return s + `<text x="${pl + pw / 2}" y="${h - 4}" text-anchor="middle" font-size="9" fill="${K.sec}">Peso (g) · barras de 2 g · línea punteada: distribución normal ajustada · piezas pesadas: ${W.n}</text></svg>`;
}

// ── tablas ──
const fila = (...c) => `<tr>${c.map((x, i) => `<td${i > 0 && /^[\d−—-]/.test(String(x).replace(/<[^>]*>/g, '')) ? ' class="num"' : ''}>${x}</td>`).join('')}</tr>`;

const filasParos = paros.length ? paros.slice(0, 10).map((p, i) => fila(i + 1, esc(p.equipo), `<b style="color:${p.estado === 'FALLA' ? K.mal : K.tinta};">${texto[p.estado] || esc(p.estado)}</b>`, hora(p.desde), hora(p.hasta), dur(p.duracion_s))).join('')
    : `<tr><td colspan="6" class="vacio">Sin paros de 2 s o más en el turno.</td></tr>`;

const cpk = W ? W.cpk_inferior : null;
const juicioCpk = cpk === null ? '—' : (cpk >= 1.33 ? 'Capaz' : (cpk >= 1.0 ? 'Marginal' : 'No capaz'));
const colorCpk = cpk === null ? K.sec : (cpk >= 1.33 ? K.ok : (cpk >= 1.0 ? K.alerta : K.mal));
const tablaPeso = W ? `<table class="t"><tr><th colspan="2">Estadística del peso</th><th colspan="2">Capacidad frente al mínimo</th></tr>
  <tr><td>Piezas pesadas</td><td class="num">${W.n}</td><td>Límite inferior (LSL)</td><td class="num">${coma(W.minimo_g, 0)} g</td></tr>
  <tr><td>Promedio</td><td class="num">${coma(W.medio_g)} g</td><td>Margen del promedio sobre el límite</td><td class="num">${coma(W.margen_g)} g</td></tr>
  <tr><td>Desviación estándar</td><td class="num">${coma(W.desviacion_g)} g</td><td>Cpk (límite inferior)</td><td class="num" style="color:${colorCpk};font-weight:700;">${coma(cpk, 2)} · ${juicioCpk}</td></tr>
  <tr><td>Mínimo · máximo</td><td class="num">${coma(W.min_g)} · ${coma(W.max_g)} g</td><td>Bajo el límite: observado · esperado</td><td class="num">${W.bajo_minimo} de ${W.n} · ${coma(W.pct_bajo_minimo_esperado, 1)} %</td></tr>
  <tr><td>Piezas rechazadas por peso</td><td class="num">${(P.rechazos_por_causa || {})['Bajo peso'] || 0}</td><td>Peso medio recomendado para Cpk 1,33</td><td class="num">${coma(W.peso_objetivo_g)} g</td></tr>
  ${W.limite_aplicado_g !== null && W.limite_aplicado_g !== undefined && W.limite_aplicado_g !== W.minimo_g ? `<tr><td>Límite aplicado por la inspección</td><td class="num">${coma(W.limite_aplicado_g, 0)} g</td><td>Bajo ese límite (rechazo real)</td><td class="num">${W.bajo_limite_aplicado} de ${W.n}</td></tr>` : ''}</table>` : '';
const tendencia = W && Array.isArray(W.tendencia) && W.tendencia.length > 1
    ? `<table class="t"><tr><th>Peso por bloque de tiempo</th>${W.tendencia.map(b => `<th class="num">${hora(b.desde).slice(0, 5)}</th>`).join('')}</tr>
  <tr><td>Piezas pesadas</td>${W.tendencia.map(b => `<td class="num">${b.n}</td>`).join('')}</tr>
  <tr><td>Peso medio (g)</td>${W.tendencia.map(b => `<td class="num">${coma(b.medio_g)}</td>`).join('')}</tr>
  <tr><td>Desviación (g)</td>${W.tendencia.map(b => `<td class="num">${coma(b.desviacion_g)}</td>`).join('')}</tr>
  <tr><td>Bajo el mínimo</td>${W.tendencia.map(b => `<td class="num">${b.bajo_minimo}</td>`).join('')}</tr></table>` : '';
const filasCausas = causas.length ? causas.map(([c, k]) => fila(esc(c), k, Math.round(k / totalCausas * 100) + ' %')).join('')
    : `<tr><td colspan="3" class="vacio">Sin rechazos en el turno.</td></tr>`;

// ── tendencia con los turnos anteriores ──
const filasHist = hist.map((h) => {
    const esteTurno = h.id === R.id;
    return `<tr${esteTurno ? ' class="actual"' : ''}><td>${fecha(h.inicio)} ${hora(h.inicio).slice(0, 5)}${esteTurno ? ' <b>(este turno)</b>' : ''}</td><td class="num">${dur(h.tiempos_s.turno)}</td>` +
           `<td class="num"><b>${pct(h.oee.oee)}</b></td><td class="num">${h.oee.utilizacion !== undefined ? pct(h.oee.utilizacion) : '—'}</td><td class="num">${pct(h.oee.disponibilidad)}</td><td class="num">${pct(h.oee.rendimiento)}</td><td class="num">${pct(h.oee.calidad)}</td>` +
           `<td class="num">${h.produccion.buenas}</td><td class="num">${h.produccion.fallidas}</td></tr>`;
}).join('');

// ── observaciones automáticas: reglas simples sobre los datos, el supervisor las valida ──
const obs = [];
const sinCom = paros.filter(p => p.estado === 'SIN_COM').reduce((s, p) => s + p.duracion_s, 0);
if (T.turno > 7 * 3600) obs.push(`El turno duró ${dur(T.turno)} y pasó el límite de 7 h: debió cerrarse antes.`);
if (T.turno < 120) obs.push('Turno muy corto (' + dur(T.turno) + '): las cifras no son representativas.');
if (R.orden && R.orden.cumplimiento !== null) obs.push(`Orden ${esc(R.orden.id)}: ${R.orden.producido} de ${R.orden.meta_piezas} piezas buenas (${pct(R.orden.cumplimiento)}) en ${R.orden.lotes.filter(l => l.fin).length} de ${R.orden.lotes.length} lote(s).`);
for (const x of (R.ordenes_cerradas || [])) obs.push(`Orden ${esc(x.id)} ${x.estado === 'COMPLETADA' ? 'despachada' : 'cerrada (' + x.estado.toLowerCase().replace('_', ' ') + ')'}: ${x.producido} de ${x.meta_piezas} piezas buenas${x.duracion_s ? ' en ' + dur(x.duracion_s) : ''}${x.a_tiempo === false ? ', fuera de su ventana' : ''}.`);
if (O.disponibilidad !== null && O.disponibilidad < 0.85 && paros.length) {
    obs.push(`Disponibilidad ${pct(O.disponibilidad)}: ${R.paros_total} ${R.paros_total === 1 ? 'paro' : 'paros'}; el más largo fue ${esc(paros[0].equipo)} (${(texto[paros[0].estado] || paros[0].estado).toLowerCase()}) durante ${dur(paros[0].duracion_s)}, desde las ${hora(paros[0].desde)}.`);
}
if (sinCom > 0) obs.push(`Hubo ${dur(sinCom)} sin comunicación con algún equipo: revisar la red y el broker antes del próximo turno.`);
const cicloTurno = R.ciclo_medio_turno_s || R.ciclo_medido_s;
if (O.rendimiento !== null && O.rendimiento < 0.85 && cicloTurno) {
    obs.push(`Rendimiento ${pct(O.rendimiento)}: el ciclo medio del turno fue ${coma(cicloTurno, 1)} s frente al ideal de ${coma(R.ciclo_ideal_s, 1)} s.`);
}
if (O.calidad !== null && O.calidad < 0.95 && causas.length) {
    obs.push(`Calidad ${pct(O.calidad)}: la causa principal de rechazo fue «${esc(causas[0][0])}» (${causas[0][1]} de ${totalCausas} piezas).`);
}
if (W && cpk !== null && W.n >= 30) {
    if (cpk < 1.0) obs.push(`El peso no es capaz frente al mínimo de ${coma(W.minimo_g, 0)} g (Cpk ${coma(cpk, 2)}): se espera ${coma(W.pct_bajo_minimo_esperado, 1)} % de piezas bajo el límite. Para ingeniería de proceso: subir el peso medio de ${coma(W.medio_g)} g a unos ${coma(W.peso_objetivo_g)} g, o reducir la dispersión, bajaría los rechazos por peso.`);
    else if (cpk < 1.33) obs.push(`La capacidad del peso es marginal (Cpk ${coma(cpk, 2)}): vigilar la deriva del promedio.`);
} else if (W && W.n < 30) {
    obs.push(`Solo ${W.n} piezas pesadas: la capacidad del peso (Cpk) necesita al menos 30 para ser confiable.`);
}
if (parosPlan.length) obs.push(`${parosPlan.length} paro(s) programado(s), ${dur(T.paro_programado || 0)} con la línea detenida que no cuentan en el OEE: ${parosPlan.map(p => esc(p.nombre) + ' (' + dur(p.duracion_s) + ', ' + (p.origen === 'MES' ? 'MES' : 'operador') + ')').join('; ')}.`);
for (const p of parosPlan.filter(x => x.excedio_lo_previsto)) obs.push(`«${esc(p.nombre)}» pasó los ${p.previsto_min} min previstos sin que la línea arrancara: desde ahí el tiempo cuenta como paro.`);
if (sinProgGrande) obs.push(`${dur(T.sin_programa)} del turno sin trabajo programado por el MES: no cuentan como pérdida de la línea (utilización del turno ${pct(O.utilizacion)}). Contándolos, el OEE sobre el turno completo sería ${pct(O.oee_turno_completo)}.`);
if (R.datos_turno_completos === false) obs.push('Cierre provisional: falta el responsable o los trabajadores del turno; hay que completarlos para validar el registro.');
if (W && W.especificaciones_sincronizadas === false && W.aceptadas_bajo_limite_orden > 0) obs.push(`El límite de peso de la orden (${coma(W.minimo_g, 0)} g) no coincide con el que aplica la inspección (${coma(W.limite_aplicado_g, 0)} g): ${W.aceptadas_bajo_limite_orden} piezas pasaron la inspección pero están bajo el límite de la orden. Hay que alinear las dos especificaciones.`);
if (R.eventos.sin_respuesta > 0) obs.push(`${R.eventos.sin_respuesta} comando(s) sin respuesta: revisar el enlace con el equipo correspondiente.`);
if (R.robot && R.robot.fallidas > 0) obs.push(`El robot registró ${R.robot.fallidas} toma(s) fallida(s).`);
if (R.datos_de_ensayo) obs.unshift('<b>ESTE TURNO INCLUYE DATOS DE ENSAYO:</b> un equipo publicó valores inventados para probar la conexión. No es producción real y no debe usarse como registro.');
const CA = R.control_de_acceso;
if (CA && CA.activo) obs.push(`Panel con inicio de sesión: ${CA.cerrado_por ? 'cerró el turno ' + esc(CA.cerrado_por.nombre) + ' (' + CA.cerrado_por.rol + ')' : 'el turno no lo cerró un usuario del panel'}${CA.usuarios.length ? '; operaron ' + CA.usuarios.map(u => esc(u.nombre) + ' (' + u.rol + ', ' + u.acciones + ' acciones)').join(', ') : ''}${CA.acciones_denegadas ? '; ' + CA.acciones_denegadas + ' acción(es) no permitida(s)' : ''}.`);
const GAo = R.gestion_alarmas;
if (GAo) {
    if (!GAo.indicativo && GAo.pct_periodos_en_avalancha >= GAo.referencias.pct_periodos_en_avalancha) obs.push(`Hubo avalancha de alarmas (más de 10 en 10 min; pico de ${GAo.pico_en_10min}): en esos momentos el operador no alcanza a atenderlas todas.`);
    for (const x of GAo.repetitivas) obs.push(`Alarma repetitiva (${x.veces} veces, hasta ${x.max_en_60s} en un minuto): «${esc(x.sistema + ' · ' + x.mensaje)}». Corregir la causa o ajustar su disparo.`);
    if (GAo.supresiones.length) obs.push(`El operador suprimió alarmas ${GAo.supresiones.length} ${GAo.supresiones.length === 1 ? 'vez' : 'veces'} (ocultaron ${GAo.activaciones_ocultadas} activación(es)); ver motivos y responsables en la sección 7.`);
    const cuenta = {};
    for (const x of GAo.supresiones) cuenta[x.clave] = (cuenta[x.clave] || 0) + 1;
    for (const k of Object.keys(cuenta).filter(k => cuenta[k] >= 3)) obs.push(`La alarma «${esc(GAo.supresiones.find(x => x.clave === k).mensaje)}» se suprimió ${cuenta[k]} veces en el turno: suprimirla no la resuelve, hay que revisar la causa.`);
}
if (!obs.length) obs.push('Sin desviaciones relevantes: disponibilidad, rendimiento y calidad dentro de lo esperado.');

// ── paros programados del turno ──
const tablaPlan = parosPlan.length ? `<div style="font-weight:700;margin:8px 0 3px;">Paros programados <span style="font-weight:400;color:${K.sec};">· no cuentan como pérdida de la línea</span></div>
<table class="t"><tr><th>Tipo</th><th>Declarado por</th><th>Desde</th><th>Hasta</th><th class="num">Duración</th><th class="num">Previsto</th><th>Motivo</th></tr>${parosPlan.map(p => fila(esc(p.nombre), p.origen === 'MES' ? 'MES' : 'Operador', hora(p.inicio), p.en_curso ? 'en curso' : hora(p.fin), dur(p.duracion_s), p.previsto_min + ' min', esc(p.motivo || '—') + (p.excedio_lo_previsto ? ' <b>(pasó lo previsto)</b>' : ''))).join('')}</table>` : '';

const alarmas = (R.alarmas_turno || []).map(a => fila(esc(a.hora), esc(a.sistema), esc(a.mensaje))).join('')
    || `<tr><td colspan="3" class="vacio">Sin alarmas en el turno.</td></tr>`;

// ── desempeño del sistema de alarmas (ISA-18.2) y supresiones del turno ──
const GA = R.gestion_alarmas;
const bloqueAlarmas = (() => {
    if (!GA) return '';
    const F = GA.referencias;
    const juicio = (bien, justo) => bien ? 'dentro' : (justo ? 'en el límite' : '<b>fuera</b>');
    const filas = [
        ['Alarmas anunciadas en el turno', GA.anunciadas, '—', ''],
        ['Promedio en 10 min', coma(GA.promedio_por_10min, 2), 'aceptable ≤ ' + F.promedio_por_10min + ' · máximo ' + F.maximo_manejable_por_10min,
            juicio(GA.promedio_por_10min <= F.promedio_por_10min, GA.promedio_por_10min <= F.maximo_manejable_por_10min)],
        ['Pico en 10 min', GA.pico_en_10min, '≤ ' + F.pico_en_10min, juicio(GA.pico_en_10min <= F.pico_en_10min)],
        ['Períodos de 10 min en avalancha (más de 10)', coma(GA.pct_periodos_en_avalancha, 1) + ' %', '< ' + F.pct_periodos_en_avalancha + ' %', juicio(GA.pct_periodos_en_avalancha < F.pct_periodos_en_avalancha)],
        ['Alarmas repetitivas (3 o más veces en 60 s)', GA.repetitivas.length, '0', juicio(GA.repetitivas.length === 0)],
        ['Obsoletas (activas más de ' + Math.round(GA.umbral_obsoleta_s / 60) + ' min)', GA.obsoletas.length, '< ' + F.obsoletas, juicio(GA.obsoletas.length === 0, GA.obsoletas.length < F.obsoletas)],
        ['Reparto alta · media · baja', ['ALTA', 'MEDIA', 'BAJA'].map(k => GA.anunciadas ? Math.round(100 * (GA.por_prioridad[k] || 0) / GA.anunciadas) + ' %' : '—').join(' · '),
            F.reparto_prioridad_pct.ALTA + ' · ' + F.reparto_prioridad_pct.MEDIA + ' · ' + F.reparto_prioridad_pct.BAJA + ' %', ''],
        ['Reconocidas · mediana hasta reconocer', GA.reconocidas + ' de ' + GA.anunciadas + (GA.mediana_reconocer_s !== null ? ' · ' + dur(GA.mediana_reconocer_s) : ''), '—', '']
    ].map(f => `<tr><td>${f[0]}</td><td class="num">${f[1]}</td><td>${f[2]}</td><td>${f[3]}</td></tr>`).join('');
    const finTxt = { VENCIDA: 'tiempo cumplido', OPERADOR: 'quitada por el operador', ESCALADA: 'subió a ALTA' };
    const sup = GA.supresiones.length ? `<div style="font-weight:700;margin:8px 0 3px;">Alarmas suprimidas por el operador</div>
<table class="t"><tr><th>Alarma</th><th>Motivo</th><th>Quién</th><th>Desde</th><th>Hasta</th><th>Fin</th><th class="num">Veces oculta</th></tr>${GA.supresiones.map(x => fila(esc(x.sistema + ' · ' + x.mensaje), esc(x.motivo + (x.detalle ? ': ' + x.detalle : '')), esc(x.por), hora(x.desde), x.en_curso ? 'sigue' : hora(x.hasta), x.en_curso ? 'en curso' : (finTxt[x.terminada_por] || '—'), x.activaciones_ocultadas)).join('')}</table>` : '';
    const frec = GA.mas_frecuentes.length ? `<div style="font-weight:700;margin:8px 0 3px;">Las que más se activaron</div>
<table class="t"><tr><th>Sistema</th><th>Alarma</th><th>Prioridad</th><th class="num">Veces</th><th class="num">De ellas, suprimida</th></tr>${GA.mas_frecuentes.map(x => fila(esc(x.sistema), esc(x.mensaje), x.prioridad, x.veces, x.mientras_suprimida)).join('')}</table>` : '';
    const lineas = (l) => (l || []).map((t) => esc(t)).join('<br>');
    const fichas = (GA.fichas || []).length ? `<div style="font-weight:700;margin:8px 0 3px;">Qué hacer ante las alarmas de este turno <span style="font-weight:400;color:${K.sec};">· ficha de cada una; propuesta del equipo, por validar en planta</span></div>
<table class="t apm-fichas"><tr><th style="width:21%;">Alarma</th><th style="width:23%;">Causa probable</th><th style="width:20%;">Si no se atiende</th><th>Qué hacer</th></tr>${GA.fichas.map(x => `<tr style="break-inside:avoid;"><td style="vertical-align:top;"><b>${esc(x.prioridad)}</b> · ${esc(x.sistema)}<br>${esc(x.mensaje)}<br><span style="color:${K.sec};">Responder: ${esc(x.responder.toLowerCase())}</span></td><td style="vertical-align:top;">${lineas(x.causa_probable)}</td><td style="vertical-align:top;">${esc(x.consecuencia)}</td><td style="vertical-align:top;">${(x.que_hacer || []).map((t, i) => (i + 1) + '. ' + esc(t)).join('<br>')}</td></tr>`).join('')}</table>` : '';
    return `<div style="break-inside:avoid;"><div style="font-weight:700;margin:4px 0 3px;">Desempeño del sistema de alarmas <span style="font-weight:400;color:${K.sec};">· referencias por operador (ISA-18.2 / EEMUA 191)</span></div>
<table class="t"><tr><th>Indicador</th><th class="num">Turno</th><th>Referencia</th><th>Resultado</th></tr>${filas}</table>
<div class="nota">${GA.indicativo ? 'Turno de menos de 30 min: las tasas solo orientan. ' : ''}La norma recomienda evaluar estos indicadores sobre 30 días o más; aquí se dan por turno.</div></div>${frec}${sup}${fichas}`;
})();

const titular = porProg && Tp === 0 ? 'Turno sin trabajo programado: no hay OEE que medir.'
    : T.turno < 120 ? 'Turno corto: cifras no representativas.'
    : (O.oee === null ? 'Sin datos suficientes para el OEE.'
        : `OEE ${pct(O.oee)}${porProg ? ' sobre el tiempo programado' : ''}: ${O.oee >= refRobot ? 'alcanza la meta con robot' : (O.oee >= refManual ? 'supera la carga a mano, por debajo de la meta con robot' : 'por debajo de la carga a mano')}.${sinProgGrande ? ' La línea tuvo trabajo programado el ' + pct(O.utilizacion, 0) + ' del turno.' : ''}`);

// ── órdenes de producción y lotes (la vigente y las cerradas en el turno) ──
const ordenes = [].concat(R.orden ? [Object.assign({ vigente: true }, R.orden)] : [], R.ordenes_cerradas || []);
const tablaOrden = (x) => {
    const durOrden = x.duracion_s !== undefined && x.duracion_s !== null ? x.duracion_s
        : (x.inicio_real ? Math.round(((x.cumplida ? new Date(x.cumplida).getTime() : new Date(R.fin).getTime()) - new Date(x.inicio_real).getTime()) / 1000) : null);
    const estadoTxt = x.vigente ? (x.cumplida ? 'cumplida, pendiente de cierre' : 'en curso') : ({ COMPLETADA: 'completada y despachada', CERRADA_INCOMPLETA: 'cerrada sin completar', RETIRADA: 'retirada por el MES', REEMPLAZADA: 'reemplazada por otra orden' })[x.estado] || x.estado;
    const lotes = (x.lotes || []).map((l) => fila(esc(l.id), l.piezas, l.buenas, l.rechazadas, l.inicio ? hora(l.inicio) : '—', l.fin ? hora(l.fin) : (l.inicio ? (x.vigente ? 'en curso' : 'interrumpido') : 'pendiente'),
        l.duracion_s !== null && l.duracion_s !== undefined ? dur(l.duracion_s) : '—', l.duracion_s ? Math.round(l.buenas / (l.duracion_s / 3600)) : '—')).join('');
    return `<div style="break-inside:avoid;"><div style="font-weight:700;margin:8px 0 3px;">Orden ${esc(x.id)} <span style="font-weight:400;color:${K.sec};">· ${estadoTxt}</span></div>
<table class="t"><tr><th>Concepto</th><th>Valor</th><th>Concepto</th><th>Valor</th></tr>
  <tr><td>Producto · receta · tina</td><td>${esc(x.producto || '—')} · ${esc(x.receta || '—')} · ${esc(x.tina || '—')}</td><td>Meta (${(x.lotes || []).length} lote(s) de ${x.piezas_por_lote})</td><td class="num">${x.meta_piezas} piezas</td></tr>
  <tr><td>Procesadas · buenas · excedente</td><td class="num">${x.procesadas !== undefined ? x.procesadas : x.producido + x.rechazadas} · ${x.producido} · ${x.excedente}</td><td>Cumplimiento (piezas buenas)</td><td class="num"><b>${pct(x.cumplimiento)}</b></td></tr>
  <tr><td>Inicio real → cumplida</td><td>${x.inicio_real ? hora(x.inicio_real) : '—'} → ${x.cumplida ? hora(x.cumplida) : '—'}${durOrden !== null ? ' (' + dur(durOrden) + ')' : ''}</td><td>Ventana programada</td><td class="num">${x.ventana_programada_s ? dur(x.ventana_programada_s) : '—'}${x.a_tiempo === true ? ' · a tiempo' : (x.a_tiempo === false ? ' · tarde' : '')}</td></tr>
  <tr><td>Producido en este turno</td><td class="num">${x.producido_turno !== undefined ? x.producido_turno + ' buenas · ' + x.rechazadas_turno + ' rechaz.' : '—'}</td><td>Acumulado de la orden</td><td class="num">${x.producido} buenas · ${x.rechazadas} rechaz.</td></tr>
  <tr><td>Tiempo para cumplir la orden</td><td class="num">${durOrden !== null && x.cumplida ? dur(durOrden) : '—'}</td><td>Ritmo · ciclo medio</td><td class="num">${durOrden && x.producido ? Math.round(x.producido / (durOrden / 3600)) + ' buenas/h · ' + coma(durOrden / (x.procesadas !== undefined ? x.procesadas : x.producido), 1) + ' s' : '—'}</td></tr></table>
<table class="t"><tr><th>Lote</th><th class="num">Piezas</th><th class="num">Buenas</th><th class="num">Rechaz.</th><th>Inicio</th><th>Fin</th><th class="num">Duración</th><th class="num">Piezas/h</th></tr>${lotes || '<tr><td colspan="8" class="vacio">Sin lotes.</td></tr>'}</table></div>`;
};
const bloqueOrden = ordenes.length ? `<section style="break-inside:auto;"><h2>5 · Órdenes de producción y lotes</h2>${ordenes.map(tablaOrden).join('')}
<div class="nota">1 lote = 4.500 L · 549 kg · 1.098 piezas de 500 g.${P.sin_orden && (P.sin_orden.buenas > 0 || P.sin_orden.rechazadas > 0) ? ` Producción del turno sin orden asignada: ${P.sin_orden.buenas} buenas y ${P.sin_orden.rechazadas} rechazadas (antes de recibir una orden o entre dos órdenes).` : ''}</div></section>` : '';

const css = `
@page { size: A4; margin: 12mm 12mm 15mm; @bottom-left { content: "${codigo} · Reporte de turno · Lácteos Fúquene S.A.S."; font: 7.5pt 'Segoe UI', Arial; color: #4A5C72; }
  @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 7.5pt 'Segoe UI', Arial; color: #4A5C72; } }
* { box-sizing: border-box; }
html { background: #fff; }
body { margin: 0 auto; max-width: 190mm; font: 9.2pt/1.38 'Segoe UI', Arial, sans-serif; color: ${K.tinta}; }
.cab { width: 100%; border-collapse: collapse; border: 1px solid ${K.oscuro}; margin-bottom: 8px; }
.cab td { border: 1px solid ${K.rejilla}; padding: 5px 8px; vertical-align: middle; }
.marca { background: ${K.oscuro}; color: #fff; width: 38%; } .cab .marca { border-bottom: 3px solid #00BCD4; }
.mk { border-collapse: collapse; } .mk td { border: 0; padding: 0; } .mk-l { width: 46px; }
.marca b { font-size: 11pt; letter-spacing: 1px; } .marca div { font-size: 7.5pt; color:#A9C4DD; letter-spacing: .6px; }
.tit { text-align: center; } .tit b { font-size: 14pt; letter-spacing: .5px; } .tit div { color: ${K.sec}; font-size: 8.5pt; }
.meta td { font-size: 7.8pt; padding: 2px 6px; } .meta td:first-child { color: ${K.sec}; width: 26%; }
.ficha td { font-size: 8.2pt; padding: 3px 8px; } .ficha .l { background: ${K.fondo}; color: ${K.sec}; width: 13%; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .4px; }
h2 { font-size: 9pt; letter-spacing: 1px; text-transform: uppercase; margin: 8px 0 4px; padding: 3px 8px; background: ${K.oscuro}; color: #fff; break-after: avoid; }
section { break-inside: avoid; margin-bottom: 4px; }
table.t { width: 100%; border-collapse: collapse; margin: 3px 0 6px; }
table.t th, table.t td { border: 1px solid ${K.rejilla}; padding: 3px 7px; font-size: 8.6pt; text-align: left; }
table.t th { background: ${K.suave}; font-size: 7.8pt; text-transform: uppercase; letter-spacing: .4px; }
table.t td.num, table.t th.num { text-align: right; font-variant-numeric: tabular-nums; }
table.t tr.actual td { background: #DDEFF7; }
td.vacio { color: ${K.sec}; font-style: italic; text-align: center; }
.titular { border: 1px solid ${K.rejilla}; border-left: 5px solid ${colorOee}; padding: 6px 10px; margin: 6px 0; background: ${K.fondo}; font-size: 10pt; }
.nota { color: ${K.sec}; font-size: 8pt; margin: 2px 0 4px; }
ul.obs { margin: 4px 0 4px 16px; padding: 0; } ul.obs li { margin: 2px 0; }
.firmas { width: 100%; border-collapse: collapse; margin-top: 6px; }
.firmas td { border: 1px solid ${K.rejilla}; height: 52px; vertical-align: bottom; padding: 4px 8px; font-size: 8pt; color: ${K.sec}; width: 25%; }
.obsman { border: 1px solid ${K.rejilla}; height: 46px; margin-top: 4px; padding: 3px 8px; font-size: 8pt; color: ${K.sec}; }
.pie { margin-top: 10px; font-size: 7.5pt; color: ${K.sec}; border-top: 1px solid ${K.rejilla}; padding-top: 4px; }
svg { display: block; }
@media screen { body { padding: 18px 0 40px; } }
@media print { .nopr { display: none; } }
`;

const doc = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<!--CSP--><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><!--/CSP-->
<title>${codigo} · Reporte de turno</title><style>${css}</style></head><body>

<table class="cab"><tr>
  <td class="marca" rowspan="2"><table class="mk"><tr><td class="mk-l"><svg width="38" height="38" viewBox="0 0 40 40" role="img" aria-label="Lácteos Fúquene"><circle cx="20" cy="20" r="18" fill="none" stroke="#00BCD4" stroke-width="2"/><path d="M20 7.5 C20 7.5 11.5 17.5 11.5 24 a8.5 8.5 0 0 0 17 0 C28.5 17.5 20 7.5 20 7.5 Z" fill="#fff"/><path d="M16 25 a4.2 4.2 0 0 0 3.6 4.1" fill="none" stroke="#00BCD4" stroke-width="1.8" stroke-linecap="round"/></svg></td><td><b>${esc(String(String(R.planta || '').split(' · ')[0] || 'Planta').toUpperCase())}</b><div>${esc(String(String(R.planta || '').split(' · ')[1] || '').toUpperCase())}</div></td></tr></table></td>
  <td class="tit" rowspan="2"><b>REPORTE DE TURNO</b><div>Línea E16 · Carga de la termoformadora</div></td>
  <td style="padding:0;width:30%;"><table class="meta" style="width:100%;border-collapse:collapse;">
    <tr><td>Código</td><td><b>${codigo}</b></td></tr><tr><td>Revisión</td><td>01</td></tr></table></td></tr>
  <tr><td style="padding:0;"><table class="meta" style="width:100%;border-collapse:collapse;">
    <tr><td>Emitido</td><td>${fecha(emision)} ${hora(emision).slice(0, 5)}</td></tr><tr><td>Origen</td><td>SCADA línea E16</td></tr></table></td></tr>
</table>
<table class="cab ficha"><tr>
  <td class="l">Turno</td><td>${fecha(R.inicio)} · ${hora(R.inicio)} – ${hora(R.fin)}</td>
  <td class="l">Duración</td><td>${dur(T.turno)}</td>
  <td class="l">En marcha</td><td>${dur(T.en_marcha)} (${pct(Tp ? T.en_marcha / Tp : null)})</td></tr>
  <tr><td class="l">Banda NX</td><td>Controlador NX</td>
  <td class="l">Robot ABB</td><td>IRB 360</td>
  <td class="l">Ciclo ideal</td><td>${coma(R.ciclo_ideal_s, 1)} s por pieza</td></tr>
  <tr><td class="l">Responsable</td><td colspan="2">${esc(R.responsable || '—')}</td><td class="l">Trabajadores</td><td colspan="3">${esc((R.trabajadores || []).join(', ') || '—')}</td></tr>
  ${R.orden ? `<tr><td class="l">Orden MES</td><td colspan="5"><b>${esc(R.orden.id)}</b> · ${R.orden.lotes.length} lote(s) · meta ${R.orden.meta_piezas} piezas buenas · van ${R.orden.producido} (${pct(R.orden.cumplimiento)}; ${R.orden.procesadas !== undefined ? R.orden.procesadas : R.orden.producido} procesadas)${R.orden.peso_minimo_g ? ' · peso mínimo ' + coma(R.orden.peso_minimo_g, 0) + ' g' : ''}</td></tr>` : ''}</table>

<section><h2>1 · Resumen y observaciones del turno</h2>
<div class="titular">${titular}</div>
<table class="t"><tr><th style="width:17%;">Indicador</th><th class="num" style="width:13%;">Resultado</th><th style="width:28%;">Referencia</th><th style="width:20%;">Producción</th><th class="num" style="width:22%;">Resultado</th></tr>
  <tr><td><b>OEE</b></td><td class="num" style="color:${colorOee};font-weight:700;">${pct(O.oee)}</td><td>mano ${pct(refManual)} · robot ${pct(refRobot)}</td><td>Piezas buenas</td><td class="num">${P.buenas} de ${L.teorico}</td></tr>
  <tr><td>Disponibilidad</td><td class="num" style="color:${colorFactor(O.disponibilidad)};">${pct(O.disponibilidad)}</td><td>en marcha ÷ ${porProg ? 'tiempo programado' : 'turno'}</td><td>${porInspeccion ? 'Rechazadas' : 'Tomas fallidas'}</td><td class="num">${P.fallidas}</td></tr>
  <tr><td>Rendimiento</td><td class="num" style="color:${colorFactor(O.rendimiento)};">${pct(O.rendimiento)}</td><td>ciclo medio ${cicloTurno ? coma(cicloTurno, 1) + ' s' : '—'} · ideal ${coma(R.ciclo_ideal_s, 1)} s</td><td>Buenas por hora</td><td class="num">${R.piezas_hora !== null && R.piezas_hora !== undefined ? Math.round(R.piezas_hora) : '—'} · ideal ${Math.round(3600 / R.ciclo_ideal_s)}</td></tr>
  <tr><td>Calidad</td><td class="num" style="color:${colorFactor(O.calidad)};">${pct(O.calidad)}</td><td>${porInspeccion ? 'inspección E18' : 'tomas del robot'}</td><td>Tiempo en marcha</td><td class="num">${dur(T.en_marcha)} de ${dur(Tp)}</td></tr>${porProg ? `
  <tr><td>Utilización</td><td class="num">${pct(O.utilizacion)}</td><td>tiempo programado ÷ turno</td><td>OEE del turno completo</td><td class="num">${pct(O.oee_turno_completo)}</td></tr>` : ''}</table>
<div style="font-weight:700;margin:8px 0 2px;">Observaciones <span style="font-weight:400;color:${K.sec};font-size:8pt;">· generadas por el SCADA, a validar por el supervisor</span></div>
<ul class="obs">${obs.map(o => `<li>${o}</li>`).join('')}</ul></section>

<section><h2>2 · Análisis de pérdidas de producción</h2>${cascada()}
<table class="t"><tr><th>Pérdida</th><th class="num">Piezas</th><th class="num">% de lo posible</th><th>Origen</th></tr>
  ${fila('Paros', L.paros, coma(100 * L.paros / Math.max(1, L.teorico), 1) + ' %', `línea detenida, en falla o sin comunicación (${dur(T.paros)})`)}
  ${fila('Velocidad', L.velocidad, coma(100 * L.velocidad / Math.max(1, L.teorico), 1) + ' %', 'ciclo más lento que el ideal y tomas fallidas del robot')}
  ${fila('Rechazos', L.rechazos, coma(100 * L.rechazos / Math.max(1, L.teorico), 1) + ' %', porInspeccion ? 'peso bajo, metal o pedido del operador' : 'tomas fallidas del robot')}</table></section>

<section><h2>3 · Disponibilidad y paros</h2>${gantt()}
<table class="t"><tr><th class="num">N.º</th><th>Equipo</th><th>Estado</th><th>Desde</th><th>Hasta</th><th class="num">Duración</th></tr>${filasParos}</table>
<div class="nota">Paros de 2 s o más${porProg ? ' dentro del tiempo programado' : ''}${R.paros_total > 10 ? `; se listan los 10 más largos de ${R.paros_total}` : ''}.</div>${tablaPlan}</section>

<section><h2>4 · Calidad · inspección E18</h2>${histograma()}${tablaPeso}${tendencia}
<table class="t" style="width:60%;"><tr><th>Causa de rechazo</th><th class="num">Piezas</th><th class="num">%</th></tr>${filasCausas}</table>
<div class="nota">Cpk calculado sobre el límite inferior de peso.</div></section>

${bloqueOrden}

<section><h2>6 · Robot ABB y comandos</h2>
<table class="t"><tr><th>Concepto</th><th class="num">Valor</th><th>Concepto</th><th class="num">Valor</th></tr>
  <tr><td>Piezas cargadas</td><td class="num">${R.robot && R.robot.tomas !== undefined ? R.robot.tomas : '—'}</td><td>Comandos enviados</td><td class="num">${R.eventos.comandos}</td></tr>
  <tr><td>Tomas fallidas</td><td class="num">${R.robot && R.robot.fallidas !== undefined ? R.robot.fallidas : '—'}</td><td>Comandos confirmados</td><td class="num">${R.eventos.confirmados}</td></tr>
  <tr><td>Ciclo medio del turno · ideal</td><td class="num">${cicloTurno ? coma(cicloTurno, 1) : '—'} · ${coma(R.ciclo_ideal_s, 1)} s</td><td>Sin respuesta · bloqueados por permisivo</td><td class="num">${R.eventos.sin_respuesta} · ${R.eventos.bloqueos}</td></tr></table></section>

<section style="break-inside:auto;"><h2>7 · Alarmas del turno <span style="font-weight:400;">· ${R.eventos.alarmas} anunciadas</span></h2>
${bloqueAlarmas}<div style="break-inside:avoid;"><div style="font-weight:700;margin:8px 0 3px;">Alarmas más recientes</div>
<table class="t"><tr><th>Hora</th><th>Sistema</th><th>Mensaje</th></tr>${alarmas}</table></div></section>

<section><h2>8 · Tendencia · últimos turnos archivados</h2>
${hist.length > 1 ? `<table class="t"><tr><th>Turno</th><th class="num">Duración</th><th class="num">OEE</th><th class="num">Utiliz.</th><th class="num">Disp.</th><th class="num">Rend.</th><th class="num">Calidad</th><th class="num">Buenas</th><th class="num">Rechaz.</th></tr>${filasHist}</table>`
    : '<div class="nota">Este es el primer turno archivado: aún no hay tendencia para comparar.</div>'}</section>

<section><h2>9 · Validación</h2>
<div class="obsman" style="height:auto;min-height:46px;white-space:pre-wrap;"><span style="color:${K.sec};">Observaciones del supervisor:</span>${R.observaciones_supervisor ? '\n<span style="color:' + K.tinta + ';font-size:9pt;">' + esc(R.observaciones_supervisor) + '</span>' : ''}</div>
<table class="firmas"><tr><td>Elaborado por<br><b style="color:${K.tinta};">SCADA (automático)</b></td><td>Responsable del turno<br><b style="color:${K.tinta};">${esc(R.responsable || '—')}</b><br>(firma)</td><td>Revisado por<br>(nombre y firma)</td><td>Aprobado por<br>(nombre y firma)</td></tr></table></section>

<div class="pie">Reporte generado automáticamente por el SCADA de la línea E16 · registro ${esc(R.id)} · versión ${R.version}.</div>
</body></html>`;

global.set('ultimoInforme', { html: doc, id: R.id, ts: Date.now(), pdf: false, registro: R });

if (!inf) {
    node.status({ fill: 'yellow', shape: 'ring', text: 'sin archivo de informes' });
    return [{ payload: R, pdf: false }, { payload: { sistema: 'SCADA', tipo: 'INFO', mensaje: 'Informe listo en /informe/turno (sin PDF: falta el archivo de informes)' } }];
}
inf.guardarHtml(R.id, doc);                       // archivo: el documento se puede volver a abrir tras reiniciar
node.status({ fill: 'blue', shape: 'dot', text: 'generando PDF…' });
inf.generarPdf(R.id, doc).then((res) => {
    const u = global.get('ultimoInforme');
    if (u && u.id === R.id) { u.pdf = res.ok; u.pdfError = res.ok ? null : res.error; global.set('ultimoInforme', u); }
    node.status(res.ok ? { fill: 'green', shape: 'dot', text: 'PDF ' + R.id } : { fill: 'red', shape: 'ring', text: 'PDF falló' });
    node.send([
        { payload: R, pdf: res.ok, pdfError: res.error },
        { payload: res.ok
            ? { sistema: 'SCADA', tipo: 'INFO', mensaje: `Informe PDF generado: informes/${R.id}.pdf (descarga en /informe/turno.pdf)` }
            : { sistema: 'SCADA', tipo: 'ALARMA', mensaje: `No se pudo generar el PDF (${res.error}); el informe sigue en /informe/turno` } }
    ]);
    node.done();
});
return null;
