# Guía técnica del SCADA

**APM 2026-2 · Reto de Comunicaciones Industriales**.
SCADA en Node-RED Dashboard 2.0 de la **línea de carga de la termoformadora E16** de la quesería de
Lácteos Fúquene (proyecto IntegraMotion, módulo 4): la banda de entrada en NX (Portátil 1, PLC
Allen-Bradley + gemelo digital Siemens NX) lleva la pieza a la zona de toma, y el robot IRB 360 en
RobotStudio (Portátil 2) la deja en el alvéolo de la termoformadora. Todo por MQTT.

```
Oreo ─▶ [ Banda de entrada · NX · P1 ] ─▶ zona de toma ─▶ [ IRB 360 · ABB · P2 ] ─▶ alvéolo E16
                                              └─ integramotion5/robot/start (P1 → P2) arranca la rutina del robot
```

**Manual operativo:** [docs/manual/Manual_Operativo_SCADA_E16.pdf](manual/Manual_Operativo_SCADA_E16.pdf) (fuente en
LaTeX en `docs/manual/`; el anexo de alarmas se regenera con `node docs/manual/generar_fichas.js`).

**Un día de operación (MES y SCADA juntos):** [docs/jornada/Un_dia_de_operacion_MES_SCADA.pdf](jornada/Un_dia_de_operacion_MES_SCADA.pdf),
con pantallazos de una jornada de dos turnos ejecutada con el simulador.

## Arrancar (doble clic)

| Archivo | Cuándo |
|---|---|
| **`Iniciar SCADA.cmd`** | **Lo normal.** Modo real: sin simulador, esperando a P1 y P2. Abrirlo **antes** de que ellos se conecten (si antes se usó el simulador, borra lo que dejó en el broker) |
| **`Detener SCADA.cmd`** | Para apagarlo |
| `Practicar con simulador.cmd` | Solo para practicar sin P1 y P2. Trae la pestaña **Simulador** (ver abajo). Para volver al modo real, usar `Iniciar SCADA.cmd` |

Los dos «Iniciar» sirven también para **reiniciar**: si el SCADA ya estaba abierto, lo apagan y lo
vuelven a abrir en limpio (contadores y OEE en cero).

Cada lanzador detiene la instancia anterior (si la hay), regenera el flujo, arranca Node-RED en una
ventana minimizada **«SCADA P3»** (cerrarla también lo apaga) y abre el panel en Firefox o en el
navegador predeterminado.

- Panel SCADA: <http://localhost:1881/dashboard/scada> · Turno: <http://localhost:1881/dashboard/tendencias> · Calidad: <http://localhost:1881/dashboard/calidad>
- Editor del flujo: <http://localhost:1881>
- El panel y el editor **solo se abren desde este PC** (`uiHost` en `node-red/settings.js`): el editor no tiene contraseña. P1, P2 y el MES se conectan al broker (puerto 1883).
- Broker: Mosquitto local (servicio de Windows, puerto 1883)

Es una **instancia aislada** (`node-red/` es su userDir): no toca `~/.node-red` ni otros proyectos.
Puerto 1881 para no chocar con el Node-RED personal (1880).

## Arquitectura del flujo (pestañas)

| Pestaña | Qué hace | Rúbrica |
|---|---|---|
| 00 Configuración | Inicializa el modelo y los parámetros · limpia retenidos | — |
| 10 Recepción MQTT | Suscribe `apm/nx/#` y `apm/abb/#` (P2 y los tags propios) y normaliza | recepción |
| 15 Traductor de P1 | Lee **lo que P1 ya publica** (`integramotion5/linea/estado` e `inspeccion`) y lo traduce al modelo: P1 no cambia nada | recepción |
| 20 Modelo y alarmas | Estado vivo de NX y ABB · alarmas · vencimiento de comandos · OEE · historial de estados | — |
| 30 Comandos | Botones START/STOP → `apm/<sis>/cmd` y, para NX, `integramotion5/linea/cmd` (`start`/`stop`) · confirmación de comando · **la línea como una sola** (acople) · rechazo de prueba | publicación |
| 40 Panel | Tarjetas, barra de comunicaciones, gráficas y bitácora | vinculación con la interfaz |
| 50 Cierre de turno (MES) | Registro del turno → `apm/mes/turno` · informe por correo y en `/informe/turno` | valor agregado |
| 60 MES (aguas arriba) | Órdenes, cola, solicitudes, paros programados, acuse del registro y B2MML · responde al MES | integración |
| 90 SIMULADOR | Imita a P1 y P2 para desarrollar sin ellos | **desactivado por defecto** |

### Cierre de turno · registro para el MES

Botón **«Cerrar turno»** (página Turno, con confirmación):

1. Arma el **registro del turno**: OEE (D, R, C), producción frente al plan, tiempos, paros por
   equipo (de la línea de tiempo) y comandos/alarmas del turno.
2. Lo publica para el **MES** en `apm/mes/turno` (QoS 1, retenido): esquema en el contrato, §5. Sin conexión con el broker **queda guardado y se envía al volver** (igual que el cierre de cada orden). Además genera el **documento de turno en PDF** (A4, con gráficas, capacidad del peso, tendencia y firmas; necesita Edge o Chrome en el equipo), lo adjunta al correo y lo archiva en `informes/` (descarga en `/informe/turno.pdf`, histórico en `/informe/historial` y CSV).
3. Genera el **informe HTML** → por **correo** (si está configurado) y siempre en
   <http://localhost:1881/informe/turno> (enlace «ver informe» en la tarjeta del OEE).
4. Empieza un turno nuevo.

**Configurar el correo (una vez):** copiar `correo.ejemplo.json` como **`correo.local.json`**,
llenarlo (con Gmail: contraseña de aplicación de 16 letras, no la contraseña normal) y abrir de
nuevo con `Iniciar SCADA.cmd`. `correo.local.json` y `node-red/flows_cred.json` están **fuera de
Git**. La bitácora dice si el correo salió o por qué no.

Contrato de tópicos: [docs/Contrato_Topicos_v0.md](Contrato_Topicos_v0.md).

### Qué tiene el panel

Cuatro páginas, con estética de HMI industrial de alto rendimiento (ISA-101: fondos neutros, equipos
en gris en condición normal y el color reservado para lo que requiere atención). Especificación original del rediseño (histórica):
[docs/Rediseno_SCADA_especificacion.md](Rediseno_SCADA_especificacion.md); paleta en
`tools/plantillas/estilos_globales.css`.

- **Operación** (`/dashboard/scada`), **sin scroll a 1366 × 620 y 1366 × 768**: comunicaciones y
  alarmas, sinóptico, **línea NX (P1)**, **robot ABB (P2)** y rendimiento. Arriba del dibujo, **Arrancar línea** y **Parar línea**. La tarjeta
  de NX muestra un **resumen** (banda, piezas tomadas, conformes y rechazadas, con los pasos del Grafcet al pie) y «Ver todas»
  despliega la lista completa de variables dentro de la misma tarjeta. Las tres tarjetas inferiores (NX, ABB y rendimiento)
  miden lo mismo y la letra se adapta a su ancho; START/STOP de cada equipo van en su tarjeta, y el interruptor **Línea acoplada**, en la del robot.
- **Calidad** (`/dashboard/calidad`), sin scroll a 1366 × 620: **inspección E18** (peso y detector de
  metales, que simula P1): última pieza, calidad, rechazos del turno por causa,
  **histograma del peso del turno con Cpk** frente al límite de 495 g y tabla de inspecciones. El botón **«Forzar rechazo (prueba)»**
  pide a P1 rechazar la siguiente pieza, para ver el efecto en vivo.
- **Turno** (`/dashboard/tendencias`): **OEE de la línea**, **línea de tiempo del turno**, **pérdidas de
  producción** (cascada en piezas), **ritmo** (piezas por minuto) y **bitácora**, más los botones de reiniciar
  y cerrar turno. Todo usa el mismo turno: el OEE dice *cuánto* se perdió; la línea de tiempo, *cuándo* y en qué
  equipo; la cascada, *por qué*.
- **Alarmas** (`/dashboard/alarmas`): alarmas activas y suprimidas, ficha de cada una e indicadores del turno (ver «Gestión de alarmas»).
- Qué decide el SCADA y qué se delega al MES: [`docs/Alcance_SCADA_vs_MES.md`](Alcance_SCADA_vs_MES.md).
- Qué pide ISA (101, 18.2, 95, 88, 62443) y qué cubre este SCADA: [`docs/Cumplimiento_ISA.md`](Cumplimiento_ISA.md). Las alarmas tienen **prioridad** y **reconocimiento**; el turno avisa a las 6 h 30 min y alarma a las 7 h (límite del caso).
- **Cerrar turno** abre una ventana con el **responsable**, los **trabajadores** y las **observaciones del supervisor**, que salen en el informe; «Datos del turno» guarda el responsable sin cerrar.
- El simulador del MES tiene un **ESCENARIO COMPLETO** (pestaña 90): orden rechazada por no ser múltiplo de lote, orden 1, paro del MES, despacho, orden 2 y cierre de turno pendiente de aceptar.
- **Enlace MES → SCADA** (pestaña 60): orden de producción (`apm/mes/orden`), solicitudes de paro o cierre de turno
  (`apm/mes/solicitud`, las decide el operador en una franja cian) y acuse del registro (`apm/mes/turno/ack`). La orden se
  expresa en **lotes** (1 lote de campesino = 1.098 piezas de 500 g), se cuenta por lote y, al cumplirse, el operador la despacha
  (`apm/mes/orden/cierre`). La página Turno muestra el **ritmo** (piezas por minuto frente al ideal y al requerido por la orden). Ver el contrato, §5b.

**OEE de la línea** (acumulado del turno, se actualiza cada segundo):
**Disponibilidad** = tiempo con banda **y** robot en marcha ÷ tiempo programado · **Rendimiento** = piezas
procesadas × ciclo ideal (6,0 s) ÷ tiempo en marcha (máximo 100 %) · **Calidad** = conformes ÷ inspeccionadas en la
inspección E18 de P1; si P1 no publica esos contadores, cargadas ÷ (cargadas + tomas fallidas) del robot.
**Tiempo programado:** con órdenes del MES, el tiempo con una orden vigente, sin cumplir y ya en su hora, más todo el
tiempo con la línea en marcha. Si el MES no ha mandado ninguna orden desde que abrió el SCADA (operación manual), es el
turno completo. En los dos casos, un paro programado sale de la base. Las fórmulas completas están en el contrato, §5.
El turno empieza **al abrir el SCADA**, al pulsar **«Reiniciar turno»** o al cerrar el anterior. Sin órdenes del MES,
esperar a P1/P2 o a que alguien pulse START cuenta como paro (tenerlo presente antes de grabar). El OEE se muestra junto
a la referencia del módulo 4 para la termoformadora: **62 % a mano y 70 % con robot**. En los primeros segundos de un turno
el rendimiento es poco representativo (pocas piezas); se estabiliza en un minuto. Verificado en operación manual: 53 s en
marcha → 90,1 %; 12 s de paro en 45 s → disponibilidad 73,3 %.

**Producción frente al plan:** el registro y el reporte del turno comparan las piezas buenas con el plan (1 pieza cada
6,0 s de **tiempo programado**); real ÷ plan es el OEE mientras el rendimiento no se tope en 100 %. La gráfica que esto
tenía en el panel se retiró (era una recta de punta a punta): en su lugar, la tarjeta **Ritmo** muestra las piezas buenas
por minuto frente al ideal y, con orden, al requerido. **Línea de
tiempo:** franjas de la línea, la banda y el robot, coloreadas por estado —en marcha, detenido, falla, sin
comunicación—, con el % en marcha de cada una **sobre todo el turno transcurrido**; con órdenes del MES o paros
programados aparece además la franja **Programa**. Sin órdenes ni paros programados, el % de la línea coincide con la
disponibilidad del OEE (verificado con 13 s de robot detenido en 67 s: línea 80,6 % = disponibilidad 80,6 %;
8 piezas × 6 s ÷ 67 s = 71,6 % ≈ OEE 71,2 %).

Se retiraron «Ciclo por pieza» y «Producción acumulada»: en un turno real eran líneas casi planas y
la de ciclo, un promedio de 10 piezas que solo se actualiza al cargar, unía los paros con una recta
(un paro largo se veía como operación normal).

- **Sinóptico de la línea E16, de la entrada al encajado:** oreo → banda de entrada → sensor de la zona
  de toma → señal NX → ABB → **robot de P2** → alvéolos de la termoformadora → **banda de transferencia
  → inspección E18** (último peso y resultado; contorno oscuro grueso mientras el cilindro rechaza) →
  **encajado E19** (conformes). Todo animado según el estado REAL de los datos (la banda solo se mueve
  si su motor está en marcha; la pieza solo aparece en la toma si el sensor la ve). Lo que viene de P1
  se atenúa si P1 pierde la comunicación.
- **Indicadores del caso:** ciclo por pieza frente a la **meta con robot (6,0 s)** y la **carga a
  mano (9,4 s)** del módulo 4, piezas por hora, mejora frente a la carga a mano, piezas cargadas
  y tomas fallidas. El ciclo sale del contador `piezas_cargadas` de P2.
- **Tags en tiempo real** de NX y ABB: la tarjeta de cada sistema muestra **cualquier** tag que
  llegue a `apm/<sis>/tag/...`. Si P1/P2 usan otros nombres, se ajusta el «mapa» en *Inicializar*.
- **START / STOP independientes** para NX y para ABB.
- **Confirmación de comando (handshake):** un comando pasa a *CONFIRMADO* solo cuando el estado
  **real** del sistema cambia al esperado, con la latencia medida; si no ocurre en 5 s, queda
  *SIN RESPUESTA* y salta una alarma. Es la «respuesta observable» que exige la rúbrica.
- **Barra de comunicaciones:** broker y presencia de P1/P2 (LWT), con las alarmas activas en un
  espacio fijo, para que el panel no se desplace bajo el dedo del operador.
- **Alarmas:** portátil desconectado o sin señal, FALLA reportada, comando sin respuesta, datos
  congelados en marcha, broker caído y, de proceso, **pieza esperando al robot** en la zona de
  toma más de 15 s **con la línea en marcha** (la línea se acumula; con la línea detenida a propósito no avisa).
  Cada alarma se **reconoce por separado**.
- **Análisis del turno:** OEE, pérdidas, ritmo y línea de tiempo de estados.
  **Bitácora** de eventos.
- **La orden baja a los equipos:** el SCADA envía a la línea y al robot el producto, el lote y el peso mínimo, y muestra en
  Operación si cada uno los aplica («aplicada», «por comprobar», «sin confirmar» o «NO la aplica», con alarma). Qué deben
  hacer P1 y P2: para el robot, `p2/LEEME_P2.md`.
- **La línea como una sola** (acople, activado de fábrica):
  - **Arrancar línea** manda START a NX y, cuando está en marcha, al robot. **Parar línea** manda STOP a los dos.
  - Estando los dos en marcha, si uno se detiene o entra en falla, el SCADA manda STOP al otro.
  - El robot no queda en marcha sin la línea (STOP a los 5 s) y su START se bloquea si NX no está en marcha.
  - Mira el **estado de la línea** (modo automático del PLC), no el motor de la banda, que se detiene solo en cada ciclo.
  - Sin comunicación no manda nada a ciegas. Un STOP nunca se bloquea.
  - **Desactivado, cada equipo se opera por separado** con sus START / STOP: así se prueban y se muestran los controles
    independientes que pide el reto.
  - **No es una función de seguridad** (§5 del reto): en planta ese enclavamiento va entre el PLC y el controlador del robot.

## Modificar el flujo

El flujo se genera desde `tools/`:

```powershell
node tools\generar_flujo.js            # modo real (por defecto): simulador desactivado
node tools\generar_flujo.js --con-sim  # con simulador, para practicar
```

- `tools/funciones/*.js` → código de los nodos function
- `tools/plantillas/*.vue` → widgets del panel

Node-RED lee el archivo solo al arrancar: para aplicarlo, volver a abrir el SCADA (`Iniciar SCADA.cmd` o `Practicar con simulador.cmd`).

> Si alguien edita el flujo **en el editor**, esos cambios solo existen en `node-red/flows.json`
> y el generador los sobrescribiría. Mientras el flujo se mantenga desde `tools/`, editar solo ahí.

## Modo automático de órdenes (solo para practicar)

**No es parte del SCADA final:** en una planta la línea no arranca sola. Solo aparece con «Practicar con simulador.cmd», para dejar
la jornada corriendo y generar informes largos. Con equipos reales (red local o internet) no existe el interruptor.

Interruptor «Modo automático» en la barra superior (apagado al abrir). Encendido, una orden limpia del MES arranca la línea sola tras 30 s (con «Cancelar» y «Iniciar ya»), una orden cumplida se despacha y detiene la línea tras 30 s, nada arranca antes de la hora de la orden, y los casos especiales (cambio de producto, orden con aviso, equipo en falla, alarma ALTA, solicitud del MES pendiente) quedan para que decida el operador. Política completa en `docs/Alcance_SCADA_vs_MES.md`. Las órdenes pueden encolarse (`cola: true`): al despacharse la vigente pasa la siguiente y, si es del mismo producto y ya es su hora, la línea sigue sin parar; si no, se detiene.

`node scripts/dia_tipico.js` simula el «Programa de un día típico» de la EDT (turnos de 5:00–12:00 y 12:00–19:00, campesino + doble crema, modo automático y relevo con una orden a medias) en `ejemplos_mes/dia_tipico/`.

## B2MML (para el MES)

Además del JSON, el SCADA habla B2MML (ISA-95 en XML): publica el desempeño del turno en `apm/mes/b2mml/desempeno` y recibe programas de órdenes en `apm/mes/b2mml/programa`. Guía y ejemplos: [`docs/B2MML.md`](B2MML.md). En el simulador: inject «MES · programa en B2MML». Para convertir turnos archivados: `node scripts/exportar_b2mml.js`.

## Seguridad

Guía completa: [`docs/Seguridad.md`](Seguridad.md).

- **Contraseña del editor:** opción 3 de `Usuarios del SCADA.cmd` (usuario `admin`); vale al volver a abrir el SCADA.
- **Inicio de sesión (operador y supervisor):** se activa creando usuarios con **`Usuarios del SCADA.cmd`**. Ver y STOP no piden sesión. Sin usuarios, el panel funciona sin pedirla.
- El editor y el panel (1881) **solo responden en este PC**.
- El broker acepta a cualquiera **hasta que se activen las claves**: `scripts\asegurar_broker.ps1 -Activar` (pide permiso de administrador; `-Desactivar` lo deshace; `-Estado` solo informa). P1, P2 y el MES ponen entonces su usuario.

## Gestión de alarmas

Página **Alarmas** (o la celda «Alarmas» de la barra): activas, suprimidas e indicadores ISA-18.2 del turno.

- **Suprimir** calla una alarma por 5, 15, 30 o 60 min. Pide motivo y nombre. **Solo las MEDIA y BAJA**: las ALTA no se suprimen, y una suprimida que sube a ALTA vuelve sola.
- Una suprimida no suena ni sale en la franja, pero queda a la vista con el tiempo que le falta («Restituir» la devuelve antes).
- Los indicadores, las supresiones y quién las hizo salen en el informe PDF y en el registro para el MES.

## Paros programados y sonido

- **Paro programado** (página Turno, o el MES por `apm/mes/paro`): lavado CIP, cambio, mantenimiento, descanso, reunión u otro. No cuenta en el OEE; lo que pase de lo previsto vuelve a contar; no se puede declarar con un equipo en falla.
- **Sonido de alarmas:** distinto por prioridad. El navegador solo deja sonar después de un clic en la página: al abrir el SCADA, tocar la celda «Sonido» de la barra y subir el volumen del equipo. «Silenciar» calla las alarmas actuales sin reconocerlas.

## Monitor de prueba y flujo para el robot

Junto al SCADA se abre **`Monitor de prueba.cmd`**: dice en vivo qué llega de la línea y del robot, qué falta y qué corregir.
Solo escucha (no envía órdenes) y deja un informe en `pruebas/salida/`.

**Flujo de ejemplo para el robot** (`p2/flujo_ejemplo_P2.json` + `p2/LEEME_P2.md`): quien programa el robot solo conecta sus
lecturas y órdenes. Deja de publicar si pierde la lectura y tiene un modo ensayo que el SCADA y el monitor señalan. El código
está en `p2/puente_p2.js`; tras cambiarlo, `node p2/generar_flujo_p2.js` y `node pruebas/p2.js`.

## Pruebas

`node pruebas/monitor.js` prueba el monitor con mensajes buenos y malos.

```
node tools/generar_flujo.js
node pruebas/arnes.js        # ejecuta las funciones reales del flujo con reloj simulado
node pruebas/editor.js       # contraseña del editor y limpieza de retenidos
node pruebas/p2.js           # el flujo de ejemplo que se le entrega a P2
node pruebas/documento.js    # informe PDF, correo e historial de prueba (en pruebas/salida/)
```

El arnés también corre `scripts/casos_demo.js` y `scripts/dia_tipico.js`, que reescriben `ejemplos_mes/`.

## Herramientas de apoyo

- `node scripts/casos_demo.js` genera tres turnos de 3 h con las funciones reales del flujo (estable, falla y paro del MES, deriva de peso) en `ejemplos_mes/`: PDF y JSON de cada turno, órdenes y un contexto listo para pedir una revisión externa del registro. Comprueba además las invariantes del registro (OEE = buenas × ciclo ideal ÷ turno, las pérdidas suman, cada pieza buena tiene orden o queda como «sin orden»).
- `node scripts/regenerar_informes.js` pasa los turnos archivados en `informes/` al formato vigente del documento.

## Un solo flujo (condensado)

`node tools/condensar.js` crea `entrega/SCADA_Portatil3_condensado.json`: **todo el SCADA en una pestaña**, con la lógica en una
sola función («Motor del SCADA»), que lleva sin cambios el código de cada función del proyecto. Sirve en un Node-RED sin los
archivos del proyecto (necesita `@flowfuse/node-red-dashboard`); los informes quedan en la carpeta `SCADA_E16` del usuario y el
correo se ajusta al comienzo de la pestaña *On Start* del motor y en el nodo de correo. Panel: `/dashboard/e16`.
Se genera; no se edita a mano.

**En el mismo Node-RED que el flujo del Portátil 1** (el suyo en `/dashboard/scada`): al importar, Node-RED avisa que hay nodos
que ya existen. Pulse **«View nodes…»**, deje sin marcar la configuración repetida (como la propone) y **«Import selected»**.
**Nunca «Import copy»**: con dos configuraciones de panel no abre ninguno. Si antes importó otro .json de este SCADA en ese
Node-RED, bórrelo primero (sus pestañas y su configuración de panel).

Con **dos paneles mandando**, el SCADA lo nota (ve una orden que él no envió), **separa la línea** y deja de mandar órdenes por
su cuenta; sus botones siguen funcionando. Un supervisor puede volver a acoplarla.

## Si el SCADA se «congela» o pierde el broker

Hasta el 28-nov Node-RED escribía en la ventana negra. En Windows, **un clic o una selección de texto** en esa ventana (su título
pasa a empezar por «Seleccionar») detiene al programa cuando intenta escribir: el panel deja de responder, el broker cierra la
conexión y todo llega con retraso. Ahora lo que escribe va a `node-red/scada.log` (el anterior queda en `scada.anterior.log`);
para copiar mensajes, abra ese archivo. Si abre Node-RED a mano en una consola, no haga clic dentro; `Esc` la libera.

## Si P1 y P2 están en otra red

Doble clic en **`Iniciar SCADA por internet.cmd`** y que P1 y P2 usen `broker.hivemq.com`, puerto 1883, sin usuario. El MES sigue en este PC y nada suyo
sale a internet. **Ese broker es público y sin clave:** quien conozca los tópicos puede leerlos y mandar órdenes; úsese solo
con equipos simulados. Para volver a la red local: `Iniciar SCADA.cmd`.

## Verificado el 2026-11-22 (con el simulador)

| Prueba | Resultado |
|---|---|
| Tags de NX y ABB en tiempo real | ✅ |
| START NX / START ABB → CONFIRMADO | ✅ 362 ms / 1141 ms |
| START sobre una celda en FALLA → SIN RESPUESTA a los 5 s + alarma | ✅ |
| Permisivo activo + NX detenida → START ABB BLOQUEADO, sin publicar | ✅ |
| Desconexión de P1/P2 → LWT «Desconectado» + alarma | ✅ |
| Limpiar retenidos del simulador | ✅ solo queda `apm/scada/online` |
| Línea E16 con banda y robot en marcha: ciclo por pieza y piezas por hora | ✅ 6,0 s · 601 piezas/h · −36 % frente a la carga a mano |
| Robot detenido con la banda en marcha → pieza esperando + alarma de proceso | ✅ a los 15 s; el tiempo coincide en la barra y en el sinóptico |

### Rediseño visual (2026-11-22) · funcionalmente idéntico

| Comprobación | Resultado |
|---|---|
| `tools/funciones/` frente a la versión anterior al rediseño (`d803350`) | ✅ idéntico |
| Nodos de función desplegados: código, salidas y cableado | ✅ 11 idénticos; 2 con un cable de presentación añadido (barra en la página 2, chips de la bitácora) |
| Nodos MQTT (tópico, QoS, retain), botones e interruptor del permisivo | ✅ idénticos |
| START/STOP → CONFIRMADO · celda en falla → SIN RESPUESTA a los 5 s · permisivo → BLOQUEADO · pieza esperando · sin comunicación (LWT) | ✅ |
| Operación sin scroll a 1366 × 620 y 1366 × 768 | ✅ |

**Defecto encontrado en la validación, anterior al rediseño, ya corregido:** tras redesplegar, el
interruptor del permisivo podía verse **activado** mientras el modelo arrancaba con el permisivo
**desactivado**: el panel mostraba una protección que no se aplicaba. El Dashboard recuerda el
último estado del interruptor; ahora *Inicializar* le envía el estado real del modelo al arrancar.
Verificado: activado → redespliegue → el interruptor muestra «desactivado», igual que el modelo.

### Traductor de P1 (2026-11-23)

El SCADA lee lo que P1 **ya publica** en vez de pedirle otros nombres (contrato, §2b). Si P2 publica su
contador de piezas cargadas, el ciclo y el rendimiento salen de P2; si no, del `Count_Pick` de P1. La
**calidad del OEE sale de la inspección E18** de P1 (conformes ÷ inspeccionadas). Con el simulador, que
ahora habla el protocolo de P1: START de P1 confirmado, ciclo por pieza ≈ 5,8 s (621 piezas/h), rechazo
de prueba visible en la página Calidad, Operación y Calidad sin scroll a 1366 × 620.

Pruebas de cálculo con las funciones reales y un reloj simulado (55 comprobaciones): fuente de piezas
(P1 → P2 a mitad del turno sin saltos), contador que se reinicia, calidad por inspección o por robot,
traductores (mensajes mal formados, resultado republicado o retenido), comandos, y cierre de turno
con el informe escapado.

Los nombres de los campos y los tópicos de P1 se confirmaron después con su flujo exportado
(`PC1_Pasarela_Tramo.json`). Las descripciones de los pasos de sus Grafcet vienen de su SCADA de referencia.

**No verificado todavía:** nada de esto se ha probado con P1 ni con P2 reales. Las cifras de ciclo son del simulador, que
reproduce los tiempos del módulo 4: no son una medición.

## Pestaña Simulador (solo al practicar)

Con `Practicar con simulador.cmd` aparece la pestaña **Simulador**. No existe en modo real ni en el archivo de entrega.

- **Empezar la jornada:** el MES manda órdenes cortas sin parar (campesino y doble crema) y cada 100 s pasa algo: atasco,
  paro pedido por el MES, falla del robot, orden mal hecha, lavado programado, peso a la baja, orden urgente, robot sin señal,
  rechazo, orden con aviso y orden para más tarde. El peso vuelve solo a lo normal a los 5 minutos. En unos 20 minutos salen todos.
- **Operador simulado:** encendido, activa el modo automático, reconoce alarmas, acepta los paros del MES, declara el paro de
  cambio de producto, rearma el robot y vuelve a arrancar la línea. Apagado, el operador es usted.
- **Botones:** cada suceso se puede provocar a mano, y «Qué mirar» explica qué debe pasar en el SCADA.
- El operador simulado **nunca cierra el turno**: cerrar el turno envía el correo de verdad.
- La franja del peso en el tiempo necesita las primeras 100 piezas (unos 10 minutos de línea andando).
