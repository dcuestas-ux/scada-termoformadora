const fs = require('fs'), path = require('path'), os = require('os');
// Genera un informe de prueba (PDF, correo, historial) a partir de un registro que deja el arnés.
// Uso: node pruebas/arnes.js && node pruebas/documento.js [registro_j.json]
const raiz = path.resolve(__dirname, '..');
const S = path.join(__dirname, 'salida');
const flows = JSON.parse(fs.readFileSync(raiz + '/node-red/flows.json', 'utf8'));
const f = (id) => flows.find((n) => n.id === id).func;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'raiz-'));
const informes = require(raiz + '/node-red/informes.js')(tmp);
const store = new Map([['informes', informes], ['correo', { habilitado: true, para: 'prueba@example.com' }]]);
const G = { get: (k) => store.get(k), set: (k, v) => store.set(k, v) };
const reg = JSON.parse(fs.readFileSync(S + '/' + (process.argv[2] || 'registro_j.json'), 'utf8'));
// turnos anteriores para la tendencia
for (let i = 3; i >= 1; i--) {
    const r = JSON.parse(JSON.stringify(reg));
    r.id = 'TURNO-E16-2026110' + i + '-0800'; r.inicio = '2026-11-0' + i + 'T13:00:00.000Z'; r.fin = '2026-11-0' + i + 'T21:00:00.000Z';
    r.oee.oee = 0.55 + i * 0.03; informes.guardarRegistro(r);
}
const salidas = [];
const nodo = { status() {}, warn() {}, error() {}, done() { console.log('done()'); }, send(m) { salidas.push(m); } };
const ejecutar = (codigo, msg) => new Function('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', codigo)(msg, nodo, null, null, G, { get() {} }, {});
const t0 = Date.now();
const r = ejecutar(f('apm.50.fdoc'), { payload: reg });
console.log('retorno síncrono:', r);
const esperar = () => salidas.length ? Promise.resolve() : new Promise((ok) => setTimeout(() => ok(esperar()), 200));
esperar().then(() => {
    console.log('PDF en', Date.now() - t0, 'ms ·', JSON.stringify(salidas[0].map((m) => m && (m.pdf !== undefined ? { pdf: m.pdf, err: m.pdfError } : m.payload))));
    const pdf = informes.leerPdf(reg.id);
    console.log('PDF bytes:', pdf && pdf.length, '· cabecera', pdf && pdf.slice(0, 5).toString());
    fs.copyFileSync(path.join(tmp, 'informes', reg.id + '.pdf'), S + '/informe_prueba.pdf');
    fs.copyFileSync(path.join(tmp, 'informes', reg.id + '.html'), S + '/informe_prueba.html');
    const correo = ejecutar(f('apm.50.finf'), salidas[0][0]);
    console.log('correo:', correo[0].topic, '| adjuntos:', correo[0].attachments && correo[0].attachments.map((a) => a.filename + ' ' + a.content.length));
    fs.writeFileSync(S + '/correo_prueba.html', correo[0].payload);
    const hist = ejecutar(f('apm.50.f.hist'), { req: { query: {} } });
    console.log('historial html:', hist.payload.length, 'bytes · filas', (hist.payload.match(/<tr>/g) || []).length);
    const csv = ejecutar(f('apm.50.f.csv'), {});
    console.log('csv:\n' + csv.payload.split('\r\n').slice(0, 3).join('\n'));
    const pag = ejecutar(f('apm.50.fhttp'), { req: { query: {} } });
    console.log('página: barra', /Descargar PDF/.test(pag.payload), '· script permitido', /script-src/.test(pag.payload));
    const d = ejecutar(f('apm.50.f.pdf'), { req: { query: { id: reg.id } } });
    console.log('descarga:', JSON.stringify(d.headers), Buffer.isBuffer(d.payload));
    const mal = ejecutar(f('apm.50.f.pdf'), { req: { query: { id: '../../etc/passwd' } } });
    console.log('id malicioso →', mal.statusCode);
    const j = ejecutar(f('apm.50.f.json'), { req: { query: { id: reg.id } } });
    console.log('json:', j.headers['content-disposition'], j.payload.length);
    // tras reiniciar (sin memoria) la página recupera el último archivado
    store.delete('ultimoInforme');
    const pag2 = ejecutar(f('apm.50.fhttp'), { req: { query: {} } });
    console.log('página tras reinicio sigue mostrando el último turno:', /REPORTE DE TURNO/.test(pag2.payload));
});
