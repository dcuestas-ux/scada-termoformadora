// Núcleo del MONITOR DE LA PRUEBA con P1 y P2. Solo recibe mensajes y saca conclusiones: no publica nada.
// Para saber si el SCADA ENTIENDE cada mensaje usa las MISMAS funciones del flujo (node-red/flows.json), así no puede dar
// por bueno algo que el SCADA luego ignore. No sabe QUIÉN publica: si el simulador está encendido, lo que ve es el simulador.
'use strict';
const fs = require('fs');
const path = require('path');

const ESTADOS = ['EN_MARCHA', 'DETENIDO', 'FALLA'];
const NOMBRE = { nx: 'la línea NX', abb: 'el robot ABB' };
const DE = { nx: 'de la línea NX', abb: 'del robot ABB' };
const A = { nx: 'a la línea NX', abb: 'al robot ABB' };
const CAMPOS_P1 = ['Auto', 'BT01_Run', 'PE01_Detect', 'Count_Pick', 'Count_OK', 'Count_Reject'];
// tags de P2 que el SCADA usa, y el tipo que espera
const TAGS_ABB = { programa: 'boolean', piezas_cargadas: 'entero', pieza_tomada: 'boolean', cavidad_llena: 'boolean', tomas_fallidas: 'entero', ciclo_robot: 'numero' };
const MINIMOS_ABB = ['programa', 'piezas_cargadas'];
// derivados que calcula el SCADA a partir de robot/start y robot/done: no son variables que publique cada equipo
const DERIVADOS = ['pieza_para_robot', 'pieza_confirmada', 'respuesta_s'];
const CONOCIDOS = [/^apm\/(nx|abb)\/(estado|online|cmd)$/, /^apm\/(nx|abb)\/tag\/[^/]+$/, /^apm\/mes\/.+$/, /^apm\/scada\/.+$/,
    /^integramotion5\/linea\/(estado|inspeccion|cmd)$/, /^integramotion5\/robot\/(start|done|estado|cmd)$/];
const EJEMPLOS = ['apm/nx/estado', 'apm/abb/estado', 'apm/abb/online', 'apm/nx/online', 'apm/abb/cmd', 'integramotion5/linea/estado', 'integramotion5/linea/inspeccion',
    'integramotion5/linea/cmd', 'integramotion5/robot/start', 'integramotion5/robot/done', ...Object.keys(TAGS_ABB).map((t) => 'apm/abb/tag/' + t)];

// distancia de edición: para sugerir el tópico correcto cuando alguien escribe uno parecido
function distancia(a, b) {
    let previa = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const fila = [i];
        for (let j = 1; j <= b.length; j++) fila[j] = Math.min(previa[j] + 1, fila[j - 1] + 1, previa[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        previa = fila;
    }
    return previa[b.length];
}

// Ejecuta las funciones reales del flujo con un contexto mínimo
function funcionesDelScada(raiz) {
    const flows = JSON.parse(fs.readFileSync(path.join(raiz, 'node-red', 'flows.json'), 'utf8'));
    const nodo = (id) => { const n = flows.find((x) => x.id === id); if (!n) throw new Error('falta la función ' + id + ' en flows.json'); return n; };
    const mapa = () => { const m = new Map(); return { get: (k) => m.get(k), set: (k, v) => m.set(k, v) }; };
    const global = mapa(), contextos = {};
    const compilar = (codigo) => new Function('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', codigo);
    const hechas = {};
    const sinNodo = { status() {}, warn() {}, error() {}, send() {} };
    const correr = (id, msg, codigo) => {
        const f = hechas[id] || (hechas[id] = compilar(codigo || nodo(id).func));
        const ctx = contextos[id] || (contextos[id] = mapa());
        return f(msg, sinNodo, ctx, ctx, global, { get() {} }, {});
    };
    compilar(nodo('apm.00.fini').initialize)({}, sinNodo, mapa(), mapa(), global, { get() {} }, {});
    return { correr, cfg: global.get('config') };
}

function crear(raiz) {
    const { correr, cfg } = funcionesDelScada(raiz);
    const plazo = (sis) => sis === 'abb' && cfg.brokerInternet ? cfg.timeoutAbbInternetMs : cfg.timeoutComandoMs;
    const sinSenalMs = cfg.sinSenalMs;
    const fuente = () => ({ primero: null, ultimo: null, mensajes: 0, maxHuecoMs: 0, cortes: 0, intervalos: [], estado: null, estadoGuardado: null, tags: new Map(), retenidos: 0 });
    let arranque = null;                           // hora del primer mensaje que vio el monitor
    const E = { nx: fuente(), abb: fuente(), camposP1: new Set(), inspecciones: 0, robot: { start: 0, done: 0, respuestas: [], pendientes: new Map() },
                comandos: { nx: null, abb: null }, probados: { nx: {}, abb: {} }, historia: [], problemas: new Map(), scada: null, ensayo: false };

    const problema = (clave, texto, ejemplo) => {
        const p = E.problemas.get(clave);
        if (p) { p.veces++; p.texto = texto; } else E.problemas.set(clave, { texto, ejemplo: ejemplo === undefined ? null : String(ejemplo).slice(0, 120), veces: 1 });
    };
    const anotar = (t, texto) => { E.historia.push({ t, texto }); if (E.historia.length > 200) E.historia.shift(); };

    // un mensaje que cuenta como señal de vida del equipo
    const vida = (sis, t) => {
        const f = E[sis];
        if (f.ultimo !== null) {
            const hueco = t - f.ultimo;
            if (hueco >= 50) { f.intervalos.push(hueco); if (f.intervalos.length > 60) f.intervalos.shift(); }
            if (hueco > f.maxHuecoMs) f.maxHuecoMs = hueco;
            if (hueco > sinSenalMs) f.cortes++;
        } else { f.primero = t; anotar(t, 'primer mensaje ' + DE[sis]); }
        f.ultimo = t; f.mensajes++;
    };

    const resolver = (sis, resultado, t, ms) => {
        const c = E.comandos[sis];
        E.comandos[sis] = null;
        const r = E.probados[sis][c.cmd] || (E.probados[sis][c.cmd] = { respondio: false, ms: null, ultimo: null });
        r.ultimo = resultado;
        if (resultado === 'RESPONDIO') { r.respondio = true; r.ms = ms; anotar(t, `${c.cmd} ${A[sis]}: respondió en ${s1(ms / 1000)}`); }
        else if (resultado === 'TARDE') { anotar(t, `${c.cmd} ${A[sis]}: respondió tarde (${s1(ms / 1000)})`); problema(`tarde.${sis}`, `${NOMBRE[sis]} respondió a ${c.cmd} después de ${plazo(sis) / 1000} s: el SCADA lo marca «sin respuesta». Que publique el estado apenas cambie`); }
        else { anotar(t, `${c.cmd} ${A[sis]}: SIN respuesta`); problema(`sinresp.${sis}.${c.cmd}`, `${c.cmd} ${A[sis]}: sin confirmación observable. Revisar que esté suscrito a ${sis === 'nx' ? cfg.p1.cmd : 'apm/abb/cmd'} y que publique su estado real`); }
    };

    const estadoNuevo = (sis, estado, crudo, t, soloTelemetria) => {
        const f = E[sis];
        if (!ESTADOS.includes(estado)) problema(`estado.${sis}`, `${NOMBRE[sis]} publica un estado que el SCADA no entiende: use EN_MARCHA, DETENIDO o FALLA`, crudo);
        if (f.estado !== estado) { if (f.estado !== null) anotar(t, `${NOMBRE[sis]}: ${f.estado} → ${estado}`); f.estado = estado; }
        const c = E.comandos[sis];
        if (!soloTelemetria && c && estado === c.esperado) {
            const ms = t - c.t;
            resolver(sis, ms <= plazo(sis) ? 'RESPONDIO' : 'TARDE', t, ms);
        }
    };

    const alModelo = (lista, t) => {
        for (const m of lista) {
            const d = m.payload;
            if (d.clase === 'estado') estadoNuevo(d.sis, d.valor, d.crudo, t, d.soloTelemetria);
            else if (d.clase === 'tag' && !DERIVADOS.includes(d.nombre)) {
                const previo = E[d.sis].tags.get(d.nombre);
                const c = E.comandos.abb;
                if (d.sis === 'abb' && d.nombre === 'Habilitado' && previo?.valor === true && d.valor === false &&
                    c?.esperado === 'DESHABILITADO') {
                    const ms = t - c.t;
                    resolver('abb', ms <= plazo('abb') ? 'RESPONDIO' : 'TARDE', t, ms);
                }
                if (!previo) E[d.sis].tags.set(d.nombre, { valor: d.valor, cambios: 0 });
                else if (previo.valor !== d.valor) { previo.valor = d.valor; previo.cambios++; }
            }
        }
    };

    const comando = (sis, cmd, t, stopPc2 = false) => {
        if (E.comandos[sis] && !E.comandos[sis].vencido) resolver(sis, 'SIN_RESPUESTA', t);
        E.comandos[sis] = null;
        const esperado = stopPc2 ? 'DESHABILITADO' : cmd === 'START' ? 'EN_MARCHA' : 'DETENIDO';
        if (stopPc2 ? (E.abb.tags.get('Habilitado')?.valor === false && t - E.abb.ultimo < sinSenalMs) : (E[sis].estado || E[sis].estadoGuardado) === esperado) { anotar(t, `${cmd} ${A[sis]}: ya estaba ${esperado}, no sirve como prueba (pulse antes el contrario)`); return; }
        E.comandos[sis] = { cmd, esperado, t };
        anotar(t, `${cmd} enviado ${A[sis]}`);
    };

    // topic, payload (texto o Buffer), retenido (valor viejo guardado en el broker) y la hora de llegada
    function mensaje(topic, payload, retenido, t) {
        if (arranque === null) arranque = t;
        const crudo = Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload === undefined || payload === null ? '' : payload);
        let valor = crudo;
        if (/^\s*[[{"]|^\s*(true|false|null|-?\d+(\.\d+)?)\s*$/.test(crudo)) { try { valor = JSON.parse(crudo); } catch (e) { valor = crudo; } }

        if (topic === 'apm/abb/config' || topic === 'apm/nx/config') return;
        if (topic === 'apm/scada/online') { E.scada = crudo.trim() === '1'; return; }
        if (!CONOCIDOS.some((r) => r.test(topic))) {
            if (/^\$SYS\//.test(topic)) return;
            const cercano = EJEMPLOS.map((x) => [x, distancia(topic.toLowerCase(), x.toLowerCase())]).sort((a, b) => a[1] - b[1])[0];
            problema('topico.' + topic, `El SCADA no lee el tópico «${topic}»` + (cercano[1] <= 4 ? `. ¿Quisieron escribir «${cercano[0]}»? (cuentan las mayúsculas)` : ''), crudo);
            return;
        }
        if (/^apm\/mes\//.test(topic) || /^apm\/scada\//.test(topic)) return;

        const esCmd = /\/cmd$/.test(topic);
        if (retenido) {
            if (esCmd && crudo !== '') problema('cmdretenido.' + topic, `Hay un comando RETENIDO en «${topic}»: se ejecutaría solo al reconectar. Borrarlo publicando un mensaje vacío con retain`, crudo);
            else if (!esCmd) {
                const de = /^(apm\/nx|integramotion5\/linea|integramotion5\/robot\/start)/.test(topic) ? 'nx' : 'abb';
                E[de].retenidos++;
                if (/^apm\/(nx|abb)\/estado$/.test(topic)) { const r = correr('apm.10.norm', { topic, payload: valor }); if (r) E[de].estadoGuardado = r.payload.valor; }
            }
            return;                                     // un valor guardado de antes no prueba que el equipo esté hablando ahora
        }

        // comandos del SCADA
        if (topic === cfg.p1.cmd) { const c = crudo.trim().toLowerCase(); if (c === 'start' || c === 'stop') comando('nx', c.toUpperCase(), t); return; }
        if (topic === 'apm/abb/cmd') { if (valor && (valor.cmd === 'START' || valor.cmd === 'STOP')) comando('abb', valor.cmd, t); return; }
        if (topic === 'integramotion5/robot/cmd' && valor === 'stop') comando('abb', 'STOP', t, true);
        if (esCmd) return;

        if (topic === 'integramotion5/robot/estado') {
            const r = correr('apm.15.fabbestado', { topic, payload: valor });
            if (r) { vida('abb', t); alModelo(r[0], t); }
            else problema('p2.json', 'Estado ABB sin variables reconocidas', crudo);
            return;
        }
        if (topic === 'integramotion5/linea/estado') {
            vida('nx', t);
            const r = valor && typeof valor === 'object' && !Array.isArray(valor) ? correr('apm.15.fest', { topic, payload: valor }) : null;
            if (!r) { problema('p1.json', 'integramotion5/linea/estado llega, pero no es un JSON con los campos del PLC', crudo); return; }
            for (const k of Object.keys(valor)) E.camposP1.add(k);
            alModelo(r[0], t);
            return;
        }
        if (topic === 'integramotion5/linea/inspeccion') {
            if (!valor || typeof valor !== 'object' || valor.peso === undefined || !valor.resultado) problema('p1.insp', 'La inspección debe ser un JSON con «pieza», «peso», «minimo», «resultado» y «causa»', crudo);
            else E.inspecciones++;
            return;
        }
        if (/^integramotion5\/robot\/(start|done)$/.test(topic)) {
            const esStart = topic.endsWith('start');
            const pieza = valor && typeof valor === 'object' ? Number(valor.pieza) : Number(valor);
            if (!esStart) vida('abb', t);
            if (!Number.isFinite(pieza) || crudo.trim() === '') { problema('robot.pieza', `«${topic}» llega sin número de pieza: el SCADA no puede emparejar start con done. Formato: {"pieza":7,"ok":true}`, crudo); if (!esStart) E.robot.done++; return; }
            if (esStart) { E.robot.start++; E.robot.pendientes.set(pieza, t); return; }
            E.robot.done++;
            const t0 = E.robot.pendientes.get(pieza);
            if (t0 !== undefined) { E.robot.respuestas.push((t - t0) / 1000); E.robot.pendientes.delete(pieza); }
            else if (E.robot.start > 0 && t - arranque > sinSenalMs) problema('robot.sinstart', 'Llega robot/done de una pieza para la que no hubo robot/start: el número de pieza debe ser el mismo que mandó P1', crudo);
            return;
        }

        const [, sis, clase, nombre] = topic.split('/');
        vida(sis, t);
        if (crudo === '') return;
        const r = correr('apm.10.norm', { topic, payload: valor });
        if (!r) return;
        const d = r.payload;
        if (sis === 'abb' && clase === 'tag' && nombre === 'ensayo') {
            // al entrar o salir del ensayo se olvida lo visto del robot: lo inventado no cuenta para la entrega
            const activo = d.valor === true;
            if (activo !== E.ensayo) {
                E.ensayo = activo; E.abb.tags.clear(); E.probados.abb = {}; E.comandos.abb = null;
                E.robot = { start: 0, done: 0, respuestas: [], pendientes: new Map() };
                anotar(t, activo ? 'P2 entró en MODO ENSAYO (datos inventados)' : 'P2 salió del modo ensayo: se vuelve a contar desde cero');
            }
            return;
        }
        if (clase === 'tag') {
            if (d.valor !== null && typeof d.valor === 'object') problema('objeto.' + topic, `«${topic}» debe llevar el valor solo (o {"v": valor}), no un objeto`, crudo);
            else if (sis === 'abb') {
                const tipo = TAGS_ABB[nombre];
                const bien = !tipo || (tipo === 'boolean' ? typeof d.valor === 'boolean' : (tipo === 'entero' ? Number.isInteger(d.valor) : typeof d.valor === 'number'));
                if (!tipo) problema('tagextra.' + nombre, `«${nombre}» se verá en la tarjeta del robot, pero el SCADA no lo usa para nada más (nombres que usa: ${Object.keys(TAGS_ABB).join(', ')})`);
                else if (!bien) problema('tipo.' + nombre, `«${topic}» debe ser ${tipo === 'boolean' ? 'true o false' : (tipo === 'entero' ? 'un número entero' : 'un número')}`, crudo);
            }
        }
        alModelo([r], t);
    }

    // vence los comandos que no tuvieron respuesta
    function avanzar(t) {
        for (const sis of ['nx', 'abb']) {
            const c = E.comandos[sis];
            if (c && !c.vencido && t - c.t > plazo(sis)) {
                resolver(sis, 'SIN_RESPUESTA', t);
                c.vencido = true;
                E.comandos[sis] = c; // permite registrar una observación tardía hasta la próxima orden
            }
        }
    }

    const mediana = (xs) => { if (!xs.length) return null; const o = [...xs].sort((a, b) => a - b); return o[Math.floor(o.length / 2)]; };
    const s1 = (x) => x.toFixed(1).replace('.', ',') + ' s';

    function resumenEquipo(sis, t) {
        const f = E[sis];
        const cambiaron = [...f.tags].filter(([, v]) => v.cambios > 0).map(([k]) => k);
        const sinCambio = [...f.tags].filter(([, v]) => v.cambios === 0).map(([k]) => k);
        const hace = f.ultimo === null ? null : (t - f.ultimo) / 1000;
        const cada = mediana(f.intervalos);
        return { hace, cada: cada === null ? null : cada / 1000, maxHueco: f.maxHuecoMs / 1000, cortes: f.cortes, estado: f.estado, estadoGuardado: f.estadoGuardado, cambiaron, sinCambio,
                 mensajes: f.mensajes, retenidos: f.retenidos, comunica: hace !== null && hace * 1000 < sinSenalMs };
    }

    // lo que pide la entrega del reto: [cumplido, texto, detalle]
    function entrega() {
        const cambian = (sis) => [...E[sis].tags].filter(([, v]) => v.cambios > 0).map(([k]) => k);
        const inventado = (fila) => E.ensayo && fila[1].includes('robot') ? [false, fila[1], 'P2 está en modo ensayo: no cuenta'] : fila;
        const filas = ['nx', 'abb'].map((sis) => { const c = cambian(sis); return [c.length >= 2, `2 o más variables ${DE[sis]} cambiando en vivo`, c.length ? c.join(', ') : 'ninguna todavía']; });
        for (const sis of ['nx', 'abb']) for (const cmd of ['START', 'STOP']) {
            const r = E.probados[sis][cmd];
            filas.push([!!(r && r.respondio), `${cmd} ${DE[sis]} con respuesta observable`,
                !r ? 'sin probar' : (r.respondio ? `respondió en ${s1(r.ms / 1000)}` : (r.ultimo === 'TARDE' ? 'respondió tarde' : 'sin confirmación'))]);
        }
        return filas.map(inventado);
    }

    // avisos que dependen del estado actual (no se acumulan)
    function avisos(t) {
        const a = [];
        if (E.ensayo) a.push('*** P2 ESTÁ EN MODO ENSAYO: los datos del robot son INVENTADOS. Sirve para probar la conexión, no para la entrega. Apagarlo en el flujo de P2 ***');
        for (const sis of ['nx', 'abb']) {
            const r = resumenEquipo(sis, t);
            if (r.mensajes === 0) { if (r.retenidos) a.push(`${DE[sis].replace(/^d/, 'D')} solo hay valores viejos guardados en el broker: no está publicando ahora`); continue; }
            if (!r.comunica) a.push(`${NOMBRE[sis]} lleva ${Math.round(r.hace)} s sin datos nuevos: el SCADA lo da por «sin señal» a los ${sinSenalMs / 1000} s`);
            else if (r.cortes) a.push(`${NOMBRE[sis]} recuperó la señal tras ${r.cortes} intervalo(s) de más de ${sinSenalMs / 1000} s (máximo ${s1(r.maxHueco)})`);
        }
        if (E.nx.mensajes && E.camposP1.size) {
            const faltan = CAMPOS_P1.filter((c) => !E.camposP1.has(c));
            if (faltan.length) a.push('Al JSON de P1 le faltan campos que el SCADA usa: ' + faltan.join(', '));
        }
        if (E.abb.mensajes >= 5) {
            const faltan = MINIMOS_ABB.filter((c) => !E.abb.tags.has(c));
            if (faltan.length) a.push('Faltan variables mínimas de P2: ' + faltan.map((c) => 'apm/abb/tag/' + c).join(', '));
            if (E.abb.estado === null) a.push(E.abb.estadoGuardado
                ? 'apm/abb/estado solo está como valor guardado en el broker: P2 debe publicarlo también cada 1 o 2 s'
                : 'P2 todavía no publica apm/abb/estado: sin él no hay START/STOP confirmado');
        }
        return a;
    }

    function texto(t, cabecera) {
        const l = [].concat(cabecera || []);
        for (const [sis, titulo] of [['nx', 'P1 · línea NX'], ['abb', 'P2 · robot ABB']]) {
            const r = resumenEquipo(sis, t);
            l.push('');
            if (!r.mensajes) { l.push(`${titulo}: todavía no llega nada`); continue; }
            l.push(`${titulo}: ${r.comunica ? 'PUBLICANDO' : 'SIN DATOS RECIENTES'} · último hace ${Math.round(r.hace)} s${r.cada !== null ? ' · normalmente cada ' + s1(r.cada) : ''} · último estado recibido ${r.estado || (r.estadoGuardado ? r.estadoGuardado + ' (guardado; no lo ha vuelto a publicar)' : 'sin publicar')}`);
            l.push(`   cambian: ${r.cambiaron.join(', ') || '—'}`);
            if (r.sinCambio.length) l.push(`   llegan sin cambiar: ${r.sinCambio.join(', ')}`);
        }
        const med = mediana(E.robot.respuestas);
        l.push('', `P1 <-> P2: robot/start ${E.robot.start} · robot/done ${E.robot.done} · parejas ${E.robot.respuestas.length}${med !== null ? ' · respuesta típica ' + s1(med) : ''} · piezas inspeccionadas ${E.inspecciones}`);
        l.push('', 'LO QUE PIDE LA ENTREGA');
        for (const [okFila, que, detalle] of entrega()) l.push(`  [${okFila ? 'OK' : '  '}] ${que} (${detalle})`);
        const pr = avisos(t).concat([...E.problemas.values()].map((p) => p.texto + (p.veces > 1 ? ` [${p.veces} veces]` : '') + (p.ejemplo ? `  -> llegó: ${p.ejemplo}` : '')));
        l.push('', pr.length ? 'QUÉ CORREGIR O REVISAR' : 'Sin problemas detectados en los mensajes');
        for (const x of pr) l.push('  - ' + x);
        const ult = E.historia.slice(-6);
        if (ult.length) { l.push('', 'ÚLTIMO QUE PASÓ'); for (const h of ult) l.push(`  ${new Date(h.t).toLocaleTimeString('es-CO', { hourCycle: 'h23' })}  ${h.texto}`); }
        return l.join('\n');
    }

    function informe(t, cabecera) {
        const l = ['# Prueba de conexión con P1 y P2', '', '```', texto(t, cabecera), '```', '', '## Todo lo que pasó', ''];
        for (const h of E.historia) l.push(`- ${new Date(h.t).toLocaleTimeString('es-CO', { hourCycle: 'h23' })} · ${h.texto}`);
        return l.join('\n') + '\n';
    }

    return { mensaje, avanzar, texto, informe, entrega, avisos, resumenEquipo, estado: E, cfg };
}

module.exports = { crear };
