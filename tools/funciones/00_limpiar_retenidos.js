// Borra del broker los mensajes retenidos que dejó el simulador.
// Un mensaje vacío con retain=true elimina el retenido de ese tópico.
// Ejecutar ANTES de la demo real, con el simulador ya desactivado, y luego redesplegar.
// CON UNA ORDEN EN CURSO O EN COLA no se borra nada de las órdenes: el SCADA escucha apm/mes/orden y un mensaje vacío ahí
// significa «el MES retira la orden». Tampoco lo que se envió a los equipos para esa orden.
// (scripts/limpiar_retenidos.js la ejecuta con el SCADA cerrado, sin modelo: ahí se borra todo.)
const topicos = [
    'apm/nx/estado', 'apm/nx/online', 'apm/nx/tag/banda', 'apm/nx/tag/velocidad',
    'apm/nx/tag/piezas_entrada', 'apm/nx/tag/pieza_en_toma', 'apm/nx/tag/posicion_pieza',
    'apm/abb/estado', 'apm/abb/online', 'apm/abb/tag/programa', 'apm/abb/tag/pieza_tomada',
    'apm/abb/tag/cavidad_llena', 'apm/abb/tag/piezas_cargadas', 'apm/abb/tag/tomas_fallidas',
    'apm/abb/tag/ciclo_robot',
    // lo que el simulador publica con el protocolo de P1 (si quedara retenido, parecería un P1 real)
    'integramotion5/linea/estado', 'integramotion5/linea/inspeccion',
    // un registro de turno hecho con el simulador no debe llegarle al MES como si fuera real
    'apm/mes/turno', 'apm/mes/orden', 'apm/mes/orden/estado', 'apm/mes/orden/cola', 'apm/mes/orden/cierre', 'apm/mes/b2mml/desempeno',
    // la orden enviada a los equipos: una vieja del simulador no debe llegarle a un P1 o P2 reales
    'apm/nx/config', 'apm/abb/config', 'apm/abb/tag/producto_aplicado',
    // versión anterior del simulador
    'apm/nx/tag/piezas', 'apm/abb/tag/ciclos', 'apm/abb/tag/eje1'
];
const scada = global && global.get ? global.get('scada') : null;
const conOrden = !!(scada && (scada.orden || (scada.cola && scada.cola.length)));
const DE_LA_ORDEN = ['apm/mes/orden', 'apm/mes/orden/estado', 'apm/mes/orden/cola', 'apm/nx/config', 'apm/abb/config'];
const borrar = conOrden ? topicos.filter(t => !DE_LA_ORDEN.includes(t)) : topicos;
const conservados = topicos.length - borrar.length;
if (conservados) node.warn('Hay una orden en curso o en cola: no se borró lo de las órdenes. Para limpiar todo, cierre la orden o vuelva a abrir con «Iniciar SCADA.cmd».');
node.status({ fill: conservados ? 'yellow' : 'blue', shape: 'dot',
              text: conservados ? `${borrar.length} limpiados · ${conservados} conservados: hay una orden` : `${borrar.length} tópicos limpiados` });
return [borrar.map(t => ({ topic: t, payload: '', retain: true, qos: 1 }))];
