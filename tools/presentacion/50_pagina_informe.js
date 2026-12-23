// PRESENTACIÓN: GET /informe/turno → el último documento de turno (o el de ?id=) con una barra de acciones:
// descargar PDF, imprimir, registro JSON e historial. Tras reiniciar el SCADA muestra el último turno archivado.
const inf = global.get('informes');
const q = (msg.req && msg.req.query) || {};
let id = null, html = null;
if (q.id && inf) {
    id = String(q.id);
    html = inf.leerHtml(id);
} else {
    const u = global.get('ultimoInforme');
    if (u) { id = u.id; html = u.html; }
    else if (inf) {
        const l = inf.listar(1);
        if (l.length) { id = l[0].id; html = inf.leerHtml(id); }
    }
}
msg.headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
if (!html) {
    msg.payload = '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Sin informe</title></head>' +
        '<body style="font-family:Segoe UI,Arial,sans-serif;background:#D9DFE6;color:#0F2137;padding:40px;">' +
        '<h2 style="margin:0 0 8px;">Todavía no hay informe de turno</h2>' +
        '<p style="color:#4A5C72;">Se genera al pulsar «Cerrar turno» en la página Turno del SCADA. ' +
        '<a href="/informe/historial">Ver historial</a></p></body></html>';
    return msg;
}
const tienePdf = inf && inf.tienePdf(id);
const enlace = (href, texto, extra) => `<a href="${href}" ${extra || ''} style="display:inline-block;padding:6px 14px;margin-right:8px;background:#007AA9;color:#fff;text-decoration:none;font:600 13px 'Segoe UI',Arial,sans-serif;border-radius:2px;">${texto}</a>`;
const barra = `<div class="nopr" style="position:sticky;top:0;z-index:5;background:#0D305A;border-bottom:3px solid #00BCD4;padding:8px 12px;margin:0 0 12px;">
  ${tienePdf ? enlace('/informe/turno.pdf?id=' + encodeURIComponent(id), 'Descargar PDF', 'download') : '<span style="color:#A9C4DD;font:13px Segoe UI,Arial;margin-right:12px;">PDF no disponible</span>'}
  <a href="#" id="imprimir" style="display:inline-block;padding:6px 14px;margin-right:8px;background:#fff;color:#0D305A;text-decoration:none;font:600 13px 'Segoe UI',Arial,sans-serif;border-radius:2px;">Imprimir</a>
  ${enlace('/informe/turno.json?id=' + encodeURIComponent(id), 'Registro JSON', 'download')}
  ${enlace('/informe/turno.b2mml.xml?id=' + encodeURIComponent(id), 'B2MML (XML)', 'download')}
  <a href="/informe/historial" style="color:#A9C4DD;font:13px 'Segoe UI',Arial,sans-serif;margin-left:6px;">Historial de turnos</a>
</div>
<script>document.getElementById('imprimir').addEventListener('click',function(e){e.preventDefault();window.print();});</script>`;
// El documento lleva una política de seguridad sin scripts (para el PDF); en la página se permite solo el script de la barra
html = html.replace(/<!--CSP-->[\s\S]*?<!--\/CSP-->/, `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'unsafe-inline'">`);
msg.payload = html.replace('<body>', '<body>' + barra);
return msg;
