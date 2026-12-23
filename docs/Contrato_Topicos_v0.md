# Contrato de tópicos MQTT · v0 (provisional)

**APM 2026-2 · Reto de Comunicaciones Industriales · Portátil 3 (SCADA)**
Estado: **P1 ya tiene su propia interfaz y el SCADA la adopta tal cual (§2b): P1 no cambia nada.**
P2 adopta este contrato (§2 y §3). Los nombres de P1 se confirmaron con su flujo exportado
(`PC1_Pasarela_Tramo.json`). **Falta la prueba con los equipos reales.**

---

## 0. El proceso

Arquitectura del profesor: **estrella con el Portátil 3 al centro.** P1 y P2 se comunican por
MQTT con P3, que recibe los datos de ambos **en paralelo**; no hay enlace P1 ↔ P2.

```
  [ P1 · NX + PLC · Node-RED ] ◀──MQTT──▶ ┌──────── P3 ────────┐
                                          │ Mosquitto (broker) │
  [ P2 · ABB · Node-RED      ] ◀──MQTT──▶ │ Node-RED · SCADA   │
                                          └────────────────────┘
```

En el proceso, la banda de NX (P1) es la primera etapa y la celda ABB (P2) viene a continuación:
**la misma señal de NX arranca la secuencia en RobotStudio.** P1 la publica y P2 se suscribe a ella;
el mensaje pasa por el broker del Portátil 3 y el SCADA la muestra.

> **Consecuencia que hay que asumir:** como el broker vive en el Portátil 3, **todo** depende de
> él — también la señal NX → ABB. Si P3 se apaga, la línea pierde la comunicación. Es coherente
> con la arquitectura pedida (P3 es el centro), pero conviene decirlo en las conclusiones como
> aspecto pendiente para una planta real (broker redundante o enlace directo PLC ↔ robot).

---

## 1. Broker

| Parámetro | Valor |
|---|---|
| Broker | **Mosquitto en el Portátil 3** |
| Dirección | IP del Portátil 3 en el hotspot del día de la prueba (se confirma ese día) |
| Puerto | 1883 · sin TLS |
| Acceso | Sin usuario, o con usuario y contraseña por equipo (`p1`, `p2`, `mes`) y permisos por tópico: ver [`Seguridad.md`](Seguridad.md) |
| Raíz de tópicos | `apm/` |

> **Si no están en la misma red** («Iniciar SCADA por internet.cmd»): P1 y P2 usan el broker público
> `broker.hivemq.com:1883`, sin usuario, con los mismos tópicos. El SCADA usa ese broker solo para los equipos
> (`apm/nx/…`, `apm/abb/…`, `integramotion5/…`, `apm/scada/online`); todo `apm/mes/…` sigue en el Mosquitto del Portátil 3,
> que es donde está el MES. Es un broker sin clave: sirve para probar con equipos simulados, no para una planta.

> El día de la grabación P1 y P2 cambian la IP del broker en su nodo `mqtt-broker` y, si las claves están activas, ponen
> allí su usuario y contraseña.

---

## 2. Tópicos

`<sis>` es `nx` (línea NX / PLC, Portátil 1) o `abb` (celda ABB, Portátil 2).

| Tópico | Publica | Lee | Payload | QoS | Retain |
|---|---|---|---|---|---|
| `apm/<sis>/tag/<nombre>` | P1 / P2 | P3 | valor (`true`, `12`, `0.48`) **o** `{"v": valor}` | 0 | sí |
| `apm/<sis>/estado` | P1 / P2 | P3 | `"EN_MARCHA"` · `"DETENIDO"` · `"FALLA"` | 1 | sí |
| `apm/<sis>/cmd` | **P3** | P1 / P2 | `{"cmd":"START","id":"nx-…","origen":"P3-SCADA","ts":…}` | 1 | **NO** |
| `apm/<sis>/online` | P1 / P2 (aviso de nacimiento y LWT) | P3 | `"1"` al conectar · `"0"` como LWT | 1 | sí |
| `apm/scada/online` | P3 | P1 / P2 | `"1"` · `"0"` | 1 | sí |

### Tags de la línea E16 (la rúbrica pide ≥ 2 por sistema)

Línea del proyecto IntegraMotion, módulo 4: **banda de entrada** (NX) → **zona de toma** → **robot
IRB 360** (ABB) → **alvéolo de la termoformadora E16**. Las señales de ABB son las que el módulo 4
(§8) pide de la celda: *pieza tomada, cavidad llena, falla*.

| Sistema | Tag | Tipo | Qué es | Origen sugerido |
|---|---|---|---|---|
| NX | `apm/nx/tag/banda` | booleano | motor de la banda en marcha | bit de salida del motor en Logix |
| NX | `apm/nx/tag/pieza_en_toma` | booleano | la pieza llegó al tope de la zona de toma. El sinóptico la dibuja y hay alarma si espera más de 15 s con la línea en marcha. **No arranca al robot:** eso lo hace `integramotion5/robot/start` (§3, regla 7) | sensor de presencia al final de la banda en NX |
| NX | `apm/nx/tag/piezas_entrada` | entero | piezas que entraron a la banda | contador (`.ACC`) en Logix |
| NX | `apm/nx/tag/velocidad` | número | velocidad de la banda (m/s) | opcional |
| NX | `apm/nx/tag/posicion_pieza` | número 0–100 | **opcional:** % del recorrido de la pieza por la banda. Si se publica, el sinóptico dibuja la pieza moviéndose con su posición real; si no, la pieza solo aparece al llegar a la toma | posición del componente en NX, o tiempo transcurrido / tiempo de recorrido |
| ABB | `apm/abb/tag/programa` | booleano | programa RAPID en ejecución | estado del controlador (OPC UA) |
| ABB | `apm/abb/tag/pieza_tomada` | booleano | el robot lleva la pieza (desde que cierra la pinza hasta que la suelta). **P1 la usa para liberar la zona de toma** | señal digital / variable RAPID |
| ABB | `apm/abb/tag/cavidad_llena` | booleano (pulso) | dejó la pieza en el alvéolo | señal digital / variable RAPID |
| ABB | `apm/abb/tag/piezas_cargadas` | entero | piezas cargadas en la termoformadora. **De aquí sale el ciclo por pieza** | `PERS num` de RAPID |
| ABB | `apm/abb/tag/tomas_fallidas` | entero | tomas fallidas (el caso supone 1 %) | `PERS num` de RAPID |
| ABB | `apm/abb/tag/ciclo_robot` | número | duración del último movimiento (s) | opcional |

**Mínimo indispensable:** `banda` y `pieza_en_toma` de la línea (con la interfaz real de P1 salen de `BT01_Run` y
`PE01_Detect`, §2b); `programa` y `piezas_cargadas` de P2. Con eso funcionan el sinóptico, el ciclo por pieza y las piezas
por hora.

**Si P1 o P2 ya usan otros nombres**, no tienen que cambiarlos: se ajusta el «mapa» en la función
*Inicializar* del SCADA (pestaña 00). Además, la tarjeta de cada sistema muestra **cualquier** tag
que llegue a `apm/<sis>/tag/...`.

---

## 2b. P1 · lo que YA publica (el SCADA se adapta)

P1 (PLC de la línea) publica con sus propios nombres. La pestaña **15 · Traductor de P1** los convierte
al modelo interno del SCADA; los tags `apm/nx/...` de la tabla anterior ya **no son necesarios** para P1
(siguen funcionando si algún día los publica).

| Tópico de P1 | Dirección | Contenido |
|---|---|---|
| `integramotion5/linea/estado` | P1 → SCADA | **Un solo JSON** con el estado del PLC (abajo). Publicar **cada ≤ 5 s** (idealmente 1 s) aunque no cambie nada: sin mensajes, el SCADA lo da por «sin señal» |
| `integramotion5/linea/inspeccion` | P1 → SCADA | Una pieza por mensaje: `{"pieza":18,"peso":507.9,"minimo":495,"resultado":"Conforme","causa":"","ts":…}` (`pieza` es el número de pieza; confirmado con el `.json` de P1). `resultado`: `Conforme` / `Rechazada`; `causa`: `Bajo peso`, `Metal detectado` o `Pedido del operador` (vacía si es conforme). Rechazo por debajo de **495 g** |
| `integramotion5/robot/start` | P1 → P2 (el SCADA escucha) | `{"pieza":7,"ts":…}` — P1 lo publica al iniciar su ciclo de carga (flanco de `R2`). **Es lo que arranca al robot de P2** |
| `integramotion5/robot/done` | P2 → P1 (el SCADA escucha) | P2 avisa que terminó de cargar esa pieza: `{"pieza":7,"ok":true}` (`ok:false` si la toma falló). El SCADA mide el tiempo entre `start` y `done` como **respuesta de P2** |
| `integramotion5/linea/cmd` | SCADA → P1 | Texto plano: `start` · `stop` · `reject` (rechazar la siguiente pieza: solo para pruebas) |

Campos del JSON de estado y cómo los usa el SCADA:

| Campo de P1 | Se muestra como | Para qué |
|---|---|---|
| `Auto` | estado de la línea: **EN MARCHA / DETENIDO** | arranque, parada y **confirmación de comandos** (START confirmado cuando `Auto` pasa a `true`) |
| `BT01_Run` · `BT02_Run` | `banda` · `transferencia` | motor de la banda de entrada · de la banda de transferencia |
| `PE01_Detect` | `pieza_en_toma` | sensor de la zona de toma (informativo; el robot de P2 arranca con `robot/start`) |
| `R0`–`R9` · `S0`–`S4` · `I0`–`I5` | `paso_robot` · `paso_E16` · `paso_E18` | paso activo del Grafcet del robot del gemelo, la termoformadora E16 y la inspección E18 |
| `Count_Pick` | `piezas_tomadas` | piezas que toma el robot (se usa para el ciclo y el OEE **si P2 no publica su contador**) |
| `Count_OK` · `Count_Reject` | `conformes` · `rechazadas` | **calidad del OEE** (inspección E18) |
| `Reject_Req` | rechazo pendiente | prueba de rechazo solicitada y aún no ejecutada |

Los bits sueltos de los Grafcet no se reenvían a las tarjetas: se reduce cada uno a su paso activo.
Peso (< 495 g) y detector de metales los **simula** el gemelo digital de P1.

**El robot que se muestra es el de P2.** La secuencia `R0`–`R9` es el robot del gemelo de P1 (se ve como
`paso_robot` en su tarjeta); el sinóptico, la tarjeta del robot y el OEE usan los tags de **P2** (`apm/abb/...`).

---

## 3. Reglas que importan

> **Publicar periódicamente.** Cada equipo publica su estado (y sus variables) **cada 1 o 2 s aunque no cambien**. El SCADA
> da por «sin señal», y no cuenta como en marcha, a quien lleve más de 15 s callado, aunque haya anunciado su conexión.

> **El P2 real** publica `integramotion5/robot/estado` `{Habilitado, Marcha, En_Punto_Fin, Puerta_Abierta, ts}` y escucha
> `start` / `stop` (texto) en `integramotion5/robot/cmd`. El SCADA toma **`Habilitado`** como estado del robot (en servicio o
> detenido); `Marcha` es solo «cargando una pieza ahora» y se apaga entre pieza y pieza. Los mandos salen por ahí y también por
> `apm/abb/cmd`. Un `robot/done` sin número de pieza se empareja con el `robot/start` más antiguo sin respuesta.

> **Un valor guardado no es un dato en vivo.** Lo que el broker entrega marcado como retenido (al suscribirse o reconectar)
> se muestra marcado como «dato guardado», pero **no** cuenta como señal de vida, **no** confirma un mando ni se da por «ya
> estaba en marcha», y los avisos `robot/start` y `robot/done` guardados se ignoran. En cuanto llega un dato en vivo (aunque
> se publique con `retain`, a quien ya está suscrito le llega sin esa marca), todo vuelve a lo normal. P1 y P2 no tienen que
> cambiar nada, pero deben publicar su estado o sus variables **en vivo** más seguido que cada 15 s, como ya se pedía.

1. **Los comandos nunca llevan `retain`.** Un `START` retenido volvería a arrancar la línea en
   cuanto un cliente se reconecte.
2. **`estado` debe leerse del sistema real, no copiarse del comando.** El SCADA confirma un
   comando cuando `estado` cambia al valor esperado (`START` → `EN_MARCHA`, `STOP` → `DETENIDO`).
   Si P1/P2 se limitan a devolver el comando recibido, la confirmación no prueba nada — y la
   rúbrica exige *respuesta observable en el sistema*, no mensajes MQTT.
   - P1: `estado` sale del mismo bit del PLC que mueve la banda en NX.
   - P2: `estado` sale del estado de ejecución del controlador / RAPID leído por OPC UA.
3. **Publicar `estado` al cambiar** (con `retain`), y los tags al cambiar o periódicamente (1 s).
4. **Aviso de nacimiento y LWT** en el nodo `mqtt-broker` de P1 y P2:
   - *Birth*: tópico `apm/<sis>/online`, payload `1`, QoS 1, retain.
   - *Will*: tópico `apm/<sis>/online`, payload `0`, QoS 1, retain.
   - *Close*: igual que *Will*.
   Así el SCADA sabe si el portátil se cayó. Si no se configura, el SCADA lo deduce del tráfico.
5. **`STOP` nunca se bloquea.** El SCADA puede bloquear un `START` (línea acoplada), nunca
   una parada. Con la **línea acoplada** (lo normal) el SCADA también **envía `STOP` sin que nadie lo pulse**: si la línea
   NX o el robot se detienen o entran en falla, se lo manda al otro, y no deja el robot en marcha sin la línea. Es el mismo
   mensaje de siempre; P1 y P2 no cambian nada.
6. **La parada del SCADA es operativa: no sustituye las funciones de seguridad de la celda**
   (§5 del reto). Las seguridades de la celda ABB viven en la celda.
7. **La señal de transferencia NX → ABB la publica P1 y la lee P2 por el broker; el flujo del SCADA no la
   reenvía** (si la lógica de P3 falla, la señal sigue llegando mientras el broker esté arriba).
   Con la interfaz real de P1 es **`integramotion5/robot/start`** (JSON `{pieza, ts}`, lo publica P1 al iniciar su
   ciclo de carga): **P2 se suscribe a ese tópico, arranca su rutina y al terminar publica `integramotion5/robot/done`.**
   Con el robot detenido (STOP del SCADA) P2 ignora el `start`: la pieza queda sin cargar y el SCADA lo alarma.
   `START`/`STOP` de ABB desde el SCADA **habilita o deshabilita** la celda; cada ciclo lo dispara la
   señal de NX.

---

## 4. Cómo recibir el comando (ejemplo para P1 / P2)

```
[mqtt in  apm/nx/cmd · QoS 1 · salida: objeto JSON]
        → [function]  msg.payload = (msg.payload.cmd === "START"); return msg;
        → [nodo de escritura al PLC / OPC UA: bit de marcha]
```

El SCADA también tolera que `estado` llegue como `true`/`false`, `"RUN"`/`"STOP"` o
`"RUNNING"`/`"STOPPED"`, pero el formato preferido es el de la tabla.

---

## 5. Hacia el MES · registro del turno

Al **cerrar el turno** desde el panel, el SCADA publica el registro del turno (ISA-95, nivel 3):

| Tópico | Publica | Lee | QoS | Retain |
|---|---|---|---|---|
| `apm/mes/turno` | P3 (al cerrar el turno) | MES | 1 | **sí** (último turno cerrado) |

```json
{
  "tipo": "registro_turno", "version": 2, "id": "TURNO-E16-20261122-0331", "origen": "P3-SCADA",
  "planta": "Lácteos Fúquene · Quesería", "linea": "E16 · carga de la termoformadora",
  "inicio": "2026-11-22T08:31:32.655Z", "fin": "2026-11-22T08:32:41.045Z",
  "tiempos_s":  { "turno": 67, "en_marcha": 57, "paros": 10 },
  "oee":        { "disponibilidad": 0.8509, "rendimiento": 0.9415, "calidad": 0.8889, "oee": 0.7121 },
  "produccion": { "buenas": 8, "fallidas": 1, "plan": 11, "cumplimiento_plan": 0.7121, "procesadas": 9,
                  "calidad_origen": "inspeccion_E18", "rechazos_por_causa": { "Peso bajo": 1 } },
  "perdidas_piezas": { "teorico": 11, "paros": 2, "velocidad": 0, "rechazos": 1 }, "piezas_hora": 479.1,
  "peso_inspeccion": { "n": 9, "medio_g": 505.1, "desviacion_g": 7.4, "min_g": 491.3, "max_g": 525.6, "minimo_g": 495, "margen_g": 10.1,
                     "bajo_minimo": 1, "cpk_inferior": 0.46, "pct_bajo_minimo_esperado": 8.5, "peso_objetivo_g": 524.4,
                     "histograma": [ { "desde_g": 490, "n": 4 }, { "desde_g": 492, "n": 3 } ] },
  "robot": { "tomas": 9, "fallidas": 0, "fuente": "nx" },
  "alarmas_turno": [ { "hora": "03:32:10", "sistema": "ABB", "mensaje": "…" } ],
  "linea_tiempo": { "linea": [ { "estado": "EN_MARCHA", "desde": "…", "hasta": "…" } ], "nx": [], "abb": [] },
  "ciclo_ideal_s": 6, "ciclo_medido_s": 7.78,
  "referencia_caso": { "fuente": "Caso de estudio, módulo 4 (termoformadora E16)", "oee_carga_manual": 0.6221, "oee_con_robot": 0.6998 },
  "paros": [ { "equipo": "Robot ABB", "estado": "DETENIDO", "desde": "…", "hasta": "…", "duracion_s": 10 } ],
  "paros_total": 1,
  "eventos": { "comandos": 2, "confirmados": 2, "bloqueos": 0, "alarmas": 0, "sin_respuesta": 0 }
}
```

Fracciones de 0 a 1; fechas en ISO 8601 (UTC); `paros` lista los 20 más largos (de 2 s o más).
`buenas` / `fallidas` son la base de la **calidad**: `conformes` / `rechazadas` de la inspección E18 de P1
(`calidad_origen: "inspeccion_E18"`) o, si P1 no la publica, las cargadas / tomas fallidas del robot
(`"tomas_robot"`). `procesadas` son las piezas que tomó el robot (base del rendimiento). Los nombres de
`rechazos_por_causa` vienen de P1 por MQTT: quien los muestre debe escaparlos.
Versión 2 agrega `perdidas_piezas` (posibles en el turno − paros − velocidad − rechazos = buenas, en piezas),
`piezas_hora`, `peso_inspeccion` (estadística de todas las piezas pesadas), `robot`, `alarmas_turno` y
`linea_tiempo` (hasta 60 tramos por fila). Todo lo de la versión 1 sigue igual.
Además de `linea`, `nx` y `abb`, `linea_tiempo` trae la fila `programa` (o `null` si en el turno no hubo órdenes ni paros
programados), que dice si cada tramo estaba programado. Sus valores de `estado` son **`PROGRAMADO`**, **`PARO_PROG`** (paro
programado con la línea detenida; no cuenta en el OEE) y **`SIN_PROGRAMA`**. El nombre del paro programado es exactamente
`PARO_PROG`: quien lea esta fila debe buscar ese valor. No confundirlo con `PROGRAMADO` de `apm/mes/paro/estado`, que es la
respuesta a un paro pedido por el MES.
`peso_inspeccion` trae el histograma (barras de 2 g), la capacidad frente al mínimo (`cpk_inferior` = (promedio − mínimo) ÷ 3σ,
suponiendo peso normal) y `peso_objetivo_g` (peso medio con el que el Cpk sería 1,33).

**Documento de turno (valor agregado):** al cerrar el turno el SCADA genera un PDF A4 (`informes/<id>.pdf`) con resumen y
observaciones, cascada de pérdidas, diagrama de estados, histograma de peso con Cpk, tendencia con los turnos archivados y
bloque de firmas; lo adjunta al correo y lo ofrece en `http://localhost:1881/informe/turno.pdf`. También: `/informe/turno` (documento),
`/informe/turno.json` (este registro), `/informe/historial` y `/informe/turnos.csv` (Excel). `?id=` pide un turno anterior.
**Integridad del registro (lo que el MES puede dar por cierto sin recalcular):**

- **OEE = buenas × ciclo ideal ÷ tiempo programado** (disponibilidad × rendimiento × calidad). **Tiempo programado** = tiempo con una orden del MES vigente, sin cumplir y desde la hora `inicio` de su ventana, más todo el tiempo en que la línea esté en marcha. Si desde que abrió el SCADA el MES nunca ha mandado una orden (operación manual), no hay programa y la base es el turno completo (`oee.base`: `tiempo_programado` o `turno_completo`). Fuera del tiempo programado, estar detenida **no es un paro**. Aparte van `oee.utilizacion` (programado ÷ turno) y `oee.oee_turno_completo`; `tiempos_s` trae `turno`, `programado`, `sin_programa`, `en_marcha` y `paros` (programado − en marcha). Un turno sin tiempo programado no tiene OEE (`null`, no cero). Los **paros programados** declarados (ver más abajo) también salen del tiempo programado. Una toma fallida del robot resta una sola vez: con la inspección E18 resta tiempo (rendimiento) porque no es una pieza; sin ella resta en la calidad. `cumplimiento_plan` coincide con el OEE salvo cuando el rendimiento se topa en 100 %.
- `perdidas_piezas`: `teorico − paros − velocidad − rechazos = buenas` exacto (enteros; la velocidad es el residual, e incluye las tomas fallidas).
- `ciclo_medio_turno_s` = tiempo en marcha ÷ piezas procesadas (definición del turno). `ciclo_medido_s` es el ciclo reciente (promedio entre las últimas cargas) y puede diferir.
- `produccion.sin_orden` = buenas y rechazadas del turno que no se asignaron a ninguna orden (antes de recibir una o entre dos órdenes). `orden` y `ordenes_cerradas` traen `producido_turno` / `rechazadas_turno` (incremento SOLO de este turno) además del acumulado de la orden, que puede abarcar varios turnos: **sumar `producido_turno`, nunca `producido`, para no contar dos veces**. buenas del turno = Σ `producido_turno` + `sin_orden.buenas`.
- `peso_inspeccion.minimo_g` es el límite del Cpk (el último vigente; `limites_g` lista los cambios con su hora) y `bajo_minimo` cuenta las piezas bajo ese mismo límite cuando se inspeccionaron. `limite_aplicado_g` es el que aplicó la inspección de la línea y `bajo_limite_aplicado` las piezas bajo ese otro límite (rechazo real por peso). Si difieren, la orden del MES pidió un peso mínimo distinto del que aplica la línea.
- `peso_inspeccion.tendencia`: peso medio, desviación y piezas bajo el mínimo por bloque de 30 min (60 min si el turno pasa de 4 h); permite ver una deriva que el histograma agregado esconde.
- `datos_de_ensayo: true`: durante el turno un equipo estuvo en modo ENSAYO; parte de los datos son inventados y el MES no
  debe usarlos para indicadores. `control_de_acceso` dice quién operó y quién cerró el turno (si hay inicio de sesión).
- `automatizacion`: qué hizo el modo automático de órdenes en el turno (`modo_automatico_al_cierre`, `inicios_automaticos`, `cierres_automaticos`, `cancelados_por_operador`, `decisiones_en_casos_especiales`). `datos_turno_completos: false` = cierre provisional (falta el responsable o los trabajadores): para el MES es información faltante, no un turno sin personal.
- `peso_inspeccion.especificaciones_sincronizadas` es `false` cuando el límite de la orden y el que aplica la inspección difieren; entonces `aceptadas_bajo_limite_orden` cuenta las piezas que la inspección dejó pasar pero que incumplen el límite de la orden.
- En el registro de una orden, `duracion_s` llega hasta que se cumplió la meta (o hasta el cierre si no se cumplió) y `duracion_hasta_cierre_s` hasta el cierre administrativo.
- Las marcas de tiempo van en **UTC**; `zona_horaria` indica la de la planta. El registro de una orden despachada (`registro_orden`) se publica aparte **y** también viaja en `ordenes_cerradas` del turno: el MES identifica por `id` y no debe sumarlo dos veces.
- **La orden se cumple con piezas buenas** (cambio del 28-nov-2026). Las rechazadas salen de la línea y no llegan al empaque, así que **no** completan un lote ni la orden: una orden de 30 se cumple con **30 buenas**. Las rechazadas quedan anotadas en el lote que se estaba llenando; en un lote completo, `buenas` = su tamaño. El registro de la orden trae `procesadas` (buenas + rechazadas), `producido` (buenas), `rechazadas` y `rendimiento_buenas` (buenas ÷ procesadas); **`cumplimiento` = buenas ÷ meta** y **`excedente` = buenas que pasan de la meta**. Para el MES: **la merma de una orden es `rechazadas`**, y para sacar las piezas buenas la línea procesa más que la meta (cuenta para la materia prima). `producido_turno` y `rechazadas_turno` siguen siendo buenas y rechazadas del turno. Antes de este cambio, el lote y la orden se completaban con las procesadas.
- **Sin modo automático.** El SCADA final no arranca ni cierra órdenes solo: lo hace el operador. El modo automático que describen otros apartados existe únicamente al practicar con el simulador, y `automatizacion` en el registro del turno llega en cero.
- Al recibir una orden, si su ventana (`inicio` → `fin`) no alcanza para la meta ni a ciclo ideal sin ninguna pérdida, el acuse sale `ACEPTADA_CON_AVISO` explicando el tiempo mínimo necesario. Validar la capacidad antes de liberar la orden es tarea del MES; el SCADA solo avisa.

---

### Gestión de alarmas en el registro (`gestion_alarmas`)

Desempeño del sistema de alarmas del turno (ANSI/ISA-18.2). `indicativo: true` si el turno duró menos de 30 min.

- `anunciadas` (igual a `eventos.alarmas`), `promedio_por_10min`, `pico_en_10min`, `pct_periodos_en_avalancha`, `por_prioridad`.
- `repetitivas[]` (`veces`, `max_en_60s`), `fugaces`, `obsoletas[]` (`duracion_s`, `sigue_activa`; umbral en `umbral_obsoleta_s`).
- `mas_frecuentes[]`, `reconocidas`, `normalizadas_sin_reconocer`, `mediana_reconocer_s`.
- `supresiones[]`: `clave`, `mensaje`, `prioridad`, `motivo`, `detalle`, `por`, `desde`, `hasta`, `prevista_min`,
  `terminada_por` (`VENCIDA`, `OPERADOR`, `ESCALADA`; `null` si sigue en curso), `en_curso`, `activaciones_ocultadas`.
- `referencias`: los valores de comparación usados.

`clave` identifica la alarma de forma estable (`broker`, `nx.enlace`, `abb.falla`, `linea.espera`, `abb.congelado`,
`paro.vencido`, `turno.limite`, …); el texto de `mensaje` puede cambiar.

### Lo mismo en B2MML (ISA-95)

El registro del turno se publica además como `OperationsPerformance` en `apm/mes/b2mml/desempeno`, y el MES puede mandar
su programa como `OperationsSchedule` en `apm/mes/b2mml/programa` (**sin retener**). Correspondencia, reglas y ejemplos en
[`B2MML.md`](B2MML.md).

## 5b. MES → SCADA (aguas arriba)

El MES **pide**; el SCADA valida, aplica lo seguro, **pide la decisión del operador** y responde. Reparto de decisiones:
[`Alcance_SCADA_vs_MES.md`](Alcance_SCADA_vs_MES.md). Todo lo que llega por MQTT es entrada no confiable: se valida, se acota
y se limpia antes de mostrarlo.

| Tópico | Publica | Lee | QoS | Retain | Para qué |
|---|---|---|---|---|---|
| `apm/mes/orden` | MES | SCADA | 1 | opcional (ver abajo) | Orden de producción de la línea E16 |
| `apm/mes/orden/estado` | SCADA | MES | 1 | **sí**, salvo `EN_COLA` y `RETIRADA_DE_COLA` | Acuse: `ACEPTADA` · `ACEPTADA_CON_AVISO` · `RECHAZADA` (con motivos y sugerencia) · `EN_COLA` · `ACTIVADA` · `ACTIVADA_CON_AVISO` · `RETIRADA_DE_COLA` · `CUMPLIDA` · `COMPLETADA` · `CERRADA_INCOMPLETA` · `RETIRADA` · `REEMPLAZADA` |
| `apm/mes/orden/cola` | SCADA | MES | 1 | **sí** | Orden vigente y lista de espera |
| `apm/mes/orden/cierre` | SCADA | MES | 1 | **sí** | Registro de la orden despachada: lotes, tiempos, piezas (ver abajo) |
| `apm/mes/solicitud` | MES | SCADA | 1 | no | Solicitud de acción: `PARO` o `CERRAR_TURNO` |
| `apm/mes/solicitud/resp` | SCADA | MES | 1 | no | `ACEPTADA` · `RECHAZADA` · `VENCIDA` · `REEMPLAZADA` |
| `apm/mes/turno` | SCADA | MES | 1 | **sí** | Registro del turno cerrado (§5) |
| `apm/mes/turno/ack` | MES | SCADA | 1 | no | Acuse de recibo del registro: `{"id":"TURNO-E16-…"}` |
| `apm/mes/paro` | MES | SCADA | 1 | no | Paro programado (ver más abajo) |
| `apm/mes/paro/estado` | SCADA | MES | 1 | no | Respuesta al paro programado |

**Retención de `apm/mes/orden`:** las órdenes en cola van **sin retener**. Retener la orden vigente es opcional: el SCADA la
acepta igual, pero el broker se la volverá a entregar a un SCADA reiniciado, que la contará desde cero. El MES del proyecto
no retiene ninguna.

```json
// apm/mes/orden
{ "id": "OP-20261124-01", "linea": "E16", "lotes": ["B-Q1-001", "B-Q1-002"],
  "producto": "Q1 campesino 500 g", "receta": "RM-Q1-v3", "tina": "TQ-301", "ciclo_ideal_s": 6.0,
  "peso_minimo_g": 495, "peso_objetivo_g": 505, "inicio": "2026-11-24T13:00:00Z", "fin": "2026-11-24T21:00:00Z", "nota": "…" }
// apm/mes/solicitud
{ "id": "SOL-1", "accion": "PARO", "motivo": "Lote de materia prima en revisión de calidad", "origen": "MES" }
```

Qué hace el SCADA con cada cosa:

- **Orden y lotes.** La quesería produce por **lotes de tina**, no por pieza suelta. Dato del proyecto (IntegraMotion,
  módulo 4 §2.3): **1 lote de campesino = 4.500 L de leche = 549 kg = 1.098 piezas de 500 g**. Una orden es un **número
  entero de lotes**: se expresa con `lotes` (lista de ids `["B-Q1-001", …]` o un entero) y/o `meta_piezas`.
  - `meta_piezas` debe ser múltiplo del lote. Si no, **se rechaza** y el acuse sugiere las metas válidas más cercanas
    (p. ej. 150 piezas → `opciones: [{lotes: 1, meta_piezas: 1098}]`; 2.000 → 1 lote (1.098) o 2 lotes (2.196)).
    La regla está en la configuración (`mes.regla`): `multiplo` (por defecto) o `aviso` (se acepta con aviso y el último
    lote queda incompleto). *El proyecto no escribe esta regla como tal: se deduce de que las tinas producen lotes completos
    (la oferta cuenta «lotes al día»); confirmarla con el cliente.*
  - `piezas_por_lote` (opcional) es el lote del MES; si difiere de 1.098 se acepta **con aviso de lote de prueba** (sirve
    para demostrar una orden en minutos).
  - Otros campos: `producto`, `receta`, `tina` (por defecto los de campesino), `ciclo_ideal_s` 1–60 s, pesos 300–800 g,
    `linea` (si viene, `E16`), `inicio`, `fin`. Si algo no cumple: `RECHAZADA` con los `motivos` y el modelo no cambia.
  - **Avance.** El SCADA cuenta las piezas buenas **desde que llega la orden** (una orden puede abarcar varios turnos) y las
    reparte entre sus lotes en orden; guarda la hora de inicio y de fin de cada lote. La página Turno muestra el lote en curso,
    el avance y la proyección al final de la ventana `inicio`–`fin`.
  - **Orden cumplida.** Al llegar a la meta el SCADA lo anota, acusa `CUMPLIDA` al MES (con duración y lotes) y muestra una
    franja azul en todas las páginas: **«Cerrar orden»** (despacha: publica el registro en `apm/mes/orden/cierre` y acusa
    `COMPLETADA`), **«Cerrar y parar línea»** (además STOP a NX y ABB) o **«Seguir»** (la orden sigue abierta y lo que salga
    cuenta como **excedente**). Sin decisión del operador la línea no se detiene sola. Los botones se activan 1 s después de
    aparecer la franja.
  - `ciclo_ideal_s` → ciclo ideal del OEE. **Se aplica al empezar un turno**: con el turno en marcha (más de 60 s) espera al
    siguiente, porque cambiar la base del OEE a mitad de turno falsearía el acumulado (`aplica.ciclo_ideal_s: "proximo_turno"`).
  - `peso_minimo_g` → límite que muestran Calidad, el Cpk y el informe, y que **se envía a P1** (§5c). **El rechazo lo
    sigue decidiendo P1**: mientras P1 no demuestre que toma lo enviado y aplique otro límite, el acuse es
    `ACEPTADA_CON_AVISO` y lo dice.
  - Un **mensaje vacío** en `apm/mes/orden` **retira la orden vigente** (así se borra una orden retenida: se publica vacío y
    retenido; a un SCADA que ya está conectado le llega como un mensaje vacío cualquiera). El mismo retenido al reconectar no
    repite nada.
  - **Salir sin el operador.** Si la vigente se retira o la reemplaza otra, el SCADA publica en el momento su registro en
    `apm/mes/orden/cierre`, lo archiva y acusa `RETIRADA` o `REEMPLAZADA`, aunque no haya producido nada. Al informe del turno
    solo pasa si produjo. Al reemplazar, esos dos mensajes salen antes que el acuse de la orden nueva.
- **Registro de la orden** (`apm/mes/orden/cierre`, retenido), para que el MES cierre la orden y concilie:
  `{tipo:"registro_orden", id, estado: COMPLETADA | CERRADA_INCOMPLETA | RETIRADA | REEMPLAZADA, meta_piezas, producido,
  excedente, rechazadas, cumplimiento, inicio_real, cumplida, duracion_s, ventana_programada_s, a_tiempo, ritmo_piezas_h,
  ciclo_medio_s, lotes:[{id, piezas, buenas, rechazadas, inicio, fin, duracion_s}]}`. Se guarda también en `informes/ORDEN-<id>.json`,
  se lista en `/informe/historial` y aparece, con sus lotes, en el PDF del turno. El registro del turno lleva `orden` (la vigente,
  con el avance de sus lotes) y `ordenes_cerradas` (las cerradas en ese turno).
- **Sin broker no se pierde el cierre.** Si al cerrar un turno o una orden el SCADA no tiene conexión con el broker, el
  informe (JSON y B2MML) y el registro de la orden se guardan en `informes/pendientes_mes.json`. Al volver la conexión se
  espera 20 s (para que el MES alcance a reconectar) y se publican en orden, uno por segundo. Sobrevive a un reinicio del
  SCADA. Límite: si en ese momento el MES no está conectado y el broker se reinició, el broker solo le guardará el último de
  cada tópico; los demás quedan en `informes/`. «Publicado» no es «recibido»: del turno lo confirma el acuse del MES.
- **Código del producto.** El registro de la orden (y `orden` y `ordenes_cerradas` del turno) lleva `producto_id` cuando la
  orden lo trajo; `producto` sigue siendo el nombre.
- **Solicitud.** Aparece una franja cian en todas las páginas con **«Aceptar y parar» / «Cerrar turno ahora»** y
  **«Rechazar»**. *El MES no detiene la línea por su cuenta*: aceptar un `PARO` envía STOP a NX y a ABB por el flujo normal de
  comandos (con su confirmación); aceptar `CERRAR_TURNO` cierra el turno. Sin respuesta en 5 min vence y el MES se entera.
  El STOP operativo **no** sustituye la seguridad de la celda.
- **Acuse.** El panel y el historial muestran «MES ✓ recibió HH:MM» del último registro; el acuse se guarda también en el archivo
  de informes (`mes_ack`). El registro del turno lleva `orden: {id, meta_piezas, cumplimiento}` para que el MES concilie.

El simulador (pestaña 90 y página **Simulador**, solo en modo simulador) hace de MES: manda órdenes (buena, corta, en
cola, con error y en B2MML), solicitudes y paros programados, tiene un escenario completo y una jornada, y acusa recibo de
cada registro de turno. Como acusa 1,5 s después y vale el primer acuse, en ese modo «MES ✓ recibió» no prueba que haya
respondido el MES real.

---

### Cola de órdenes y producto (MES → SCADA)

- **`cola: true`** en una orden de `apm/mes/orden`: si hay otra orden vigente, la nueva **espera** en lugar de reemplazarla (sin vigente, arranca como siempre). Se manda **sin retener** (un mensaje retenido borraría al anterior). **`prioridad`** 1–9 (1 = la más urgente, por defecto 5); a igual prioridad, por orden de llegada. Reenviar el mismo `id` la actualiza.
- `{ "id": "…", "retirar": true }` saca una orden de la cola. La orden vigente se retira, como antes, con un mensaje retenido vacío.
- Acuses en `apm/mes/orden/estado`: `EN_COLA` (con `posicion`) y `RETIRADA_DE_COLA`, los dos sin retener, y `ACTIVADA` / `ACTIVADA_CON_AVISO` (pasó de la cola a ejecución; entonces aplica su ciclo ideal y su peso mínimo).
- **Estado de la cola**, retenido en `apm/mes/orden/cola` (`vigente` y la lista de espera). Se publica cada vez que cambia por cualquier camino (con hasta 1 s de demora), al arrancar el SCADA y al recuperar el broker.
- La cola vive en la memoria del SCADA: al reiniciarlo se pierde. El MES puede enterarse por `apm/scada/online`; **reenviar lo decide una persona en el MES**, después de revisar en el SCADA que esa orden no se haya producido ya (el MES del proyecto no reenvía solo).
- Con el **modo automático**, una orden que se cumple con otra en cola se despacha y la línea **sigue sin parar** si la siguiente es del mismo producto y ya llegó su hora; en los demás casos, y sin cola, se detiene.
- **`producto_id`** (`Q1` campesino, por defecto; `Q2` doble crema) elige el lote de referencia: Q1 = 4.500 L → 549 kg → 1.098 piezas; Q2 = 3.000 L → 409,7 kg → 819 piezas (la receta `RM-Q2-v1` y la tina `TQ-302` son supuestos hasta confirmarlas).
- La hora `inicio` de la ventana de una orden importa: el SCADA no cuenta como programado el tiempo anterior, y el modo
  automático **no arranca la línea antes de esa hora** (la anuncia en el panel; el operador puede adelantarla). Si la orden
  siguiente en cola aún no tiene su hora, al cumplirse la vigente el modo automático detiene la línea.
- **Cambio de producto:** se identifica por `producto_id` (sin él, por el código `Q1`, `Q2`… o el nombre en `producto`;
  conviene que el MES mande siempre `producto_id`). Si la orden en cola es de otro producto, el modo automático detiene la
  línea al cumplirse la vigente; y una orden de un producto distinto al que venía corriendo no arranca sola: queda para que
  el operador confirme que la línea está preparada. Si el MES manda el programa del día temprano, debe poner en cada orden la hora en que el producto estará listo.

### Paros programados (MES ↔ SCADA)

Mientras dura un paro programado, estar detenida **no cuenta contra el OEE**: ese tiempo sale del tiempo programado (`tiempos_s.paro_programado`). Si la línea produce durante el paro, ese tiempo sí es programado. El SCADA no detiene equipos por un paro programado.

- **MES → SCADA**, tópico `apm/mes/paro` (QoS 1, sin retener): `{ "id": "PP-…", "tipo": "CIP", "inicio": "…", "duracion_min": 30, "motivo": "…" }` (o `fin` en vez de `duracion_min`; sin `inicio`, empieza al llegar). Tipos: `CIP`, `CAMBIO`, `MANTENIMIENTO`, `DESCANSO`, `REUNION`, `OTRO`. Reenviar el `id` del paro en curso cambia su fin; `{ "id": "…", "retirar": true }` lo quita.
- **SCADA → MES**, tópico `apm/mes/paro/estado`: `PROGRAMADO`, `INICIADO`, `TERMINADO` (`por`: `TIEMPO_PREVISTO`, `OPERADOR`, `MES`, `NO_APLICADO`), `RETIRADO` o `RECHAZADO` (con `motivos`).
- El **operador** los declara con «Paro programado» (página Turno) y los termina desde ahí o desde la franja.
- **Reglas para que no escondan fallas:** no se aplican hacia atrás; duran de 1 a 480 min; lo que pase de lo previsto vuelve a contar como paro y deja una alarma MEDIA si hay una orden esperando; el operador no puede declarar uno con un equipo en falla; con el modo automático no arranca nada mientras dura.
- En el registro del turno, `paros_programados` trae tipo, origen (`OPERADOR` o `MES`), motivo, inicio, fin, `previsto_min`, `duracion_s`, `terminado_por`, `excedio_lo_previsto` y `en_curso` (uno en curso al cerrar sigue en el turno siguiente). Se cumple `programado + paro_programado + sin_programa = turno`.

## 5c. SCADA → P1 y P2 · los datos de la orden

El SCADA envía a los equipos **qué deben estar haciendo**. No arranca ni detiene nada. Publica al cambiar la orden, el lote,
el producto o el mínimo, y al recuperar el broker. **Retenido, QoS 1.**

| Tópico | Quién lee | Mensaje |
|---|---|---|
| `apm/nx/config` | P1 | `{orden, lote, producto_id, producto, receta, peso_minimo_g, version, ts, origen}` |
| `apm/abb/config` | P2 | `{orden, lote, producto_id, producto, version, ts, origen}` |

Sin orden, `orden`, `lote`, `producto_id` y `producto` van en `null` (el mínimo sigue siendo el vigente).
**Quien recibe valida** (P1: mínimo entre 300 y 800 g; si no, conserva el anterior).

**Enviado no es aplicado.** El SCADA solo da un dato por aplicado cuando el equipo lo muestra en lo que hace:

| Dato | Cómo lo demuestra el equipo |
|---|---|
| Peso mínimo | cada mensaje de `integramotion5/linea/inspeccion` trae en `minimo` el límite usado con **esa** pieza |
| Lote | el mismo mensaje trae `lote` (campo nuevo), el que tenía la pieza **al pesarse** |
| Producto en el robot | `apm/abb/tag/producto_aplicado` (`Q1` / `Q2`), **leído del controlador** y publicado como los demás tags |

Estados: `PENDIENTE` (aún no hay con qué comprobarlo, por ejemplo con la línea parada) · `APLICADO` · `SIN_DATO` (el equipo
no informa ese dato: «sin confirmar», **sin alarma**) · `DISTINTO` (hace otra cosa: **alarma MEDIA** con su ficha). Margen
antes de juzgar: 30 s en la línea (piezas que ya venían pesadas) y 20 s en el robot.

El registro del turno trae `especificacion_equipos`: lo último enviado y qué mostró cada equipo.

**Límite conocido (cambio de lote):** el SCADA cambia de lote cuando **cuenta en inspección** la última pieza del anterior.
Las que ya estaban pesadas conservan el lote viejo, así que en el cambio unas pocas piezas pueden quedar contadas en un lote
y marcadas con otro. Para trazabilidad manda el `lote` que trae cada pieza.

## 6. Pendiente

- [x] Adaptar el SCADA a lo que P1 ya publica (§2b). **Confirmado con el `.json` de P1 (`PC1_Pasarela_Tramo.json`)**:
      nombres de campo, `minimo` = 495, causas, publica cada 1 s y los comandos `start`/`stop`/`reject`.
- [x] El enlace con P2 que P1 ya tiene previsto (`robot/start` → `robot/done`) lo lee el SCADA (pestaña 15).
- [ ] P1: apuntar el campo *Server* de su nodo MQTT a la IP del Portátil 3 (hoy su SCADA de referencia usa HiveMQ público).
- [ ] P2: suscribirse a `integramotion5/robot/start`, ejecutar su rutina y publicar `integramotion5/robot/done` (§3, regla 7).
- [ ] Confirmar con P2 los tags y cómo se ejecuta START/STOP en RobotStudio.
- [ ] Nombre del equipo y responsables (para los archivos de entrega).
