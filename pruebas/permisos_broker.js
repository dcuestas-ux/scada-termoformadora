// Comprueba los permisos del broker MIRANDO SI EL MENSAJE LLEGA (el broker descarta en silencio lo no permitido).
// Uso: node pruebas/permisos_broker.js <claves.json> [puerto] [host]
//   claves.json = el que genera scripts/asegurar_broker.ps1 (mqtt.local.json)
const fs = require('fs');
const { spawn } = require('child_process');
const [rutaClaves, puerto = '1883', host = '127.0.0.1'] = process.argv.slice(2);
if (!rutaClaves) { console.log('Uso: node pruebas/permisos_broker.js <claves.json> [puerto] [host]'); process.exit(2); }
const { usuarios } = JSON.parse(fs.readFileSync(rutaClaves, 'utf8').replace(/^\uFEFF/, ''));
const BIN = 'C:/Program Files/mosquitto/';
const quien = (u) => u ? ['-u', u, '-P', usuarios[u]] : [];
const correr = (exe, args, limiteMs = 8000) => new Promise((ok) => {
    const p = spawn(BIN + exe, ['-h', host, '-p', puerto].concat(args));
    let salida = '', error = '';
    p.stdout.on('data', (d) => { salida += d; }); p.stderr.on('data', (d) => { error += d; });
    const reloj = setTimeout(() => p.kill(), limiteMs);      // en Windows mosquitto_sub no respeta su propio límite (-W)
    p.on('close', (codigo) => { clearTimeout(reloj); ok({ codigo, salida, error }); });
});
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
let marca = 0;
// ¿llega a «oyente» lo que publica «autor» en «topico»?
async function llega(autor, oyente, topico) {
    const texto = 'prueba-permisos-' + (++marca) + '-' + Date.now();
    // -R: sin los retenidos de antes; -C 1: termina al primer mensaje; si no llega ninguno, lo corta el reloj
    const sub = correr('mosquitto_sub.exe', quien(oyente).concat(['-t', topico, '-C', '1', '-R']), 2200);
    await espera(450);
    await correr('mosquitto_pub.exe', quien(autor).concat(['-t', topico, '-q', '1', '-m', texto]));
    return (await sub).salida.includes(texto);
}
// [autor, oyente, tópico, ¿debe llegar?, qué se está comprobando]
const CASOS = [
    ['p1', 'scada', 'integramotion5/linea/estado', true, 'P1 publica el estado de la línea'],
    ['p1', 'scada', 'integramotion5/linea/inspeccion', true, 'P1 publica la inspección'],
    ['p1', 'p2', 'integramotion5/robot/start', true, 'P1 arranca al robot de P2'],
    ['scada', 'p1', 'integramotion5/linea/cmd', true, 'el SCADA manda START/STOP a P1'],
    ['p2', 'p1', 'integramotion5/robot/done', true, 'P2 avisa a P1 que terminó'],
    ['p2', 'scada', 'apm/abb/tag/piezas_cargadas', true, 'P2 publica sus tags'],
    ['p2', 'scada', 'apm/abb/estado', true, 'P2 publica su estado'],
    ['scada', 'p2', 'apm/abb/cmd', true, 'el SCADA manda START/STOP al robot'],
    ['p1', 'scada', 'apm/nx/estado', true, 'P1 puede publicar en apm/nx'],
    ['scada', 'p1', 'apm/nx/cmd', true, 'P1 recibe órdenes en apm/nx/cmd'],
    ['mes', 'scada', 'apm/mes/orden', true, 'el MES manda órdenes'],
    ['mes', 'scada', 'apm/mes/paro', true, 'el MES programa paros'],
    ['mes', 'scada', 'apm/mes/solicitud', true, 'el MES pide acciones'],
    ['mes', 'scada', 'apm/mes/turno/ack', true, 'el MES acusa recibo'],
    ['mes', 'scada', 'apm/mes/b2mml/programa', true, 'el MES manda su programa en B2MML'],
    ['scada', 'mes', 'apm/mes/turno', true, 'el SCADA entrega el registro al MES'],
    ['scada', 'monitor', 'apm/nx/cmd', true, 'el monitor lo ve todo'],
    ['p2', 'p1', 'apm/nx/cmd', false, 'P2 NO puede mandar la línea'],
    ['p2', 'p1', 'integramotion5/linea/cmd', false, 'P2 NO puede mandar la línea por el tópico de P1'],
    ['p1', 'p2', 'apm/abb/cmd', false, 'P1 NO puede mandar el robot'],
    ['mes', 'p2', 'apm/abb/cmd', false, 'el MES NO puede mandar el robot'],
    ['mes', 'p1', 'integramotion5/linea/cmd', false, 'el MES NO puede mandar la línea'],
    ['mes', 'monitor', 'apm/mes/turno', false, 'el MES NO puede falsificar el registro del SCADA'],
    ['mes', 'scada', 'apm/abb/estado', false, 'el MES NO puede falsear el estado del robot'],
    ['p1', 'scada', 'apm/mes/orden', false, 'P1 NO puede inventar órdenes'],
    ['p2', 'scada', 'integramotion5/linea/estado', false, 'P2 NO puede falsear el estado de la línea'],
    ['monitor', 'scada', 'apm/abb/cmd', false, 'el monitor solo mira'],
    ['scada', 'p2', 'apm/mes/turno', false, 'P2 NO puede leer lo del MES']
];
(async () => {
    let fallos = 0;
    const anon = await correr('mosquitto_pub.exe', ['-t', 'apm/abb/cmd', '-m', 'START']);
    const okAnon = anon.codigo !== 0; if (!okAnon) fallos++;
    console.log((okAnon ? '  ✔ ' : '  ✘ ') + 'sin usuario no se entra' + (okAnon ? '' : '  → entró'));
    const mala = await correr('mosquitto_pub.exe', ['-u', 'scada', '-P', 'clave-equivocada', '-t', 'apm/abb/cmd', '-m', 'START']);
    const okMala = mala.codigo !== 0; if (!okMala) fallos++;
    console.log((okMala ? '  ✔ ' : '  ✘ ') + 'con la clave equivocada no se entra');
    for (const [autor, oyente, topico, debe, que] of CASOS) {
        const paso = await llega(autor, oyente, topico);
        if (paso !== debe) fallos++;
        console.log((paso === debe ? '  ✔ ' : '  ✘ ') + que + '  (' + autor + ' → ' + topico + ')' + (paso === debe ? '' : '  → ' + (paso ? 'LLEGÓ' : 'no llegó')));
    }
    console.log(`\n${CASOS.length + 2 - fallos} de ${CASOS.length + 2} comprobaciones correctas` + (fallos ? ` · ${fallos} FALLARON` : ''));
    process.exit(fallos ? 1 : 0);
})();
