// Contraseña del EDITOR de Node-RED (adminAuth). La usa settings.js al arrancar.
//   sin ../editor.local.json   → el editor no pide contraseña (como antes; solo responde en este PC)
//   con el archivo             → pide usuario «admin» y contraseña, también para sus funciones de administración
//   archivo dañado             → la pide y nadie puede entrar (ante la duda, cerrado). Se arregla borrando el archivo
// Se pone, cambia o quita con «Usuarios del SCADA.cmd»; vale al volver a abrir el SCADA. El panel no se ve afectado.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { resumen } = require('./acceso');

const USUARIO = 'admin';
const rutaPorDefecto = path.join(__dirname, '..', 'editor.local.json');

function opciones(ruta, avisar) {
    let datos = null;
    try {
        datos = JSON.parse(fs.readFileSync(ruta, 'utf8').replace(/^﻿/, ''));
        if (!/^[0-9a-f]{32}$/.test(datos.sal) || !/^[0-9a-f]{64}$/.test(datos.hash)) throw new Error('mal formado');
    } catch (e) {
        if (e.code === 'ENOENT') return null;
        datos = null;
        (avisar || console.warn)('El archivo de la contraseña del editor no se entiende: nadie puede entrar al editor. Bórrelo y vuelva a ponerla.');
    }
    let fallos = 0, hasta = 0;
    const yo = { username: USUARIO, permissions: '*' };
    return {
        type: 'credentials',
        sessionExpiryTime: 12 * 3600,              // la sesión del editor dura 12 h
        users: (nombre) => Promise.resolve(datos && nombre === USUARIO ? Object.assign({}, yo) : null),
        authenticate: (nombre, clave) => {
            const ahora = Date.now();
            if (!datos || ahora < hasta || nombre !== USUARIO || typeof clave !== 'string' || !clave) return Promise.resolve(null);
            const bien = crypto.timingSafeEqual(Buffer.from(datos.hash, 'hex'), Buffer.from(resumen(clave.slice(0, 128), datos.sal), 'hex'));
            if (bien) { fallos = 0; return Promise.resolve(Object.assign({}, yo)); }
            if (++fallos >= 5) { fallos = 0; hasta = ahora + 60000; }        // cinco errores seguidos: un minuto de espera
            return Promise.resolve(null);
        },
        default: () => Promise.resolve(null)       // sin sesión no hay ningún permiso
    };
}

module.exports = { opciones, USUARIO, rutaPorDefecto };
