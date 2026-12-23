// Se ejecuta al desplegar, antes de que llegue cualquier mensaje.
// Línea del reto: carga de la termoformadora E16 de la quesería de Lácteos Fúquene
// (proyecto IntegraMotion, módulo 4). Banda de entrada en NX (P1) → robot IRB 360 (P2) → E16.
global.set('config', {
    timeoutAbbInternetMs: 30000, // margen de observación para P2 por internet
    timeoutComandoMs: 5000,    // plazo para que START/STOP produzca el cambio de estado esperado
    sinSenalMs: 15000,         // sin LWT y sin tráfico durante este tiempo → «sin señal»
    vigilarCongelados: true,   // alarma si el sistema está EN_MARCHA pero no llegan tags nuevos
    datosCongeladosMs: 15000,
    modoAutomatico: false,     // solo existe al practicar con el simulador: el generador lo habilita con --con-sim
    brokerInternet: null,      // con «Iniciar SCADA por internet», el generador pone aquí el broker público de los equipos
    bandejaEsperaMs: 20000,    // tras volver el broker, esperar antes de publicar los cierres pendientes (el MES tarda en reconectar)
    esperaTomaMs: 15000,       // pieza esperando en la zona de toma más de esto → alarma de proceso
    maxEventos: 100,

    // Nombres de los tags del MODELO interno. Si P1 o P2 publican con otros nombres, se cambian SOLO aquí.
    // Los de P1 los produce el traductor de la pestaña 15 a partir de su JSON (integramotion5/linea/estado).
    mapa: {
        nx: { banda: 'banda', piezaEnToma: 'pieza_en_toma', entrada: 'piezas_entrada',
              posicion: 'posicion_pieza',     // opcional: 0–100 % del recorrido de la pieza
              cargadas: 'piezas_tomadas',     // Count_Pick de P1: piezas que toma el robot de su gemelo
              conformes: 'conformes',         // Count_OK     de P1 (inspección E18)
              rechazadas: 'rechazadas',       // Count_Reject de P1 (inspección E18)
              rechazoPendiente: 'rechazo_pendiente',     // Reject_Req de P1
              transferencia: 'transferencia',            // BT02_Run: banda de transferencia hacia la inspección
              pasoRobot: 'paso_robot', pasoE16: 'paso_E16', pasoE18: 'paso_E18' },   // paso activo de cada Grafcet
        abb: { programa: 'programa', piezaTomada: 'pieza_tomada', cavidadLlena: 'cavidad_llena',
               cargadas: 'piezas_cargadas', fallidas: 'tomas_fallidas' }
    },
    // Señales que cambian en cada pieza: no se anotan en la bitácora para no inundarla
    // (en el PLC de P1 la banda de entrada para y arranca en cada ciclo con la línea en automático)
    tagsPulso: ['pieza_en_toma', 'pieza_tomada', 'cavidad_llena', 'rechazo_pendiente', 'banda', 'transferencia',
                'pieza_para_robot', 'pieza_confirmada', 'respuesta_s'],
    // Tags que existen en el modelo pero no se listan en la tarjeta (se usan en otras vistas)
    tagsOcultos: ['rechazo_pendiente'],

    // Interfaz que P1 YA publica (la tomamos tal cual, P1 no cambia nada). Las suscripciones están
    // en la pestaña 15; aquí solo el tópico de órdenes, que sí se usa desde el código.
    p1: { cmd: 'integramotion5/linea/cmd' },
    p2: { cmd: 'integramotion5/robot/cmd' },        // donde el P2 real escucha «start» / «stop»
    // Inspección E18 (peso y detector de metales; P1 los simula). Rechazo por debajo de este peso.
    // Tendencia del peso (gráfica de control): promedio de cada «grupo» de piezas seguidas. La franja habitual sale de los
    // primeros «base» grupos del turno (centro ± 3 × desviación dentro de los grupos ÷ √grupo). Señal para mirar: un grupo
    // fuera de la franja, o «corrida» grupos seguidos al mismo lado del centro (reglas 1 y 2 de Nelson). No es una alarma ni
    // una especificación: con el peso estable también avisa de vez en cuando (ver docs/Tendencia_del_peso.md).
    inspeccion: { minimoG: 495, tendencia: { grupo: 5, base: 20, corrida: 9, maximo: 240 } },

    // Cifras del caso (README del módulo 4 de IntegraMotion)
    caso: { cicloMetaS: 6.0, cicloManualS: 9.4, cavidades: 8, ventanaCiclo: 10,
            // OEE de referencia de la termoformadora (módulo 4, §8.1): D 0,81 · C 0,96 ·
            // R 0,80 a mano / 0,90 con robot  →  62 % a mano, 70 % con robot
            oeeRef: { disponibilidad: 0.81, calidad: 0.96, rendManual: 0.80, rendRobot: 0.90 },
            // Un lote de campesino (IntegraMotion, módulo 4 §2.3): 4.500 L de leche → 549 kg de queso → 1.098 piezas de 500 g.
            // La quesería produce por lotes de tina: una orden es un número ENTERO de lotes.
            lote: { producto: 'Q1 campesino 500 g', litros: 4500, kg: 549, gramos: 500, piezas: Math.floor(549 / 0.5), receta: 'RM-Q1-v3', tina: 'TQ-301' },
            // Lote de cada producto que se empaca en la E16 (la orden elige con «producto_id»; sin él, Q1). Q2: 3.000 L → 409,7 kg → 819 piezas.
            productos: {
                Q1: { producto: 'Q1 campesino 500 g', litros: 4500, kg: 549, gramos: 500, piezas: Math.floor(549 / 0.5), receta: 'RM-Q1-v3', tina: 'TQ-301' },
                Q2: { producto: 'Q2 doble crema 500 g', litros: 3000, kg: 409.7, gramos: 500, piezas: Math.floor(409.73 / 0.5), receta: 'RM-Q2-v1', tina: 'TQ-302' }
            } },
    // Enlace con el MES. regla: 'multiplo' = la meta de una orden debe ser un número entero de lotes (se rechaza si no);
    // 'aviso' = se acepta con aviso y el último lote queda incompleto
    mes: { regla: 'multiplo' },
    // Un turno no puede pasar de 7 h: 2 turnos = ventana de 14 h de la termoformadora; 42 h semanales (Ley 2101 de 2021) en 6 días.
    // Se avisa 30 min antes y se alarma al pasarlo. El SCADA no cierra el turno solo: lo decide el responsable.
    turno: { maxS: 7 * 3600, avisoS: 30 * 60 },
    // Inicio de sesión en el panel (solo si hay usuarios creados). La sesión se cierra sola tras un rato sin usarla.
    acceso: { inactividadMin: 30, intentos: 5, bloqueoS: 60 },
    // Gestión de alarmas (ANSI/ISA-18.2). Los indicadores se calculan sobre el turno en curso.
    alarmas: {
        // «repetitiva» (chattering): la misma alarma se activa 3 veces o más en 60 s. «fugaz»: dura menos de 5 s.
        repetitivaVeces: 3, repetitivaVentanaS: 60, fugazS: 5,
        // «obsoleta» (stale): sigue activa más de este tiempo. La norma usa 24 h; con turnos de máximo 7 h se usa 1 h.
        obsoletaS: 3600,
        // Supresión por el operador (shelving): solo alarmas que no sean ALTA, por tiempo limitado y con motivo.
        supresion: {
            minutos: [5, 15, 30, 60],
            motivos: { REPETITIVA: 'Se repite o es falsa (en revisión)', EN_ATENCION: 'Causa conocida y en atención',
                       MANTENIMIENTO: 'Mantenimiento en curso', PRUEBA: 'Prueba o ajuste del equipo', OTRO: 'Otro motivo' }
        },
        // FICHA DE CADA ALARMA (ISA-18.2, racionalización): cuándo responder, por qué tiene esa prioridad, causa probable,
        // qué pasa si no se atiende y qué hacer. La ve el operador en el panel y va en el informe. Es una propuesta del
        // equipo del SCADA: en una planta real la valida el personal de operación y mantenimiento.
        // Prioridad: ALTA = se pierde un equipo, el enlace o el control (de inmediato) · MEDIA = la producción se está
        // afectando (en minutos) · BAJA = aviso con margen.
        // «porSistema» cambia las líneas propias de cada equipo; «{equipo}» se reemplaza por su nombre.
        equipos: { nx: 'el equipo de la línea (NX)', abb: 'el robot ABB' },
        fichas: {
            broker: { cuando: 'De inmediato', porque: 'Se pierden la supervisión y el mando de toda la línea.',
                causas: ['El servidor de mensajes (Mosquitto) de este computador se detuvo.', 'Se cambiaron sus claves o su configuración.'],
                consecuencia: 'No llegan datos ni salen órdenes: los equipos pueden seguir en marcha sin supervisión desde el panel.',
                accion: ['Si hay que parar, hacerlo en el equipo: el STOP del panel no va a llegar.', 'Cerrar y volver a abrir el SCADA.', 'Si sigue, revisar el servicio Mosquitto en Windows.'] },
            comando: { cuando: 'De inmediato', porque: 'No se sabe si el equipo hizo lo que se le pidió.',
                causas: ['El equipo recibió la orden y no pudo cumplirla (falla, modo manual o seguridad activa).', 'La orden no llegó: {equipo} no está escuchando.'],
                consecuencia: 'No se puede dar por hecho que arrancó o que paró.',
                accion: ['Mirar en el sitio el estado real. Si era un STOP y sigue en marcha, pararlo en el equipo.', 'Ver si además hay una alarma de falla o sin señal.', 'Repetir la orden solo cuando se sepa por qué no respondió.'] },
            enlace_desconectado: { cuando: 'De inmediato', porque: 'Se pierde un equipo: no se ve ni se puede mandar.',
                causas: ['{equipo} se apagó o se cerró su programa.', 'Se cayó la red entre ese equipo y este computador.'],
                consecuencia: 'No se sabe en qué estado está ni si recibe órdenes. El tiempo cuenta como paro en el OEE.',
                accion: ['Confirmar en el sitio el estado de {equipo}.', 'Revisar que esté encendido y en la misma red.', 'Revisar que apunte a la dirección actual de este computador (cambia al cambiar de red).'] },
            enlace_mudo: { cuando: 'De inmediato', porque: 'Se pierde un equipo: lo que se ve de él está viejo.',
                causas: ['El programa que lee {equipo} se detuvo o perdió contacto con el controlador.'],
                consecuencia: 'El equipo aparece conectado, pero no se sabe lo que está haciendo. El tiempo cuenta como paro en el OEE.',
                accion: ['Confirmar en el sitio el estado de {equipo}.', 'Revisar el programa que envía sus datos y su conexión con el controlador.'] },
            enlace_sin_datos: { cuando: 'De inmediato', porque: 'Falta un equipo: no hay nada que supervisar de él.',
                causas: ['{equipo} todavía no se ha conectado.', 'Apunta a otra dirección o usa otra clave.'],
                consecuencia: 'No se puede supervisar ni mandar ese equipo.',
                accion: ['Si el SCADA o el equipo acaban de abrirse, esperar un momento.', 'Revisar que esté encendido, en la misma red y con la dirección y la clave correctas.'] },
            falla: { cuando: 'De inmediato', porque: 'Un equipo está en falla y la línea no produce.',
                consecuencia: 'La línea no produce y el tiempo cuenta como paro.',
                porSistema: {
                    nx: { causas: ['El controlador de la línea detuvo la banda o una estación por una condición de falla.'],
                          accion: ['Ir al equipo e identificar la causa en el controlador.', 'Corregirla y rearmar en el equipo.', 'Después arrancar de nuevo.'] },
                    abb: { causas: ['El robot se detuvo por un error o por la seguridad de la celda (puerta, paro de emergencia o zona).'],
                           accion: ['Ir a la celda e identificar la causa en el robot.', 'Si fue la seguridad, rearmar en la celda con su procedimiento: el panel no la reemplaza.', 'Después arrancar de nuevo.'] } } },
            ensayo: { cuando: 'Antes de producir', porque: 'Es un aviso: no detiene la producción.',
                causas: ['{equipo} está en modo de prueba de conexión y envía datos inventados.'],
                consecuencia: 'Las cifras no son reales; el informe y el registro del turno quedan marcados.',
                accion: ['Apagar el modo ensayo en ese equipo antes de producir.', 'Reiniciar el turno para no mezclar datos de prueba.'] },
            espera_toma: { cuando: 'En los primeros minutos', porque: 'Se está perdiendo producción.',
                causas: ['El robot está detenido o va lento.', 'El robot no detecta la pieza en la zona de toma.'],
                consecuencia: 'Las piezas se acumulan en la banda.',
                accion: ['Revisar que el robot esté en marcha.', 'Revisar la pieza y el sensor de la zona de toma.', 'Si el robot no puede seguir, detener la banda.'] },
            congelado: { cuando: 'En los primeros minutos', porque: 'Las cifras en pantalla pueden estar viejas.',
                causas: ['{equipo} dice estar en marcha, pero dejó de actualizar sus datos.'],
                consecuencia: 'Se podría decidir con valores que ya no son ciertos.',
                accion: ['No confiar en los valores: verificar en el equipo.', 'Revisar el programa que envía sus datos.'] },
            especificacion: { cuando: 'En los primeros minutos', porque: 'Se puede estar empacando fuera de lo que pide la orden.',
                consecuencia: 'Pueden salir piezas con otro peso mínimo, con otro lote o como otro producto: la trazabilidad y la calidad quedan en duda.',
                porSistema: {
                    nx: { causas: ['La línea no recibió los datos de la orden o no los está usando.', 'Tiene un límite o un lote fijos en su propio programa.'],
                          accion: ['Revisar en la línea qué límite y qué lote está usando.', 'Corregirlo allí o hacer que tome los datos que envía el SCADA.', 'Avisar a Calidad si ya salieron piezas con el dato equivocado.'] },
                    abb: { causas: ['El robot sigue con el programa del producto anterior.'],
                           accion: ['Revisar en el robot qué programa está cargado.', 'Cambiarlo antes de seguir produciendo.', 'Avisar a Calidad si ya cargó piezas de la orden.'] } } },
            paro_vencido: { cuando: 'En los primeros minutos', porque: 'Hay trabajo pendiente y la línea está parada.',
                causas: ['Terminó el tiempo previsto del paro programado y la línea no se ha arrancado.'],
                consecuencia: 'Desde ese momento cuenta como paro y baja el OEE.',
                accion: ['Si la línea está lista, arrancarla.', 'Si no, averiguar qué falta; si hace falta más tiempo, declarar otro paro programado con su motivo.'] },
            turno_aviso: { cuando: 'Antes de que se cumplan las 7 h', porque: 'Es un aviso con margen para preparar el relevo.',
                causas: ['El turno se acerca a su máximo de 7 h.'],
                consecuencia: 'Si no se cierra a tiempo, el turno pasa el límite.',
                accion: ['Preparar el relevo: responsable, trabajadores y observaciones.', 'Cerrar el turno antes de las 7 h.'] },
            turno_pasado: { cuando: 'De inmediato', porque: 'Se incumple el límite de duración del turno.',
                causas: ['El turno sigue abierto después de 7 h.'],
                consecuencia: 'Se supera el tiempo máximo del turno y queda escrito en el informe.',
                accion: ['Cerrar el turno y hacer el relevo (con inicio de sesión, lo cierra el supervisor).'] }
        },
        // Valores de referencia por operador (ISA-18.2 / EEMUA 191)
        ref: { por10min: 1, por10minMax: 2, pico10min: 10, pctAvalancha: 1, obsoletas: 5,
               prioridad: { ALTA: 5, MEDIA: 15, BAJA: 80 } }
    }
});
const sistema = (nombre) => ({
    nombre, tags: {}, estado: null, estadoTs: null,
    online: null, onlineTs: null, ultimo: null, comando: null
});
global.set('scada', {
    nx: sistema('Línea NX · PLC'),
    abb: sistema('Robot IRB 360 · ABB'),
    broker: { conectado: false, ts: Date.now() },
    alarmas: {},           // alarmas anunciadas (franja y sonido)
    alarmasOcultas: {},    // activas pero suprimidas por el operador
    supresiones: [],       // supresiones del turno (las vigentes tienen fin = null)
    regAlarmas: { turno: null, lista: [] },   // cada activación del turno: de aquí salen los indicadores
    alarmasStats: null,
    acceso: { sesiones: {}, intentos: {}, avisos: {}, turno: { usuarios: {}, denegadas: 0 }, cierre: null },
    permisivo: true,       // línea acoplada: la banda NX y el robot ABB trabajan como una sola (se puede separar)
    kpi: { cargas: [], ciclo: null, ultimaCarga: null },
    fuente: null,         // de dónde sale el contador de piezas cargadas: 'abb' (P2, preferido) o 'nx' (P1)
    orden: null,          // orden de producción vigente que manda el MES (apm/mes/orden)
    solicitud: null,      // solicitud del MES pendiente de la decisión del operador (apm/mes/solicitud)
    ordenesCerradas: [],  // órdenes despachadas, retiradas o reemplazadas (con sus lotes y tiempos)
    ritmo: [],            // piezas buenas por minuto del turno en curso (lo llena «Ritmo de producción»)
    insp: { lista: [], causas: {} },   // inspección E18: últimas piezas y rechazos del turno por causa
    oee: null,            // lo crea y lo mantiene la función «OEE de la línea»
    arranque: Date.now()
});
global.set('eventos', []);
