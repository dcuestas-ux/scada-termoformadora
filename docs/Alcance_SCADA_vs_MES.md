# ¿Qué decide el SCADA y qué se delega al MES?

Criterio de ISA-95 aplicado a la línea E16. El SCADA del Portátil 3 es **nivel 2 (supervisión)**; el MES es **nivel 3**.
Los portátiles 1 y 2 (PLC / gemelo y robot) son el nivel 1 y el proceso.

```
  MES  (nivel 3)       ¿qué producir, con qué receta, qué hacer con el lote, cómo mejorar?     minutos → días · planta
   ▲  registro de turno (apm/mes/turno, QoS 1, retenido) · eventos          │  órdenes, paros y solicitudes
   │                                                                        ▼
  SCADA (nivel 2)      ¿qué está pasando y qué hago ahora en esta línea?    segundos → turno · una línea
   ▲  tags, estado, inspección (MQTT)                                       │  START / STOP / rechazo de prueba
   │                                                                        ▼
  P1 NX · P2 ABB       control del proceso                                  milisegundos
```

## La regla para decidir dónde va una función

> **¿Cambia lo que ocurre en esta línea en los próximos minutos y lo decide el operador?** → SCADA.
> **¿Depende de más de un turno, de una orden de producción, de otra línea, o de alguien con más autoridad que el operador?** → MES.

## Reparto

| Función o decisión | SCADA (aguas abajo) | MES (aguas arriba) |
|---|---|---|
| Ver el estado real de la banda NX y del robot ABB | **Sí** (tags, estado, sin comunicación) | |
| Arrancar / parar la línea o el robot, forzar un rechazo de prueba | **Sí**, con confirmación de comando; arranca y para la línea entera, y con el acople no deja un equipo andando sin el otro | Solo pide la orden; no manda sobre la línea en tiempo real |
| Alarmas de la línea (sin señal, falla, comando sin respuesta, pieza esperando) | **Sí** | Las consume como eventos |
| Bajar a los equipos el producto, el lote y el peso mínimo de la orden, y comprobar que se apliquen | **Sí** (contrato §5c) | Los define en la orden |
| Seguridad de la celda | **No** (vive en la celda; el STOP del SCADA no la sustituye) | No |
| OEE, pérdidas (cascada), línea de tiempo, bitácora **del turno en curso** | **Sí**: el operador actúa sobre un paro o un ciclo lento mientras ocurre | Recibe el cierre |
| Peso: histograma y Cpk **del turno en curso** | **Sí**: avisa que la dosificación se acerca al límite | |
| **Cambiar la consigna de peso** o el mínimo de 495 g | **No lo decide:** baja a la línea el mínimo que trae la orden (contrato §5c) | **Sí** (receta / ingeniería de proceso) |
| Plan del turno (cuántas piezas se pretende) | Usa el ciclo ideal de 6,0 s como referencia | **Sí**: la orden de producción fija la meta |
| Liberar o retener un lote, trazabilidad por lote | **No** | **Sí** |
| Comparar turnos, líneas, tendencias del Cpk, Pareto de paros de la semana | Solo muestra el último turno | **Sí** (necesita historia de muchos turnos) |
| Programar mantenimiento (por horas de marcha, tomas fallidas) | Solo detecta y registra | **Sí** |
| Aprobar el informe de turno, asignar personal | Imprime el documento con firmas | **Sí** |

## Modo automático de órdenes (política)

Las órdenes del MES se ejecutan: no son opcionales como las solicitudes de PARO o de CERRAR_TURNO. Por eso el operador puede encender, al empezar el turno, el **modo automático de órdenes** (interruptor en la barra superior, siempre apagado al abrir el SCADA). Es su autorización permanente para que el SCADA arranque y despache lo que llegue limpio; los casos especiales siguen siendo del operador.

| Situación | Ruta |
|---|---|
| Orden válida, sin avisos, línea libre y sana | **Automática:** cuenta regresiva de 30 s y START (NX y, cuando está en marcha, ABB) |
| Orden cumplida | **Automática:** cuenta regresiva de 30 s, despacho al MES y STOP de la línea (el operador puede «Seguir produciendo» o adelantar) |
| Línea ya en marcha al llegar la orden | La orden cuenta desde ese momento; no hay nada que arrancar |
| Orden aceptada con aviso (peso distinto del de la línea, ventana que no alcanza, lote de prueba) | **Especial:** no arranca; el operador elige «Iniciar de todos modos» o «Dejar en espera» |
| Equipo en falla o sin comunicación | **Especial y bloqueado:** ni «Iniciar de todos modos» arranca un equipo en falla |
| Alarma ALTA activa, solicitud del MES pendiente o turno a menos de 30 min de las 7 h | **Especial:** decide el operador |
| PARO o CERRAR_TURNO del MES | **Siempre el operador**, con el modo activo o no |

Garantías: el START sale por el mismo camino manual (bloqueo del robot sin la línea, confirmación y alarma si el equipo no responde); el operador puede cancelar o adelantar toda cuenta regresiva; el modo se apaga solo al reiniciar el SCADA; el registro del turno dice qué hizo (`automatizacion`). **No sustituye la seguridad de la celda** (paro de emergencia, puertas, zonas): un arranque remoto de un robot solo es aceptable porque el operador lo autorizó y la celda conserva sus propias protecciones.

**Cola de órdenes.** Con `cola: true` (y `prioridad` 1–9) el MES encola órdenes detrás de la vigente; al cumplirse y despacharse la vigente pasa la siguiente y, con el modo automático, la línea sigue sin parar si es del mismo producto y ya llegó su hora; si no, se detiene. Un producto distinto al que venía corriendo no arranca solo: el operador confirma que la línea está preparada. Sin esa marca, una orden nueva reemplaza a la vigente, como antes. La cola vive en el SCADA: el MES la reenvía si el SCADA se reinicia.

## Cómo queda en este proyecto

- **Cuatro páginas**; cada una responde una pregunta y cabe en 1366 × 620 sin desplazarse:
  **Operación** («¿qué pasa ahora?»), **Turno** («¿cómo va el turno?»: OEE, línea de tiempo, pérdidas, ritmo
  y bitácora), **Calidad** («¿cómo está el producto?»: última pieza, causas de rechazo, histograma de peso y
  Cpk) y **Alarmas** («¿qué pide atención?»: activas, suprimidas e indicadores).
- **SCADA → MES:** el registro del turno (`apm/mes/turno`, versión 2) con pérdidas en piezas, capacidad del peso, línea de
  tiempo y alarmas. Es la fuente oficial. Si el MES no está, el SCADA sigue funcionando y archiva cada turno en `informes/`.
- **MES → SCADA (implementado, pestaña 60):** el MES manda una **orden** (meta del turno, ciclo ideal, límite de peso), pide
  **acciones** (paro o cierre de turno) y **acusa recibo** del registro. El SCADA valida, aplica lo seguro, **deja la decisión
  al operador** y responde al MES. Detalle y reglas: [`Contrato_Topicos_v0.md`](Contrato_Topicos_v0.md) §5b.
  - El MES **no manda sobre la línea en tiempo real**: una solicitud de paro solo se ejecuta si el operador la acepta.
  - Un cambio que alteraría un indicador a mitad de turno (el ciclo ideal del OEE) espera al siguiente turno.
  - La **orden** se expresa en **lotes enteros** (1 lote de campesino = 4.500 L = 549 kg = 1.098 piezas de 500 g); el SCADA rechaza
    una meta que no sea múltiplo y sugiere las válidas. Al cumplirla **avisa y deja que el operador la despache**; el MES recibe el
    registro con los lotes y los tiempos. Planear las órdenes, el reparto de lotes entre tinas y la liberación del lote siguen siendo del MES.
  - El rechazo lo decide la línea: el SCADA le envía el mínimo de la orden y solo lo da por aplicado cuando las piezas lo
    demuestran; mientras tanto, avisa al MES en lugar de fingirlo.
- **Zona gris que se reconoce:** el histórico de turnos, el CSV y la tendencia del PDF son una **copia local de
  conveniencia**; no sustituyen al MES. Las recomendaciones del informe sobre el peso se dirigen a ingeniería de proceso / MES,
  porque el SCADA no cambia consignas.
- **Punto único de falla:** el broker está en el Portátil 3; si cae, P1 y P2 pierden el enlace (a decir en las conclusiones).
