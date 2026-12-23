// Arma p2/flujo_ejemplo_P2.json (el flujo que P2 importa en su Node-RED) a partir de p2/puente_p2.js.
// Solo usa nodos que vienen con Node-RED: no hay que instalar nada. Uso: node p2/generar_flujo_p2.js
'use strict';
const fs = require('fs');
const path = require('path');
const puente = fs.readFileSync(path.join(__dirname, 'puente_p2.js'), 'utf8').replace(/\r\n/g, '\n');

const Z = 'p2apm.tab', BROKER = 'p2apm.broker', PUENTE = 'p2apm.puente';
const nodos = [];
const add = (n) => { nodos.push(n); return n; };
add({ id: Z, type: 'tab', label: 'P2 · Robot ABB → SCADA', disabled: false, env: [],
      info: 'Puente entre el robot ABB (P2) y el SCADA del Portátil 3.\n\n1. Doble clic en cualquier nodo morado > lápiz del broker > Server: la IP del Portátil 3.\n2. Desplegar y probar con «ENSAYO · encender».\n3. Apagar el ensayo y conectar las lecturas y las órdenes del robot.\n\nDetalle: LEEME_P2.md' });
add({ id: BROKER, type: 'mqtt-broker', name: 'SCADA · Portátil 3 (poner su IP)', broker: 'IP_DEL_PORTATIL_3', port: '1883', clientid: '', autoConnect: true,
      usetls: false, protocolVersion: '4', keepalive: '15', cleansession: true, autoUnsubscribe: true,
      birthTopic: 'apm/abb/online', birthQos: '1', birthRetain: 'true', birthPayload: '1', birthMsg: {},
      closeTopic: 'apm/abb/online', closeQos: '1', closeRetain: 'true', closePayload: '0', closeMsg: {},
      willTopic: 'apm/abb/online', willQos: '1', willRetain: 'true', willPayload: '0', willMsg: {}, userProps: '', sessionExpiry: '' });
const nota = (id, name, x, y, info) => add({ id, type: 'comment', z: Z, name, info: info || '', x, y, wires: [] });
const inject = (id, name, topic, payload, tipo, x, y, extra) => add(Object.assign({ id, type: 'inject', z: Z, name,
    props: [{ p: 'payload' }, { p: 'topic', vt: 'str' }], repeat: '', crontab: '', once: false, onceDelay: 0.1, topic, payload, payloadType: tipo, x, y, wires: [[PUENTE]] }, extra || {}));
const mqttIn = (id, name, topic, x, y) => add({ id, type: 'mqtt in', z: Z, name, topic, qos: '1', datatype: 'auto-detect', broker: BROKER, nl: false, rap: true, rh: 0, inputs: 0, x, y, wires: [[PUENTE]] });
const destino = (id, name, x, y) => add({ id, type: 'debug', z: Z, name, active: true, tosidebar: true, console: false, tostatus: false, complete: 'payload', targetType: 'msg', statusVal: '', statusType: 'auto', x, y, wires: [] });

nota('p2apm.c.scada', 'Del SCADA y de P1 (ya conectado)', 190, 40);
mqttIn('p2apm.in.cmd', 'START / STOP del SCADA', 'apm/abb/cmd', 180, 80);
mqttIn('p2apm.in.start', 'P1 pide cargar una pieza', 'integramotion5/robot/start', 190, 120);
mqttIn('p2apm.in.cfg', 'Datos de la orden (producto y lote)', 'apm/abb/config', 220, 200);
inject('p2apm.tick', 'Cada segundo', 'tick', '', 'date', 150, 160, { repeat: '1', once: true, onceDelay: 1 });

nota('p2apm.c.ensayo', 'ENSAYO: robot inventado para probar la conexión (no mueve el real)', 290, 220);
inject('p2apm.ens.on', 'ENSAYO · encender', 'ensayo', 'true', 'bool', 170, 260);
inject('p2apm.ens.off', 'ENSAYO · apagar', 'ensayo', 'false', 'bool', 160, 300);

nota('p2apm.c.leer', '① CONECTAR AQUÍ lo que se LEE del robot (leer cada 1 s)', 260, 360,
    'Conecte la salida de cada lectura (el valor en msg.payload) al nodo con su nombre. Lo mínimo: «programa» (o «estado») y «piezas_cargadas» (o «carga_ok»). Lo que no tenga, déjelo sin conectar.');
const LECTURAS = [
    ['estado', 'estado  (EN_MARCHA / DETENIDO / FALLA)'], ['programa', 'programa  (RAPID corriendo: true/false)'], ['falla', 'falla  (puerta, paro de emergencia: true/false)'],
    ['piezas_cargadas', 'piezas_cargadas  (contador)'], ['tomas_fallidas', 'tomas_fallidas  (contador)'], ['carga_ok', 'carga_ok  (señal, si no hay contador)'],
    ['carga_fallida', 'carga_fallida  (señal)'], ['pieza_tomada', 'pieza_tomada  (true/false)'], ['cavidad_llena', 'cavidad_llena  (true/false)'],
    ['producto_robot', 'producto_robot  (programa cargado: Q1 / Q2)']];
LECTURAS.forEach(([topic, name], i) => add({ id: 'p2apm.leer.' + topic, type: 'change', z: Z, name,
    rules: [{ t: 'set', p: 'topic', pt: 'msg', to: topic, tot: 'str' }], action: '', property: '', from: '', to: '', reg: false, x: 240, y: 400 + i * 40, wires: [[PUENTE]] }));

add({ id: PUENTE, type: 'function', z: Z, name: 'Puente P2 ↔ SCADA (no tocar)', func: puente, outputs: 5, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [],
      x: 590, y: 160, wires: [['p2apm.out'], ['p2apm.arrancar'], ['p2apm.detener'], ['p2apm.cargar'], ['p2apm.producto']] });
add({ id: 'p2apm.out', type: 'mqtt out', z: Z, name: 'Hacia el SCADA', topic: '', qos: '', retain: '', respTopic: '', contentType: '', userProps: '', correl: '', expiry: '', broker: BROKER, x: 880, y: 80, wires: [] });

nota('p2apm.c.ordenar', '② CONECTAR AQUÍ lo que se le ORDENA al robot', 920, 170,
    'Junto a cada nodo verde, conecte su nodo de escritura al robot desde la MISMA salida del puente. Los nodos verdes solo muestran la orden en el panel de depuración.\nEl STOP del SCADA es operativo: las seguridades de la celda deben funcionar sin el SCADA.');
destino('p2apm.arrancar', 'ARRANCAR el robot', 890, 210);
destino('p2apm.detener', 'DETENER el robot', 890, 260);
destino('p2apm.cargar', 'CARGAR la pieza (arrancar la rutina)', 940, 310);
destino('p2apm.producto', 'PRODUCTO de la orden (cargar su programa)', 960, 360);

const salida = path.join(__dirname, 'flujo_ejemplo_P2.json');
fs.writeFileSync(salida, JSON.stringify(nodos, null, 4) + '\n');
console.log(`p2/flujo_ejemplo_P2.json: ${nodos.length} nodos`);
