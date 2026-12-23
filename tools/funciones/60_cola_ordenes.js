// COLA DE ÓRDENES (cada 1 s). El MES puede mandar varias órdenes seguidas con «cola»: true (y, si quiere, «prioridad» 1–9,
// 1 = la más urgente): quedan en espera en orden de prioridad y de llegada. Cuando la orden vigente se cierra (despachada, retirada
// o reemplazada) pasa a ejecución la siguiente: aplica entonces su ciclo ideal y su peso mínimo, igual que una orden recién llegada.
// Con el modo automático, una orden que se cumple con otra esperando se despacha y la línea SIGUE sin parar, salvo que la
// siguiente aún no tenga su hora o sea de OTRO PRODUCTO: entonces se detiene.
// ESTADO DE LA COLA (retenido en apm/mes/orden/cola). Cambia por muchos caminos (orden que entra directo, cierre, retiro,
// reemplazo): en vez de avisar desde cada uno, aquí se compara cada segundo con lo último publicado. También se publica al
// arrancar y al recuperar el broker, para que no quede retenido lo de antes.
// Salidas: 1 MQTT hacia el MES (acuse ACTIVADA y estado de la cola) · 2 bitácora · 3 refrescar panel
const scada = global.get('scada');
const cfg = global.get('config');
if (!scada || !cfg) return null;
const ahora = Date.now();
const iso = (t) => t ? new Date(t).toISOString() : null;
const miles = (x) => Number(x).toLocaleString('es-CO');
const lista = () => (scada.cola || []).map((x, i) => ({ id: x.id, posicion: i + 1, meta_piezas: x.meta, prioridad: x.prioridad }));
const vigente = () => scada.orden ? scada.orden.id : null;
const firma = () => JSON.stringify([vigente(), lista()]);
const mensajeCola = () => ({ topic: 'apm/mes/orden/cola', retain: true, qos: 1, payload: { ts: iso(ahora), vigente: vigente(), cola: lista() } });
const brokerDelMes = scada.brokerMes || scada.broker;
const conectado = !!(brokerDelMes && brokerDelMes.conectado);
const volvio = conectado && !scada.colaConectado;
scada.colaConectado = conectado;

if (scada.orden || !scada.cola || !scada.cola.length) {
    if (!conectado || (!volvio && scada.colaFirma === firma())) { global.set('scada', scada); return null; }
    scada.colaFirma = firma();
    global.set('scada', scada);
    return [mensajeCola(), null, null];
}
const sig = scada.cola.shift();
const avisos = (sig.avisos || []).slice();
let pendienteCiclo = null;

// ciclo ideal: solo al empezar un turno
if (sig.cicloIdeal !== null && sig.cicloIdeal !== undefined && sig.cicloIdeal !== cfg.caso.cicloMetaS) {
    const edad = scada.oee && scada.oee.inicio ? ahora - scada.oee.inicio : 0;
    if (edad < 60000) { cfg.caso.cicloMetaS = sig.cicloIdeal; global.set('config', cfg); }
    else {
        pendienteCiclo = sig.cicloIdeal;
        avisos.push(`el ciclo ideal de ${sig.cicloIdeal} s aplica desde el próximo turno (no se cambia la base del OEE a mitad de turno)`);
    }
}
// límite de peso: se muestra el del MES; el rechazo lo decide la inspección de la línea
if (sig.pesoMin !== null && sig.pesoMin !== undefined) {
    cfg.inspeccion.minimoG = sig.pesoMin; global.set('config', cfg);
    const p1 = scada.insp ? scada.insp.minimoP1 : null;
    if (typeof p1 === 'number' && p1 !== sig.pesoMin && !(scada.espec && scada.espec.lineaAplica)) {
        avisos.push(`La inspección de la línea rechaza por debajo de ${p1} g y el MES pide ${sig.pesoMin} g: el SCADA muestra el límite del MES, pero el rechazo lo aplica la línea (hay que cambiarlo allí)`);
    }
}
const antes = scada.productoLinea;
sig.cambioProducto = antes && sig.claveProducto && antes.clave !== sig.claveProducto ? antes.nombre : null;
sig.estado = 'EN_CURSO'; sig.avisos = avisos; sig.pendienteCiclo = pendienteCiclo;
delete sig.prioridad; delete sig.llegada;
scada.orden = sig; scada.ordenPrev = null;                     // el avance cuenta desde ahora
if (conectado) scada.colaFirma = firma();
global.set('scada', scada);
node.status({ fill: 'green', shape: 'dot', text: `${sig.id} activada · quedan ${scada.cola.length} en cola` });

const estadoCola = mensajeCola();
const acuse = { topic: 'apm/mes/orden/estado', retain: true, qos: 1,
    payload: { id: sig.id, estado: avisos.length ? 'ACTIVADA_CON_AVISO' : 'ACTIVADA', ts: iso(ahora), avisos, desde_cola: true,
               lotes: sig.lotes.map(l => l.id), meta_piezas: sig.meta, piezas_por_lote: sig.piezasPorLote, en_cola: scada.cola.length } };
return [[acuse, estadoCola],
        { payload: { sistema: 'MES', tipo: 'OPERACIÓN',
            mensaje: `Orden ${sig.id} pasa de la cola a ejecución: ${sig.lotes.length} lote(s) = ${miles(sig.meta)} piezas · quedan ${scada.cola.length} en cola` + (sig.cambioProducto ? ` · CAMBIO DE PRODUCTO: de ${sig.cambioProducto} a ${sig.producto}` : '') + (avisos.length ? ` · AVISO: ${avisos[avisos.length - 1]}` : '') } },
        { payload: 'render' }];
