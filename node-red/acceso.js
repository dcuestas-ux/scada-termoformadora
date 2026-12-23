// Usuarios del SCADA. Se expone al flujo como un objeto ACOTADO (functionGlobalContext.acceso): solo decir si hay
// inicio de sesión y comprobar una contraseña. Los usuarios están en ../usuarios.local.json (fuera de Git), que se
// maneja con «Usuarios del SCADA.cmd». Las contraseñas no se guardan: solo su resumen (scrypt con sal).
//   sin archivo o sin usuarios → no hay inicio de sesión (el panel funciona como antes)
//   archivo ilegible           → se exige sesión y nadie puede entrar (ante la duda, cerrado; el STOP sigue libre)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROLES = ['operador', 'supervisor'];
const resumen = (clave, sal) => crypto.scryptSync(String(clave), Buffer.from(sal, 'hex'), 32).toString('hex');
const crear = (clave) => { const sal = crypto.randomBytes(16).toString('hex'); return { sal, hash: resumen(clave, sal) }; };

function abrir(ruta) {
    let cache = null;
    const leer = () => {
        let marca;
        try { const e = fs.statSync(ruta); marca = e.mtimeMs + ':' + e.size; } catch (e) {
            if (e.code === 'ENOENT') return { activo: false, error: null, usuarios: [] };
            return { activo: true, error: 'no se puede leer el archivo de usuarios', usuarios: [] };
        }
        if (cache && cache.marca === marca) return cache.valor;
        let valor;
        try {
            const d = JSON.parse(fs.readFileSync(ruta, 'utf8').replace(/^﻿/, ''));
            const bien = d && Array.isArray(d.usuarios) && d.usuarios.every((u) => u && typeof u.usuario === 'string' && typeof u.nombre === 'string'
                && ROLES.includes(u.rol) && /^[0-9a-f]{32}$/.test(u.sal) && /^[0-9a-f]{64}$/.test(u.hash));
            valor = bien ? { activo: d.usuarios.length > 0, error: null, usuarios: d.usuarios }
                : { activo: true, error: 'el archivo de usuarios está mal formado', usuarios: [] };
        } catch (e) { valor = { activo: true, error: 'el archivo de usuarios no se entiende', usuarios: [] }; }
        cache = { marca, valor };
        return valor;
    };
    return {
        estado() { const v = leer(); return { activo: v.activo, error: v.error }; },
        existe(usuario) { return leer().usuarios.some((u) => u.usuario === String(usuario).trim().toLowerCase()); },
        // devuelve {usuario, nombre, rol} o null. Tarda lo mismo exista o no el usuario
        verificar(usuario, clave) {
            const u = leer().usuarios.find((x) => x.usuario === String(usuario).trim().toLowerCase());
            const esperado = Buffer.from(u ? u.hash : '0'.repeat(64), 'hex');
            const dado = Buffer.from(resumen(String(clave).slice(0, 128), u ? u.sal : '0'.repeat(32)), 'hex');
            const igual = crypto.timingSafeEqual(esperado, dado);
            return u && igual ? { usuario: u.usuario, nombre: u.nombre, rol: u.rol } : null;
        }
    };
}

module.exports = { abrir, crear, resumen, ROLES, rutaPorDefecto: path.join(__dirname, '..', 'usuarios.local.json') };
