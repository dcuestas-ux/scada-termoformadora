// Pruebas del monitor de la prueba con P1 y P2: se le dan mensajes buenos y malos (a propósito) y se mira qué concluye.
// Uso: node tools/generar_flujo.js && node pruebas/monitor.js
const fs = require('fs');
const path = require('path');
const raiz = path.resolve(__dirname, '..');
const { crear } = require(raiz + '/scripts/monitor_nucleo.js');

let fallos = 0, pruebas = 0;
const ok = (cond, texto, extra) => { pruebas++; if (!cond) fallos++; console.log((cond ? '  ✔ ' : '  ✘ ') + texto + (!cond && extra !== undefined ? '  → ' + extra : '')); };

function escena() {
    const m = crear(raiz);
    let t = 1700000000000;
    const pub = (topic, v, retenido) => m.mensaje(topic, typeof v === 'string' ? v : JSON.stringify(v), !!retenido, t);
    const pasar = (s) => { t += s * 1000; m.avanzar(t); };
    let pick = 0, carg = 0;
    const plc = (auto) => pub('integramotion5/linea/estado', { Auto: auto, BT01_Run: auto, BT02_Run: auto, PE01_Detect: auto && pick % 2 === 0, Count_Pick: pick, Count_OK: pick, Count_Reject: 0, R0: !auto, R1: auto });
    const robot = (estado) => { pub('apm/abb/estado', estado); pub('apm/abb/tag/programa', estado === 'EN_MARCHA'); pub('apm/abb/tag/piezas_cargadas', carg); };
    const andar = (s, auto, estado) => { for (let k = 0; k < s; k++) { pasar(1); if (auto) { pick++; carg++; } plc(auto); robot(estado); } };
    const texto = () => m.texto(t);
    const problemas = () => m.avisos(t).concat([...m.estado.problemas.values()].map((p) => p.texto)).join(' | ');
    const fila = (que) => m.entrega().find((f) => f[1].includes(que));
    return { m, pub, pasar, plc, robot, andar, texto, problemas, fila, ahora: () => t, sumar: () => { pick++; carg++; } };
}

console.log('A · todo bien: la entrega queda completa');
{
    const E = escena();
    E.andar(5, false, 'DETENIDO');
    ok(E.m.entrega().every((f) => !f[0]), 'al empezar no da nada por cumplido');
    E.pub('integramotion5/linea/cmd', 'start'); E.andar(6, true, 'DETENIDO');
    E.pub('apm/abb/cmd', { cmd: 'START', id: 'abb-1' }); E.pasar(0.8); E.robot('EN_MARCHA'); E.andar(6, true, 'EN_MARCHA');
    for (let p = 1; p <= 3; p++) { E.pub('integramotion5/robot/start', { pieza: p }); E.pasar(1.4); E.pub('integramotion5/robot/done', { pieza: p, ok: true }); E.andar(1, true, 'EN_MARCHA'); }
    E.pub('apm/abb/cmd', { cmd: 'STOP' }); E.pasar(0.5); E.robot('DETENIDO'); E.andar(2, true, 'DETENIDO');
    E.pub('integramotion5/linea/cmd', 'stop'); E.andar(3, false, 'DETENIDO');
    ok(E.m.entrega().length === 6 && E.m.entrega().every((f) => f[0]), 'las 6 exigencias quedan cumplidas', JSON.stringify(E.m.entrega().filter((f) => !f[0])));
    ok(/respondió en 0,8 s/.test(E.fila('START del robot ABB')[2]), 'mide cuánto tardó en responder', E.fila('START del robot ABB')[2]);
    ok(E.m.estado.robot.respuestas.length === 3, 'empareja robot/start con robot/done');
    ok(E.problemas() === '', 'sin problemas inventados', E.problemas());
    ok(!/de el |a el robot/.test(E.texto() + E.m.informe(E.ahora())), 'texto en buen español');
}

console.log('\nB · órdenes sin respuesta, tarde o sin cambio');
{
    const E = escena(); const limite = require('../node-red/flows.json').some(n => n.id === 'apm.broker.mes') ? 30 : 5; E.andar(3, false, 'DETENIDO');
    E.pub('apm/abb/cmd', { cmd: 'START' }); E.andar(limite * 2 + 1, false, 'DETENIDO');
    ok(!E.fila('START del robot ABB')[0] && E.fila('START del robot ABB')[2] === 'sin confirmación' && /sin confirmación observable/.test(E.problemas()), 'sin cambio de estado: no respondió', E.fila('START del robot ABB')[2]);
    E.pub('apm/abb/cmd', { cmd: 'START' }); E.andar(limite + 2, false, 'DETENIDO'); E.robot('EN_MARCHA');
    ok(E.fila('START del robot ABB')[2] === 'respondió tarde' && E.problemas().includes(`después de ${limite} s`), 'respuesta fuera de plazo', E.fila('START del robot ABB')[2]);
    E.pub('apm/abb/cmd', { cmd: 'START' }); E.andar(2, false, 'EN_MARCHA');
    ok(!E.fila('START del robot ABB')[0] && /ya estaba EN_MARCHA/.test(E.texto()), 'START estando ya en marcha no cuenta como prueba');
    E.pub('apm/abb/cmd', { cmd: 'STOP' }); E.pasar(1); E.robot('DETENIDO');
    E.pub('apm/abb/cmd', { cmd: 'START' }); E.pasar(1); E.robot('EN_MARCHA');
    ok(E.fila('START del robot ABB')[0] && E.fila('STOP del robot ABB')[0], 'después, bien hechas, sí cuentan');
}

console.log('\nC · P2 publica solo cuando algo cambia');
{
    const E = escena(); E.robot('DETENIDO'); E.plc(false); E.andar(2, false, 'DETENIDO');
    for (let k = 0; k < 30; k++) { E.pasar(1); E.plc(false); }
    ok(/el robot ABB lleva \d+ s sin datos nuevos/.test(E.problemas()), 'avisa que está callado', E.problemas());
    E.robot('DETENIDO');
    ok(/recuperó la señal tras 1 intervalo/.test(E.problemas()), 'y deja constancia del corte aunque vuelva', E.problemas());
}

console.log('\nD · errores típicos al conectar');
{
    const E = escena(); E.andar(2, false, 'DETENIDO');
    const caso = (topic, v, patron, que) => { E.pub(topic, v); ok(patron.test(E.problemas()), que, E.problemas()); };
    caso('apm/ABB/estado', 'EN_MARCHA', /«apm\/ABB\/estado».*«apm\/abb\/estado»/, 'mayúsculas en el tópico: sugiere el correcto');
    caso('apm/abb/tags/programa', true, /«apm\/abb\/tags\/programa».*«apm\/abb\/tag\/programa»/, '«tags» en vez de «tag»');
    caso('integramotion/linea/estado', { Auto: true }, /«integramotion\/linea\/estado».*«integramotion5\/linea\/estado»/, 'falta el 5 de integramotion5');
    caso('apm/abb/estado', 'MOVIENDO', /estado que el SCADA no entiende/, 'palabra de estado desconocida');
    caso('apm/abb/tag/programa', 'SI', /debe ser true o false/, 'tipo equivocado: texto donde va true/false');
    caso('apm/abb/tag/piezas_cargadas', 2.5, /debe ser un número entero/, 'tipo equivocado: decimal donde va entero');
    caso('apm/abb/tag/pieza_tomada', { dato: true }, /no un objeto/, 'un objeto como valor');
    caso('apm/abb/tag/velocidad', 3, /el SCADA no lo usa/, 'variable con un nombre que el SCADA no usa');
    caso('integramotion5/linea/estado', 'encendida', /no es un JSON con los campos del PLC/, 'P1 manda texto en vez del JSON');
    caso('integramotion5/linea/inspeccion', { pieza: 1 }, /La inspección debe ser un JSON/, 'inspección incompleta');
    caso('integramotion5/robot/done', 'listo', /sin número de pieza/, 'robot/done sin número de pieza');
    const E2 = escena(); E2.andar(2, false, 'DETENIDO'); E2.pub('apm/abb/estado', 'Running'); E2.pub('apm/abb/tag/programa', { v: 'true' }); E2.pub('apm/abb/tag/piezas_cargadas', '12');
    ok(E2.problemas() === '', 'acepta lo mismo que acepta el SCADA («Running», {"v":"true"}, "12")', E2.problemas());
    const E3 = escena(); for (let k = 0; k < 6; k++) { E3.pasar(1); E3.pub('integramotion5/linea/estado', { Auto: false }); E3.pub('apm/abb/tag/pieza_tomada', k % 2 === 0); }
    ok(/faltan campos que el SCADA usa: BT01_Run/.test(E3.problemas()) && /Faltan variables mínimas de P2: apm\/abb\/tag\/programa, apm\/abb\/tag\/piezas_cargadas/.test(E3.problemas()) && /no publica apm\/abb\/estado/.test(E3.problemas()), 'dice qué campos y variables faltan', E3.problemas());
}

console.log('\nE · valores guardados en el broker');
{
    const E = escena();
    E.pub('apm/abb/estado', 'DETENIDO', true); E.pub('apm/abb/tag/programa', false, true); E.pub('apm/scada/online', '1', true);
    ok(E.m.estado.abb.mensajes === 0 && /solo hay valores viejos/.test(E.problemas()), 'lo guardado no cuenta como que P2 esté publicando', E.problemas());
    ok(/DETENIDO|todavía no llega nada/.test(E.texto()), 'y no lo presenta como dato en vivo');
    E.pub('apm/abb/cmd', { cmd: 'START' }, true);
    ok(/comando RETENIDO en «apm\/abb\/cmd»/.test(E.problemas()) && !E.m.estado.comandos.abb, 'un comando retenido es un problema y no cuenta como orden', E.problemas());
    E.pub('apm/abb/tag/pieza_tomada', true);
    ok(/solo está como valor guardado/.test(E.m.avisos(E.ahora()).join()) === false, 'con pocos mensajes todavía no juzga lo que falta');
    for (let k = 0; k < 6; k++) { E.pasar(1); E.pub('apm/abb/tag/pieza_tomada', k % 2 === 0); }
    ok(/solo está como valor guardado/.test(E.problemas()), 'si el estado nunca llega en vivo, pide publicarlo cada 1 o 2 s', E.problemas());
}

console.log('\nF · el monitor solo escucha');
{
    const fuente = fs.readFileSync(raiz + '/scripts/monitor_prueba.js', 'utf8') + fs.readFileSync(raiz + '/scripts/monitor_nucleo.js', 'utf8');
    ok(!/\.publish\(|\.post\(|method:\s*'(POST|PUT|DELETE)'/.test(fuente), 'no tiene ninguna orden de publicar ni de cambiar nada');
}

console.log(`\n${pruebas - fallos} de ${pruebas} comprobaciones correctas` + (fallos ? ` · ${fallos} FALLARON` : ''));
process.exit(fallos ? 1 : 0);
