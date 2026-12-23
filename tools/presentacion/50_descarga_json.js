// PRESENTACIÓN: GET /informe/turno.json (último turno) o ?id=… → el registro estructurado que recibe el MES.
const inf = global.get('informes');
const q = (msg.req && msg.req.query) || {};
let reg = null;
if (inf) {
    if (q.id) reg = inf.leerRegistro(String(q.id));
    else { const l = inf.listar(1); reg = l.length ? l[0] : null; }
}
if (!reg) {
    msg.statusCode = 404;
    msg.headers = { 'content-type': 'text/plain; charset=utf-8' };
    msg.payload = 'No hay registro de ese turno todavía.';
    return msg;
}
msg.headers = { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${reg.id}.json"`, 'cache-control': 'no-store' };
msg.payload = JSON.stringify(reg, null, 1);
return msg;
