// PRESENTACIÓN: GET /informe/historial → todos los turnos cerrados (archivo informes/), del más reciente al más antiguo.
const inf = global.get('informes');
const regs = (inf ? inf.listar() : []).reverse();
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x) => x === null || x === undefined ? '—' : (x * 100).toFixed(1).replace('.', ',') + ' %';
const f = (iso) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dur = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), z = s % 60; return h ? `${h} h ${m} min` : (m ? `${m} min ${z} s` : `${z} s`); };
const filas = regs.map((r) => {
    const id = encodeURIComponent(r.id);
    return `<tr><td>${f(r.inicio)}</td><td class="n">${dur(r.tiempos_s.turno)}</td><td class="n"><b>${pct(r.oee.oee)}</b></td>
      <td class="n">${pct(r.oee.disponibilidad)}</td><td class="n">${pct(r.oee.rendimiento)}</td><td class="n">${pct(r.oee.calidad)}</td>
      <td class="n">${r.produccion.buenas}</td><td class="n">${r.produccion.fallidas}</td>
      <td>${r.mes_ack ? '✓ recibió' : '—'}</td>
      <td><a href="/informe/turno?id=${id}">ver</a>${inf.tienePdf(r.id) ? ` · <a href="/informe/turno.pdf?id=${id}" download>PDF</a>` : ''} · <a href="/informe/turno.json?id=${id}" download>JSON</a></td></tr>`;
}).join('') || '<tr><td colspan="10" style="color:#4A5C72;font-style:italic;text-align:center;">Todavía no hay turnos cerrados.</td></tr>';
const ordenes = (inf ? inf.listarOrdenes() : []).reverse();
const filasOrd = ordenes.map((x) => `<tr><td><b>${esc(x.id)}</b></td><td>${esc(x.estado)}</td><td class="n">${x.lotes.length}</td><td class="n">${x.meta_piezas}</td>
      <td class="n">${x.producido} buenas${x.excedente ? ' (+' + x.excedente + ')' : ''} <span style="color:#4A5C72;">· ${x.procesadas !== undefined ? x.procesadas : x.producido} procesadas</span></td><td class="n">${x.duracion_s !== null ? dur(x.duracion_s) : '—'}</td>
      <td class="n">${x.ritmo_piezas_h !== null ? Math.round(x.ritmo_piezas_h) + ' /h' : '—'}</td><td>${x.a_tiempo === null ? '—' : (x.a_tiempo ? 'sí' : 'no')}</td><td>${f(x.cierre)}</td></tr>`).join('')
    || '<tr><td colspan="9" style="color:#4A5C72;font-style:italic;text-align:center;">Todavía no hay órdenes cerradas.</td></tr>';
msg.headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
msg.payload = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Historial de turnos · Línea E16</title>
<style>body{margin:0;padding:24px;background:#D9DFE6;font-family:'Segoe UI',Arial,sans-serif;color:#0F2137}
.c{max-width:980px;margin:0 auto;background:#fff;border:1px solid #AFBDCC}.h{background:#0D305A;color:#fff;padding:14px 20px;border-bottom:3px solid #00BCD4}
.h b{font-size:18px}.h div{font-size:12px;color:#A9C4DD;letter-spacing:.8px}table{width:100%;border-collapse:collapse}
th,td{border-bottom:1px solid #D3DCE6;padding:7px 10px;font-size:13px;text-align:left}th{background:#E4EAF1;font-size:11px;text-transform:uppercase;letter-spacing:.4px}
.n{text-align:right;font-variant-numeric:tabular-nums}a{color:#007AA9;font-weight:600}.p{padding:12px 20px;font-size:13px}</style></head><body>
<div class="c"><div class="h"><div>LÁCTEOS FÚQUENE S.A.S. · QUESERÍA</div><b>Historial de turnos · Línea E16</b></div>
<div class="p">${regs.length} ${regs.length === 1 ? 'turno cerrado' : 'turnos cerrados'} · <a href="/informe/turnos.csv" download>descargar CSV (Excel)</a> · <a href="/informe/turno">último informe</a></div>
<table><tr><th>Inicio</th><th class="n">Duración</th><th class="n">OEE</th><th class="n">Disp.</th><th class="n">Rend.</th><th class="n">Calidad</th><th class="n">Buenas</th><th class="n">Rechaz.</th><th>MES</th><th>Documento</th></tr>${filas}</table>
<div class="p"><b>Órdenes de producción</b> · ${ordenes.length} cerrada(s)</div>
<table><tr><th>Orden</th><th>Estado</th><th class="n">Lotes</th><th class="n">Meta</th><th class="n">Producido</th><th class="n">Duración</th><th class="n">Ritmo</th><th>A tiempo</th><th>Cierre</th></tr>${filasOrd}</table></div>
</body></html>`;
return msg;
