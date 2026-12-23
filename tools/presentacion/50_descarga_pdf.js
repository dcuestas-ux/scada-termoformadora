// PRESENTACIÓN: GET /informe/turno.pdf (último turno) o /informe/turno.pdf?id=… → descarga del PDF archivado.
const inf = global.get('informes');
const q = (msg.req && msg.req.query) || {};
let id = q.id ? String(q.id) : null;
if (!id) {
    const u = global.get('ultimoInforme');
    if (u) id = u.id;
    else if (inf) { const l = inf.listar(1); if (l.length) id = l[0].id; }
}
const pdf = inf && id && inf.tienePdf(id) ? inf.leerPdf(id) : null;   // tienePdf valida el id: nunca arma una ruta libre
if (!pdf) {
    msg.statusCode = 404;
    msg.headers = { 'content-type': 'text/plain; charset=utf-8' };
    msg.payload = 'No hay PDF de ese turno. Se genera al cerrar el turno; si el equipo no tiene Edge ni Chrome, abre /informe/turno e imprime.';
    return msg;
}
msg.headers = { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${id}.pdf"`, 'cache-control': 'no-store' };
msg.payload = pdf;
return msg;
