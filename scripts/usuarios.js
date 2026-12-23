// USUARIOS DEL SCADA: crear, cambiar la contraseña y quitar; y la contraseña del editor de Node-RED. Se abre con «Usuarios del SCADA.cmd».
// La contraseña se escribe aquí, no se ve en pantalla y no se guarda: solo su resumen (usuarios.local.json, fuera de Git).
// El cambio vale al momento, sin reiniciar el SCADA. Sin ningún usuario, el panel no pide sesión.
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const acceso = require(path.join(__dirname, '..', 'node-red', 'acceso.js'));
const editor = require(path.join(__dirname, '..', 'node-red', 'acceso_editor.js'));
const ruta = process.env.APM_USUARIOS || acceso.rutaPorDefecto;
const rutaEditor = process.env.APM_EDITOR || editor.rutaPorDefecto;
const sesionesEditor = path.join(__dirname, '..', 'node-red', '.sessions.json');
const MINIMO = 6, MINIMO_EDITOR = 8;

const cargar = () => {
    try { const d = JSON.parse(fs.readFileSync(ruta, 'utf8').replace(/^﻿/, '')); if (Array.isArray(d.usuarios)) return d.usuarios; }
    catch (e) { if (e.code === 'ENOENT') return []; }
    console.log(`El archivo ${ruta} está dañado. Bórrelo para empezar de nuevo.`); process.exit(1);
};
const guardar = (usuarios) => fs.writeFileSync(ruta, JSON.stringify({ usuarios }, null, 2) + '\n', 'utf8');

// entrada línea a línea; «oculto» no muestra lo escrito
const terminal = !!process.stdin.isTTY || process.env.APM_SIMULAR_TERMINAL === '1';      // lo segundo: solo para probar el modo oculto
let ocultando = false;
const { Writable } = require('stream');
const salida = new Writable({ write(t, _, listo) { if (!ocultando) process.stdout.write(t); listo(); } });
const rl = readline.createInterface({ input: process.stdin, output: salida, terminal });
const cola = [], esperando = [];
let cerrada = false;
rl.on('line', (l) => { const w = esperando.shift(); if (w) w(l); else cola.push(l); });
rl.on('close', () => { cerrada = true; while (esperando.length) esperando.shift()(null); });
const leerLinea = () => new Promise((ok) => { if (cola.length) ok(cola.shift()); else if (cerrada) ok(null); else esperando.push(ok); });
async function preguntar(texto, oculto) {
    process.stdout.write(texto);
    ocultando = !!oculto;
    const r = await leerLinea();
    ocultando = false;
    if (oculto) process.stdout.write('\n');
    if (r === null) { console.log('\nFin.'); process.exit(0); }
    return oculto ? r : r.trim();
}

const mostrar = (usuarios) => {
    console.log('');
    if (!usuarios.length) console.log('  No hay usuarios: el SCADA NO pide iniciar sesión.');
    else {
        console.log('  El SCADA PIDE iniciar sesión (STOP y ver el panel siguen libres).');
        for (const u of usuarios) console.log(`  · ${u.usuario.padEnd(14)} ${u.rol.padEnd(11)} ${u.nombre}`);
    }
};

async function ponerClave(minimo = MINIMO) {
    for (;;) {
        const a = await preguntar(`  Contraseña (mínimo ${minimo} caracteres, no se ve al escribir): `, true);
        if (a.length < minimo) { console.log('  Muy corta.'); continue; }
        if (a.length > 128) { console.log('  Demasiado larga.'); continue; }
        if (a !== await preguntar('  Repítala: ', true)) { console.log('  No coinciden.'); continue; }
        return acceso.crear(a);
    }
}

// Al cambiarla o quitarla se olvidan las sesiones del editor que estuvieran abiertas (solo con los archivos reales)
const olvidarSesiones = () => { if (!process.env.APM_EDITOR) fs.rmSync(sesionesEditor, { force: true }); };
async function claveDelEditor() {
    const hay = fs.existsSync(rutaEditor);
    if (hay) {
        const r = await preguntar('  1 cambiar la contraseña del editor · 2 quitarla · Enter volver : ');
        if (r === '2') {
            if ((await preguntar('  El editor quedará sin contraseña. ¿Seguir? (s/n): ')).toLowerCase() !== 's') return;
            fs.rmSync(rutaEditor, { force: true }); olvidarSesiones();
            console.log('  Quitada. Vuelva a abrir el SCADA para que tenga efecto.');
            return;
        }
        if (r !== '1') return;
    }
    console.log(`  Para entrar al editor: usuario «${editor.USUARIO}» y la contraseña que escriba ahora. Anótela en un lugar seguro.`);
    const secreto = await ponerClave(MINIMO_EDITOR);
    fs.writeFileSync(rutaEditor, JSON.stringify(secreto, null, 2) + '\n', 'utf8'); olvidarSesiones();
    console.log('  Guardada. VUELVA A ABRIR EL SCADA (Iniciar SCADA.cmd o Practicar con simulador.cmd) para que tenga efecto.');
}

(async () => {
    console.log('USUARIOS DEL SCADA · línea E16');
    for (;;) {
        const usuarios = cargar();
        mostrar(usuarios);
        console.log(fs.existsSync(rutaEditor) ? '  Editor de Node-RED: CON contraseña.' : '  Editor de Node-RED: sin contraseña.');
        const op = await preguntar('\n  1 crear usuario o cambiar contraseña · 2 quitar usuario · 3 contraseña del editor · 4 salir : ');
        if (op === '4' || op === '') break;
        if (op === '3') { await claveDelEditor(); continue; }
        if (op === '1') {
            const usuario = (await preguntar('  Usuario (corto, sin espacios): ')).toLowerCase();
            if (!/^[a-z0-9._-]{2,20}$/.test(usuario)) { console.log('  Use de 2 a 20 letras, números, punto o guion (sin tildes ni espacios).'); continue; }
            const previo = usuarios.find((u) => u.usuario === usuario);
            const nombre = (await preguntar(`  Nombre y apellido${previo ? ` [${previo.nombre}]` : ''}: `)) || (previo ? previo.nombre : '');
            if (!nombre) { console.log('  Falta el nombre: es el que queda en la bitácora y en el informe.'); continue; }
            let rol;
            if (!usuarios.some((u) => u.rol === 'supervisor' && u.usuario !== usuario)) {
                rol = 'supervisor';
                console.log('  Rol: supervisor (tiene que haber al menos uno).');
            } else {
                const r = (await preguntar(`  Rol: o = operador · s = supervisor${previo ? ` [${previo.rol}]` : ''}: `)).toLowerCase();
                rol = r.startsWith('s') ? 'supervisor' : (r.startsWith('o') ? 'operador' : (previo ? previo.rol : null));
                if (!rol) { console.log('  Escriba o, o s.'); continue; }
            }
            const secreto = await ponerClave();
            const nuevo = Object.assign({ usuario, nombre: nombre.replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 60), rol }, secreto);
            guardar(usuarios.filter((u) => u.usuario !== usuario).concat(nuevo));
            console.log(`  Guardado: ${usuario} (${rol}).`);
        } else if (op === '2') {
            const usuario = (await preguntar('  Usuario a quitar: ')).toLowerCase();
            const quedan = usuarios.filter((u) => u.usuario !== usuario);
            if (quedan.length === usuarios.length) console.log('  No existe.');
            else if (quedan.length && !quedan.some((u) => u.rol === 'supervisor')) console.log('  No se puede: quedarían operadores sin ningún supervisor.');
            else if ((await preguntar(quedan.length ? `  ¿Quitar «${usuario}»? (s/n): ` : '  Es el último: el SCADA dejará de pedir sesión. ¿Seguir? (s/n): ')).toLowerCase() === 's') {
                if (quedan.length) guardar(quedan); else fs.rmSync(ruta, { force: true });
                console.log('  Quitado.');
            }
        }
    }
    rl.close();
    process.exit(0);
})();
