// Pruebas de la contraseña del editor de Node-RED y de la limpieza de retenidos sin el editor.
//   node pruebas/editor.js                 la regla de acceso, el programa donde se pone la contraseña y la limpieza
//   node pruebas/editor.js --vivo          además, contra el SCADA abierto CON la contraseña de prueba (ver abajo)
//   node pruebas/editor.js --crear <ruta>  deja en <ruta> un archivo con la contraseña de PRUEBA, para abrir el SCADA
//                                          con la variable APM_EDITOR apuntando ahí
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const raiz = path.resolve(__dirname, '..');
const editor = require(raiz + '/node-red/acceso_editor.js');
const acceso = require(raiz + '/node-red/acceso.js');
const CLAVE = 'prueba-editor-123';                 // solo para pruebas

if (process.argv.includes('--crear')) {
    fs.writeFileSync(process.argv[process.argv.indexOf('--crear') + 1], JSON.stringify(acceso.crear(CLAVE)));
    console.log('archivo con la contraseña de prueba creado');
    process.exit(0);
}

let fallos = 0, pruebas = 0;
const ok = (cond, texto, extra) => { pruebas++; if (!cond) fallos++; console.log((cond ? '  ✔ ' : '  ✘ ') + texto + (!cond && extra !== undefined ? '  → ' + extra : '')); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apm-editor-'));
const ruta = path.join(tmp, 'editor.json');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    console.log('A · la regla de acceso');
    ok(editor.opciones(ruta) === null, 'sin archivo no se pide contraseña');
    fs.writeFileSync(ruta, JSON.stringify(acceso.crear(CLAVE)));
    const a = editor.opciones(ruta);
    ok(a.type === 'credentials' && a.sessionExpiryTime === 43200, 'con archivo la pide, con sesión de 12 h');
    const bien = await a.authenticate('admin', CLAVE);
    ok(bien && bien.username === 'admin' && bien.permissions === '*', 'entra con admin y la contraseña');
    ok(!(await a.authenticate('admin', CLAVE + 'x')) && !(await a.authenticate('otro', CLAVE)) && !(await a.authenticate('admin', '')) && !(await a.authenticate('admin', undefined)), 'no entra con otra contraseña, otro usuario ni vacío');
    ok((await a.default()) === null && (await a.users('otro')) === null, 'sin sesión no hay ningún permiso');
    const real = Date.now; let T = real();
    Date.now = () => T;
    const b = editor.opciones(ruta);
    for (let i = 0; i < 5; i++) await b.authenticate('admin', 'mala');
    ok(!(await b.authenticate('admin', CLAVE)), 'cinco errores seguidos: ni la buena entra durante un minuto');
    T += 61000;
    ok(!!(await b.authenticate('admin', CLAVE)), 'pasado el minuto vuelve a entrar');
    Date.now = real;
    fs.writeFileSync(ruta, '{ roto');
    const c = editor.opciones(ruta, () => {});
    ok(c && !(await c.authenticate('admin', CLAVE)) && (await c.users('admin')) === null && (await c.default()) === null, 'con el archivo dañado nadie entra (no se queda abierto)');
    fs.rmSync(ruta);

    console.log('\nB · el programa donde se escribe');
    const correr = (lineas) => spawnSync(process.execPath, [raiz + '/scripts/usuarios.js'], { input: lineas.join('\n') + '\n', encoding: 'utf8',
        env: Object.assign({}, process.env, { APM_EDITOR: ruta, APM_USUARIOS: path.join(tmp, 'usuarios.json') }) }).stdout;
    let salida = correr(['3', 'corta12', CLAVE, 'otra-distinta-1', CLAVE, CLAVE, '4']);
    ok(/Muy corta/.test(salida) && /No coinciden/.test(salida) && /Guardada\. VUELVA A ABRIR/.test(salida), 'pide 8 caracteres, la repite y avisa de reabrir el SCADA');
    ok(fs.existsSync(ruta) && !fs.readFileSync(ruta, 'utf8').includes(CLAVE) && !!(await editor.opciones(ruta).authenticate('admin', CLAVE)), 'guarda solo el resumen y sirve para entrar');
    ok(/Editor de Node-RED: CON contraseña/.test(correr(['4'])) && !fs.existsSync(path.join(tmp, 'usuarios.json')), 'muestra que la tiene, sin crear usuarios del panel');
    correr(['3', '2', 'n', '4']);
    ok(fs.existsSync(ruta), 'quitarla pide confirmación');
    salida = correr(['3', '2', 's', '4']);
    ok(!fs.existsSync(ruta) && /sin contraseña/.test(salida), 'y confirmando se quita');

    console.log('\nC · limpieza de retenidos directa al broker (ya no usa el editor)');
    const BIN = 'C:/Program Files/mosquitto/';
    const conf = path.join(tmp, 'mosquitto.conf');
    fs.writeFileSync(conf, 'listener 18831 127.0.0.1\nallow_anonymous true\n');
    const broker = spawn(BIN + 'mosquitto.exe', ['-c', conf], { stdio: 'ignore' });
    try {
        await espera(1200);
        const pub = (t, m) => spawnSync(BIN + 'mosquitto_pub.exe', ['-p', '18831', '-t', t, '-m', m, '-r', '-q', '1']);
        const viejos = ['apm/abb/estado', 'apm/abb/tag/programa', 'integramotion5/linea/estado', 'apm/mes/turno', 'apm/mes/b2mml/desempeno', 'apm/mes/orden/cola'];
        for (const t of viejos) pub(t, 'viejo');
        pub('otro/proyecto', 'no-tocar');
        // se lee con la librería de Node-RED: en Windows, al cortar mosquitto_sub se pierde lo que aún no había escrito
        const mqtt = require(path.join(process.env.APPDATA, 'npm', 'node_modules', 'node-red', 'node_modules', 'mqtt'));
        const retenidos = async () => {
            const c = await mqtt.connectAsync('mqtt://127.0.0.1:18831'); const x = [];
            c.on('message', (topic, m, p) => { if (p.retain) x.push(topic + ' ' + m); });
            await c.subscribeAsync('#'); await espera(1200); await c.endAsync(); return x;
        };
        ok((await retenidos()).length === viejos.length + 1, 'hay retenidos de prueba');
        const r = spawnSync(process.execPath, [raiz + '/scripts/limpiar_retenidos.js'], { encoding: 'utf8', timeout: 30000,
            env: Object.assign({}, process.env, { APM_PUERTO_MQTT: '18831', APM_CLAVES_MQTT: path.join(tmp, 'no-hay.json') }) });
        ok(r.status === 0 && /tópicos limpiados/.test(r.stdout), 'el limpiador termina bien', r.stderr);
        const quedan = await retenidos();
        ok(quedan.length === 1 && quedan[0].startsWith('otro/proyecto'), 'borra los del SCADA y no toca lo ajeno', quedan.join(' | '));
    } finally { broker.kill(); }
    const rf = spawnSync(process.execPath, [raiz + '/scripts/limpiar_retenidos.js'], { encoding: 'utf8', timeout: 30000, env: Object.assign({}, process.env, { APM_PUERTO_MQTT: '18899' }) });
    ok(rf.status !== 0 && /No se pudieron borrar/.test(rf.stderr), 'sin broker avisa y devuelve error (el arranque se detiene)');
    const arranque = fs.readFileSync(raiz + '/scripts/iniciar.ps1', 'utf8') + fs.readFileSync(raiz + '/scripts/monitor_prueba.js', 'utf8');
    ok(!/\/inject\/|\$local\/flows|path: '\/flows'/.test(arranque), 'ni el arranque ni el monitor usan ya las funciones de administración');

    if (process.argv.includes('--vivo')) {
        console.log('\nD · contra el SCADA abierto con la contraseña de prueba');
        const base = 'http://127.0.0.1:1881';
        const pedir = (r, o) => fetch(base + r, Object.assign({ signal: AbortSignal.timeout(8000) }, o)).then(async (x) => ({ codigo: x.status, texto: await x.text() }));
        const token = (clave) => pedir('/auth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: 'node-red-admin', grant_type: 'password', scope: '*', username: 'admin', password: clave }) });
        for (const [m, r, que] of [['GET', '/flows', 'leer el flujo'], ['POST', '/flows', 'cambiar el flujo'], ['POST', '/inject/apm.00.lim', 'pulsar un inject'], ['GET', '/settings', 'leer los ajustes'], ['GET', '/nodes', 'ver los nodos']]) {
            const x = await pedir(r, { method: m, headers: { 'content-type': 'application/json' }, body: m === 'POST' ? '[]' : undefined });
            ok(x.codigo === 401, 'sin contraseña no se puede ' + que, x.codigo);
        }
        ok((await token('contraseña-equivocada')).codigo !== 200, 'con la contraseña equivocada no da acceso');
        const t = await token(CLAVE);
        const acc = t.codigo === 200 ? JSON.parse(t.texto).access_token : null;
        const con = acc ? await pedir('/flows', { headers: { authorization: 'Bearer ' + acc } }) : { codigo: 0 };
        ok(!!acc && con.codigo === 200 && con.texto.includes('apm.t40'), 'con la buena sí', t.codigo + ' ' + con.codigo);
        for (const r of ['/dashboard/scada', '/dashboard/alarmas', '/informe/historial', '/informe/turnos.csv']) ok((await pedir(r)).codigo === 200, 'el panel y los informes siguen abiertos: ' + r);
        if (acc) await pedir('/auth/revoke', { method: 'POST', headers: { authorization: 'Bearer ' + acc, 'content-type': 'application/json' }, body: JSON.stringify({ token: acc }) });
        ok(!acc || (await pedir('/flows', { headers: { authorization: 'Bearer ' + acc } })).codigo === 401, 'al cerrar la sesión del editor el acceso deja de valer');
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n${pruebas - fallos} de ${pruebas} comprobaciones correctas` + (fallos ? ` · ${fallos} FALLARON` : ''));
    process.exit(fallos ? 1 : 0);
})();
