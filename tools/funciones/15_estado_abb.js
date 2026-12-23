const datos = msg.payload;
if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return null;
// TRADUCTOR de P2 · integramotion5/robot/estado {Habilitado, Marcha, En_Punto_Fin, Puerta_Abierta, ts}
//   Habilitado  → el robot está en servicio: es su ESTADO (EN_MARCHA / DETENIDO)
//   Marcha      → está cargando una pieza AHORA (se apaga entre pieza y pieza): queda como variable, no como estado.
//                 Usarla de estado hacía creer que el robot se detenía tras cada pieza, y la línea acoplada paraba la banda.
// Si un P2 no publica «Habilitado», se usa «Marcha» como estado, pero solo para mostrar: no confirma mandos.
const ts = Date.now();
const mensajes = [];
const es = (v) => [true, 1, '1', 'true'].includes(v);
const valido = (v) => [true, false, 1, 0, '1', '0', 'true', 'false'].includes(v);
const delEstado = valido(datos.Habilitado) ? 'Habilitado' : 'Marcha';
for (const nombre of ['Marcha', 'Habilitado', 'En_Punto_Fin', 'Puerta_Abierta']) {
    const v = datos[nombre];
    if (!valido(v)) continue;
    const valor = es(v);
    const base = { sis: 'abb', ts, guardado: msg.retain === true };
    mensajes.push({ payload: { ...base, clase: 'tag', nombre, valor } });
}
if (valido(datos[delEstado])) {
    mensajes.push({ payload: { sis: 'abb', ts, guardado: msg.retain === true, clase: 'estado', soloTelemetria: delEstado === 'Marcha', valor: es(datos[delEstado]) ? 'EN_MARCHA' : 'DETENIDO' } });
}
return mensajes.length ? [mensajes] : null;
