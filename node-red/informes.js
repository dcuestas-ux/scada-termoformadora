// Archivo de informes de turno del SCADA del Portátil 3.
// Se expone al flujo (functionGlobalContext.informes) como un objeto ACOTADO: el flujo no recibe
// acceso general al disco ni a procesos, solo estas operaciones sobre la carpeta ../informes:
//   guardarRegistro(reg)      guarda el registro del turno (JSON) para el histórico
//   listar(n)                 los últimos n registros, del más antiguo al más reciente
//   generarPdf(id, html)      convierte el documento HTML en PDF con el navegador del equipo (Edge o Chrome,
//                             sin ventana) y lo guarda como informes/<id>.pdf
//   leerPdf(id)               Buffer del PDF (o null) · leerRegistro(id) · navegador()
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const NAVEGADORES = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
];

module.exports = function (raiz) {
    const dir = path.join(raiz, 'informes');
    const idValido = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{3,60}$/.test(id);   // el id nunca arma una ruta libre
    const ruta = (id, ext) => path.join(dir, id + ext);
    const asegurar = () => { fs.mkdirSync(dir, { recursive: true }); };

    function navegador() {
        for (const n of NAVEGADORES) { try { if (fs.existsSync(n)) return n; } catch (e) { /* siguiente */ } }
        return null;
    }

    // El panel pregunta por el último turno en cada redibujado: se recuerda hasta que se guarde otro informe
    let recordado;
    function ultimo() {
        if (recordado === undefined) recordado = listar(1)[0] || null;
        return recordado;
    }

    function guardarRegistro(reg) {
        if (!reg || !idValido(reg.id)) return false;
        recordado = undefined;
        asegurar();
        fs.writeFileSync(ruta(reg.id, '.json'), JSON.stringify(reg, null, 1), 'utf8');
        return true;
    }

    function listar(n) {
        try {
            asegurar();
            const regs = fs.readdirSync(dir).filter((f) => /\.json$/.test(f)).map((f) => {
                try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { return null; }
            }).filter((r) => r && r.tipo === 'registro_turno' && r.inicio);
            regs.sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)));
            return n ? regs.slice(-n) : regs;
        } catch (e) { return []; }
    }

    // Órdenes de producción cerradas (despachadas, retiradas o reemplazadas): informes/ORDEN-<id>.json
    function guardarOrden(rec) {
        if (!rec || !idValido('ORDEN-' + rec.id)) return false;
        asegurar();
        fs.writeFileSync(path.join(dir, 'ORDEN-' + rec.id + '.json'), JSON.stringify(rec, null, 1), 'utf8');
        return true;
    }

    function listarOrdenes(n) {
        try {
            asegurar();
            const regs = fs.readdirSync(dir).filter((f) => /^ORDEN-.*\.json$/.test(f)).map((f) => {
                try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { return null; }
            }).filter((x) => x && x.tipo === 'registro_orden' && x.cierre);
            regs.sort((a, b) => String(a.cierre).localeCompare(String(b.cierre)));
            return n ? regs.slice(-n) : regs;
        } catch (e) { return []; }
    }

    // Bandeja de salida al MES: lo que se cerró sin conexión con el broker y falta publicar (sobrevive a un reinicio)
    const RUTA_PENDIENTES = path.join(dir, 'pendientes_mes.json');
    function leerPendientes() {
        try { const l = JSON.parse(fs.readFileSync(RUTA_PENDIENTES, 'utf8')); return Array.isArray(l) ? l : []; } catch (e) { return []; }
    }
    function guardarPendientes(lista) {
        if (!Array.isArray(lista)) return false;
        asegurar();
        fs.writeFileSync(RUTA_PENDIENTES + '.tmp', JSON.stringify(lista), 'utf8');
        fs.renameSync(RUTA_PENDIENTES + '.tmp', RUTA_PENDIENTES);
        return true;
    }

    function guardarHtml(id, html) {
        if (!idValido(id)) return false;
        asegurar();
        fs.writeFileSync(ruta(id, '.html'), html, 'utf8');
        return true;
    }

    function leerHtml(id) {
        if (!idValido(id)) return null;
        try { return fs.readFileSync(ruta(id, '.html'), 'utf8'); } catch (e) { return null; }
    }

    function tienePdf(id) { return idValido(id) && fs.existsSync(ruta(id, '.pdf')); }

    function leerRegistro(id) {
        if (!idValido(id)) return null;
        try { return JSON.parse(fs.readFileSync(ruta(id, '.json'), 'utf8')); } catch (e) { return null; }
    }

    function leerPdf(id) {
        if (!idValido(id)) return null;
        try { return fs.readFileSync(ruta(id, '.pdf')); } catch (e) { return null; }
    }

    // Devuelve una promesa {ok, ruta, error}: nunca rechaza (un PDF fallido no debe frenar el cierre del turno)
    function generarPdf(id, html) {
        return new Promise((resolve) => {
            const nav = navegador();
            if (!nav) return resolve({ ok: false, error: 'no hay Edge ni Chrome instalado para generar el PDF' });
            if (!idValido(id)) return resolve({ ok: false, error: 'id de informe no válido' });
            let tmp;
            try {
                asegurar();
                tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scada-pdf-'));
                fs.writeFileSync(path.join(tmp, 'informe.html'), html, 'utf8');
            } catch (e) { return resolve({ ok: false, error: 'no se pudo preparar el informe: ' + e.message }); }
            const salida = ruta(id, '.pdf');
            const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions',
                '--user-data-dir=' + path.join(tmp, 'perfil'),            // perfil aparte: no choca con el navegador abierto
                '--no-pdf-header-footer', '--print-to-pdf=' + salida,
                'file:///' + path.join(tmp, 'informe.html').replace(/\\/g, '/')];
            const limpiar = () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* el sistema lo limpia */ } };
            try { fs.rmSync(salida, { force: true }); } catch (e) { /* no existía */ }
            execFile(nav, args, { timeout: 40000, windowsHide: true }, (err) => {
                limpiar();
                const bien = fs.existsSync(salida) && fs.statSync(salida).size > 1000;
                if (bien) resolve({ ok: true, ruta: salida });
                else resolve({ ok: false, error: err ? err.message.split('\n')[0] : 'el navegador no produjo el PDF' });
            });
        });
    }

    return { ultimo, guardarRegistro, guardarOrden, listarOrdenes, leerPendientes, guardarPendientes, guardarHtml, leerHtml, tienePdf, listar, leerRegistro, leerPdf, generarPdf, navegador, dir };
};
