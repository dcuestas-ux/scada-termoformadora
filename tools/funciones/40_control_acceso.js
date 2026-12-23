// CONTROL DE ACCESO (ISA-101 / ISA-62443): lo que llega de un botón del panel pasa por aquí antes de hacer nada.
// Regla de oro: lo que DETIENE o evita un movimiento no pide sesión (STOP, apagar el modo automático, cancelar o dejar
// en espera un arranque). Lo demás pide operador o supervisor. Sin usuarios creados, todo pasa como antes.
// La sesión va atada a la conexión del navegador (msg._client.socketId), que lo escribe el SERVIDOR del Dashboard: el
// navegador no puede hacerse pasar por otro. Nada de lo que mande el navegador sobre «quién es» se tiene en cuenta.
// Salidas: 1 la orden, si está permitida · 2 bitácora · 3 refrescar panel
const CAMINO = '__CAMINO__';                    // tarjetas · turno · franja · prueba (lo pone el generador del flujo)
const cfg = global.get('config');
const scada = global.get('scada');
if (!cfg || !scada) return null;
const ahora = Date.now();
delete msg.usuario;                             // lo pone solo este nodo

const A = scada.acceso || (scada.acceso = { sesiones: {}, intentos: {}, avisos: {}, turno: { usuarios: {}, denegadas: 0 }, cierre: null });
const modulo = global.get('acceso');            // al importar solo el flujo no existe: no hay inicio de sesión
const estado = modulo ? modulo.estado() : { activo: false, error: null };
const socket = msg && !Array.isArray(msg) && msg._client && typeof msg._client.socketId === 'string' ? msg._client.socketId : null;
const evento = (mensaje, tipo) => ({ payload: { sistema: 'SCADA', tipo: tipo || 'OPERACIÓN', mensaje } });
const refrescar = { payload: 'render' };
const avisar = (texto, bien) => { if (socket) A.avisos[socket] = { texto, bien: !!bien, ts: ahora }; };
const guardar = (r) => { for (const [k, v] of Object.entries(A.avisos)) if (ahora - v.ts > 60000) delete A.avisos[k]; global.set('scada', scada); return r; };
const limiteMs = cfg.acceso.inactividadMin * 60000;

let sesion = socket && Object.prototype.hasOwnProperty.call(A.sesiones, socket) ? A.sesiones[socket] : null;
let vencida = false;
if (sesion && ahora - sesion.ultima > limiteMs) { delete A.sesiones[socket]; sesion = null; vencida = true; }
const p = msg.payload;
const objeto = !!p && typeof p === 'object' && !Array.isArray(p);

// ── entrar y salir (solo por la barra superior) ──
if (msg.topic === 'sesion') {
    if (CAMINO !== 'franja' || !objeto || !socket || !estado.activo) return null;
    if (p.accion === 'salir') {
        if (!sesion) return null;
        delete A.sesiones[socket];
        avisar('Sesión cerrada', true);
        return guardar([null, evento(`${sesion.nombre} cerró sesión`), refrescar]);
    }
    if (p.accion !== 'entrar') return null;
    const usuario = String(p.usuario || '').trim().toLowerCase().slice(0, 40);
    const clave = typeof p.clave === 'string' ? p.clave : '';
    delete p.clave; delete p.usuario;            // ni la contraseña ni lo escrito en las casillas siguen a ninguna parte
    if (estado.error) { avisar('No se puede iniciar sesión: ' + estado.error); return guardar([null, evento('Inicio de sesión imposible: ' + estado.error), refrescar]); }
    // en la bitácora solo se nombra un usuario que exista: en esa casilla alguien puede escribir la contraseña por error
    const conocido = modulo.existe(usuario);
    const quien = conocido ? `usuario «${usuario}»` : 'usuario desconocido';
    const clavei = conocido ? usuario : '(otros)';
    const i = A.intentos[clavei] || (A.intentos[clavei] = { fallos: 0, hasta: 0 });
    if (ahora < i.hasta) { avisar(`Demasiados intentos fallidos: espere ${Math.ceil((i.hasta - ahora) / 1000)} s`); return guardar([null, null, refrescar]); }
    const u = usuario && clave ? modulo.verificar(usuario, clave) : null;
    if (!u) {
        i.fallos++;
        const bloqueo = i.fallos >= cfg.acceso.intentos;
        if (bloqueo) { i.hasta = ahora + cfg.acceso.bloqueoS * 1000; i.fallos = 0; }
        avisar(bloqueo ? `Demasiados intentos fallidos: espere ${cfg.acceso.bloqueoS} s` : 'Usuario o contraseña incorrectos');
        return guardar([null, evento(`Intento fallido de inicio de sesión (${quien})${bloqueo ? ': bloqueado ' + cfg.acceso.bloqueoS + ' s' : ''}`, 'BLOQUEO'), refrescar]);
    }
    i.fallos = 0;
    A.sesiones[socket] = { usuario: u.usuario, nombre: u.nombre, rol: u.rol, desde: ahora, ultima: ahora };
    avisar(`Sesión iniciada: ${u.nombre} (${u.rol})`, true);
    return guardar([null, evento(`${u.nombre} inició sesión (${u.rol})`), refrescar]);
}

// ── qué es la orden y qué rol exige. Cada camino acepta solo lo que su destino entiende ──
const NOMBRE = { nx: 'de la línea NX', abb: 'del robot ABB' };
function exigencia() {
    if (CAMINO === 'tarjetas') {
        if (typeof p === 'boolean') return ['supervisor', 'acoplar o separar la línea'];
        if (objeto && NOMBRE[p.sis] && p.cmd === 'STOP') return ['libre', 'STOP ' + NOMBRE[p.sis]];
        if (objeto && NOMBRE[p.sis] && p.cmd === 'START') return ['operador', 'START ' + NOMBRE[p.sis]];
        return null;
    }
    if (CAMINO === 'linea') {
        if (msg.topic !== 'linea' || !objeto) return null;
        if (p.accion === 'parar') return ['libre', 'PARAR LÍNEA'];
        return p.accion === 'arrancar' ? ['operador', 'ARRANCAR LÍNEA'] : null;
    }
    if (CAMINO === 'turno') {
        return { reiniciar: ['supervisor', 'reiniciar el turno'], cerrar: ['supervisor', 'cerrar el turno'],
                 datos: ['operador', 'cambiar los datos del turno'], paro_prog: ['operador', 'declarar o terminar un paro programado'] }[msg.topic] || null;
    }
    if (CAMINO === 'prueba') return ['operador', 'pedir un rechazo de prueba'];
    if (CAMINO !== 'franja' || msg.topic !== 'solicitud' || !objeto) return null;
    const d = p.decision;
    const de = (tabla) => Object.prototype.hasOwnProperty.call(tabla, d) ? tabla[d] : null;
    if (p.de === 'alarma') return de({ reconocer: ['operador', 'reconocer alarmas'], restituir: ['operador', 'quitar una supresión de alarma'], suprimir: ['supervisor', 'suprimir una alarma'] });
    if (p.de === 'auto') return de({ desactivar: ['libre', 'apagar el modo automático'], cancelar: ['libre', 'cancelar un arranque o cierre automático'], espera: ['libre', 'dejar una orden en espera'],
                                     activar: ['supervisor', 'activar el modo automático'], ahora: ['operador', 'adelantar una acción automática'], seguir: ['operador', 'seguir produciendo'] });
    if (p.de === 'orden') return de({ cerrar: ['operador', 'cerrar la orden'], cerrar_parar: ['operador', 'cerrar la orden y parar'], seguir: ['operador', 'seguir produciendo'] });
    if (p.de === 'paro') return de({ terminar: ['operador', 'terminar el paro programado'] });
    if (p.de !== undefined) return null;
    // respuesta a una solicitud del MES: aceptar que se cierre el turno es cerrar el turno
    const cierraTurno = !!(scada.solicitud && scada.solicitud.accion === 'CERRAR_TURNO');
    return de({ rechazar: ['operador', 'rechazar la solicitud del MES'], aceptar: cierraTurno ? ['supervisor', 'cerrar el turno (pedido por el MES)'] : ['operador', 'aceptar el paro pedido por el MES'] });
}
const e = exigencia();
const cierraElTurno = !!e && e[1].startsWith('cerrar el turno');
if (!estado.activo) { if (cierraElTurno) { A.cierre = null; global.set('scada', scada); } return [msg, null, null]; }
if (!e) { node.warn('Orden no reconocida desde el panel: se descarta'); return null; }
const [nivel, que] = e;
const alcanza = nivel === 'libre' || (sesion && (sesion.rol === 'supervisor' || sesion.rol === nivel));

if (!alcanza) {
    A.turno.denegadas++;
    const falta = !sesion ? `${vencida ? 'su sesión venció por inactividad. ' : ''}Para ${que} hay que iniciar sesión${nivel === 'supervisor' ? ' como supervisor' : ''}`
        : `Para ${que} hace falta un supervisor`;
    avisar(falta.charAt(0).toUpperCase() + falta.slice(1));
    node.status({ fill: 'yellow', shape: 'ring', text: 'denegado: ' + que });
    return guardar([null, evento(`No permitido (${sesion ? sesion.nombre + ', ' + sesion.rol : 'sin sesión'}): ${que}`, 'BLOQUEO'), refrescar]);
}
let rastro = null;
if (sesion) {
    sesion.ultima = ahora;
    msg.usuario = { nombre: sesion.nombre, rol: sesion.rol };
    const t = A.turno.usuarios[sesion.usuario] || (A.turno.usuarios[sesion.usuario] = { nombre: sesion.nombre, rol: sesion.rol, acciones: 0 });
    t.acciones++; t.rol = sesion.rol;
    rastro = evento(`${sesion.nombre} (${sesion.rol}): ${que}`);
}
if (cierraElTurno) A.cierre = sesion ? { nombre: sesion.nombre, rol: sesion.rol, ts: ahora } : null;
node.status({ fill: 'green', shape: 'dot', text: que });
return guardar([msg, rastro, null]);
