#!/usr/bin/env node
/**
 * Genera node-red/flows.json del Portátil 3 (SCADA) a partir de:
 *   tools/funciones/*.js   código de los nodos function
 *   tools/plantillas/*.vue widgets ui-template del Dashboard 2.0
 *
 * Uso:  node tools/generar_flujo.js            → escribe node-red/flows.json SIN simulador (modo real)
 *       node tools/generar_flujo.js --con-sim  → con la pestaña del simulador activa (para practicar)
 *
 * ATENCIÓN: si se edita el flujo en el editor de Node-RED, esos cambios viven en flows.json y
 * este script los sobrescribiría. Regenerar solo mientras el flujo se mantenga desde aquí.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const F = (f) => fs.readFileSync(path.join(__dirname, 'funciones', f), 'utf8');
const T = (f) => fs.readFileSync(path.join(__dirname, 'plantillas', f), 'utf8');
// Por defecto, modo real: el simulador solo se activa a pedido (--con-sim)
const SIN_SIM = !process.argv.includes('--con-sim');
// «Por internet» (--por-internet): P1 y P2 en otras redes. Los EQUIPOS van por un broker público; el MES sigue en el Mosquitto
// de este PC, así que sus órdenes, informes y nombres de trabajadores no salen a internet.
const POR_INTERNET = process.argv.includes('--por-internet');
if (POR_INTERNET && !SIN_SIM) throw new Error('el simulador no se puede usar por internet');
const INTERNET = { host: process.env.APM_BROKER_INTERNET || 'broker.hivemq.com', puerto: process.env.APM_PUERTO_INTERNET || '1883' };

// Correo del cierre de turno: correo.local.json (fuera de Git). Sin él, el informe queda solo en
// la página /informe/turno y el registro igual se publica para el MES.
const P = (f) => fs.readFileSync(path.join(__dirname, 'presentacion', f), 'utf8');
let CORREO = null;
try { CORREO = JSON.parse(fs.readFileSync(path.join(RAIZ, 'correo.local.json'), 'utf8')); } catch (e) { CORREO = null; }
const relleno = (v) => !v || /tu\.correo|ejemplo\.com|contraseña de aplicación/i.test(String(v));
const CORREO_OK = !!CORREO && !relleno(CORREO.usuario) && !relleno(CORREO.contrasena) && !relleno(CORREO.para);

const nodos = [];
const add = (n) => { nodos.push(n); return n.id; };

// ───────────────────────── fábricas de nodos ─────────────────────────
const tab = (id, label, info, disabled = false) =>
    add({ id, type: 'tab', label, disabled, info, env: [] });

const comment = (id, z, name, info, x, y) =>
    add({ id, type: 'comment', z, name, info: info || '', x, y, wires: [] });

const fn = (id, z, name, file, outputs, x, y, wires, initialize = '') =>
    add({ id, type: 'function', z, name, func: F(file), outputs, timeout: 0, noerr: 0,
          initialize, finalize: '', libs: [], x, y, wires });

const inject = (id, z, name, { topic = '', repeat = '', once = false, onceDelay = 0.1 } = {}, x, y, wires) =>
    add({ id, type: 'inject', z, name, props: [{ p: 'payload' }, { p: 'topic', vt: 'str' }],
          repeat: String(repeat), crontab: '', once, onceDelay, topic, payload: '', payloadType: 'date',
          x, y, wires });

const mqttIn = (id, z, name, topic, broker, x, y, wires) =>
    add({ id, type: 'mqtt in', z, name, topic, qos: '1', datatype: 'auto-detect', broker,
          nl: false, rap: true, rh: 0, inputs: 0, x, y, wires });

const mqttOut = (id, z, name, broker, { qos = '', retain = '' } = {}, x, y) =>
    add({ id, type: 'mqtt out', z, name, topic: '', qos, retain, respTopic: '', contentType: '',
          userProps: '', correl: '', expiry: '', broker, x, y, wires: [] });

const debug = (id, z, name, active, x, y) =>
    add({ id, type: 'debug', z, name, active, tosidebar: true, console: false, tostatus: false,
          complete: 'true', targetType: 'full', statusVal: '', statusType: 'auto', x, y, wires: [] });

// Enlaces entre pestañas: se resuelven al final (cada lado debe listar al otro).
const enlaces = [];
const linkOut = (id, z, name, destino, x, y) => {
    enlaces.push([id, destino]);
    return add({ id, type: 'link out', z, name, mode: 'link', links: [destino], x, y, wires: [] });
};
const linkIn = (id, z, name, x, y, wires) =>
    add({ id, type: 'link in', z, name, links: [], x, y, wires });

const PUERTO_MQTT = process.env.APM_PUERTO_MQTT || '1883';      // otro puerto: solo para probar contra un broker temporal
const broker = (id, clientid, online, z) => add(Object.assign(
    { id, type: 'mqtt-broker', name: `Mosquitto local · ${clientid}`, broker: 'localhost', port: PUERTO_MQTT,
      clientid, autoConnect: true, usetls: false, protocolVersion: '4', keepalive: '15', cleansession: true,
      autoUnsubscribe: true,
      birthTopic: online, birthQos: '1', birthRetain: 'true', birthPayload: '1', birthMsg: {},
      closeTopic: online, closeQos: '1', closeRetain: 'true', closePayload: '0', closeMsg: {},
      willTopic: online, willQos: '1', willRetain: 'true', willPayload: '0', willMsg: {},
      userProps: '', sessionExpiry: '' }, z ? { z } : {}));

const template = (id, z, name, group, file, order, width, height, x, y) =>
    add({ id, type: 'ui-template', z, group, page: '', ui: '', name, order, width, height, head: '',
          format: T(file), storeOutMessages: true, passthru: false, resendOnRefresh: true,
          templateScope: 'local', className: 'apm-tpl', x, y, wires: [[]] });

// Ventana por defecto 5 min; las gráficas del turno usan 12 h (el turno del OEE las vacía al reiniciar)
const grafica = (id, z, group, label, x, y, { ymin = '', ymax = '', yAxisLabel = '', colors, width = 4, height = 5, order = 1,
                 removeOlder = 5, removeOlderUnit = '60', removeOlderPoints = '600' } = {}) =>
    add({ id, type: 'ui-chart', z, group, name: label, label: '', order, chartType: 'line',   // el grupo ya lleva el título
          category: 'topic', categoryType: 'msg', xAxisLabel: '', xAxisProperty: '',
          xAxisPropertyType: 'timestamp', xAxisType: 'time', xAxisFormat: '', xAxisFormatType: 'auto',
          xmin: '', xmax: '', yAxisLabel, yAxisProperty: 'payload', yAxisPropertyType: 'msg',
          ymin, ymax, bins: 10, action: 'append', stackSeries: false, pointShape: 'false',
          pointRadius: 4, showLegend: true, removeOlder, removeOlderUnit, removeOlderPoints,
          colors: colors || ['#f59e0b', '#38bdf8', '#22c55e', '#a78bfa', '#f472b6', '#ef4444', '#14b8a6', '#eab308', '#94a3b8'],
          textColor: ['#647180'], textColorDefault: false, gridColor: ['#DCE3E9'], gridColorDefault: false,
          width, height, className: 'apm-grafica', interpolation: 'linear', x, y, wires: [[]] });

// Control de acceso: va entre cada grupo de botones y su destino. «camino» dice qué órdenes entiende ese destino
const control = (id, z, camino, x, y, destinos, aBitacora, aPanel) => add({ id, type: 'function', z, name: 'Control de acceso · ' + camino,
    func: F('40_control_acceso.js').replace('__CAMINO__', camino), outputs: 3, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [], x, y,
    wires: [destinos, [aBitacora], [aPanel]] });

// ───────────────────────── configuración global ─────────────────────────
const BROKER = broker('apm.broker', 'apm-p3-scada', 'apm/scada/online');
if (POR_INTERNET) {
    // en un broker público el identificador no puede ser fijo: otro con el mismo nombre desconectaría al SCADA
    Object.assign(nodos.find((n) => n.id === BROKER), { name: 'Broker público de internet · equipos', broker: INTERNET.host, port: INTERNET.puerto,
        clientid: 'apm-p3-' + require('crypto').randomBytes(5).toString('hex') });
}
const BROKER_MES = POR_INTERNET ? broker('apm.broker.mes', 'apm-p3-scada', 'apm/scada/online') : BROKER;

add({ id: 'apm.ui.base', type: 'ui-base', name: 'Lácteos Fúquene · SCADA Línea E16', path: '/dashboard', appIcon: '',
      includeClientData: true, acceptsClientConfig: ['ui-notification', 'ui-control'], showPathInSidebar: false,
      headerContent: 'page', navigationStyle: 'temporary', titleBarStyle: 'hidden',   // sin menú lateral: las pestañas, la marca y el estado van en la barra superior propia (plantilla de comunicaciones)
      showReconnectNotification: true, notificationDisplayTime: 1, showDisconnectNotification: true,
      allowInstall: false });
add({ id: 'apm.ui.theme', type: 'ui-theme', name: 'Lácteos Fúquene · HMI claro (ISA-101)',
      colors: { surface: '#FFFFFF', primary: '#007AA9', bgPage: '#D9DFE6', groupBg: '#F6F8FA', groupOutline: '#AFBDCC' },
      sizes: { density: 'compact', pagePadding: '8px', groupGap: '8px', groupBorderRadius: '0px', widgetGap: '6px' } });
// Cuatro páginas, sin scroll a 1366 × 620: Operación (¿qué pasa ahora?), Turno (¿cómo va el turno?), Calidad (¿cómo está el producto?) y Alarmas.
// Qué decide el SCADA y qué se delega al MES: docs/Alcance_SCADA_vs_MES.md
const pagina = (id, name, path, icon, order) =>
    add({ id, type: 'ui-page', name, ui: 'apm.ui.base', path, icon, layout: 'grid', theme: 'apm.ui.theme',
          breakpoints: [{ name: 'Default', px: 0, cols: 3 }, { name: 'Tablet', px: 576, cols: 6 },
                        { name: 'Small Desktop', px: 768, cols: 9 }, { name: 'Desktop', px: 1024, cols: 12 }],
          order, className: '', visible: 'true', disabled: 'false' });
const P_OP = pagina('apm.ui.page', 'Lácteos Fúquene · Operación', '/scada', 'factory', 1);
const P_TEN = pagina('apm.ui.page2', 'Lácteos Fúquene · Turno', '/tendencias', 'chart-line', 2);
const P_CAL = pagina('apm.ui.page3', 'Lácteos Fúquene · Calidad E18', '/calidad', 'scale-balance', 3);
const P_ALM = pagina('apm.ui.page4', 'Lácteos Fúquene · Alarmas', '/alarmas', 'bell-outline', 4);
// Sin título: el widget ya se rotula solo y el título nativo ocupa ~40 px que no sobran
const grupo = (id, name, page, width, order, showTitle = true, className = '') =>
    add({ id, type: 'ui-group', name, page, width, height: 1, order, showTitle,
          className, visible: 'true', disabled: 'false', groupType: 'default' });
// Página Operación: 12 / 12 / 4 + 4 + 4
const G_COM = grupo('apm.g.com', 'Comunicaciones y alarmas', P_OP, 12, 1, false, 'apm-grupo-barra');
const G_SIN = grupo('apm.g.sin', 'Sinóptico · Línea de carga de la termoformadora E16', P_OP, 12, 2, false);
const G_NX = grupo('apm.g.nx', 'Línea NX', P_OP, 4, 3, false);   // la tarjeta dibuja su propio título
const G_ABB = grupo('apm.g.abb', 'Robot ABB', P_OP, 4, 4, false);
const G_KPI = grupo('apm.g.kpi', 'Rendimiento', P_OP, 4, 5, false);
// Página Turno (todo lo del turno en una pantalla, sin scroll a 1366 × 620): 12 / 4 + 8 / 4 + 3 + 5
const G_COM2 = grupo('apm.g.com2', 'Comunicaciones y alarmas', P_TEN, 12, 1, false, 'apm-grupo-barra');
const G_OEE = grupo('apm.g.oee', 'OEE de la línea', P_TEN, 4, 2, false);   // la tarjeta lleva su título
const G_TL = grupo('apm.g.tl', 'Línea de tiempo del turno', P_TEN, 8, 3, false);   // la plantilla lleva su título
const G_PERD = grupo('apm.g.perd', 'Pérdidas del turno', P_TEN, 4, 4, false);
const G_PLAN = grupo('apm.g.plan', 'Ritmo de producción', P_TEN, 3, 5, false);
const G_BIT = grupo('apm.g.bit', 'Bitácora de eventos', P_TEN, 5, 6, false);
// Página Calidad: comunicaciones + inspección E18 (peso y metal)
const G_COM3 = grupo('apm.g.com3', 'Comunicaciones y alarmas', P_CAL, 12, 1, false, 'apm-grupo-barra');
const G_INS = grupo('apm.g.ins', 'Inspección E18', P_CAL, 12, 2, false);   // la plantilla lleva su título
// Página Alarmas: comunicaciones + gestión de alarmas (ISA-18.2)
const G_COM4 = grupo('apm.g.com4', 'Comunicaciones y alarmas', P_ALM, 12, 1, false, 'apm-grupo-barra');
const G_ALM = grupo('apm.g.alm', 'Gestión de alarmas', P_ALM, 12, 2, false);

// Destinos de enlace (link in), todos en la pestaña 40 salvo Modelo (20) y Estados (30)
const IN_MODELO = 'apm.20.in.modelo';
const IN_ESTADOS = 'apm.30.in.estados';
const IN_RENDER = 'apm.40.in.render';
const IN_PLAN = 'apm.40.in.plan';
const IN_BIT = 'apm.40.in.bit';
const IN_OEE = 'apm.40.in.oee';

// ───────────────────────── 00 · Configuración ─────────────────────────
const T00 = tab('apm.t00', 'APM-SCADA · 00 Configuración',
    'Portátil 3 · SCADA del reto APM 2026-2.\nBroker: Mosquitto local (localhost:1883).\nParámetros de operación: función «Inicializar», pestaña «Al iniciar».');
comment('apm.00.c1', T00, 'Arranque: inicializa el modelo de planta y los parámetros', '', 250, 40);
inject('apm.00.ini', T00, 'Al desplegar', { once: true, onceDelay: 0.1 }, 140, 100, [['apm.00.fini']]);
fn('apm.00.fini', T00, 'Inicializar', '00_inicializar.js', 2, 330, 100, [['apm.00.lo.bit'], ['apm.00.lo.perm']], F('00_inicializar_init.js'));
linkOut('apm.00.lo.perm', T00, '→ Interruptor del permisivo', 'apm.30.in.perm', 520, 140);
linkOut('apm.00.lo.bit', T00, '→ Bitácora', IN_BIT, 500, 100);
comment('apm.00.c2', T00, 'Antes de la demo real: desactivar el simulador, desplegar y limpiar retenidos', '', 330, 180);
inject('apm.00.lim', T00, 'Limpiar retenidos del simulador', {}, 190, 240, [['apm.00.flim']]);
fn('apm.00.flim', T00, 'Mensajes vacíos con retain', '00_limpiar_retenidos.js', 1, 430, 240, [['apm.00.mout']]);
// la limpieza nunca borra nada en un broker público: por internet solo limpia el de este PC
mqttOut('apm.00.mout', T00, 'Broker', BROKER_MES, {}, 630, 240);

// ───────────────────────── 10 · Recepción MQTT ─────────────────────────
const T10 = tab('apm.t10', 'APM-SCADA · 10 Recepción MQTT',
    'Suscripción a lo que publican P1 (apm/nx/#) y P2 (apm/abb/#), y normalización a un mensaje interno.');
comment('apm.10.c1', T10, 'Suscripción: tags, estado y presencia de P1 y P2', '', 230, 40);
mqttIn('apm.10.in.nx', T10, 'P1 · NX', 'apm/nx/#', BROKER, 120, 100, [['apm.10.norm', 'apm.10.dbg']]);
mqttIn('apm.10.in.abb', T10, 'P2 · ABB', 'apm/abb/#', BROKER, 120, 160, [['apm.10.norm', 'apm.10.dbg']]);
fn('apm.10.norm', T10, 'Normalizar', '10_normalizar.js', 1, 330, 130, [['apm.10.lo.modelo']]);
linkOut('apm.10.lo.modelo', T10, '→ Modelo', IN_MODELO, 500, 130);
debug('apm.10.dbg', T10, 'Tráfico crudo', false, 340, 200);
comment('apm.10.c2', T10, 'Estado de la conexión del SCADA con el broker', '', 240, 270);
add({ id: 'apm.10.st', type: 'status', z: T10, name: 'Estado de los mqtt in',
      scope: ['apm.10.in.nx', 'apm.10.in.abb'], x: 140, y: 320, wires: [['apm.10.fbrk']] });
fn('apm.10.fbrk', T10, 'Estado del broker', '10_estado_broker.js', 2, 340, 320, [['apm.10.lo.render'], ['apm.10.lo.bit']]);
linkOut('apm.10.lo.render', T10, '→ Panel', IN_RENDER, 520, 300);
linkOut('apm.10.lo.bit', T10, '→ Bitácora', IN_BIT, 520, 340);

// ───────────────────────── 15 · Traductor de P1 ─────────────────────────
const T15 = tab('apm.t15', 'APM-SCADA · 15 Traductor de P1',
    'P1 ya publica el estado del PLC y el resultado de la inspección con sus propios nombres (integramotion5/linea/...).\n' +
    'El SCADA los traduce al modelo interno: P1 no cambia nada. Los comandos hacia P1 salen por integramotion5/linea/cmd.\n' +
    'El enlace con P2 es el que P1 ya tiene previsto: P1 manda integramotion5/robot/start y P2 contesta en integramotion5/robot/done.');
comment('apm.15.c1', T15, 'Lo que P1 ya publica → modelo interno del SCADA (P1 no cambia nada)', '', 330, 40);
mqttIn('apm.15.in.estado', T15, 'P1 · estado de la línea (JSON del PLC)', 'integramotion5/linea/estado', BROKER, 190, 100,
       [['apm.15.fest', 'apm.15.dbg']]);
fn('apm.15.fest', T15, 'Traducir estado de P1', '15_traducir_estado_p1.js', 1, 450, 100, [['apm.15.lo.modelo']]);
linkOut('apm.15.lo.modelo', T15, '→ Modelo', IN_MODELO, 660, 100);
mqttIn('apm.15.in.insp', T15, 'P1 · resultado de inspección E18', 'integramotion5/linea/inspeccion', BROKER, 200, 200,
       [['apm.15.finsp', 'apm.15.dbg']]);
fn('apm.15.finsp', T15, 'Traducir inspección de P1', '15_traducir_inspeccion_p1.js', 2, 450, 200,
   [['apm.15.lo.bit'], ['apm.15.lo.render']]);
linkOut('apm.15.lo.bit', T15, '→ Bitácora', IN_BIT, 660, 180);
linkOut('apm.15.lo.render', T15, '→ Panel', IN_RENDER, 660, 220);
mqttIn('apm.15.in.abbestado', T15, 'P2 - estado del ABB', 'integramotion5/robot/estado', BROKER, 190, 470,
       [['apm.15.fabbestado', 'apm.15.dbg']]);
fn('apm.15.fabbestado', T15, 'Traducir estado del ABB', '15_estado_abb.js', 1, 450, 470, [['apm.15.lo.modelo2']]);
mqttIn('apm.15.in.otro', T15, 'Órdenes vistas en el broker (propias y de otro panel)', 'integramotion5/+/cmd', BROKER, 190, 540,
       [['apm.15.fotro']]);
fn('apm.15.fotro', T15, 'Convivir con otro panel', '15_orden_de_otro_panel.js', 2, 450, 540, [['apm.15.lo.bit2'], ['apm.15.lo.render']]);
mqttIn('apm.15.in.rstart', T15, 'P1 → P2 · robot/start', 'integramotion5/robot/start', BROKER, 190, 340,
       [['apm.15.frob', 'apm.15.dbg']]);
mqttIn('apm.15.in.rdone', T15, 'P2 → P1 · robot/done', 'integramotion5/robot/done', BROKER, 190, 400,
       [['apm.15.frob', 'apm.15.dbg']]);
fn('apm.15.frob', T15, 'Traducir enlace P1 ↔ P2 (robot)', '15_traducir_robot_p2.js', 2, 450, 370,
   [['apm.15.lo.modelo2'], ['apm.15.lo.bit2']]);
linkOut('apm.15.lo.modelo2', T15, '→ Modelo', IN_MODELO, 660, 350);
linkOut('apm.15.lo.bit2', T15, '→ Bitácora', IN_BIT, 660, 390);
debug('apm.15.dbg', T15, 'Mensajes de P1 y P2 (crudo)', false, 450, 290);

// ───────────────────────── 20 · Modelo de planta y alarmas ─────────────────────────
const T20 = tab('apm.t20', 'APM-SCADA · 20 Modelo y alarmas',
    'Estado vivo de NX y ABB (contexto global «scada»), tendencias, alarmas y vencimiento de comandos.');
comment('apm.20.c1', T20, 'Modelo de planta: un único lugar donde se actualiza el estado', '', 260, 40);
linkIn(IN_MODELO, T20, 'Modelo', 80, 120, [['apm.20.fmod']]);
fn('apm.20.fmod', T20, 'Modelo de planta e indicadores', '20_modelo.js', 5, 280, 120,
   [['apm.20.lo.render'], [], ['apm.20.lo.bit'], ['apm.20.lo.estados'], []]);   // 2 y 5: gráficas retiradas
linkOut('apm.20.lo.render', T20, '→ Panel', IN_RENDER, 500, 60);
linkOut('apm.20.lo.bit', T20, '→ Bitácora', IN_BIT, 500, 140);
linkOut('apm.20.lo.estados', T20, '→ Confirmación', IN_ESTADOS, 500, 180);
comment('apm.20.c2', T20, 'Vigilancia (1 s): comandos sin respuesta, enlaces, fallas, datos congelados', '', 300, 270);
inject('apm.20.tick', T20, 'Cada segundo', { repeat: 1, once: true, onceDelay: 3 }, 120, 320, [['apm.20.fvig', 'apm.20.foee', 'apm.20.fhist', 'apm.20.fritmo']]);
fn('apm.20.fritmo', T20, 'Ritmo de producción (piezas por minuto)', '20_ritmo.js', 1, 330, 570, [[]]);
fn('apm.20.fvig', T20, 'Vigilancia y alarmas', '20_vigilancia.js', 2, 310, 320, [['apm.20.lo.render'], ['apm.20.lo.bit']]);
comment('apm.20.c3', T20, 'OEE de la línea (1 s): disponibilidad × rendimiento × calidad, acumulado del turno', '', 320, 400);
fn('apm.20.foee', T20, 'OEE de la línea', '20_oee.js', 3, 310, 450, [['apm.20.lo.bit'], ['apm.20.lo.oee'], ['apm.20.lo.plan']]);
linkOut('apm.20.lo.oee', T20, '→ Gráfica de OEE', IN_OEE, 520, 450);
linkOut('apm.20.lo.plan', T20, '→ Real frente al plan', IN_PLAN, 530, 490);
fn('apm.20.fhist', T20, 'Historial de estados', '20_historial.js', 1, 320, 530, [[]]);
linkIn('apm.20.in.reset', T20, 'Reiniciar turno (desde el cierre)', 120, 490, [['apm.20.foee']]);
// (el botón «Reiniciar turno» vive ahora en la tarjeta de acciones del turno, pestaña 40: pide confirmación)

// ───────────────────────── 30 · Comandos y confirmación ─────────────────────────
const T30 = tab('apm.t30', 'APM-SCADA · 30 Comandos',
    'Publicación de START/STOP (QoS 1, nunca retenidos) y confirmación de comando: el comando se da por\nconfirmado solo cuando el estado REAL del sistema cambia al esperado.');
comment('apm.30.c1', T30, 'Botones del panel → publicación MQTT hacia P1 y P2', '', 240, 40);
// START / STOP y el permisivo salen de las tarjetas de NX y ABB (pestaña 40) por estos dos enlaces
linkIn('apm.30.in.cmd', T30, 'START / STOP desde las tarjetas', 110, 120, [['apm.30.femit']]);
linkIn('apm.30.in.permsw', T30, 'Interruptor del permisivo (tarjeta ABB)', 110, 470, [['apm.30.fperm']]);
// la línea como una sola: botones de línea y acople (si uno se detiene, el otro no se queda andando)
linkIn('apm.30.in.linea', T30, 'Arrancar / parar la línea (sinóptico)', 110, 640, [['apm.30.flinea']]);
inject('apm.30.lineat', T30, 'Cada segundo', { topic: 'tick', repeat: 1, once: true, onceDelay: 6 }, 110, 700, [['apm.30.flinea']]);
fn('apm.30.flinea', T30, 'La línea como una sola (acople)', '30_linea.js', 3, 380, 660, [['apm.30.femit'], ['apm.30.lo.bit'], ['apm.30.lo.render']]);
fn('apm.30.femit', T30, 'Permisivo y emisión', '30_emitir_comando.js', 3, 340, 160,
   [['apm.30.mout', 'apm.30.dbg'], ['apm.30.lo.bit'], ['apm.30.lo.render']]);
mqttOut('apm.30.mout', T30, 'apm/<sis>/cmd · QoS 1 · sin retain', BROKER, { qos: '1', retain: 'false' }, 610, 120);
debug('apm.30.dbg', T30, 'Comandos publicados', true, 580, 80);
linkOut('apm.30.lo.bit', T30, '→ Bitácora', IN_BIT, 560, 170);
linkOut('apm.30.lo.render', T30, '→ Panel', IN_RENDER, 560, 210);
comment('apm.30.c2', T30, 'Confirmación de comando: llega el cambio de estado real', '', 250, 290);
linkIn(IN_ESTADOS, T30, 'Estados', 80, 340, [['apm.30.fconf']]);
fn('apm.30.fconf', T30, 'Confirmar comando', '30_confirmar.js', 2, 260, 340, [['apm.30.lo.bit'], ['apm.30.lo.render']]);
comment('apm.30.c3', T30, 'Permisivo operativo NX → ABB (no es una función de seguridad)', '', 270, 420);
fn('apm.30.fperm', T30, 'Permisivo', '30_permisivo.js', 2, 320, 470, [['apm.30.lo.render'], ['apm.30.lo.bit']]);
// Al desplegar, el modelo le dice al interruptor su estado real (el Dashboard recuerda el anterior)
// (el estado real del permisivo llega a la tarjeta de ABB dentro de la vista del panel)
linkIn('apm.30.in.perm', T30, 'Estado real del permisivo', 110, 520, []);
// la orden baja a los equipos (peso mínimo, lote y producto) y se comprueba que la apliquen
inject('apm.30.espt', T30, 'Cada segundo', { topic: 'tick', repeat: 1, once: true, onceDelay: 7 }, 110, 780, [['apm.30.fesp']]);
fn('apm.30.fesp', T30, 'La orden baja a los equipos', '30_especificacion.js', 3, 380, 780, [['apm.30.mesp'], ['apm.30.lo.bit'], ['apm.30.lo.render']]);
mqttOut('apm.30.mesp', T30, 'apm/nx/config · apm/abb/config · QoS 1 · retenido', BROKER, { qos: '1', retain: '' }, 660, 780);
// Orden de PRUEBA a P1: rechazar la siguiente pieza (el efecto se ve en la inspección E18)
comment('apm.30.c4', T30, 'Rechazo de prueba hacia P1 (integramotion5/linea/cmd · «reject»)', '', 300, 580);
add({ id: 'apm.30.b.rechazo', type: 'ui-button', z: T30, group: G_INS, name: 'Forzar rechazo (prueba)',
      label: 'Forzar rechazo (prueba)', order: 2, width: 3, height: 1, emulateClick: false,
      tooltip: 'Pide a P1 rechazar la siguiente pieza, para ver el efecto en la inspección E18', color: '', bgcolor: '',
      className: 'apm-btn', icon: 'cancel', iconPosition: 'left', payload: 'rechazo', payloadType: 'str',
      topic: 'rechazo', topicType: 'str', buttonColor: '#697786', textColor: '#ffffff', iconColor: '#ffffff',
      enableClick: true, enablePointerdown: false, pointerdownPayload: '', pointerdownPayloadType: 'str',
      enablePointerup: false, pointerupPayload: '', pointerupPayloadType: 'str', x: 120, y: 620, wires: [['apm.30.acc.prueba']] });
control('apm.30.acc.prueba', T30, 'prueba', 230, 680, ['apm.30.frech'], 'apm.30.lo.bit', 'apm.30.lo.render');
fn('apm.30.frech', T30, 'Rechazo de prueba a P1', '30_rechazo_prueba.js', 2, 340, 620, [['apm.30.mout', 'apm.30.dbg'], ['apm.30.lo.bit']]);

// ───────────────────────── 40 · Panel SCADA ─────────────────────────
const T40 = tab('apm.t40', 'APM-SCADA · 40 Panel',
    'Vinculación con la interfaz: tarjetas por sistema, barra de comunicaciones, tendencias y bitácora.\nPanel: http://localhost:1881/dashboard/scada');
comment('apm.40.c1', T40, 'Sinóptico, tarjetas, indicadores y barra de comunicaciones', '', 250, 40);
linkIn(IN_RENDER, T40, 'Panel', 80, 140, [['apm.40.limite']]);
// Con la interfaz de P1 llegan ~20 mensajes por segundo; cada uno solo AVISA de que hay algo que dibujar (el contenido
// sale del modelo), así que descartar los intermedios no pierde nada y la vigilancia de 1 s repone el último estado.
add({ id: 'apm.40.limite', type: 'delay', z: T40, name: 'Máx. 4 refrescos por segundo', pauseType: 'rate',
      timeout: '5', timeoutUnits: 'seconds', rate: '4', nbRateUnits: '1', rateUnits: 'second',
      randomFirst: '1', randomLast: '5', randomUnits: 'seconds', drop: true, allowrate: false, outputs: 1,
      x: 190, y: 140, wires: [['apm.40.frender']] });
fn('apm.40.frender', T40, 'Vista del panel', '40_render.js', 12, 330, 140,
   [['apm.40.tpl.nx'], ['apm.40.tpl.abb'], ['apm.40.tpl.com', 'apm.40.tpl.com2', 'apm.40.tpl.com3', 'apm.40.tpl.com4'], ['apm.40.tpl.sin'],
    ['apm.40.tpl.kpi'], ['apm.40.tpl.oee'], ['apm.40.tpl.tl'], ['apm.40.tpl.insp'], ['apm.40.tpl.perd'], ['apm.40.tpl.ritmo'], ['apm.40.tpl.acc'], ['apm.40.tpl.alm']]);
template('apm.40.tpl.alm', T40, 'Alarmas: activas, supresión e indicadores', G_ALM, 'alarmas.vue', 1, 12, 0, 700, 560);
nodos.find(n => n.id === 'apm.40.tpl.alm').wires = [['apm.40.acc.alarmas']];
fn('apm.40.fsup', T40, 'Supresión de alarmas', '40_supresion.js', 1, 960, 560, [['apm.40.lo.bitsup']]);
linkOut('apm.40.lo.bitsup', T40, '→ Bitácora', IN_BIT, 1150, 560);
template('apm.40.tpl.tl', T40, 'Línea de tiempo del turno', G_TL, 'linea_tiempo.vue', 1, 8, 0, 480, 320);
template('apm.40.tpl.perd', T40, 'Pérdidas del turno', G_PERD, 'perdidas.vue', 1, 4, 0, 480, 400);
template('apm.40.tpl.acc', T40, 'Acciones del turno', G_TL, 'acciones_turno.vue', 2, 8, 0, 480, 480);
nodos.find(n => n.id === 'apm.40.tpl.acc').wires = [['apm.40.acc.turno']];
linkOut('apm.40.lo.turno', T40, '→ Acciones del turno', 'apm.50.in.accion', 700, 480);
template('apm.40.tpl.ritmo', T40, 'Ritmo de producción', G_PLAN, 'ritmo.vue', 1, 3, 0, 480, 440);
template('apm.40.tpl.oee', T40, 'OEE de la línea', G_OEE, 'oee.vue', 1, 4, 0, 470, 280);
linkIn(IN_OEE, T40, 'OEE acumulado (la página Turno ya no lo grafica: lo cuentan la línea de tiempo y las pérdidas)', 90, 300, []);
template('apm.40.tpl.nx', T40, 'Tarjeta NX', G_NX, 'tarjeta_sistema.vue', 1, 4, 0, 470, 80);
// Las tarjetas envían las órdenes (START/STOP y permisivo) a este router, que las reparte a la pestaña 30
add({ id: 'apm.40.faccion', type: 'function', z: T40, name: 'Acciones de las tarjetas',
      func: "// START/STOP llega como objeto {sis, cmd}; el permisivo, como booleano\nif (msg.payload && typeof msg.payload === 'object') return [msg, null];\nif (typeof msg.payload === 'boolean') return [null, msg];\nreturn null;",
      outputs: 2, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [], x: 700, y: 100,
      wires: [['apm.40.lo.cmd'], ['apm.40.lo.perm']] });
linkOut('apm.40.lo.cmd', T40, '→ Comandos', 'apm.30.in.cmd', 880, 80);
linkOut('apm.40.lo.perm', T40, '→ Permisivo', 'apm.30.in.permsw', 880, 120);
template('apm.40.tpl.abb', T40, 'Tarjeta ABB', G_ABB, 'tarjeta_sistema.vue', 1, 4, 0, 470, 120);
for (const id of ['apm.40.tpl.nx', 'apm.40.tpl.abb']) nodos.find(n => n.id === id).wires = [['apm.40.acc.tarjetas']];
// inicio de sesión: los botones de las tarjetas, la franja, el turno y la página Alarmas pasan por su control
linkOut('apm.40.lo.accbit', T40, '→ Bitácora', IN_BIT, 1150, 620);
linkOut('apm.40.lo.accpan', T40, '→ Panel', IN_RENDER, 1150, 660);
control('apm.40.acc.tarjetas', T40, 'tarjetas', 960, 620, ['apm.40.faccion'], 'apm.40.lo.accbit', 'apm.40.lo.accpan');
control('apm.40.acc.franja', T40, 'franja', 960, 660, ['apm.40.lo.sol'], 'apm.40.lo.accbit', 'apm.40.lo.accpan');
control('apm.40.acc.turno', T40, 'turno', 960, 700, ['apm.40.lo.turno'], 'apm.40.lo.accbit', 'apm.40.lo.accpan');
control('apm.40.acc.alarmas', T40, 'franja', 960, 740, ['apm.40.fsup', 'apm.40.lo.sol'], 'apm.40.lo.accbit', 'apm.40.lo.accpan');
linkOut('apm.40.lo.linea', T40, '→ La línea como una sola', 'apm.30.in.linea', 1150, 780);
control('apm.40.acc.linea', T40, 'linea', 960, 780, ['apm.40.lo.linea'], 'apm.40.lo.accbit', 'apm.40.lo.accpan');
template('apm.40.tpl.com', T40, 'Barra de comunicaciones', G_COM, 'barra_comunicaciones.vue', 1, 12, 0, 490, 160);
template('apm.40.tpl.com2', T40, 'Barra de comunicaciones (página 2)', G_COM2, 'barra_comunicaciones.vue', 1, 12, 0, 520, 180);
template('apm.40.tpl.com3', T40, 'Barra de comunicaciones (página 3)', G_COM3, 'barra_comunicaciones.vue', 1, 12, 0, 520, 200);
template('apm.40.tpl.com4', T40, 'Barra de comunicaciones (página 4)', G_COM4, 'barra_comunicaciones.vue', 1, 12, 0, 520, 220);
for (const id of ['apm.40.tpl.com', 'apm.40.tpl.com2', 'apm.40.tpl.com3', 'apm.40.tpl.com4']) nodos.find(n => n.id === id).wires = [['apm.40.acc.franja']];
linkOut('apm.40.lo.sol', T40, '→ Decisión sobre la solicitud del MES', 'apm.60.in.resp', 700, 180);
template('apm.40.tpl.insp', T40, 'Inspección E18', G_INS, 'inspeccion.vue', 1, 12, 0, 480, 360);
template('apm.40.tpl.sin', T40, 'Sinóptico de la línea E16', G_SIN, 'sinoptico.vue', 1, 12, 0, 490, 200);
nodos.find(n => n.id === 'apm.40.tpl.sin').wires = [['apm.40.acc.linea']];
template('apm.40.tpl.kpi', T40, 'Indicadores del caso', G_KPI, 'indicadores.vue', 1, 4, 0, 480, 240);
// (la gráfica de real frente a plan se retiró: era una recta de punta a punta; ahora la tarjeta «Ritmo» muestra piezas por minuto)
linkIn(IN_PLAN, T40, 'Real frente al plan (sin gráfica)', 90, 400, []);
comment('apm.40.c3', T40, 'Bitácora y nota de operación', '', 180, 370);
linkIn(IN_BIT, T40, 'Bitácora', 80, 420, [['apm.40.fbit']]);
fn('apm.40.fbit', T40, 'Bitácora', '40_bitacora.js', 1, 240, 420, [['apm.40.tpl.bit']]);
template('apm.40.tpl.bit', T40, 'Bitácora de eventos', G_BIT, 'bitacora.vue', 1, 5, 0, 440, 460);
// Estilos globales: paleta y tipografía del rediseño (CSS para todo el dashboard)
add({ id: 'apm.40.css', type: 'ui-template', z: T40, group: '', page: '', ui: 'apm.ui.base', name: 'Estilos globales (paleta ISA-101)',
      order: 0, width: 0, height: 0, head: '', format: fs.readFileSync(path.join(__dirname, 'plantillas', 'estilos_globales.css'), 'utf8'),
      storeOutMessages: false, passthru: false, resendOnRefresh: false, templateScope: 'site:style', className: '',
      x: 160, y: 540, wires: [[]] });

// ───────────────────────── 50 · Cierre de turno (MES) ─────────────────────────
const T50 = tab('apm.t50', 'APM-SCADA · 50 Cierre de turno (MES)',
    'Cierre de turno: registro estructurado para el MES (MQTT apm/mes/turno, retenido), informe por correo\n' +
    '(correo.local.json) y página http://localhost:1881/informe/turno. Pide confirmación antes de cerrar.');
comment('apm.50.c1', T50, 'Ventana de cierre (responsable, trabajadores, observaciones) → registro del turno → MES (MQTT) + informe (correo y página) → turno nuevo', '', 420, 40);
// Acciones del turno (tarjeta de la página Turno): reiniciar · datos del turno · cerrar con responsable y observaciones
linkOut('apm.50.lo.pp', T50, '→ Paro programado', 'apm.60.in.pp', 560, 160);
linkIn('apm.50.in.accion', T50, 'Acciones del turno (reiniciar · datos · cerrar · paro programado)', 100, 100, [['apm.50.frut']]);
add({ id: 'apm.50.frut', type: 'function', z: T50, name: 'Reparto de acciones del turno',
      func: "// reiniciar → pestaña 20 · cerrar → cierre de turno (el payload trae responsable, trabajadores y observaciones) · datos → guardar\nif (msg.topic === 'reiniciar') return [{ topic: 'reiniciar', payload: 'reiniciar' }, null, null];\nif (msg.topic === 'cerrar') return [null, msg, null];\nif (msg.topic === 'datos') return [null, null, msg];\nif (msg.topic === 'paro_prog') return [null, null, null, msg];\nreturn null;",
      outputs: 4, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [], x: 330, y: 100,
      wires: [['apm.50.lo.reset'], ['apm.50.fcierre'], ['apm.50.fdatos'], ['apm.50.lo.pp']] });
fn('apm.50.fdatos', T50, 'Datos del turno (responsable y trabajadores)', '50_datos_turno.js', 2, 560, 100, [['apm.50.lo.bit'], ['apm.50.lo.render']]);
linkOut('apm.50.lo.render', T50, '→ Panel', IN_RENDER, 780, 100);
fn('apm.50.fcierre', T50, 'Cierre de turno (registro para el MES)', '50_cierre_turno.js', 4, 300, 200,
   [['apm.50.lo.bandeja', 'apm.50.fb2'], ['apm.50.fdoc'], ['apm.50.lo.bit'], ['apm.50.lo.reset']]);
linkOut('apm.50.lo.bandeja', T50, '→ Bandeja de salida al MES', 'apm.60.in.bandeja', 600, 160);
fn('apm.50.fb2', T50, 'Registro en B2MML (OperationsPerformance)', '50_b2mml.js', 1, 600, 80, [['apm.50.lo.bandejab2']]);
linkOut('apm.50.lo.bandejab2', T50, '→ Bandeja de salida al MES', 'apm.60.in.bandeja', 880, 80);
add({ id: 'apm.50.fdoc', type: 'function', z: T50, name: 'Documento de turno A4 + PDF (presentación)', func: P('50_documento_turno.js'),
      outputs: 2, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [], x: 600, y: 200,
      wires: [['apm.50.finf'], ['apm.50.lo.bit']] });
linkOut('apm.50.lo.reset', T50, '→ Reiniciar turno', 'apm.20.in.reset', 560, 260);
add({ id: 'apm.50.finf', type: 'function', z: T50, name: 'Correo con resumen y PDF adjunto (presentación)', func: P('50_informe_turno.js'),
      outputs: 2, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [], x: 830, y: 250,
      wires: [['apm.50.mail'], ['apm.50.lo.bit']] });
add({ id: 'apm.50.mail', type: 'e-mail', z: T50, name: '', dname: 'Correo del cierre de turno',
      server: CORREO && CORREO.servidor ? CORREO.servidor : 'smtp.gmail.com',
      port: String(CORREO && CORREO.puerto ? CORREO.puerto : 465),
      secure: CORREO && typeof CORREO.seguro === 'boolean' ? CORREO.seguro : true, tls: true,
      authtype: 'BASIC', saslformat: true, token: 'oauth2Response.access_token', x: 1100, y: 250, wires: [] });
add({ id: 'apm.50.st', type: 'status', z: T50, name: 'Estado del correo', scope: ['apm.50.mail'], x: 130, y: 320,
      wires: [['apm.50.fres']] });
add({ id: 'apm.50.fres', type: 'function', z: T50, name: 'Resultado del correo (presentación)', func: P('50_resultado_correo.js'),
      outputs: 1, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [], x: 360, y: 320, wires: [['apm.50.lo.bit']] });
linkOut('apm.50.lo.bit', T50, '→ Bitácora', IN_BIT, 820, 300);
comment('apm.50.c2', T50, 'Página del último informe: http://localhost:1881/informe/turno', '', 260, 400);
add({ id: 'apm.50.http', type: 'http in', z: T50, name: 'GET /informe/turno', url: '/informe/turno', method: 'get',
      upload: false, swaggerDoc: '', x: 140, y: 450, wires: [['apm.50.fhttp']] });
add({ id: 'apm.50.fhttp', type: 'function', z: T50, name: 'Página del informe (presentación)', func: P('50_pagina_informe.js'),
      outputs: 1, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [], x: 380, y: 450, wires: [['apm.50.resp']] });
add({ id: 'apm.50.resp', type: 'http response', z: T50, name: '', statusCode: '', headers: {}, x: 580, y: 450, wires: [] });
// Descargas y archivo: PDF del último turno (o de ?id=), registro JSON, historial de turnos y CSV
const descarga = (id, url, nombre, archivo, y) => {
    add({ id: 'apm.50.http.' + id, type: 'http in', z: T50, name: 'GET ' + url, url, method: 'get', upload: false, swaggerDoc: '', x: 140, y, wires: [['apm.50.f.' + id]] });
    add({ id: 'apm.50.f.' + id, type: 'function', z: T50, name: nombre, func: P(archivo), outputs: 1, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [], x: 380, y, wires: [['apm.50.r.' + id]] });
    add({ id: 'apm.50.r.' + id, type: 'http response', z: T50, name: '', statusCode: '', headers: {}, x: 580, y, wires: [] });
};
descarga('pdf', '/informe/turno.pdf', 'Descarga del PDF (presentación)', '50_descarga_pdf.js', 520);
descarga('json', '/informe/turno.json', 'Descarga del registro JSON (presentación)', '50_descarga_json.js', 580);
descarga('hist', '/informe/historial', 'Historial de turnos (presentación)', '50_historial_turnos.js', 640);
descarga('csv', '/informe/turnos.csv', 'Historial en CSV (presentación)', '50_historial_csv.js', 700);
descarga('b2mml', '/informe/turno.b2mml.xml', 'Descarga del registro en B2MML (presentación)', '50_descarga_b2mml.js', 760);

// ───────────────────────── 60 · MES → SCADA (aguas arriba) ─────────────────────────
const T60 = tab('apm.t60', 'APM-SCADA · 60 MES (aguas arriba)',
    'Enlace MES → SCADA: orden de producción (apm/mes/orden), solicitudes de acción (apm/mes/solicitud) y acuse del registro\n' +
    'de turno (apm/mes/turno/ack). El MES PIDE; el SCADA valida, aplica lo seguro, pide la decisión del operador y responde.\n' +
    'Reparto de decisiones: docs/Alcance_SCADA_vs_MES.md');
comment('apm.60.c1', T60, 'Orden de producción del MES → meta, ciclo ideal y límite de peso (con acuse al MES)', '', 360, 40);
mqttIn('apm.60.in.orden', T60, 'MES · orden de producción', 'apm/mes/orden', BROKER_MES, 150, 100, [['apm.60.forden']]);
fn('apm.60.forden', T60, 'Recibir orden del MES', '60_recibir_orden.js', 3, 400, 100, [['apm.60.fbandeja'], ['apm.60.lo.bit'], ['apm.60.lo.render']]);
comment('apm.60.c2', T60, 'Solicitud del MES (paro o cierre de turno): decide el operador en la franja del panel', '', 400, 190);
mqttIn('apm.60.in.sol', T60, 'MES · solicitud de acción', 'apm/mes/solicitud', BROKER_MES, 150, 240, [['apm.60.fsol']]);
fn('apm.60.fsol', T60, 'Recibir solicitud del MES', '60_recibir_solicitud.js', 3, 400, 240, [['apm.60.fbandeja'], ['apm.60.lo.bit'], ['apm.60.lo.render']]);
linkIn('apm.60.in.resp', T60, 'Decisión del operador (desde la franja)', 120, 330, [['apm.60.fresp', ...(SIN_SIM ? [] : ['apm.60.fauto']), 'apm.60.fpp']]);
fn('apm.60.fresp', T60, 'Responder solicitud del MES', '60_responder_solicitud.js', 5, 400, 330,
   [['apm.60.fbandeja'], ['apm.60.lo.bit'], ['apm.60.lo.render'], ['apm.60.lo.cmd'], ['apm.60.lo.cierre']]);
// El modo automático NO es parte del SCADA final: en una planta la línea no arranca sola. Solo existe al practicar con el
// simulador (--con-sim), para dejarlo corriendo y generar informes largos.
if (!SIN_SIM) {
    comment('apm.60.c5', T60, 'SOLO PRÁCTICA · modo automático de órdenes: deja la jornada simulada corriendo sola', '', 440, 700);
    inject('apm.60.autot', T60, 'Cada segundo', { topic: 'tick', repeat: 1, once: true, onceDelay: 5 }, 110, 740, [['apm.60.fauto']]);
    fn('apm.60.fauto', T60, 'Modo automático de órdenes (solo práctica)', '60_modo_automatico.js', 4, 400, 740,
       [['apm.60.lo.cmd'], ['apm.60.lo.bit'], ['apm.60.lo.render'], ['apm.60.fresp']]);
}
comment('apm.60.c7', T60, 'Paros programados (CIP, cambio, mantenimiento, descansos): del operador o del MES; no cuentan en el OEE', '', 420, 940);
mqttIn('apm.60.in.paro', T60, 'MES · paro programado', 'apm/mes/paro', BROKER_MES, 150, 980, [['apm.60.fpp']]);
// Programa de órdenes en B2MML (OperationsSchedule): filtro → lector de XML → órdenes, por la misma puerta que las JSON
comment('apm.60.c.b2', T60, 'Programa de órdenes del MES en B2MML (ISA-95 en XML)', '', 250, 1120);
mqttIn('apm.60.in.b2mml', T60, 'MES · programa B2MML', 'apm/mes/b2mml/programa', BROKER_MES, 150, 1180, [['apm.60.fb2pre']]);
fn('apm.60.fb2pre', T60, 'Filtro del documento', '60_b2mml_entrada.js', 3, 390, 1180, [['apm.60.xml'], ['apm.60.fbandeja'], ['apm.60.lo.bit']]);
add({ id: 'apm.60.xml', type: 'xml', z: T60, name: 'Leer XML', property: 'payload', attr: '', chr: '', x: 610, y: 1180, wires: [['apm.60.fb2prog']] });
add({ id: 'apm.60.catchxml', type: 'catch', z: T60, name: 'XML mal formado', scope: ['apm.60.xml'], uncaught: false, x: 610, y: 1240, wires: [['apm.60.fb2prog']] });
fn('apm.60.fb2prog', T60, 'Programa B2MML → órdenes', '60_b2mml_programa.js', 3, 830, 1180, [['apm.60.forden'], ['apm.60.fbandeja'], ['apm.60.lo.bit']]);
linkIn('apm.60.in.pp', T60, 'Paro programado (desde el panel)', 120, 1020, [['apm.60.fpp']]);
inject('apm.60.ppt', T60, 'Cada segundo', { topic: 'tick', repeat: 1, once: true, onceDelay: 5 }, 110, 1060, [['apm.60.fpp']]);
fn('apm.60.fpp', T60, 'Paros programados', '60_paros_programados.js', 3, 400, 1000, [['apm.60.fbandeja'], ['apm.60.lo.bit'], ['apm.60.lo.render']]);
comment('apm.60.c6', T60, 'Cola de órdenes: cuando la vigente se cierra pasa a ejecución la siguiente (por prioridad y llegada)', '', 440, 820);
inject('apm.60.colat', T60, 'Cada segundo', { repeat: 1, once: true, onceDelay: 5 }, 110, 860, [['apm.60.fcola']]);
fn('apm.60.fcola', T60, 'Cola de órdenes', '60_cola_ordenes.js', 3, 400, 860, [['apm.60.fbandeja'], ['apm.60.lo.bit'], ['apm.60.lo.render']]);
inject('apm.60.vence', T60, 'Cada 10 s', { repeat: 10, once: true, onceDelay: 5 }, 110, 420, [['apm.60.fvence']]);
fn('apm.60.fvence', T60, 'Vencer solicitudes sin respuesta', '60_vencer_solicitud.js', 3, 400, 420, [['apm.60.fbandeja'], ['apm.60.lo.bit'], ['apm.60.lo.render']]);
comment('apm.60.c4', T60, 'Avance de la orden (cada 1 s): lotes, orden cumplida y aviso al operador', '', 380, 600);
inject('apm.60.avance', T60, 'Cada segundo', { repeat: 1, once: true, onceDelay: 4 }, 110, 640, [['apm.60.favance']]);
fn('apm.60.favance', T60, 'Avance de la orden y de sus lotes', '60_avance_orden.js', 3, 400, 640, [['apm.60.fbandeja'], ['apm.60.lo.bit'], ['apm.60.lo.render']]);
comment('apm.60.c3', T60, 'Acuse de recibo del registro de turno', '', 330, 490);
mqttIn('apm.60.in.ack', T60, 'MES · acuse del registro de turno', 'apm/mes/turno/ack', BROKER_MES, 150, 530, [['apm.60.fack']]);
fn('apm.60.fack', T60, 'Recibir acuse del MES', '60_recibir_ack.js', 2, 400, 530, [['apm.60.lo.bit'], ['apm.60.lo.render']]);
mqttOut('apm.60.out', T60, 'Al MES · QoS 1', BROKER_MES, { qos: '1', retain: '' }, 960, 200);
if (POR_INTERNET) {
    add({ id: 'apm.60.st', type: 'status', z: T60, name: 'Estado del broker del MES', scope: ['apm.60.in.orden'], x: 160, y: 1300, wires: [['apm.60.fbrkmes']] });
    fn('apm.60.fbrkmes', T60, 'Estado del broker del MES', '10_estado_broker_mes.js', 1, 440, 1300, [['apm.60.lo.bit']]);
}
// Todo lo que va al MES pasa por aquí: el informe de turno y el cierre de orden se guardan si no hay broker
linkIn('apm.60.in.bandeja', T60, 'Informe de turno (JSON y B2MML)', 620, 140, [['apm.60.fbandeja']]);
inject('apm.60.bandejat', T60, 'Cada segundo', { topic: 'bandeja.tick', repeat: 1, once: true, onceDelay: 5 }, 620, 60, [['apm.60.fbandeja']]);
fn('apm.60.fbandeja', T60, 'Bandeja de salida al MES', '50_bandeja_mes.js', 2, 740, 200, [['apm.60.out'], ['apm.60.lo.bit']]);
linkOut('apm.60.lo.bit', T60, '→ Bitácora', IN_BIT, 720, 280);
linkOut('apm.60.lo.render', T60, '→ Panel', IN_RENDER, 720, 320);
linkOut('apm.60.lo.cmd', T60, '→ Comandos (STOP)', 'apm.30.in.cmd', 720, 360);
linkOut('apm.60.lo.cierre', T60, '→ Cierre de turno', 'apm.50.in.cierre', 720, 400);
linkIn('apm.50.in.cierre', T50, 'Cierre pedido por el MES (aceptado por el operador)', 120, 150, [['apm.50.fcierre']]);

// ───────────────────────── 90 · Simulador de P1 y P2 ─────────────────────────
const T90 = tab('apm.t90', 'APM-SCADA · 90 SIMULADOR (desactivar en la demo)',
    'Imita a P1 y P2 para desarrollar el SCADA sin ellos. Usa sus propios clientes MQTT con LWT.\nEn la demo real: desactivar esta pestaña, desplegar y ejecutar «Limpiar retenidos» en 00.',
    SIN_SIM);
const SIM_NX = broker('apm.sim.brk.nx', 'apm-sim-p1', '', T90);   // P1 real no publica nacimiento ni LWT: el simulador tampoco
const SIM_ABB = broker('apm.sim.brk.abb', 'apm-sim-p2', 'apm/abb/online', T90);
comment('apm.90.c1', T90, 'SIMULADOR · no forma parte de la entrega en funcionamiento', '', 250, 40);
inject('apm.90.ini', T90, 'Inicio', { topic: 'inicio', once: true, onceDelay: 1.5 }, 110, 100, [['apm.90.fnx', 'apm.90.fabb']]);
inject('apm.90.tick', T90, 'Reloj 1 s (P2)', { topic: 'tick', repeat: 1, once: true, onceDelay: 2 }, 120, 140, [['apm.90.fabb']]);
inject('apm.90.tick2', T90, 'Reloj 0,5 s (P1)', { topic: 'tick', repeat: 0.5, once: true, onceDelay: 2 }, 130, 180, [['apm.90.fnx']]);
mqttIn('apm.90.in.nx', T90, 'integramotion5/linea/cmd', 'integramotion5/linea/cmd', SIM_NX, 160, 230, [['apm.90.fnx']]);
fn('apm.90.fnx', T90, 'Simulador P1 · PLC de la línea (estado, inspección, órdenes)', '90_sim_nx.js', 1, 400, 200, [['apm.90.out.nx']]);
mqttIn('apm.90.in.nxcfg', T90, 'apm/nx/config (datos de la orden)', 'apm/nx/config', SIM_NX, 160, 260, [['apm.90.fnx']]);
mqttOut('apm.90.out.nx', T90, 'como P1', SIM_NX, {}, 580, 200);
mqttIn('apm.90.in.abb', T90, 'apm/abb/cmd', 'apm/abb/cmd', SIM_ABB, 120, 360, [['apm.90.fabb']]);
mqttIn('apm.90.in.abbtoma', T90, 'robot/start de P1 (inicio de ciclo de carga)', 'integramotion5/robot/start', SIM_ABB, 190, 320, [['apm.90.fabb']]);
inject('apm.90.fallaabb', T90, 'Abrir puerta de la celda (falla)', { topic: 'falla' }, 170, 400, [['apm.90.fabb']]);
inject('apm.90.resetabb', T90, 'Reset ABB', { topic: 'reset' }, 110, 440, [['apm.90.fabb']]);
fn('apm.90.fabb', T90, 'Simulador P2 · robot IRB 360', '90_sim_abb.js', 1, 400, 360, [['apm.90.out.abb']]);
mqttIn('apm.90.in.abbcfg', T90, 'apm/abb/config (datos de la orden)', 'apm/abb/config', SIM_ABB, 160, 480, [['apm.90.fabb']]);
mqttOut('apm.90.out.abb', T90, 'como P2', SIM_ABB, {}, 620, 360);

// MES simulado: orden, solicitudes y acuse del registro de turno
const SIM_MES = broker('apm.sim.brk.mes', 'apm-sim-mes', '', T90);
comment('apm.90.c2', T90, 'MES simulado: pulsa los inject para enviar una orden o una solicitud', '', 250, 500);
inject('apm.90.mes.orden', T90, 'MES · enviar orden de 2 lotes (40 piezas)', { topic: 'orden' }, 150, 540, [['apm.90.fmes']]);
inject('apm.90.mes.corta', T90, 'MES · orden corta (1 lote de 3 piezas)', { topic: 'orden_corta' }, 160, 520, [['apm.90.fmes']]);
inject('apm.90.mes.cola', T90, 'MES · orden en COLA (1 lote de 3 piezas, detrás de la vigente)', { topic: 'orden_cola' }, 190, 600, [['apm.90.fmes']]);
inject('apm.90.mes.pp', T90, 'MES · paro programado de 2 min (lavado)', { topic: 'paro_programado' }, 160, 660, [['apm.90.fmes']]);
inject('apm.90.mes.b2mml', T90, 'MES · programa en B2MML (2 órdenes)', { topic: 'programa_b2mml' }, 160, 700, [['apm.90.fmes']]);
inject('apm.90.mes.mala', T90, 'MES · orden de 150 piezas (no es múltiplo de lote)', { topic: 'orden_mala' }, 190, 560, [['apm.90.fmes']]);
inject('apm.90.mes.paro', T90, 'MES · solicitar PARO', { topic: 'paro' }, 120, 580, [['apm.90.fmes']]);
inject('apm.90.mes.cierre', T90, 'MES · solicitar CIERRE de turno', { topic: 'cierre' }, 150, 620, [['apm.90.fmes']]);
mqttIn('apm.90.in.mes', T90, 'apm/mes/turno (para acusar recibo)', 'apm/mes/turno', SIM_MES, 150, 660, [['apm.90.fmes']]);
inject('apm.90.mes.escenario', T90, 'MES · ESCENARIO COMPLETO (órdenes, paro, cierre de orden, cierre de turno)', { topic: 'escenario' }, 200, 500, [['apm.90.fmes']]);
mqttIn('apm.90.in.mesestado', T90, 'apm/mes/orden/estado (el MES oye sus órdenes)', 'apm/mes/orden/estado', SIM_MES, 190, 700, [['apm.90.fmes']]);
fn('apm.90.fmes', T90, 'Simulador del MES (órdenes, solicitudes, acuse y escenario)', '90_sim_mes.js', 3, 440, 580, [['apm.90.out.mes'], ['apm.90.lo.resp'], ['apm.90.lo.cmd']]);
linkOut('apm.90.lo.resp', T90, '→ Decisión del operador simulado', 'apm.60.in.resp', 700, 620);
linkOut('apm.90.lo.cmd', T90, '→ START del operador simulado', 'apm.30.in.cmd', 700, 660);
mqttOut('apm.90.out.mes', T90, 'como el MES', SIM_MES, { qos: '1', retain: '' }, 700, 580);
comment('apm.90.c3', T90, 'JORNADA SIMULADA: se maneja desde la página «Simulador» del panel', '', 260, 780);
inject('apm.90.jt', T90, 'Reloj de la jornada (1 s)', { topic: 'tick', repeat: 1, once: true, onceDelay: 4 }, 130, 840, [['apm.90.fjor']]);
fn('apm.90.fjor', T90, 'Jornada simulada y operador simulado', '90_sim_jornada.js', 8, 420, 860,
   [['apm.90.out.mes'], ['apm.90.lo.resp'], ['apm.90.lo.linea'], ['apm.90.fnx'], ['apm.90.fabb'], ['apm.90.lo.pp'], ['apm.90.lo.bit'], SIN_SIM ? [] : ['apm.90.tpl.sim']]);
linkOut('apm.90.lo.linea', T90, '→ La línea como una sola', 'apm.30.in.linea', 700, 880);
linkOut('apm.90.lo.pp', T90, '→ Paro programado', 'apm.60.in.pp', 700, 920);
linkOut('apm.90.lo.bit', T90, '→ Bitácora', IN_BIT, 700, 960);
if (!SIN_SIM) {
    // pestaña «Simulador» del panel: no se genera en modo real, así que no llega a la entrega
    const P_SIM = pagina('apm.ui.page5', 'Lácteos Fúquene · Simulador', '/simulador', 'test-tube', 5);
    const G_COM5 = grupo('apm.g.com5', 'Comunicaciones y alarmas', P_SIM, 12, 1, false, 'apm-grupo-barra');
    const G_SIM = grupo('apm.g.sim', 'Simulador de la planta', P_SIM, 12, 2, false);
    template('apm.40.tpl.com5', T40, 'Barra de comunicaciones (simulador)', G_COM5, 'barra_comunicaciones.vue', 1, 12, 0, 520, 240);
    const barra5 = nodos.find(n => n.id === 'apm.40.tpl.com5');
    barra5.wires = [['apm.40.acc.franja']]; barra5.storeOutMessages = false;
    nodos.find(n => n.id === 'apm.40.frender').wires[2].push('apm.40.tpl.com5');
    template('apm.90.tpl.sim', T90, 'Página del simulador', G_SIM, 'simulador.vue', 1, 12, 0, 700, 860);
    const sim = nodos.find(n => n.id === 'apm.90.tpl.sim');
    sim.wires = [['apm.90.fjor']]; sim.storeOutMessages = false;
}

// Las tarjetas con botones envían mensajes: no deben guardarlos como «estado» (volverían a llegarles como si fueran datos del panel)
for (const id of ['apm.40.tpl.nx', 'apm.40.tpl.abb', 'apm.40.tpl.sin', 'apm.40.tpl.com', 'apm.40.tpl.com2', 'apm.40.tpl.com3', 'apm.40.tpl.com4', 'apm.40.tpl.acc', 'apm.40.tpl.alm']) nodos.find(n => n.id === id).storeOutMessages = false;

if (POR_INTERNET) {
    const ini = nodos.find((n) => n.id === 'apm.00.fini');
    if (!ini.initialize.includes('brokerInternet: null,')) throw new Error('no encuentro dónde marcar el modo por internet');
    ini.initialize = ini.initialize.replace('brokerInternet: null,', 'brokerInternet: ' + JSON.stringify(INTERNET.host) + ',');
}

if (!SIN_SIM) {
    const ini = nodos.find((n) => n.id === 'apm.00.fini');
    if (!ini.initialize.includes('modoAutomatico: false,')) throw new Error('no encuentro dónde habilitar el modo automático de práctica');
    ini.initialize = ini.initialize.replace('modoAutomatico: false,', 'modoAutomatico: true,');
}

// ───────────────────────── resolver enlaces y validar ─────────────────────────
const porId = new Map(nodos.map(n => [n.id, n]));
if (porId.size !== nodos.length) throw new Error('ids duplicados');
for (const [salida, destino] of enlaces) {
    const li = porId.get(destino);
    if (!li || li.type !== 'link in') throw new Error(`link out ${salida} → destino inexistente ${destino}`);
    li.links.push(salida);
}
for (const n of nodos) {
    for (const puerto of (n.wires || [])) for (const d of puerto) {
        if (!porId.has(d)) throw new Error(`${n.id} conecta con un nodo inexistente: ${d}`);
    }
    if (n.type === 'function' && (n.wires || []).length !== n.outputs) {
        throw new Error(`${n.id}: ${n.outputs} salidas declaradas, ${n.wires.length} cableadas`);
    }
}

const destino = path.join(RAIZ, 'node-red', 'flows.json');
fs.writeFileSync(destino, JSON.stringify(nodos, null, 4) + '\n');
console.log(`flows.json: ${nodos.length} nodos · ${nodos.filter(n => n.type === 'tab').length} pestañas · simulador ${SIN_SIM ? 'DESACTIVADO' : 'activo'}`);

// Credenciales → node-red/flows_cred.json (fuera de Git; sin cifrar: credentialSecret false). No se imprimen:
// solo se informa qué quedó configurado.
//   · correo: de correo.local.json
//   · broker: de mqtt.local.json, que escribe scripts/asegurar_broker.ps1. Con «activo», el SCADA entra con su usuario
//     y los tres clientes del simulador con el de quien imitan; sin él, se conectan sin usuario.
const rutaCred = path.join(RAIZ, 'node-red', 'flows_cred.json');
let cred = {};
try { cred = JSON.parse(fs.readFileSync(rutaCred, 'utf8')); } catch (e) { cred = {}; }
// por internet, las claves del broker de este PC NUNCA se mandan al broker público
const CLIENTES = { [POR_INTERNET ? 'apm.broker.mes' : 'apm.broker']: 'scada', 'apm.sim.brk.nx': 'p1', 'apm.sim.brk.abb': 'p2', 'apm.sim.brk.mes': 'mes' };
let MQTT = null;
try { MQTT = JSON.parse(fs.readFileSync(process.env.APM_CLAVES_MQTT || path.join(RAIZ, 'mqtt.local.json'), 'utf8').replace(/^\uFEFF/, '')); } catch (e) {
    if (e.code !== 'ENOENT') throw new Error('mqtt.local.json no se entiende: ' + e.message);
}
const conClaves = !!(MQTT && MQTT.activo);
if (conClaves) {
    const faltan = Object.values(CLIENTES).filter((u) => !(MQTT.usuarios && MQTT.usuarios[u]));
    if (faltan.length) throw new Error('mqtt.local.json está activo pero le faltan claves: ' + faltan.join(', '));
}
if (cred.$) {
    console.log('credenciales: flows_cred.json está cifrado; no se modifica (configura correo y broker en el editor)');
} else {
    const antes = JSON.stringify(cred);
    delete cred[POR_INTERNET ? 'apm.broker' : 'apm.broker.mes'];
    for (const [nodo, usuario] of Object.entries(CLIENTES)) {
        if (conClaves) cred[nodo] = { user: usuario, password: String(MQTT.usuarios[usuario]) };
        else delete cred[nodo];
    }
    if (CORREO_OK) cred['apm.50.mail'] = { userid: String(CORREO.usuario).trim(), password: String(CORREO.contrasena).replace(/\s+/g, '') };
    if (JSON.stringify(cred) !== antes) fs.writeFileSync(rutaCred, JSON.stringify(cred, null, 4) + '\n');
    console.log(CORREO_OK ? 'correo: configurado (correo.local.json)' : 'correo: sin configurar · el informe queda en /informe/turno (ver correo.ejemplo.json)');
    console.log(conClaves ? 'broker: con usuario y contraseña (mqtt.local.json)' : 'broker: sin usuario');
    if (POR_INTERNET) console.log('POR INTERNET: equipos en ' + INTERNET.host + ':' + INTERNET.puerto + ' (público, sin clave) · MES en este PC');
}
