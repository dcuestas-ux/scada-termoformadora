# Qué pide ISA de un SCADA y qué cubre este

> **Aviso honesto:** las normas ISA son de pago y no tengo el texto a la mano. Lo de abajo sale de lo que esas normas piden
> en general (ISA-101, ISA-18.2, ISA-95, ISA-88, ISA-62443) según mi conocimiento, **no** de una lectura cláusula por cláusula.
> Sirve como lista de chequeo; antes de citarla en el informe del reto, confírmala con el texto de la norma o con el profesor.

## ISA-101 · interfaz hombre-máquina

| Lo que se espera | Estado en este SCADA |
|---|---|
| Pantallas jerárquicas, de lo general a lo particular | ✔ **Operación** (qué pasa ahora) → **Turno**, **Calidad** y **Alarmas** (detalle). Sin scroll a 1366 × 620 |
| Color solo para lo que requiere atención; fondo neutro | ✔ Lo normal, incluida la marcha, va sin color (blanco, grises y azul muy oscuro, con su palabra). Rojo intenso: falla y alarma ALTA · ámbar intenso: alarma MEDIA · ocre suave: «mírelo», sin ser alarma · violeta: sin comunicación · cian: una decisión pendiente. STOP es el botón más oscuro y START es blanco, con ■ y ▶ |
| El estado no depende solo del color | ✔ Cada estado lleva texto («EN MARCHA», «SIN COMUNICACIÓN») y el contorno cambia de forma (violeta punteado) |
| Misma posición para lo mismo en todas las pantallas | ✔ Barra de comunicaciones y alarmas fija arriba, de altura fija (no mueve el panel) |
| Las alarmas se ven desde cualquier pantalla | ✔ La barra va en las cuatro páginas |
| Confirmar las acciones que no se pueden deshacer | ✔ Cerrar turno y reiniciar turno piden confirmación; una orden del MES **no** actúa sola: el operador acepta |
| Evitar el clic accidental cuando aparece un aviso bajo el puntero | ✔ Los botones de decisión se activan 1 s después de aparecer |
| Visibilidad del modo de automatización | ✔ El interruptor «Modo automático» está en la barra fija de las cuatro páginas; arranca apagado; toda acción automática pasa por una cuenta regresiva que el operador puede cancelar |
| Control de acceso y roles (operador, supervisor) | ✔ Inicio de sesión con dos roles, **cuando hay usuarios creados** ([`Seguridad.md`](Seguridad.md)). Ver y **STOP** no piden sesión. Cada acción queda con nombre en la bitácora y el turno registra quién lo cerró. ✘ No hay vencimiento de contraseñas ni segundo factor; no protege contra quien abra el editor de Node-RED en este PC |
| Tendencias para el operador | ✔ Línea de tiempo del turno, ritmo, histograma de peso y peso en el tiempo con franja habitual ([`Tendencia_del_peso.md`](Tendencia_del_peso.md)) |

## ISA-18.2 · gestión de alarmas

| Lo que se espera | Estado |
|---|---|
| Prioridad de cada alarma | ✔ ALTA · MEDIA · BAJA (tabla de abajo) |
| Reconocimiento por el operador, con hora | ✔ **Una por una:** en la franja, «Reconocer» marca solo la que se está leyendo (y pasa a la siguiente); en la página Alarmas, cada fila tiene su botón. No hay «reconocer todas». Sigue activa hasta que la condición se normaliza |
| Re-anunciar una alarma que empeora | ✔ Si sube de prioridad (p. ej. «a 30 min del límite de 7 h» → «pasó el límite») vuelve a quedar sin reconocer |
| Registro con hora de activación y de normalización | ✔ Bitácora y sección de alarmas del informe |
| Qué hacer ante cada alarma | ✔ Cada alarma tiene **ficha** (qué hacer, causa probable, qué pasa si no se atiende, cuándo responder): botón «Qué hacer» en la franja y en la página Alarmas, y en el informe y el registro para el MES las de las alarmas que sonaron en el turno. Es una propuesta del equipo: falta validarla con personal de planta |
| Indicadores de desempeño del sistema de alarmas | ✔ Página **Alarmas**, informe y registro: promedio y pico en 10 min, períodos en avalancha, repetitivas, fugaces, obsoletas, reparto por prioridad, las más frecuentes, reconocidas y tiempo hasta reconocer. Se calculan **por turno** (la norma pide evaluarlos sobre 30 días o más) |
| Supresión («shelving») con justificación | ✔ La hace el supervisor (con inicio de sesión) o quien opere (sin él): solo alarmas que no sean ALTA, por 5/15/30/60 min, con motivo y nombre; no se alarga; vuelve sola al vencer o si sube a ALTA; las suprimidas siguen a la vista y quedan en bitácora, informe y registro. ✘ No hay supresión por diseño ni «fuera de servicio» |
| Aviso sonoro | ✔ Distinto por prioridad: ALTA (dos tonos, cada 2,5 s), MEDIA (cada 6 s), BAJA (una vez). Se calla al reconocer o con «Silenciar» (sin reconocer); una alarma nueva o que sube de prioridad vuelve a sonar. Hay además un aviso corto cuando algo espera una decisión. El navegador pide un clic en la página antes de dejar sonar: la celda «Sonido» lo dice |

**Cómo se mide** (valores de referencia por operador, de ISA-18.2 y EEMUA 191):

| Indicador | Cómo lo calcula este SCADA | Referencia |
|---|---|---|
| Promedio en 10 min | alarmas anunciadas ÷ períodos de 10 min del turno (en turnos de menos de 10 min no se extrapola) | ≤ 1 aceptable · ≤ 2 máximo manejable |
| Pico en 10 min | la ventana móvil de 10 min con más alarmas | ≤ 10 |
| Avalancha | % de períodos de 10 min con más de 10 alarmas | < 1 % |
| Repetitivas («chattering») | la misma alarma se activa 3 veces o más en 60 s | 0 |
| Fugaces | se normaliza en menos de 5 s | — |
| Obsoletas («stale») | activa más de **1 h** (la norma usa 24 h; aquí el turno dura máximo 7 h) | menos de 5 |
| Reparto por prioridad | sobre las anunciadas | 5 % alta · 15 % media · 80 % baja |

Una alarma suprimida no cuenta como anunciada, pero sí para repetitivas y para «las más frecuentes»: suprimir no limpia
las estadísticas. Cuando una supresión termina con la causa activa, la alarma vuelve a sonar y cuenta otra vez como anunciada.

**Lo que los indicadores van a mostrar y hay que saber explicar:** solo **dos alarmas son BAJA** (avisos con margen) y la
mayoría de las demás son ALTA. El reparto por prioridad saldrá lejos del 5/15/80 de la norma. Es un resultado de la
racionalización (hay pocas alarmas y casi todas son de pérdida de equipo o de enlace), no un error del cálculo: no se bajaron
prioridades solo para acercarse a la cifra, que la norma plantea para sistemas con muchas más alarmas.

**Criterio de prioridad:** ALTA = se pierde un equipo, el enlace o el control, o se incumple el límite del turno (responder de
inmediato) · MEDIA = la producción se está afectando (en los primeros minutos) · BAJA = aviso con margen.

**Racionalización básica** (resumen; el texto completo de cada ficha está en `tools/funciones/00_inicializar_init.js`):

| Alarma | Prioridad | Causa probable | Acción esperada |
|---|---|---|---|
| Sin conexión con el broker MQTT | ALTA | Mosquitto caído o red | Revisar el servicio y la red; P1 y P2 pierden el enlace |
| Portátil desconectado / sin señal (NX o ABB) | ALTA | Portátil apagado, red, broker mal apuntado | Revisar el portátil y la IP del broker |
| El sistema reporta FALLA | ALTA | Falla del equipo | Revisar el equipo; el robot detenido por la celda se rearma allí |
| START/STOP sin respuesta observable | ALTA | El equipo no cambió de estado en 5 s | Repetir la orden o revisar el equipo |
| Turno pasó el límite de 7 h | ALTA | Turno largo | Cerrar el turno (registro, informe, relevo) |
| Modo ENSAYO de un equipo | BAJA | El flujo de ejemplo de P2 está inventando datos | Apagar el ensayo; reiniciar el turno |
| Un equipo no está aplicando la orden (peso mínimo, lote o producto) | MEDIA | El equipo no recibió o no usa lo que le envió el SCADA | Revisar en el equipo qué límite, lote o programa usa; avisar a Calidad si ya salieron piezas |
| Pieza esperando al robot (>15 s con la línea en marcha) | MEDIA | Robot detenido o lento | Revisar el robot; la línea se acumula |
| En marcha pero sin datos nuevos | MEDIA | Datos congelados | Revisar el enlace con el equipo |
| A 30 min del límite de 7 h | BAJA | Turno largo | Preparar el cierre |
| Terminó un paro programado y la línea sigue parada (30 s) | MEDIA | No se rearrancó a tiempo | Arrancar la línea o averiguar qué falta |

Se pueden suprimir las MEDIA y las BAJA de esta tabla; las ALTA no.

## ISA-95 · integración con el MES

| Lo que se espera | Estado |
|---|---|
| Separar niveles: SCADA (2) y MES (3) con interfaz definida | ✔ [`Alcance_SCADA_vs_MES.md`](Alcance_SCADA_vs_MES.md) y contrato §5 y §5b |
| Intercambio de órdenes, desempeño y acuses | ✔ Orden en lotes, solicitudes, registro de turno y de orden, acuses |
| Los datos de la orden bajan al control y se comprueban | ✔ El SCADA envía a la línea y al robot el producto, el lote y el peso mínimo, y solo los da por aplicados cuando el equipo los muestra (contrato §5c). ⚠ Depende de que P1 y P2 los usen |
| Modelo de objetos estándar (B2MML) | ⚠ **En los dos sentidos** además del JSON ([`B2MML.md`](B2MML.md)): el desempeño del turno sale como `OperationsPerformance` y el programa entra como `OperationsSchedule`. Sigue la secuencia del esquema 0701, pero **no se ha validado con un validador XSD** |
| Personal del turno | ✔ Responsable y trabajadores en el registro |
| Un turno no pasa de 7 h (2 turnos = ventana de 14 h; 42 h semanales, Ley 2101 de 2021) | ✔ Aviso a las 6 h 30 min y alarma ALTA a las 7 h. El SCADA **no cierra solo** el turno |

## ISA-88 · control por lotes

El lote de campesino (4.500 L → 549 kg → 1.098 piezas) es la unidad de las órdenes y el SCADA cuenta la producción por lote.
Las recetas (RM-Q1-v3), los procedimientos y las fases de la tina son del MES y del control de la tina: **fuera del alcance** de
este SCADA de la línea de empaque.

## ISA-62443 · seguridad

| Lo que se espera | Estado |
|---|---|
| Autenticación en el broker | ⚠ **Preparada y probada, falta activarla** en el equipo (`scripts/asegurar_broker.ps1`): usuario por equipo y permisos por tópico ([`Seguridad.md`](Seguridad.md)). Hasta entonces Mosquitto acepta a cualquiera |
| Cifrado en el broker (TLS) | ✘ No está |
| Interfaz de ingeniería protegida | ✔ El editor y el panel solo responden en el propio PC, y el editor puede llevar contraseña (hay que ponerla: [`Seguridad.md`](Seguridad.md)) |
| Validar toda entrada externa | ✔ Cada mensaje MQTT se valida, se acota y se limpia; lo que va a una página o al PDF se escapa |
| No dar más acceso del necesario | ✔ El flujo no tiene acceso libre a disco ni a procesos: solo un objeto acotado (`informes`) |
| Punto único de falla | ⚠ El broker está en el Portátil 3: si cae, P1 y P2 pierden el enlace (decirlo en las conclusiones) |

## ISA-5.1 · simbología e identificación

Los nombres de los tags de P1 (`BT01_Run`, `PE01_Detect`…) se parecen a la identificación de instrumentos, pero los del modelo
interno del SCADA (`banda`, `pieza_en_toma`…) no siguen ISA-5.1. El P&ID de la planta sí está en la carpeta de IntegraMotion.

## Lo que quedó pendiente, en orden de importancia

1. **Activar las claves del broker** y, para una planta real, **TLS**.
2. **Validar el B2MML contra los XSD oficiales** y llevar a B2MML los paros programados y las solicitudes, que siguen solo en JSON.
