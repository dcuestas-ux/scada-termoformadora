# Peso en el tiempo · qué muestra y cómo se calcula

El histograma de la página Calidad dice **cómo se reparte** el peso. La gráfica en el tiempo dice **hacia dónde va**: permite
notar que el peso está bajando **antes** de que aumenten los rechazos.

**Dónde se ve:** completa en **Calidad**; en miniatura en **Operación**, encima de Inspección E18 (últimos 20 min a ritmo
normal).

## Qué se dibuja

| Elemento | Qué es |
|---|---|
| Línea y puntos | Promedio de cada **5 piezas seguidas** (uno cada 30 s a ritmo normal) |
| Franja azul, «habitual» | Lo que es normal en **esta línea y este turno** |
| Línea gris de puntos | Centro de la franja |
| Línea oscura a trazos, «mín 495» | Límite de rechazo vigente (el del MES si mandó uno) |
| Línea gris de raya y punto | Peso objetivo, solo si la orden lo trae (`peso_objetivo_g`) |
| Marcas oscuras abajo | Grupos con piezas bajo el mínimo; más altas cuantas más piezas |
| Puntos ocre | Grupos fuera de la franja |

El eje horizontal es la hora real: un paro se ve como un hueco.

## La franja habitual (gráfica de control)

- Se fija con los **primeros 20 grupos (100 piezas)** del turno y **no se vuelve a calcular**: si se actualizara sola,
  seguiría a la deriva y la escondería.
- Centro = promedio de esos grupos. Ancho = ± 3 × desviación dentro de los grupos ÷ √5.
- Se reinicia con cada turno y al cambiar de producto.
- **No es una especificación** ni dice si el producto cumple: para eso están el mínimo y la capacidad (Cpk). Un proceso
  puede estar «dentro de lo habitual» y no ser capaz, como en el simulador.

## Cuándo avisa

Reglas 1 y 2 de Nelson:

1. Un grupo **fuera de la franja** → «bajó de la franja habitual» (o «subió»).
2. **9 grupos seguidos** al mismo lado del centro → «se está desplazando hacia abajo» (o «arriba»).

Es un texto en ocre suave, una **señal para mirar**. **No es una alarma:** no suena, no entra en la franja de alarmas ni cuenta
en sus indicadores. La consigna de peso la decide el MES o ingeniería de proceso.

## Qué tan fiable es (medido con datos simulados, no con la línea real)

Simulación de 2.000 turnos de 2 h con pesos al azar (desviación 7 g, grupos de 5).

**Con el peso estable también avisa de vez en cuando.** Salen de la franja cerca de 0,5 de cada 100 grupos y la regla de
los 9 seguidos marca cerca de 1 de cada 100. En **30 minutos**, **algo más de 1 de cada 3** turnos estables (37 %) muestra
algún aviso breve. Por eso no suena: un aviso aislado se mira; uno que se mantiene se atiende.

**Cuánto tarda en notar una caída real** del peso medio (la mitad de las veces; entre paréntesis, 9 de cada 10):

| Caída | Primer aviso |
|---|---|
| 3 g | 6,5 min (22) |
| 5 g | 3,5 min (7) |
| 7 g | 1,5 min (4) |

Como esta cuenta mira desde el momento de la caída, incluye algún aviso que habría salido por azar. Se usan 9 seguidos y
no 8 porque con 8 los falsos avisos en 30 minutos suben del 37 % al 48 %.

## Límites conocidos

- Si el turno **empieza** con el peso ya desviado, la franja toma eso como habitual. La línea del mínimo sigue visible.
- Con 100 piezas la franja es una primera estimación; en control de procesos se prefiere más historia.
- Supone que las piezas varían al azar alrededor de un valor. No se ha comprobado con pesos reales: los de P1 son
  simulados por su gemelo.
- La gráfica no está en el informe en PDF (allí va el peso por bloques en tabla).

Los ajustes están en `tools/funciones/00_inicializar_init.js` (`inspeccion.tendencia`).
