// Día típico de la línea E16 con el SCADA real (funciones de node-red/flows.json) y el reloj acelerado.
// Fuente: «Programa de un día típico» (EDT de la producción, §11): turno 1 de 5:00 a 12:00 y turno 2 de 12:00 a 19:00; el oreo y el
// empaque de Q1 y Q2 empiezan hacia las 10:30. Cantidades del caso («Hoy con el proyecto», módulo 4 §3): un lote de campesino
// (1.098 piezas) y un lote de doble crema (819 piezas) = 1.917 piezas al día; con el robot la termoformadora trabaja unas 4,2 h.
// Paros: MTTR de 10 min y disponibilidad de la termoformadora del modelo (simulacion_capacidad.py): ~3 paros de 6 a 14 min.
//
//   node scripts/dia_tipico.js        →  ejemplos_mes/dia_tipico/   (turno 1, turno 2, órdenes y DIA_TIPICO.md)
//
// Lo que muestra: el SCADA abierto desde las 5:00 sin programa, el MES que manda las dos órdenes juntas (la segunda en cola),
// el modo automático que arranca la línea, el relevo de turno con una orden a medias, el cambio de Q1 a Q2 (la línea se
// detiene, el operador declara el paro programado de cambio y confirma el arranque) y la parada automática al terminar el programa; y el costo en OEE de las horas sin orden.
const fs = require('fs'), path = require('path');
const M = require('./casos_demo.js');
const { FechaReal, nuevaSesion, segundo, cerrar, comando, mes, autoOperador, datosTurno, correr, volcar } = M;
const salida = path.join(M.raiz, 'ejemplos_mes', 'dia_tipico');
const h = (hh, mm, ss) => (hh - 5) * 3600 + mm * 60 + (ss || 0);                 // segundos desde las 5:00
const hora = (iso) => new FechaReal(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dur = (s) => { s = Math.round(s); const hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60); return hh ? `${hh} h ${mm} min` : `${mm} min`; };
const pct = (x) => (x === null || x === undefined) ? '—' : (x * 100).toFixed(1).replace('.', ',') + ' %';
const dia = new FechaReal(2026, 10, 25);                                          // miércoles 25-nov-2026
const iso = (hh, mm) => new FechaReal(dia.getFullYear(), dia.getMonth(), dia.getDate(), hh, mm, 0).toISOString();

const T1 = { responsable: 'Ana Gómez', trabajadores: 'Luis Pérez, Marta Ruiz',
    observaciones: 'El empaque esperó el oreo hasta las 10:25; el modo automático arrancó la línea al llegar la orden de campesino. Atasco de película de 9 min hacia las 11:35. Relevo a las 12:00 con la orden de campesino a medias; la de doble crema queda en cola.' };
const T2 = { responsable: 'Carlos Rojas', trabajadores: 'Andrea Mejía, Julián Torres',
    observaciones: 'Campesino cumplido: la línea se detuvo para el cambio a doble crema (10 min de paro programado) y arrancó al confirmarlo. Falla del robot de 14 min por la puerta de la celda y atasco de película de 6 min. Al cumplirse la doble crema la línea se detuvo sola: no hay más órdenes programadas.' };

const def = {
    inicio: new FechaReal(2026, 10, 25, 5, 0, 0).getTime(), semilla: 2511,
    ciclo: 6.55, mu: () => 506.5, sd: 6.5, pMetal: 0.003, pTomaFallida: 0.004,           // R ≈ 0,90 y calidad ≈ 0,96 del modelo
    eventos: {
        1: (S) => { datosTurno(S, T1.responsable, T1.trabajadores); autoOperador(S, 'activar'); },
        // el MES libera el programa del empaque cuando el oreo está listo: campesino (vigente) y doble crema (en cola)
        [h(10, 25)]: (S) => {
            mes(S, 'apm/mes/orden', { id: 'OP-20261125-Q1', linea: 'E16', producto_id: 'Q1', lotes: ['B-Q1-0241'], ciclo_ideal_s: 6.0, peso_minimo_g: 495, peso_objetivo_g: 510, inicio: iso(10, 30), fin: iso(14, 0) });
            mes(S, 'apm/mes/orden', { id: 'OP-20261125-Q2', linea: 'E16', producto_id: 'Q2', lotes: ['B-Q2-0112'], cola: true, ciclo_ideal_s: 6.0, peso_minimo_g: 495, peso_objetivo_g: 510, inicio: iso(10, 30), fin: iso(18, 0) });
        },
        [h(11, 35)]: (S) => comando(S, 'nx', 'STOP'),  [h(11, 44)]: (S) => comando(S, 'nx', 'START'),            // atasco de película, 9 min
        [h(13, 5)]: (S) => { S.abb.falla = true; },                                                               // puerta de la celda, 14 min
        [h(13, 19)]: (S) => { S.abb.falla = false; comando(S, 'abb', 'STOP'); },  [h(13, 19, 10)]: (S) => comando(S, 'abb', 'START'),
        [h(13, 40)]: (S) => comando(S, 'nx', 'STOP'),  [h(13, 46)]: (S) => comando(S, 'nx', 'START')              // atasco de película, 6 min
    },
    // cambio de producto: cuando el SCADA lo deja a decisión, el operador declara el paro programado «Cambio» (10 min,
    // supuesto), lo termina cuando la línea está lista y confirma el arranque
    reglas: (S) => {
        const paros = (msg) => volcar(S, correr(S, 'apm.60.fpp', msg));
        const sc = S.env.global.get('scada');
        if (!sc) return;
        const p = sc.auto && sc.auto.pendiente;
        const porCambio = !!(p && p.tipo === 'DECISION' && (p.motivos || []).some((m) => /^cambio de producto/.test(m)));
        if (porCambio && !S.cambio) {
            S.cambio = { desde: S.t, ts: new FechaReal(S.def.inicio + S.t * 1000).toISOString() };
            paros({ topic: 'paro_prog', payload: { accion: 'iniciar', tipo: 'CAMBIO', duracion_min: 15, motivo: 'Cambio de campesino a doble crema' } });
        } else if (S.cambio && S.t === S.cambio.desde + 600) {
            paros({ topic: 'paro_prog', payload: { accion: 'terminar' } });
        } else if (porCambio && S.t > S.cambio.desde + 620 && !S.cambio.arranque) {
            S.cambio.arranque = new FechaReal(S.def.inicio + S.t * 1000).toISOString();
            autoOperador(S, 'ahora', p.id);
        }
    }
};

(async () => {
    fs.rmSync(salida, { recursive: true, force: true });
    fs.mkdirSync(salida, { recursive: true });
    const informes = require(path.join(M.raiz, 'node-red', 'informes.js'))(salida);
    const t0 = FechaReal.now();
    const S = nuevaSesion(def, informes);
    let r1 = null;
    while (S.t < h(19, 0) - 40) {
        segundo(S);
        if (S.t === h(12, 0) - 13) {                                                  // relevo: se cierra el turno 1 y empieza el 2 sin parar la línea
            r1 = await cerrar(S, T1);
            correr(S, 'apm.20.foee', { topic: 'reiniciar' });
            datosTurno(S, T2.responsable, T2.trabajadores);
        }
    }
    const r2 = await cerrar(S, T2);
    const ordenes = fs.readdirSync(path.join(salida, 'informes')).filter((f) => /^ORDEN-.*\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(salida, 'informes', f), 'utf8')));
    const fallos = M.verificar(r1).concat(M.verificar(r2));
    for (const x of fallos) console.log('  ✘ ' + x);

    // ── lo que el documento del caso espera frente a lo simulado ──
    const piezas = (r) => r.produccion.procesadas;
    const total = { procesadas: piezas(r1) + piezas(r2), buenas: r1.produccion.buenas + r2.produccion.buenas, rechazadas: r1.produccion.fallidas + r2.produccion.fallidas,
                    marcha: r1.tiempos_s.en_marcha + r2.tiempos_s.en_marcha };
    const ord = (id) => ordenes.find((o) => o.id === id);
    const q1 = ord('OP-20261125-Q1'), q2 = ord('OP-20261125-Q2');
    let md = '# Día típico de la línea E16 con el SCADA\n\n';
    md += 'Simulación con las funciones reales del SCADA (reloj acelerado) del **«Programa de un día típico»** de la EDT de la producción (§11): turno 1 de 5:00 a 12:00 y turno 2 de 12:00 a 19:00; el oreo y el empaque de Q1 y Q2 empiezan hacia las 10:30. Cantidades de «Hoy con el proyecto» (módulo 4 §3): un lote de campesino (1.098 piezas) y uno de doble crema (819 piezas).\n\n';
    md += '## Cronología\n\n| Hora | Qué pasa |\n|---|---|\n';
    md += '| 05:00 | Se abre el SCADA y el operador del turno 1 enciende el **modo automático**. La línea está parada: no hay orden ni oreo listo |\n';
    md += `| 10:25 | El MES libera el programa del empaque: **OP-20261125-Q1** (campesino, 1 lote) como vigente y **OP-20261125-Q2** (doble crema, 1 lote) en cola |\n`;
    md += `| ${q1 ? hora(q1.inicio_real) : '—'} | Arranque automático: tras 30 s de cuenta regresiva el SCADA arranca la línea NX y después el robot (Q1) |\n`;
    md += '| 11:35 | Atasco de película en la banda: el operador la detiene y la vuelve a arrancar (9 min) |\n';
    md += `| 12:00 | **Relevo de turno** con Q1 a medias: se cierra el turno 1 (informe 1) y empieza el 2 sin parar la línea |\n`;
    md += `| ${q1 ? hora(q1.cumplida) : '—'} | Q1 cumplida: tras 30 s se despacha al MES y **la línea se detiene**: la orden en cola (Q2) es de otro producto |\n`;
    md += `| ${S.cambio ? hora(S.cambio.ts) : '—'} | El operador declara el **paro programado de cambio de producto** (dura 10 min; no cuenta en el OEE) |\n`;
    md += `| ${S.cambio && S.cambio.arranque ? hora(S.cambio.arranque) : '—'} | Línea preparada: el operador **confirma** y el SCADA arranca la doble crema |\n`;
    md += '| 13:05 | Falla del robot por la puerta de la celda (14 min); el operador lo rearma |\n';
    md += '| 13:40 | Nuevo atasco de película (6 min) |\n';
    md += `| ${q2 ? hora(q2.cumplida) : '—'} | Q2 cumplida: se despacha y, como no queda nada en cola, **la línea se detiene sola** |\n`;
    md += '| 19:00 | Cierra el turno 2 (informe 2). Entre la parada y el cierre no hubo programa |\n\n';
    md += '## Lo que dice el documento y lo que sale\n\n| | Documento del caso | Simulación |\n|---|---|---|\n';
    md += `| Piezas al día (lote Q1 + lote Q2) | 1.917 (1.098 + 819) | ${total.procesadas.toLocaleString('es-CO')} procesadas · ${total.buenas.toLocaleString('es-CO')} buenas · ${total.rechazadas} rechazadas |\n`;
    md += `| Horas de la termoformadora con el robot | 4,2 h (ciclo 6,0 s, OEE del modelo 76,5 %) | ${dur(total.marcha)} en marcha |\n`;
    md += `| Ventana de empaque | 10:30 a 18:00 (usa menos de 6 de sus 10 h a mano) | de ${q1 ? hora(q1.inicio_real) : '—'} a ${q2 ? hora(q2.cumplida) : '—'} |\n`;
    md += `| Orden Q1 | 1 lote = 1.098 piezas | ${q1 ? q1.procesadas + ' piezas del lote (' + q1.producido + ' buenas y ' + q1.rechazadas + ' rechazadas) en ' + dur(q1.duracion_s) + ' · ' + q1.excedente + ' de excedente' : '—'} |\n`;
    md += `| Orden Q2 | 1 lote = 819 piezas | ${q2 ? q2.procesadas + ' piezas del lote (' + q2.producido + ' buenas y ' + q2.rechazadas + ' rechazadas) en ' + dur(q2.duracion_s) + ' · ' + q2.excedente + ' de excedente' : '—'} |\n\n`;
    md += '## Los dos turnos\n\n| | Turno 1 (5:00–12:00) | Turno 2 (12:00–19:00) |\n|---|---:|---:|\n';
    md += `| **OEE** (sobre el tiempo programado) | **${pct(r1.oee.oee)}** | **${pct(r2.oee.oee)}** |\n`;
    md += `| Disponibilidad | ${pct(r1.oee.disponibilidad)} | ${pct(r2.oee.disponibilidad)} |\n`;
    md += `| Tiempo programado · sin programa | ${dur(r1.tiempos_s.programado)} · ${dur(r1.tiempos_s.sin_programa)} | ${dur(r2.tiempos_s.programado)} · ${dur(r2.tiempos_s.sin_programa)} |\n`;
    md += `| Utilización del turno | ${pct(r1.oee.utilizacion)} | ${pct(r2.oee.utilizacion)} |\n`;
    md += `| Si se dividiera por el turno completo | ${pct(r1.oee.oee_turno_completo)} | ${pct(r2.oee.oee_turno_completo)} |\n`;
    md += `| Rendimiento · calidad | ${pct(r1.oee.rendimiento)} · ${pct(r1.oee.calidad)} | ${pct(r2.oee.rendimiento)} · ${pct(r2.oee.calidad)} |\n`;
    md += `| Piezas buenas · rechazadas | ${r1.produccion.buenas} · ${r1.produccion.fallidas} | ${r2.produccion.buenas} · ${r2.produccion.fallidas} |\n`;
    md += `| Producción sin orden (buenas) | ${r1.produccion.sin_orden.buenas} | ${r2.produccion.sin_orden.buenas} |\n`;
    md += `| Inicios · cierres automáticos | ${r1.automatizacion.inicios_automaticos} · ${r1.automatizacion.cierres_automaticos} | ${r2.automatizacion.inicios_automaticos} · ${r2.automatizacion.cierres_automaticos} |\n`;
    md += `| Responsable | ${r1.responsable} | ${r2.responsable} |\n\n`;
    md += '## Qué enseña el día\n\n';
    md += `- **El OEE se mide sobre el tiempo programado.** El SCADA toma como programado el tiempo con una orden del MES vigente (desde la hora de inicio de su ventana) y todo el tiempo en que la línea esté en marcha. La espera del oreo y la tarde sin programa no son pérdidas de la línea: se informan aparte como utilización (${pct(r1.oee.utilizacion)} en el turno 1 y ${pct(r2.oee.utilizacion)} en el 2). La línea trabajó ${dur(total.marcha)} de las 14 h. Dividiendo por el turno completo saldrían ${pct(r1.oee.oee_turno_completo)} y ${pct(r2.oee.oee_turno_completo)}, que no dicen si la línea trabajó bien.\n`;
    md += '- **La capacidad sobra, y eso es lo que el documento dice:** la E16 trabaja ~4 h de las 10 h de su ventana. El cuello de botella del día no está en el empaque sino aguas arriba (el oreo y el hilado a mano).\n';
    md += '- **Una orden cruza el relevo.** Q1 se reparte entre los dos turnos: cada informe trae `producido_turno` (lo de ese turno) y el acumulado de la orden, para no contarla dos veces.\n';
    md += '- **Entre productos distintos la línea se detiene.** Con Q2 en cola, Q1 se despacha y la línea para; el producto nuevo no arranca hasta que el operador confirma que está preparada. Entre órdenes del mismo producto, la cola sí evita parar. El cambio se declara como paro programado para que no cuente como pérdida: si no se declara, la espera cuenta como paro en el OEE.\n\n';
    md += '## Cómo cuenta la orden: las piezas del lote\n\n' +
          'Un lote de campesino rinde 1.098 piezas **en total**: con ~4 % de rechazos solo unas 1.054 son buenas. Por eso el SCADA da el lote por completo —y la orden por cumplida— cuando se consumen sus **1.098 piezas procesadas** (buenas + rechazadas), no cuando llegan a 1.098 buenas. Cada orden y cada lote del registro traen `procesadas`, `producido` (buenas), `rechazadas` y `rendimiento_buenas`; el excedente son las piezas que pasan del tamaño del lote en los 30 s de la cuenta regresiva. Así la simulación empaca justo lo que dice el documento del caso (1.917 piezas) y las buenas salen unas 70 menos: esa es la merma que el MES tiene que valorar.\n\n';
    md += `Invariantes del registro: ${fallos.length ? 'INCUMPLIDAS: ' + fallos.join(' | ') : 'cumplidas en los dos turnos'}.\n\n`;
    md += 'Se regenera con `node scripts/dia_tipico.js`. Los paros (9, 14 y 6 min) y la distribución de peso son supuestos del script, ajustados al OEE y al MTTR de 10 min del modelo de capacidad; no son mediciones.\n';
    fs.writeFileSync(path.join(salida, 'DIA_TIPICO.md'), md);
    for (const f of fs.readdirSync(path.join(salida, 'informes'))) if (/\.(pdf|json)$/.test(f)) fs.copyFileSync(path.join(salida, 'informes', f), path.join(salida, f));
    console.log(`✔ Día típico · ${r1.id} (OEE ${pct(r1.oee.oee)}) y ${r2.id} (OEE ${pct(r2.oee.oee)}) · ${total.buenas} buenas · ${((FechaReal.now() - t0) / 1000).toFixed(0)} s de cálculo`);
    console.log('Salida en', salida);
})().catch((e) => { console.error(e); process.exit(1); });
