// PRESENTACIÓN (no lógica): CORREO del cierre de turno. Es un resumen de una pantalla; el documento
// completo (A4, con gráficas, capacidad del peso, tendencia y firmas) va adjunto en PDF y se descarga en
// http://localhost:1881/informe/turno. Estilos en línea: los correos no aceptan CSS externo ni SVG.
// Entra el mensaje del documento: payload = registro del turno, pdf = ¿se generó el PDF?
// Salidas: 1 correo (solo si correo.local.json está configurado) · 2 evento de bitácora
const R = msg.payload;
const leerCorreo = global.get('leerCorreo');
const correo = typeof leerCorreo === 'function' ? leerCorreo() : (global.get('correo') || {});
const inf = global.get('informes');

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x) => x === null || x === undefined ? '—' : (x * 100).toFixed(1).replace('.', ',') + ' %';
const coma = (x, d = 1) => x === null || x === undefined ? '—' : Number(x).toFixed(d).replace('.', ',');
const hora = (iso) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const fecha = (iso) => new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dur = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), z = s % 60; return h ? `${h} h ${m} min` : (m ? `${m} min ${z} s` : `${z} s`); };

const C = { fondo: '#D9DFE6', tarjeta: '#FFFFFF', borde: '#AFBDCC', texto: '#0F2137', sec: '#4A5C72', acento: '#007AA9', pista: '#E9EDF2', alerta: '#9A4B16', mal: '#B42318', oscuro: '#0D305A' };
const celda = `padding:6px 10px;border-bottom:1px solid #D3DCE6;font-size:13px;color:${C.texto};`;
const barraH = (frac, color) => `<div style="background:${C.pista};border:1px solid ${C.borde};height:10px;"><div style="background:${color};height:10px;width:${Math.round(Math.max(0, Math.min(1, frac || 0)) * 100)}%;"></div></div>`;
const barra = (nombre, x) => `<tr><td style="padding:4px 0;font-size:13px;color:${C.sec};width:120px;">${nombre}</td><td style="padding:4px 8px;">${barraH(x, C.acento)}</td>
  <td style="padding:4px 0;font-size:13px;font-weight:700;text-align:right;width:70px;">${pct(x)}</td></tr>`;
const dato = (et, valor, nota) => `<td style="padding:8px 10px;vertical-align:top;border-right:1px solid #D3DCE6;">
  <div style="font-size:11px;color:${C.sec};text-transform:uppercase;letter-spacing:.4px;">${et}</div>
  <div style="font-size:20px;font-weight:700;">${valor}</div>${nota ? `<div style="font-size:11px;color:${C.sec};">${nota}</div>` : ''}</td>`;

const P = R.produccion, T = R.tiempos_s, O = R.oee;
const L = R.perdidas_piezas || { teorico: P.plan, paros: 0, velocidad: 0, rechazos: P.fallidas };
const W = R.peso_inspeccion;
const porInspeccion = P.calidad_origen === 'inspeccion_E18';
const refManual = R.referencia_caso.oee_carga_manual, refRobot = R.referencia_caso.oee_con_robot;
const turnoCorto = T.turno < 120;

const mayor = [['los paros', L.paros], ['la velocidad', L.velocidad], ['los rechazos', L.rechazos]].sort((a, b) => b[1] - a[1])[0];
const veredicto = O.oee === null ? 'sin datos suficientes' : (O.oee >= refRobot ? 'alcanza la meta con robot' : (O.oee >= refManual ? 'supera la carga a mano, por debajo de la meta con robot' : 'por debajo de la carga a mano'));
const titular = turnoCorto ? `Turno de solo ${dur(T.turno)}: las cifras todavía no son representativas.`
    : `OEE ${pct(O.oee)}${O.base === 'tiempo_programado' ? ' sobre el tiempo programado (la línea tuvo trabajo el ' + pct(O.utilizacion, 0) + ' del turno)' : ''}: ${veredicto}. ` + (mayor[1] >= 1 ? `Lo que más producción costó fueron ${mayor[0]} (${mayor[1]} de ${L.teorico} piezas posibles).` : 'Sin pérdidas apreciables.');
const colorTit = turnoCorto || O.oee === null ? C.sec : (O.oee >= refRobot ? '#137A52' : (O.oee >= refManual ? C.alerta : C.mal));

const paros = R.paros || [];
const lineaParos = paros.length ? `${R.paros_total} ${R.paros_total === 1 ? 'paro' : 'paros'}; el más largo: ${esc(paros[0].equipo)}, ${dur(paros[0].duracion_s)}` : 'ningún paro de 2 s o más';
const causas = Object.entries(P.rechazos_por_causa || {}).sort((a, b) => b[1] - a[1]);
const lineaCausas = causas.length ? causas.map(([c, k]) => `<b style="color:${C.texto};">${esc(c)}</b> ${k}`).join(' · ') : 'sin rechazos';
const lineaPeso = W ? ` · peso promedio <b style="color:${C.texto};">${coma(W.medio_g)} g</b> (Cpk ${coma(W.cpk_inferior, 2)})` : '';
const fila = (nombre, n, color) => `<tr><td style="${celda}">${nombre}</td><td style="${celda}width:40%;">${barraH(n / Math.max(1, L.teorico), color)}</td><td style="${celda}text-align:right;font-weight:700;width:50px;">${n}</td></tr>`;

const adjunto = msg.pdf === true;
const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Cierre de turno · ${R.id}</title></head>
<body style="margin:0;padding:24px;background:${C.fondo};font-family:'Segoe UI',Arial,sans-serif;color:${C.texto};">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;background:${C.tarjeta};border:1px solid ${C.borde};">
  <tr><td style="padding:14px 22px;background:${C.oscuro};border-bottom:3px solid #00BCD4;">
    <div style="font-size:11px;color:#A9C4DD;letter-spacing:1px;">LÁCTEOS FÚQUENE S.A.S. · QUESERÍA</div>
    <div style="font-size:19px;font-weight:700;color:#FFFFFF;margin-top:3px;">Reporte de turno · Línea E16</div>
    <div style="font-size:12px;color:#A9C4DD;margin-top:2px;">${fecha(R.inicio)} · ${hora(R.inicio)} – ${hora(R.fin)} (${dur(T.turno)}) · ${R.id}</div>
  </td></tr>

  <tr><td style="padding:16px 22px 0;"><div style="border-left:4px solid ${colorTit};background:${C.fondo};padding:10px 14px;font-size:14px;line-height:1.45;">${titular}</div></td></tr>

  <tr><td style="padding:14px 22px 6px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
      <td style="vertical-align:middle;width:150px;">
        <div style="font-size:11px;color:${C.sec};text-transform:uppercase;letter-spacing:.4px;">OEE del turno</div>
        <div style="font-size:34px;font-weight:700;line-height:1.1;">${pct(O.oee)}</div>
        <div style="font-size:11px;color:${C.sec};">a mano ${pct(refManual)} · robot ${pct(refRobot)}</div>
      </td>
      <td style="vertical-align:middle;padding-left:16px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        ${barra('Disponibilidad', O.disponibilidad)}${barra('Rendimiento', O.rendimiento)}${barra('Calidad', O.calidad)}</table></td>
    </tr></table>
  </td></tr>

  <tr><td style="padding:4px 12px 8px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid #D3DCE6;border-bottom:1px solid #D3DCE6;"><tr>
      ${dato('Buenas', P.buenas)}${dato(porInspeccion ? 'Rechazadas' : 'Fallidas', P.fallidas)}${dato('Buenas/h', R.piezas_hora !== null && R.piezas_hora !== undefined ? Math.round(R.piezas_hora) : '—', `ideal ${Math.round(3600 / R.ciclo_ideal_s)}`)}${dato('En marcha', dur(T.en_marcha), `de ${dur(T.turno)}`)}
    </tr></table>
  </td></tr>

  <tr><td style="padding:10px 22px 4px;">
    <div style="font-size:14px;font-weight:700;margin-bottom:6px;">Dónde se perdió la producción <span style="font-weight:400;color:${C.sec};font-size:12px;">· en piezas</span></div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #D3DCE6;">
      ${fila(O.base === 'tiempo_programado' ? 'Posibles en el tiempo programado' : 'Posibles en el turno', L.teorico, C.borde)}${fila('− Paros', L.paros, C.sec)}${fila('− Velocidad', L.velocidad, C.sec)}${fila('− Rechazos', L.rechazos, C.alerta)}${fila('= Piezas buenas', P.buenas, C.acento)}
    </table>
  </td></tr>

  <tr><td style="padding:10px 22px;font-size:13px;color:${C.sec};line-height:1.65;">
    Paros: ${lineaParos}<br>
    ${(R.paros_programados || []).length ? `Paros programados (no cuentan en el OEE): ${R.paros_programados.map(p => esc(p.nombre) + ' ' + dur(p.duracion_s)).join(', ')}<br>` : ''}
    Rechazos: ${lineaCausas}${lineaPeso}<br>
    ${R.responsable ? `Responsable: <b style="color:${C.texto};">${esc(R.responsable)}</b>${(R.trabajadores || []).length ? ' · trabajadores: ' + esc(R.trabajadores.join(', ')) : ''}<br>` : ''}
    ${R.observaciones_supervisor ? `Observaciones: <span style="color:${C.texto};">${esc(R.observaciones_supervisor.slice(0, 300))}${R.observaciones_supervisor.length > 300 ? '…' : ''}</span><br>` : ''}
    Alarmas: <b style="color:${R.eventos.alarmas ? C.mal : C.texto};">${R.eventos.alarmas}</b> · comandos sin respuesta: <b style="color:${R.eventos.sin_respuesta ? C.alerta : C.texto};">${R.eventos.sin_respuesta}</b>${R.gestion_alarmas && R.gestion_alarmas.supresiones.length ? ` · suprimidas por el operador: <b style="color:${C.alerta};">${R.gestion_alarmas.supresiones.length}</b>` : ''}
  </td></tr>

  <tr><td style="padding:12px 22px;background:${C.fondo};border-top:1px solid ${C.borde};font-size:13px;color:${C.texto};">
    ${adjunto
        ? `<b>Informe completo adjunto (PDF, A4).</b> Incluye diagrama de estados, histograma y capacidad del peso, tendencia con los turnos anteriores, observaciones y firmas. También se descarga en <span style="font-family:Consolas,monospace;">http://localhost:1881/informe/turno.pdf</span> desde el equipo del SCADA.`
        : `<b>No se pudo adjuntar el PDF${msg.pdfError ? ' (' + esc(msg.pdfError) + ')' : ''}.</b> El informe completo está en <span style="font-family:Consolas,monospace;">http://localhost:1881/informe/turno</span> desde el equipo del SCADA.`}
  </td></tr>
  <tr><td style="padding:10px 22px 14px;font-size:11px;color:${C.sec};">Reporte generado automáticamente por el SCADA de la línea E16.</td></tr>
</table></body></html>`;

const plano = `Reporte de turno ${R.id} · Línea E16\n${fecha(R.inicio)} ${hora(R.inicio)} – ${hora(R.fin)} (${dur(T.turno)})\n\n${titular}\n\n` +
    `OEE ${pct(O.oee)} (disponibilidad ${pct(O.disponibilidad)}, rendimiento ${pct(O.rendimiento)}, calidad ${pct(O.calidad)})\n` +
    `Piezas: ${L.teorico} posibles − ${L.paros} por paros − ${L.velocidad} por velocidad − ${L.rechazos} rechazos = ${P.buenas} buenas\n` +
    `${adjunto ? 'Informe completo en el PDF adjunto.' : 'Informe completo en http://localhost:1881/informe/turno'}`;

const asunto = `Reporte de turno E16 · OEE ${pct(O.oee)} · ${P.buenas} piezas buenas · ${fecha(R.inicio)} ${hora(R.inicio).slice(0, 5)}–${hora(R.fin).slice(0, 5)}`;
if (!correo.habilitado) {
    return [null, { payload: { sistema: 'SCADA', tipo: 'INFO',
        mensaje: 'Informe listo en /informe/turno (correo no configurado: ver correo.ejemplo.json)' } }];
}
const salida = { to: correo.para, cc: correo.copia || undefined, topic: asunto, payload: html, plaintext: plano };
if (adjunto && inf) {
    const pdf = inf.leerPdf(R.id);
    if (pdf) salida.attachments = [{ filename: R.id + '.pdf', content: pdf, contentType: 'application/pdf' }];
}
return [
    salida,
    { payload: { sistema: 'SCADA', tipo: 'INFO', mensaje: `Enviando el informe del turno por correo a ${correo.para}${salida.attachments ? ' (con PDF)' : ''}…` } }
];
