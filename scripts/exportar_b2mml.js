// Pasa a B2MML (OperationsPerformance) los registros de turno que haya en una carpeta; deja un .b2mml.xml junto a cada uno.
//   node scripts/exportar_b2mml.js                      → informes/ y las carpetas de ejemplos_mes/
//   node scripts/exportar_b2mml.js <carpeta> [...]      → esas carpetas
const fs = require('fs');
const path = require('path');
const raiz = path.resolve(__dirname, '..');
const b2mml = require(path.join(raiz, 'node-red', 'b2mml.js'));
const carpetas = process.argv.length > 2 ? process.argv.slice(2).map((c) => path.resolve(c))
    : ['informes', 'ejemplos_mes/informes', 'ejemplos_mes/dia_tipico', 'ejemplos_mes/para_ChatGPT'].map((c) => path.join(raiz, c));
let total = 0;
for (const carpeta of carpetas) {
    if (!fs.existsSync(carpeta)) continue;
    for (const f of fs.readdirSync(carpeta).filter((x) => x.endsWith('.json'))) {
        let reg;
        try { reg = JSON.parse(fs.readFileSync(path.join(carpeta, f), 'utf8')); } catch (e) { continue; }
        if (!reg || reg.tipo !== 'registro_turno') continue;
        fs.writeFileSync(path.join(carpeta, f.replace(/\.json$/, '.b2mml.xml')), b2mml.desempeno(reg, reg.fin), 'utf8');
        total++;
    }
}
console.log(`${total} registro(s) de turno exportado(s) a B2MML`);
