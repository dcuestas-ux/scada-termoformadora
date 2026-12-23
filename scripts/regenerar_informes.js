// Regenera el HTML y el PDF de los turnos archivados con el formato vigente del informe.
// Uso:  node scripts/regenerar_informes.js        (desde la carpeta del proyecto)
// Usa la misma función del flujo (node-red/flows.json), así que el resultado es idéntico al de un cierre nuevo.
// Los registros .json no pierden datos: solo se actualiza la razón social y la fuente del caso.
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
const informes = require(path.join(raiz, 'node-red', 'informes.js'))(raiz);
const flows = JSON.parse(fs.readFileSync(path.join(raiz, 'node-red', 'flows.json'), 'utf8'));
const codigo = flows.find((n) => n.id === 'apm.50.fdoc').func;
const store = new Map([['informes', informes]]);
const G = { get: (k) => store.get(k), set: (k, v) => store.set(k, v) };
const RAZON = 'Lácteos Fúquene S.A.S.';

const ids = fs.readdirSync(path.join(raiz, 'informes')).filter((f) => /^TURNO-.*\.json$/.test(f)).map((f) => f.replace(/\.json$/, ''));
(async () => {
    let n = 0;
    for (const id of ids) {
        const rutaJson = path.join(raiz, 'informes', id + '.json');
        const reg = JSON.parse(fs.readFileSync(rutaJson, 'utf8'));
        if (reg.planta && !/S\.A\.S/.test(reg.planta)) reg.planta = reg.planta.replace(/^Lácteos Fúquene/, RAZON);
        if (reg.referencia_caso && /IntegraMotion/.test(reg.referencia_caso.fuente || '')) reg.referencia_caso.fuente = 'Caso de estudio, módulo 4 (termoformadora E16)';
        fs.writeFileSync(rutaJson, JSON.stringify(reg, null, 2));
        await new Promise((ok) => {
            const nodo = { status() {}, warn() {}, error() {}, done: ok, send() {} };
            const r = new Function('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', codigo)({ payload: reg }, nodo, null, null, G, { get() {} }, {});
            if (r !== null) ok();       // sin PDF (no debería pasar): la función devolvió de forma síncrona
        });
        n++; console.log('✔', id);
    }
    console.log(n + ' informe(s) regenerado(s).');
    // Node-RED lee el flujo SOLO al arrancar: si el SCADA que está corriendo es de antes, los cierres NUEVOS saldrían con el formato anterior
    try {
        const respuesta = await fetch('http://127.0.0.1:1881/flows', { signal: AbortSignal.timeout(2000) });
        if (!respuesta.ok) return;      // editor con contraseña: no se puede comparar desde aquí
        const vivos = await respuesta.json();
        const vivo = vivos.find((x) => x.id === 'apm.50.fdoc');
        if (vivo && vivo.func !== codigo) console.log('AVISO: el SCADA que está corriendo usa una versión ANTERIOR del informe. Reinícialo (Iniciar SCADA.cmd o Practicar con simulador.cmd) para que los turnos nuevos salgan igual.');
    } catch (e) { /* el SCADA no está corriendo: al arrancar cargará la versión actual */ }
})();
