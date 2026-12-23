# Rediseño visual del SCADA IntegraMotion

> **Documento histórico.** Es el encargo con el que se hizo el rediseño. Después se añadieron páginas y funciones, así que
> no describe el SCADA actual: para eso están el `README.md` y el contrato de tópicos.

## Especificación de diseño e implementación para Claude Code

**Proyecto:** Automatización de la línea de carga de la termoformadora
E16\
**Empresa integradora ficticia:** IntegraMotion S.A.S.\
**Cliente ficticio:** Lácteos Fúquene S.A.S.\
**Plataforma:** Node-RED Dashboard 2.0 (FlowFuse), Vue 3 y Vuetify\
**Resolución objetivo:** 1366 × 768 px en pantalla completa;
aproximadamente 1366 × 620 px útiles con el navegador visible.

------------------------------------------------------------------------

# 1. Objetivo y alcance

Rediseñar visualmente el SCADA existente para que tenga una apariencia
de HMI industrial profesional, mejore la jerarquía de información y
permita supervisar la línea sin desplazamiento vertical en la página
principal.

**El cambio es visual y de distribución. No se debe modificar el
comportamiento funcional del sistema.**

El SCADA supervisa una sola línea: la carga de la termoformadora E16.
Una banda transportadora lleva cada queso de 500 g hasta una zona de
toma. Allí, un robot delta ABB IRB 360 toma la pieza y la deposita en un
alvéolo de la termoformadora.

La arquitectura del reto utiliza tres portátiles comunicados mediante
MQTT:

-   **Portátil 1:** gemelo digital de la banda en Siemens NX y PLC
    Allen-Bradley emulado.
-   **Portátil 2:** robot ABB en RobotStudio.
-   **Portátil 3:** SCADA. Recibe en paralelo los datos de los otros dos
    sistemas y les envía comandos START y STOP.

El usuario principal es un operador que supervisa la línea y puede
arrancarla o detenerla. En la evaluación se grabará un vídeo en el que
se pulsa START/STOP y debe observarse la respuesta de los sistemas.

## 1.1. Restricciones funcionales obligatorias

Antes de modificar archivos, inspecciona el proyecto existente y
localiza la implementación actual de:

-   Suscripciones y publicaciones MQTT.
-   Identificadores y payloads de comandos.
-   Confirmación de comandos y temporizador de espera de 5 segundos.
-   Variables y estados recibidos de NX/PLC y RobotStudio.
-   Permisivo del robot: el ABB solo puede arrancar si la banda está en
    marcha.
-   Botones START y STOP.
-   Cálculos de ciclo por pieza, piezas por hora, mejora, piezas
    cargadas y tomas fallidas.
-   Gráficas y sus fuentes de datos.
-   Bitácora, búsqueda, filtros y paginación.
-   Alarmas y franja reservada para alarmas.
-   Animaciones y estados del sinóptico.

**No cambies** topics MQTT, payloads, nombres de variables, IDs, lógica
de control, temporizadores, confirmaciones, cálculos, condiciones del
permisivo, mecanismos de alarma ni comportamiento de los botones.

No reemplaces datos reales por valores estáticos o de demostración. Los
ejemplos numéricos de este documento solo ilustran el tratamiento
visual.

La capa visual debe quedar desacoplada de la lógica funcional en la
medida que permita la arquitectura existente. Prioriza cambios en CSS,
HTML, SVG, configuración visual de grupos y opciones de presentación de
los gráficos.

Si una modificación de distribución requiere cambiar la estructura de un
widget, conserva sus bindings, callbacks, IDs y conexiones funcionales.

## 1.2. Forma de trabajo esperada

1.  Inspecciona la estructura del proyecto y determina cómo están
    construidas las páginas, grupos y widgets.
2.  Identifica qué elementos son HTML/SVG propios y cuáles son widgets
    nativos de Dashboard 2.0.
3.  Presenta un plan breve de los archivos que modificarás y los riesgos
    funcionales que identificaste.
4.  Implementa el rediseño de manera incremental.
5.  Comprueba que no se haya alterado la lógica funcional.
6.  Verifica la distribución en 1366 × 620 px y 1366 × 768 px.
7.  Si no puedes ejecutar el proyecto, deja explícito qué validaciones
    no pudiste realizar.

No hagas una reescritura completa si es posible conseguir el resultado
mediante cambios acotados.

------------------------------------------------------------------------

# 2. Dirección visual

## 2.1. Concepto

Adoptar una estética de **HMI industrial de alto rendimiento**,
inspirada en los principios de ISA-101:

-   Fondos neutros.
-   Equipos en gris durante condiciones normales.
-   Color reservado para estados que requieren atención.
-   Jerarquía visual clara.
-   Elementos de operación fáciles de localizar.
-   Información técnica legible y compacta.
-   Evitar decoración que no aporte información.

No se busca que el sistema parezca un dashboard administrativo moderno
ni una aplicación tecnológica genérica. Debe parecer una interfaz de
supervisión industrial que podría instalarse en una planta de
producción.

El sinóptico es el elemento diferenciador del proyecto y debe
convertirse en el centro visual de la página Operación.

## 2.2. Tema elegido: claro

Utilizar un tema claro, industrial y de bajo contraste ambiental.

ISA-101 no obliga a utilizar un tema claro; lo relevante es la
neutralidad de los fondos, la jerarquía y el uso disciplinado del color.
Para este proyecto se prefiere el tema claro porque:

1.  Mejora la separación visual de los componentes del sinóptico.
2.  Permite destacar alarmas y estados sin recurrir a colores
    excesivamente saturados.
3.  Mejora la legibilidad de variables, tablas y gráficas en una
    grabación de pantalla.

No utilizar blanco puro como fondo general. Se propone un gris
ligeramente frío.

------------------------------------------------------------------------

# 3. Paleta de colores

Usar estos valores como sistema visual centralizado. Si el proyecto ya
tiene variables CSS o un tema Vuetify, adaptar la paleta a esa
estructura en lugar de duplicar definiciones.

## 3.1. Colores estructurales

  Uso                             Nombre sugerido    Hex
  ------------------------------- ------------------ -----------
  Fondo de página                 `page-bg`          `#E8EDF1`
  Fondo de grupo/tarjeta          `group-bg`         `#F7F9FB`
  Superficie elevada o interior   `surface`          `#FFFFFF`
  Borde de grupo                  `border`           `#C8D1DA`
  Texto principal                 `text-primary`     `#18232F`
  Texto secundario                `text-secondary`   `#647180`

## 3.2. Estados operativos

  -----------------------------------------------------------------------------
  Estado            Nombre sugerido         Hex               Aplicación
  ----------------- ----------------------- ----------------- -----------------
  Equipo normal     `equipment-normal`      `#AEB8C2`         Cuerpo de
                                                              máquinas y
                                                              equipos

  En marcha         `status-running`        `#16835D`         Indicador,
                                                              etiqueta y
                                                              contorno

  Detenido          `status-stopped`        `#697786`         Indicador,
                                                              etiqueta y
                                                              contorno

  Falla/alarma      `status-fault`          `#B42318`         Indicador,
                                                              etiqueta y
                                                              contorno

  Aviso             `status-warning`        `#B7791F`         Advertencias y
                                                              condiciones de
                                                              atención

  Sin comunicación  `status-offline`        `#6656A6`         Indicador y
                                                              contorno
                                                              discontinuo

  Comando sin       `command-no-response`   `#9A4B16`         Estado de comando
  respuesta                                                   agotado
  -----------------------------------------------------------------------------

## 3.3. Controles y acentos

  Uso                Nombre sugerido   Hex
  ------------------ ----------------- -----------
  Acento principal   `accent`          `#087E8B`
  Botón START        `button-start`    `#177A53`
  Botón STOP         `button-stop`     `#B42318`

## 3.4. Colores de las gráficas

  Serie                  Color           Hex
  ---------------------- --------------- -----------
  Ciclo medido           Azul petróleo   `#087E8B`
  Meta robot (6,0 s)     Verde           `#2D8A61`
  Carga manual (9,4 s)   Ámbar           `#C18424`
  Entrada a banda        Azul            `#3286A8`
  Piezas cargadas        Verde           `#2D8A61`
  Rejilla                Gris            `#DCE3E9`

## 3.5. Reglas de uso del color

No pintar toda una máquina de verde cuando está funcionando. El cuerpo
del equipo debe permanecer gris; el verde se reserva para el indicador
de estado, una línea de contorno o un pequeño elemento luminoso.

  -----------------------------------------------------------------------
  Situación                           Tratamiento visual
  ----------------------------------- -----------------------------------
  En marcha                           Cuerpo gris, indicador verde y
                                      contorno verde

  Detenido                            Cuerpo gris, indicador y contorno
                                      gris

  Falla                               Cuerpo grisáceo/rojizo, indicador
                                      rojo y contorno rojo

  Sin comunicación                    Cuerpo gris, indicador violeta y
                                      contorno violeta discontinuo

  Comando pendiente                   Indicador ámbar

  Comando sin respuesta               Indicador naranja oscuro y texto
                                      explícito
  -----------------------------------------------------------------------

No depender exclusivamente del color: cada estado debe tener una
etiqueta textual y, cuando corresponda, un icono.

------------------------------------------------------------------------

# 4. Arquitectura de páginas

Dividir la interfaz en dos páginas:

1.  **Operación:** todo lo necesario para que el operador supervise y
    controle la línea.
2.  **Tendencias y registro:** información histórica, análisis de
    producción y bitácora.

La página Operación debe ser funcional sin scroll vertical.

Mantener la barra superior de navegación compacta y el menú lateral
contraído por defecto para no sacrificar espacio horizontal.

## 4.1. Página 1: Operación

### Objetivo

Mostrar en una sola pantalla:

-   Comunicaciones.
-   Alarmas.
-   Sinóptico.
-   Estado de banda y robot.
-   Variables principales.
-   Botones START y STOP.
-   Estado de último comando.
-   Permisivo del robot.
-   Ciclo por pieza y los indicadores esenciales del caso.

### Distribución en la rejilla de 12 columnas

Orden de arriba abajo:

  Orden   Grupo                          Columnas   Altura aproximada
  ------- ---------------------------- ---------- -------------------
  1       Comunicaciones y alarmas             12               96 px
  2       Sinóptico de la línea E16            12         220--240 px
  3       Banda NX · Portátil 1                 4         192--200 px
  4       Robot ABB · Portátil 2                4         192--200 px
  5       Indicadores de rendimiento            4         192--200 px

Los grupos 3, 4 y 5 deben estar en la misma fila.

La barra superior de navegación ocupará aproximadamente 44 px.
Considerar márgenes y separación entre grupos al verificar el espacio
total.

**Presupuesto vertical de referencia para una ventana útil de 620 px:**

-   Navegación: 44 px.
-   Comunicaciones y alarmas: 96 px.
-   Sinóptico: 220 px.
-   Fila inferior: 192 px.
-   Márgenes y separaciones: reservar aproximadamente 20--30 px.

El resultado debe caber en 1366 × 620 px. Si el contenido real no cabe,
priorizar compactar espacios internos y variables secundarias, no
ocultar los controles imprescindibles.

### 4.1.1. Comunicaciones y alarmas

Reducir el protagonismo de esta sección sin perder información.

Presentar los estados en una sola línea, con indicadores compactos:

`MQTT ● Conectado | P1 ● En línea | P2 ● En línea | P3 ● En línea`

La hora debe quedar alineada a la derecha.

Conservar debajo la franja de alarmas de altura fija. Esta reserva es
deliberada: evita que el panel se desplace cuando aparece una alarma y
reduce el riesgo de que el operador pulse un botón equivocado.

Especificación:

-   Altura de franja de alarmas: 34--38 px.
-   Sin alarmas: fondo gris muy suave y texto neutral.
-   Alarma activa: fondo rojo pálido y borde izquierdo rojo.
-   Texto: 12--13 px.
-   La altura debe permanecer fija independientemente del contenido.

No eliminar ni reducir la reserva de espacio de las alarmas.

### 4.1.2. Sinóptico de la línea

El sinóptico debe ocupar todo el ancho disponible y aproximadamente
220--240 px de altura.

Conservar la composición y el significado actual, de izquierda a
derecha:

1.  Oreo, de donde salen las bandejas.
2.  Banda transportadora de entrada.
3.  Sensor en la zona de toma.
4.  Robot ABB IRB 360 suspendido sobre la zona.
5.  Termoformadora E16 con ocho alvéolos.

Comportamientos que deben conservarse:

-   El dibujo se anima según los datos reales.
-   Cuando la pieza llega al sensor, se activa la señal NX → ABB.
-   El robot toma la pieza y desplaza sus brazos hacia la
    termoformadora.
-   Los ocho alvéolos se van llenando según los datos reales.
-   Cada equipo representa su estado: en marcha, detenido, falla o sin
    comunicación.

No cambiar posiciones relativas, secuencia del proceso ni significado de
los elementos.

### 4.1.3. Tarjeta Banda NX · Portátil 1

Convertir la tarjeta actual en un panel compacto de supervisión.

Contenido obligatorio:

1.  Nombre del equipo y estado de comunicación.
2.  Estado principal: EN MARCHA / DETENIDO / FALLA.
3.  Variables en tiempo real.
4.  Estado del último comando.
5.  Botones START y STOP.

Distribución sugerida de variables en dos columnas:

  Variable           Variable
  ------------------ -----------------
  `banda`            `pieza_en_toma`
  `piezas_entrada`   `velocidad`

Tratamiento:

-   Booleanos: SÍ/NO, como chips pequeños.
-   Numéricos: valor legible y alineado.
-   SÍ: texto verde oscuro sobre fondo verde pálido.
-   NO: texto gris sobre fondo gris pálido.
-   No usar grandes bloques verdes para todos los booleanos.

La franja del último comando debe ser compacta y mostrar explícitamente
estados como:

-   `START · ENVIADO`
-   `START · CONFIRMADO · 712 ms`
-   `START · SIN RESPUESTA · 5 s`

Los tiempos anteriores son ejemplos de formato, no valores que deban
fijarse en el código.

Botones:

-   START verde.
-   STOP rojo.
-   Altura aproximada: 34--36 px.
-   Disposición horizontal.
-   Mantenerlos claramente identificables y fáciles de pulsar.

No cambiar sus callbacks, payloads ni lógica.

### 4.1.4. Tarjeta Robot ABB · Portátil 2

Mantener la misma estructura visual que la tarjeta de Banda NX para dar
consistencia.

Distribución sugerida:

  Variable          Variable
  ----------------- -------------------
  `cavidad_llena`   `ciclo_robot`
  `pieza_tomada`    `piezas_cargadas`
  `programa`        `tomas_fallidas`

Incluir:

-   Estado del equipo.
-   Estado de comunicación del portátil.
-   Variables en tiempo real.
-   Último comando y tiempo de confirmación.
-   Botones START y STOP.
-   Permisivo ABB.

Integrar el interruptor del permisivo junto a una etiqueta `PERMISIVO`,
de modo que no quede relegado a otra sección.

El permisivo significa que el robot solo puede arrancar si la banda está
en marcha. Conservar íntegramente su lógica actual.

Mantener visible la advertencia:

> STOP operativo. No sustituye las funciones de seguridad de la celda.

### 4.1.5. Indicadores de rendimiento

Esta tarjeta demuestra el valor de la automatización. Debe tener una
jerarquía visual distinta a las tarjetas de equipos.

El ciclo por pieza debe ser el dato dominante:

-   Ciclo por pieza: 30--32 px, negrita.
-   Meta con robot: 6,0 s.
-   Referencia de carga manual: 9,4 s.

Debajo, organizar en una cuadrícula 2 × 2:

-   Piezas por hora.
-   Mejora frente a carga manual.
-   Piezas cargadas.
-   Tomas fallidas.

Los otros valores deben ser menores que el ciclo principal, pero
claramente legibles.

Ejemplo de composición conceptual (los números son ilustrativos, no
valores fijos):

``` text
┌────────────────────────────────────────┐
│ CICLO POR PIEZA                        │
│ 6,2 s                  Meta: 6,0 s     │
│ [ escala de ciclo / referencia manual ]│
│                                        │
│ Piezas/hora       Mejora               │
│ 585               -35 %                │
│                                        │
│ Piezas cargadas   Tomas fallidas       │
│ 123               1                    │
└────────────────────────────────────────┘
```

Conservar las fórmulas y fuentes de datos existentes. No recalcular ni
sustituir los indicadores como parte del rediseño visual.

------------------------------------------------------------------------

## 4.2. Página 2: Tendencias y registro

Trasladar a esta página la información que no es indispensable para la
operación inmediata.

La barra de comunicaciones y alarmas debe permanecer disponible también
en esta página para que el operador no pierda visibilidad del estado de
conexión.

### Distribución

  Orden   Grupo                        Columnas   Altura aproximada
  ------- -------------------------- ---------- -------------------
  1       Comunicaciones y alarmas           12           80--96 px
  2       Ciclo por pieza                     6              220 px
  3       Producción acumulada                6              220 px
  4       Bitácora de eventos                12         260--300 px

### 4.2.1. Gráfica Ciclo por pieza

Conservar las series y datos actuales:

-   Ciclo medido.
-   Meta con robot: 6,0 s.
-   Carga manual: 9,4 s.

Estilo:

-   Fondo blanco.
-   Rejilla gris tenue.
-   Líneas de series de aproximadamente 2 px.
-   Leyendas pequeñas pero legibles.
-   Etiquetas de ejes de 11--12 px.
-   Líneas de referencia de 6,0 y 9,4 s diferenciadas también por tipo
    de trazo, no solo por color.

Colores:

-   Ciclo medido: `#087E8B`.
-   Meta robot: `#2D8A61`.
-   Carga manual: `#C18424`.
-   Rejilla: `#DCE3E9`.

### 4.2.2. Gráfica Producción acumulada

Conservar las series actuales:

-   Piezas que entraron a la banda.
-   Piezas cargadas en E16.

Estilo:

-   Fondo blanco.
-   Rejilla gris tenue.
-   Líneas de 2 px.
-   Leyendas legibles.
-   Etiquetas de ejes de 11--12 px.

Colores:

-   Entrada a banda: `#3286A8`.
-   Piezas cargadas: `#2D8A61`.

### 4.2.3. Bitácora de eventos

La bitácora debe ocupar todo el ancho disponible.

Conservar:

-   Comandos.
-   Confirmaciones.
-   Cambios de estado.
-   Alarmas.
-   Orden de la más reciente a la más antigua.
-   Búsqueda.
-   Paginación.

Reducir el espacio vertical por registro y mejorar la legibilidad.

Anchos de columna de referencia:

  Columna     Ancho aproximado
  --------- ------------------
  Hora                   90 px
  Sistema               110 px
  Tipo                  130 px
  Mensaje     Espacio restante

Estilo:

-   Altura de fila: 28--30 px.
-   Texto: 12--13 px.
-   Encabezados claramente diferenciados.
-   Evitar líneas y bordes excesivamente oscuros.

Etiquetas de tipo de evento:

  Tipo         Tratamiento
  ------------ ---------------
  NORMAL       Gris
  CONFIRMADO   Verde
  ALARMA       Rojo
  COMANDO      Azul petróleo
  ESTADO       Gris oscuro

La bitácora debe poder leerse rápidamente y no parecer una tabla de base
de datos sin diseño.

------------------------------------------------------------------------

# 5. Rediseño del sinóptico

## 5.1. Lenguaje gráfico

Adoptar un estilo de representación técnica 2D, similar a los sinópticos
industriales tradicionales.

No sustituir el sinóptico por una imagen externa ni por una ilustración
estática. Todo debe seguir dibujándose mediante SVG/CSS y conservar su
animación basada en los datos reales.

Evitar:

-   Sombras intensas.
-   Degradados decorativos.
-   Efectos de brillo excesivos.
-   Colores saturados en el cuerpo de los equipos.
-   Elementos ornamentales que no representen información del proceso.

## 5.2. Banda transportadora

-   Cuerpo: `#AEB8C2`.
-   Rodillos: `#657382`.
-   Superficie: `#8996A3`.
-   Estado en marcha: contorno verde `#16835D`.
-   Estado detenido: contorno gris `#697786`.
-   Falla: contorno rojo `#B42318`.
-   Sin comunicación: contorno violeta discontinuo `#6656A6`.

Conservar la animación y la posición de las piezas.

## 5.3. Robot ABB IRB 360

-   Estructura: gris metálico.
-   Brazos: gris medio.
-   Movimiento activo: acento azul petróleo `#087E8B`.
-   Falla: contorno rojo.
-   Sin comunicación: contorno violeta discontinuo.

Conservar el movimiento real representado por el estado recibido de
RobotStudio. No inventar animaciones nuevas que puedan sugerir
movimientos que el sistema no reporta.

## 5.4. Sensor de toma

-   Cuerpo gris.
-   Indicador de detección en cian `#087E8B`.
-   Halo pequeño únicamente cuando detecta una pieza.
-   Etiqueta visible `Sensor zona de toma`.

La señal visual debe depender del dato real de detección.

## 5.5. Piezas de queso

-   Relleno crema: `#F2D58A`.
-   Borde: `#9C7A36`.
-   Mantener el mismo aspecto durante todo el recorrido.
-   No cambiar su tamaño ni forma de manera decorativa.

## 5.6. Termoformadora y alvéolos

-   Estructura de la máquina: gris.
-   Alvéolos vacíos: gris muy claro.
-   Alvéolos ocupados: crema/dorado.
-   Alvéolo activo: borde azul petróleo.
-   Conservar exactamente los ocho alvéolos y su correspondencia con los
    datos actuales.

## 5.7. Señal NX → ABB

Este elemento representa la comunicación entre los dos sistemas
virtualizados. Utilizar el color cian `#087E8B` para distinguirlo de los
estados de funcionamiento.

-   Sin señal: línea gris.
-   Señal activa: línea cian discontinua o animada.
-   Pieza detectada: pequeño indicador cian junto al sensor.

La señal no debe confundirse con el estado operativo de las máquinas,
que utiliza verde.

## 5.8. Estados visuales del equipo

  Estado             Representación
  ------------------ --------------------------------------------
  En marcha          Cuerpo gris + contorno verde
  Detenido           Cuerpo gris + contorno gris
  Falla              Cuerpo grisáceo rojizo + contorno rojo
  Sin comunicación   Cuerpo gris + contorno violeta discontinuo

La etiqueta del estado debe acompañar siempre al dibujo. No depender
únicamente del color.

------------------------------------------------------------------------

# 6. Tipografía

Utilizar una sola familia tipográfica en casi toda la interfaz.

**Primera elección: Segoe UI.** Es apropiada para un entorno Windows y
no requiere descargar fuentes externas.

  Elemento                     Tamaño Peso
  ----------------------- ----------- ----------
  Título principal              16 px Semibold
  Títulos de grupos         14--15 px Semibold
  Estado de equipos             13 px Bold
  Variables                 12--13 px Medium
  Valores importantes       18--22 px Bold
  Ciclo por pieza           30--32 px Bold
  Etiquetas secundarias     11--12 px Regular
  Bitácora                  12--13 px Medium

Para variables técnicas y marcas de tiempo se puede utilizar una fuente
monoespaciada como Consolas.

No bajar de 11 px en elementos informativos, especialmente porque el
SCADA se evaluará mediante una grabación de pantalla.

Utilizar cifras tabulares cuando sea posible para evitar que los valores
numéricos cambien de ancho visualmente al actualizarse.

------------------------------------------------------------------------

# 7. Boceto de la página Operación

El siguiente esquema es conceptual, no una representación a escala:

``` text
┌──────────────────────────────────────────────────────────────────────┐
│ ☰  SCADA · LÍNEA E16                              Lácteos Fúquene    │
├──────────────────────────────────────────────────────────────────────┤
│ MQTT ●  P1 ●  P2 ●  P3 ●                           01:43:00          │
│ ✓  SIN ALARMAS ACTIVAS                                               │
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  SINÓPTICO · LÍNEA DE CARGA DE LA TERMOFORMADORA E16                 │
│                                                                      │
│  ┌─────┐     ┌───────────────┐      ◉ ROBOT ABB                      │
│  │OREO │─────│ BANDA NX      │───────╲                               │
│  └─────┘     └───────────────┘        ╲───────┐                      │
│                           SENSOR              │                      │
│                                                ▼                     │
│                                     ┌──────────────────┐             │
│                                     │ TERMOFORMADORA   │             │
│                                     │  ▢ ▢ ▢ ▢         │             │
│                                     │  ▢ ▢ ▢ ▢         │             │
│                                     └──────────────────┘             │
├──────────────────────┬──────────────────────┬───────────────────────┤
│ BANDA NX             │ ROBOT ABB            │ RENDIMIENTO           │
│                      │                      │                       │
│  EN MARCHA           │  EN MARCHA           │  CICLO POR PIEZA      │
│  ● EN LÍNEA          │  ● EN LÍNEA          │       6,2 s           │
│                      │                      │                       │
│  banda          SÍ   │  programa       SÍ   │  Meta       6,0 s     │
│  pieza_en_toma  NO   │  cavidad_llena  SÍ   │  Manual     9,4 s     │
│  piezas         125  │  ciclo_robot    1.18 │                       │
│  velocidad      0.51 │  piezas_cargadas123 │  Piezas/h       585   │
│                      │  pieza_tomada   NO   │  Mejora         35%   │
│  COMANDO CONFIRMADO  │  tomas_fallidas 1   │  Cargadas       123   │
│                      │  PERMISIVO      SÍ   │  Fallidas         1   │
│  [ START ] [ STOP ]  │  [ START ] [ STOP ] │                       │
└──────────────────────┴──────────────────────┴───────────────────────┘
```

------------------------------------------------------------------------

# 8. Fases de implementación

Implementar en este orden para reducir riesgos y evitar rehacer la
lógica.

## Fase 1: Estructura

-   [ ] Inspeccionar la implementación actual y documentar los grupos y
    widgets.
-   [ ] Crear las páginas Operación y Tendencias y registro.
-   [ ] Reorganizar los grupos de Operación con distribución 12 / 12 /
    4+4+4.
-   [ ] Ajustar alturas para eliminar el scroll de Operación.
-   [ ] Contraer el menú lateral por defecto.
-   [ ] Mantener visible la franja fija de alarmas en ambas páginas.

## Fase 2: Sistema visual

-   [ ] Aplicar la paleta de colores.
-   [ ] Unificar tipografía y tamaños.
-   [ ] Rediseñar tarjetas de equipos.
-   [ ] Rediseñar botones y estados de comandos.
-   [ ] Integrar visualmente el permisivo ABB.
-   [ ] Comprobar contraste y legibilidad.

## Fase 3: Sinóptico

-   [ ] Cambiar colores de los equipos.
-   [ ] Diferenciar visualmente los cuatro estados operativos.
-   [ ] Mejorar la señal NX → ABB.
-   [ ] Mejorar la representación de piezas y alvéolos.
-   [ ] Conservar la geometría conceptual y las animaciones vinculadas a
    datos reales.

## Fase 4: Información secundaria

-   [ ] Rediseñar las gráficas.
-   [ ] Reorganizar la bitácora.
-   [ ] Ajustar búsqueda y paginación.
-   [ ] Comprobar que los datos y series siguen siendo los mismos.

## Fase 5: Validación

-   [ ] Verificar la página Operación a 1366 × 620 px.
-   [ ] Verificar la página Operación a 1366 × 768 px.
-   [ ] Confirmar que no hay scroll vertical en Operación a 1366 × 620
    px.
-   [ ] Comprobar que comunicaciones y alarmas permanecen visibles.
-   [ ] Comprobar que START y STOP siguen ejecutando exactamente las
    acciones originales.
-   [ ] Comprobar que el robot sigue respetando el permisivo.
-   [ ] Comprobar confirmación de comandos y condición SIN RESPUESTA a
    los 5 segundos.
-   [ ] Comprobar estados en marcha, detenido, falla y sin comunicación.
-   [ ] Comprobar que las animaciones del sinóptico responden a datos
    reales.
-   [ ] Comprobar que los ocho alvéolos reflejan los datos existentes.
-   [ ] Comprobar gráficas, bitácora, búsqueda y paginación.
-   [ ] Grabar o revisar una captura de pantalla para verificar
    legibilidad en vídeo.

------------------------------------------------------------------------

# 9. Criterios de aceptación

El rediseño se considera satisfactorio cuando cumple todos estos
criterios:

### Diseño y legibilidad

-   [ ] La interfaz tiene apariencia de HMI industrial y no de dashboard
    administrativo genérico.
-   [ ] Los fondos son neutros y los colores saturados están reservados
    para estados relevantes.
-   [ ] El equipo se representa en gris durante condiciones normales.
-   [ ] Los estados se distinguen por color y texto.
-   [ ] La tipografía es legible en una grabación de pantalla.
-   [ ] No hay sombras, degradados o brillos decorativos excesivos.

### Página Operación

-   [ ] Comunicaciones y alarmas están visibles.
-   [ ] El sinóptico está visible y ocupa el espacio principal.
-   [ ] Se ven los estados de banda y robot.
-   [ ] Se ven las variables esenciales.
-   [ ] Se ven los botones START y STOP.
-   [ ] Se ve el estado del último comando.
-   [ ] Se ve el permisivo ABB.
-   [ ] Se ve el ciclo por pieza.
-   [ ] Todo lo anterior cabe sin scroll vertical a 1366 × 620 px.

### Página Tendencias y registro

-   [ ] Se ven las dos gráficas con sus series actuales.
-   [ ] Se conserva la bitácora completa con búsqueda y paginación.
-   [ ] La información secundaria no satura la página Operación.

### Integridad funcional

-   [ ] No se modificó la lógica MQTT.
-   [ ] No se modificaron topics, payloads ni identificadores.
-   [ ] No se modificaron callbacks ni condiciones de START/STOP.
-   [ ] No se modificó la lógica del permisivo.
-   [ ] No se modificaron cálculos ni fuentes de datos.
-   [ ] No se sustituyeron datos reales por datos estáticos.
-   [ ] No se modificó el mecanismo de alarmas ni su franja de altura
    fija.

------------------------------------------------------------------------

# 10. Criterio de diseño final

La prioridad no es hacer que el SCADA parezca una aplicación tecnológica
moderna. La prioridad es que parezca un sistema que podría estar
instalado realmente en una planta de producción.

La interfaz debe comunicar, en pocos segundos:

1.  Si los sistemas están conectados.
2.  Si la línea está en marcha o detenida.
3.  Dónde está la pieza en el proceso.
4.  Qué está haciendo el robot.
5.  Si existe una alarma o un comando sin respuesta.
6.  Qué rendimiento está consiguiendo la automatización.

Conservar el sinóptico como protagonista: es el elemento que conecta
visualmente los tres sistemas del proyecto, Siemens NX, RobotStudio y el
SCADA.

**Regla de implementación más importante:** separar la capa visual de la
lógica funcional. Los cambios de CSS, distribución y SVG deben poder
realizarse sin tocar las suscripciones, publicaciones, identificadores
de comandos ni mecanismos de confirmación.

El resultado debe ser una transformación visual sustancial, pero una
operación funcionalmente idéntica a la versión existente.

> **Actualización 2026-11-24:** la paleta pasó a la del logo (azul marino #0D305A, azul profundo #035881, azul medio #007AA9, cian #00BCD4), con la letra Bahnschrift, barra superior con pestañas en vez de menú lateral y paneles rectos con franja de título. Los colores de estado (verde, ámbar, rojo, violeta) no cambiaron ni usan colores de marca.

> **Actualización 2026-11-26:** por las lecturas de pantallas de alto rendimiento del curso, los colores de estado y de botones de esta especificación quedaron reemplazados: la marcha va sin color, START es blanco y STOP casi negro, y el rojo y el ámbar intensos son solo para fallas y alarmas. La regla vigente está en `tools/plantillas/estilos_globales.css` y en `Cumplimiento_ISA.md`.
