// TRADUCTOR de P1 · estado de la línea.
// P1 YA publica un JSON con el estado del PLC en integramotion5/linea/estado: el SCADA aprende sus
// nombres y los traduce al modelo interno, así P1 no cambia nada. Cada mensaje de P1 se convierte en
// los tags del modelo (los mismos que usa el resto del SCADA) y en el estado de la línea.
//
//   Auto                     → estado  EN_MARCHA / DETENIDO
//   BT01_Run                 → banda (banda de entrada)        BT02_Run → transferencia
//   PE01_Detect              → pieza_en_toma (sensor de la zona de toma; informativo: al robot lo arranca robot/start)
//   R0–R9 · S0–S4 · I0–I5    → paso activo del Grafcet del robot, la termoformadora E16 y la inspección E18
//   Count_Pick               → piezas_tomadas    Count_OK → conformes    Count_Reject → rechazadas
//   Reject_Req               → rechazo_pendiente
//
// Los bits sueltos de los Grafcet no se reenvían (llenarían la tarjeta): se reduce cada uno a su paso activo.
// Las descripciones de los pasos vienen del SCADA de referencia de P1: confirmar con él.
// Salida: 1 mensajes internos hacia el modelo (mismo formato que «Normalizar»)
const d = msg.payload;
const cfg = global.get('config');
if (!cfg) return null;
if (!d || typeof d !== 'object' || Array.isArray(d)) {
    node.status({ fill: 'red', shape: 'ring', text: 'el mensaje de P1 no es un objeto JSON' });
    return null;
}
const M = cfg.mapa.nx;
const ts = Date.now();
const bit = (v) => v === true || v === 1 || v === '1' || v === 'true';
const hay = (k) => Object.prototype.hasOwnProperty.call(d, k);
const numero = (k) => (hay(k) && d[k] !== '' && d[k] !== null && Number.isFinite(Number(d[k]))) ? Number(d[k]) : null;
const familia = (pref, n) => { for (let i = 0; i <= n; i++) if (hay(pref + i)) return true; return false; };
const paso = (pref, n) => { for (let i = 0; i <= n; i++) if (bit(d[pref + i])) return pref + i; return null; };

const DESC = {
    R0: 'Reposo', R1: 'Espera pieza', R2: 'Baja', R3: 'Agarra', R4: 'Sube', R5: 'Traslada',
    R6: 'Baja molde', R7: 'Suelta', R8: 'Sube', R9: 'Regresa',
    S0: 'Reposo', S1: 'Molde avanza', S2: 'Baja sello', S3: 'Sube sello', S4: 'Descarga',
    I0: 'Reposo', I1: 'Transporta', I2: 'Decide', I3: 'Cil. sale', I4: 'Cil. vuelve', I5: 'Deja pasar'
};

const sal = [];
// Si el broker entrega el estado que tenía guardado (retenido), se marca: no prueba que P1 esté vivo
const guardado = msg.retain === true ? { guardado: true } : {};
const tag = (nombre, valor) => sal.push({ payload: { sis: 'nx', clase: 'tag', nombre, valor, ts, ...guardado } });

if (hay('BT01_Run')) tag(M.banda, bit(d.BT01_Run));
if (hay('PE01_Detect')) tag(M.piezaEnToma, bit(d.PE01_Detect));
if (hay('BT02_Run')) tag(M.transferencia, bit(d.BT02_Run));

for (const [pref, n, nombre] of [['R', 9, M.pasoRobot], ['S', 4, M.pasoE16], ['I', 5, M.pasoE18]]) {
    if (!familia(pref, n)) continue;
    const p = paso(pref, n);
    tag(nombre, p ? `${p} · ${DESC[p]}` : '—');
}

for (const [campo, nombre] of [['Count_Pick', M.cargadas], ['Count_OK', M.conformes], ['Count_Reject', M.rechazadas]]) {
    const v = numero(campo);
    if (v !== null) tag(nombre, v);
}
if (hay('Reject_Req')) tag(M.rechazoPendiente, bit(d.Reject_Req));

if (hay('Auto')) {
    sal.push({ payload: { sis: 'nx', clase: 'estado', valor: bit(d.Auto) ? 'EN_MARCHA' : 'DETENIDO', crudo: d.Auto, ts, ...guardado } });
}

if (!sal.length) {
    node.status({ fill: 'yellow', shape: 'ring', text: 'P1 publicó, pero sin ningún campo conocido' });
    return null;
}
node.status({ fill: 'green', shape: 'dot', text: `P1 · ${sal.length} datos · Auto ${hay('Auto') ? (bit(d.Auto) ? 'sí' : 'no') : '—'}` });
return [sal];
