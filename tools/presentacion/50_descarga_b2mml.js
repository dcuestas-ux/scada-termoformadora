// PRESENTACIÓN: GET /informe/turno.b2mml.xml (último turno) o ?id=… → el registro en B2MML (OperationsPerformance).
const inf = global.get('informes');
const b2mml = global.get('b2mml');
const q = (msg.req && msg.req.query) || {};
let reg = null;
if (inf) {
    if (q.id) reg = inf.leerRegistro(String(q.id));
    else { const l = inf.listar(1); reg = l.length ? l[0] : null; }
}
if (!reg || !b2mml || reg.tipo !== 'registro_turno') {
    msg.statusCode = 404;
    msg.headers = { 'content-type': 'text/plain; charset=utf-8' };
    msg.payload = 'No hay registro de ese turno todavía.';
    return msg;
}
msg.headers = { 'content-type': 'application/xml; charset=utf-8', 'content-disposition': `attachment; filename="${reg.id}.b2mml.xml"`, 'cache-control': 'no-store' };
msg.payload = b2mml.desempeno(reg, reg.fin);
return msg;
