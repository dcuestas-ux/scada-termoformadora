// PRESENTACIÓN: GET /informe/turnos.csv → un renglón por turno cerrado, listo para Excel en español
// (separador «;», decimales con coma, con BOM para que se lean bien las tildes).
const inf = global.get('informes');
const regs = inf ? inf.listar() : [];
const n = (x, d) => x === null || x === undefined ? '' : Number(x).toFixed(d).replace('.', ',');
const cabecera = ['id', 'inicio', 'fin', 'duracion_s', 'en_marcha_s', 'oee', 'disponibilidad', 'rendimiento', 'calidad', 'buenas', 'rechazadas',
                  'posibles', 'perdida_paros', 'perdida_velocidad', 'perdida_rechazos', 'buenas_por_hora', 'ciclo_medido_s', 'paros', 'alarmas',
                  'peso_medio_g', 'peso_desviacion_g', 'cpk_inferior', 'orden', 'meta_piezas', 'mes_ack', 'programado_s', 'utilizacion', 'oee_turno_completo', 'paro_programado_s',
                  'alarmas_por_10min', 'alarmas_pico_10min', 'alarmas_repetitivas', 'supresiones'];
const lineas = regs.map((r) => {
    const L = r.perdidas_piezas || {}, W = r.peso_inspeccion || {}, G = r.gestion_alarmas;
    return [r.id, r.inicio, r.fin, r.tiempos_s.turno, r.tiempos_s.en_marcha, n(r.oee.oee, 4), n(r.oee.disponibilidad, 4), n(r.oee.rendimiento, 4), n(r.oee.calidad, 4),
            r.produccion.buenas, r.produccion.fallidas, L.teorico === undefined ? '' : L.teorico, L.paros === undefined ? '' : L.paros,
            L.velocidad === undefined ? '' : L.velocidad, L.rechazos === undefined ? '' : L.rechazos, n(r.piezas_hora, 1), n(r.ciclo_medido_s, 2),
            r.paros_total, r.eventos.alarmas, n(W.medio_g, 1), n(W.desviacion_g, 1), n(W.cpk_inferior, 2),
            r.orden ? r.orden.id : '', r.orden ? r.orden.meta_piezas : '', r.mes_ack || '',
            r.tiempos_s.programado === undefined ? '' : r.tiempos_s.programado, n(r.oee.utilizacion, 4), n(r.oee.oee_turno_completo, 4),
            r.tiempos_s.paro_programado === undefined ? '' : r.tiempos_s.paro_programado,
            G ? n(G.promedio_por_10min, 2) : '', G ? G.pico_en_10min : '', G ? G.repetitivas.length : '', G ? G.supresiones.length : ''].join(';');
});
msg.headers = { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="turnos_E16.csv"', 'cache-control': 'no-store' };
msg.payload = '﻿' + cabecera.join(';') + '\r\n' + lineas.join('\r\n') + '\r\n';
return msg;
