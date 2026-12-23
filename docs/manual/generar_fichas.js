// Genera fichas_alarmas.tex a partir de la configuración REAL del SCADA (tools/funciones/00_inicializar_init.js), para que
// el anexo del manual diga lo mismo que ve el operador en «Qué hacer». Uso: node docs/manual/generar_fichas.js
'use strict';
const fs = require('fs');
const path = require('path');
const raiz = path.resolve(__dirname, '..', '..');
const codigo = fs.readFileSync(path.join(raiz, 'tools', 'funciones', '00_inicializar_init.js'), 'utf8');
const memoria = new Map();
new Function('global', codigo)({ get: (k) => memoria.get(k), set: (k, v) => memoria.set(k, v) });
const A = memoria.get('config').alarmas;

const tex = (t) => String(t).replace(/\\/g, '\\textbackslash{}').replace(/([&%$#_{}])/g, '\\$1').replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}')
    .replace(/→/g, '$\\rightarrow$').replace(/−/g, '$-$');
const nombrar = (t, sis) => {
    const x = String(t).replace(/\{equipo\}/g, A.equipos[sis] || 'el equipo');
    return x.charAt(0).toUpperCase() + x.slice(1);
};

// [tipo, mensaje que se lee en el panel, prioridad, equipos a los que aplica]
const ORDEN = [
    ['broker', 'Sin conexión con el broker MQTT', 'ALTA', [null]],
    ['enlace_desconectado', 'Equipo desconectado (sin señal)', 'ALTA', [null]],
    ['enlace_mudo', 'Sin señal: sigue conectado al broker pero no envía datos', 'ALTA', [null]],
    ['enlace_sin_datos', 'Sin señal: no llegan datos', 'ALTA', [null]],
    ['falla', 'El sistema reporta FALLA', 'ALTA', ['nx', 'abb']],
    ['comando', 'START o STOP sin respuesta observable', 'ALTA', [null]],
    ['turno_pasado', 'El turno pasó el límite de 7 h', 'ALTA', [null]],
    ['especificacion', 'No está aplicando la orden', 'MEDIA', ['nx', 'abb']],
    ['espera_toma', 'Pieza esperando al robot en la zona de toma (más de 15 s con la línea en marcha)', 'MEDIA', [null]],
    ['congelado', 'En marcha pero sin datos nuevos', 'MEDIA', [null]],
    ['paro_vencido', 'Terminó el paro programado y la línea sigue parada', 'MEDIA', [null]],
    ['turno_aviso', 'Al turno le quedan menos de 30 min para el límite de 7 h', 'BAJA', [null]],
    ['ensayo', 'Modo ENSAYO: los datos de este equipo son inventados', 'BAJA', [null]]
];
const faltan = Object.keys(A.fichas).filter((k) => !ORDEN.some((o) => o[0] === k));
if (faltan.length) throw new Error('hay fichas que el manual no recoge: ' + faltan.join(', '));

const NOMBRE = { nx: 'línea NX', abb: 'robot ABB' };
const salida = ['% ARCHIVO GENERADO por generar_fichas.js. No editar a mano.'];
for (const [tipo, mensaje, prioridad, sistemas] of ORDEN) {
    for (const sis of sistemas) {
        const base = A.fichas[tipo];
        const f = Object.assign({}, base, sis && base.porSistema ? base.porSistema[sis] : null);
        const generico = (t) => sis ? nombrar(t, sis) : (() => { const x = String(t).replace(/\{equipo\}/g, 'el equipo'); return x.charAt(0).toUpperCase() + x.slice(1); })();
        salida.push(`\\ficha{${prioridad}}{${tex(mensaje)}${sis ? ' (' + NOMBRE[sis] + ')' : ''}}{${tex(f.cuando)}. ${tex(f.porque)}}`);
        salida.push(`{${f.accion.map((x) => '\\item ' + tex(generico(x))).join(' ')}}`);
        salida.push(`{${f.causas.map((x) => '\\item ' + tex(generico(x))).join(' ')}}`);
        salida.push(`{${tex(generico(f.consecuencia))}}`);
    }
}
fs.writeFileSync(path.join(__dirname, 'fichas_alarmas.tex'), salida.join('\n') + '\n', 'utf8');
console.log('fichas_alarmas.tex ·', (salida.length - 1) / 4, 'fichas');
