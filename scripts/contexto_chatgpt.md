# Datos que un SCADA entrega a un MES · tres turnos de ejemplo

## Qué es esto
Tres turnos de 3 horas de una línea de empaque de una quesería (planta ficticia **Lácteos Fúquene S.A.S.**, línea **E16**): un robot delta ABB IRB 360 carga la termoformadora que empaca queso campesino de 500 g; una banda de entrada con PLC alimenta al robot; una inspección en línea (E18) pesa cada pieza y detecta metales. Los datos los produjo un **SCADA** (nivel 2 de ISA-95) y son los que ese SCADA le entregaría a un **MES** (nivel 3). Los turnos son simulados: el SCADA real procesó señales simuladas de la línea. No hay datos confidenciales.

Mi siguiente proyecto es construir ese **MES**. Entiendo que el MES es el paso que convierte variables físicas y KPIs de la planta (piezas, tiempos, OEE) en variables económicas (costo, margen, pérdida en dinero). Quiero tu opinión crítica sobre estos datos **como insumo para ese MES**.

## Archivos
- `TURNO-E16-…-0600`, `…-1400`, `…-2200`: turno de la mañana, de la tarde y de la noche del 23-nov-2026. De cada uno hay un **.json** (el registro estructurado que el SCADA publica al MES al cerrar el turno) y un **.pdf** (el reporte que ve el supervisor, con las mismas cifras).
- `ORDEN-…`: registro de una orden de producción despachada (lotes, tiempos, piezas).
- Las marcas de tiempo del JSON están en **UTC**; la hora local de Colombia es UTC−5 (los PDF y las alarmas usan hora local).

## Cómo se relacionan SCADA y MES en este diseño
- El **MES manda**: órdenes de producción en lotes enteros (1 lote de campesino = 4.500 L de leche → 549 kg de queso → 1.098 piezas de 500 g), con ventana de tiempo, peso mínimo y ciclo ideal; y solicitudes de PARO o de CERRAR_TURNO. El MES **pide, el operador decide** en el SCADA.
- El **SCADA entrega**: acuse de cada orden (aceptada / con aviso / rechazada), aviso de orden CUMPLIDA, registro de la orden al despacharla y el **registro del turno** al cerrarlo. El MES acusa recibo del turno.
- Reglas del caso: ciclo ideal 6,0 s por pieza (600 piezas/h); peso mínimo 495 g (por debajo se rechaza); un turno no puede pasar de 7 h (estos duran 3 h); OEE de referencia del proyecto: 62,2 % cargando a mano y 70,0 % con el robot.

## Cómo se calculan los indicadores del JSON
- **Tiempo programado** = tiempo con una orden del MES vigente (desde la hora de inicio de su ventana) más el tiempo en que la línea estuvo en marcha. Lo demás es tiempo sin programa: no es pérdida de la línea y se informa como **utilización** (programado ÷ turno). Los **paros programados** (lavado, cambio, mantenimiento, descansos; del operador o del MES) también salen del tiempo programado y van en `paros_programados`.
- **Disponibilidad** = tiempo con banda **y** robot en marcha ÷ tiempo programado.
- **Rendimiento** = piezas cargadas por el robot × ciclo ideal ÷ tiempo en marcha (una toma fallida no es una pieza: solo resta tiempo).
- **Calidad** = piezas conformes ÷ piezas inspeccionadas.
- **OEE** = disponibilidad × rendimiento × calidad = buenas × ciclo ideal ÷ tiempo programado.
- **Orden y lotes:** un lote son sus piezas (1.098 en total, buenas o no). El lote y la orden se cumplen al consumir esas piezas (**procesadas** = buenas + rechazadas); `producido` son las buenas y `rechazadas` la merma.
- **sin_orden** y **producido_turno**: la producción del turno que no pertenece a ninguna orden y el incremento de cada orden SOLO en ese turno (el acumulado de una orden puede abarcar varios turnos).
- **perdidas_piezas**: piezas posibles (tiempo programado al ciclo ideal) − paros − velocidad − rechazos = buenas.
- **peso_inspeccion**: estadística de peso de todas las piezas pesadas, Cpk solo del límite inferior (495 g o el que fije la orden) y peso medio recomendado para Cpk 1,33.
- **linea_tiempo**: tramos de estado (en marcha / detenido / falla / sin comunicación) de la línea, la banda y el robot.
- **orden** / **ordenes_cerradas**: la orden vigente al cerrar el turno y las que se cerraron dentro del turno, con sus lotes, tiempos y excedente.

## Lo que el SCADA NO entrega hoy (limitación conocida)
Costos de cualquier tipo, consumo de energía, de película o de empaque, litros o kg de leche realmente procesados, temperaturas o variables de proceso de la tina, tiempos de cambio de lote, horas-hombre (solo la lista de trabajadores), causas de paro clasificadas (solo el estado de la máquina) ni series de tiempo minuto a minuto (solo el resumen del turno, la línea de tiempo por tramos y el histograma de peso).

## Lo que quiero que hagas
Responde en español, con tablas cuando ayude, y **no inventes datos económicos**: si necesitas un supuesto (precio de la leche, costo por minuto de paro…), márcalo claramente como supuesto y deja la fórmula.

1. **Lectura de los tres turnos.** Sin que yo te diga qué pasó, cuéntame qué le pasó a cada turno y por qué, usando solo los datos. Señala qué conclusiones **no** puedes sostener con lo que hay.
2. **Del dato físico al dato económico.** Para cada KPI del registro (OEE, pérdidas en piezas, rechazos por causa, Cpk del peso, excedente de órdenes…), dime qué variable económica daría (costo del paro, costo de la merma, sobrepeso regalado, costo de oportunidad, margen por lote…), con la fórmula y **qué dato adicional haría falta** y de dónde saldría (ERP, contabilidad, el propio SCADA).
3. **Calidad del registro como contrato SCADA→MES.** ¿Qué le falta, qué le sobra, qué es ambiguo? Revisa identificadores (turno, orden, lote, equipo), unidades, zonas horarias, versionado, idempotencia, granularidad (¿el resumen por turno basta o el MES necesita eventos o series por minuto?), manejo de órdenes que cruzan turnos y de turnos con varias órdenes, y cómo se acercaría a ISA-95 (Production Performance / B2MML).
4. **Qué decide el MES y qué el SCADA.** Dado lo que ves, ¿qué decisiones económicas o de planificación deberían subir al MES (por ejemplo cuándo reemplazar o retirar una orden, cuándo pedir un paro por calidad) y cuáles deben quedarse en el SCADA?
5. **Lista priorizada de cambios** al SCADA para que el MES pueda calcular costos de manera confiable.
