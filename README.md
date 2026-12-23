# SCADA de una línea de empaque de queso

SCADA web para la carga de una termoformadora: supervisa y opera en tiempo real una banda con PLC y un robot delta,
calcula el OEE, gestiona alarmas, cierra turnos con su informe y recibe órdenes de un MES. Todo se comunica por MQTT.

> Proyecto académico (reto de comunicaciones industriales, 2026) sobre una empresa **ficticia**, Lácteos Fúquene S.A.S.
> Se trabajó con gemelos digitales y con un simulador; no está instalado en una planta.

![Página de operación](docs/manual/img/11_operacion.png)

## Arquitectura

```mermaid
flowchart LR
    NX["Banda de entrada<br/>PLC + gemelo en Siemens NX"]
    ABB["Robot delta ABB IRB 360<br/>RobotStudio"]
    B(("Broker MQTT<br/>Mosquitto"))
    S["SCADA<br/>Node-RED + Dashboard 2.0"]
    M["MES<br/>órdenes, calidad, trazabilidad"]
    NX <--> B
    ABB <--> B
    B <--> S
    B <--> M
```

| Nivel ISA-95 | Qué hay |
|---|---|
| 1 y 2 · control | PLC de la banda y controlador del robot |
| 2 · supervisión | **Este SCADA** |
| 3 · operaciones | MES de la quesería, en su propio repositorio ([qué decide cada uno](docs/Alcance_SCADA_vs_MES.md)) |

## Qué hace

- **Operación:** sinóptico animado con el estado real de los equipos, arranque y paro de la línea como una sola, y
  confirmación de cada orden (un comando solo queda *confirmado* cuando el equipo cambia de estado).
- **OEE del turno:** disponibilidad, rendimiento y calidad, línea de tiempo, cascada de pérdidas y ritmo.
- **Calidad:** peso y detector de metales por pieza, histograma, Cpk y peso en el tiempo.
- **Alarmas:** prioridades, reconocimiento, supresión con motivo e indicadores, con criterios de ISA-18.2.
- **Pantallas** con criterios de HMI de alto rendimiento (ISA-101): fondo neutro y color solo para lo que pide atención.
- **Cierre de turno:** informe en PDF, envío por correo e historial.
- **Integración:** órdenes, paros y acuses con el MES, en JSON y en **B2MML** (ISA-95 en XML).
- **Acceso:** usuarios de operador y supervisor.

| Turno y OEE | Calidad |
|---|---|
| ![Turno](docs/manual/img/20_turno.png) | ![Calidad](docs/manual/img/30_calidad.png) |

## Tecnologías

Node-RED 5 · FlowFuse Dashboard 2.0 · Vue · JavaScript · MQTT (Mosquitto) · B2MML · PowerShell · LaTeX

El flujo de Node-RED **no se edita a mano**: se genera desde [`tools/`](tools/), con la lógica y las pantallas en archivos
separados. Así se puede versionar, revisar y probar como cualquier otro código.

## Pruebas

Más de 700 comprobaciones automáticas ejecutan las funciones reales del flujo con un reloj simulado. Necesitan Node.js y
Node-RED instalado globalmente (de ahí sale el lector de XML); `editor.js` necesita además Mosquitto en su carpeta por defecto:

```powershell
node tools\generar_flujo.js
node pruebas\arnes.js
node pruebas\p2.js
node pruebas\monitor.js
node pruebas\editor.js
```

## Cómo ejecutarlo

Requisitos: Windows, Node.js, Node-RED 5 instalado globalmente y Mosquitto como servicio.

```powershell
npm ci --prefix node-red
```

Después, doble clic en **`Practicar con simulador.cmd`**: imita la banda, el robot y el MES. El panel queda en
<http://127.0.0.1:1881/dashboard/scada>.

## Documentación

- [Guía técnica](docs/Guia_tecnica.md)
- [Manual operativo (PDF)](docs/manual/Manual_Operativo_SCADA_E16.pdf)
- [Un día de operación, con pantallazos (PDF)](docs/jornada/Un_dia_de_operacion_MES_SCADA.pdf)
- [Contrato de tópicos MQTT](docs/Contrato_Topicos_v0.md) · [B2MML](docs/B2MML.md) · [Criterios ISA](docs/Cumplimiento_ISA.md) · [Seguridad](docs/Seguridad.md)

## Mi parte y el equipo

El reto fue en equipo. **Mi parte es este SCADA** y su integración con el MES. La banda con PLC y gemelo en Siemens NX y la
celda del robot en RobotStudio las desarrollaron mis compañeros; su código no está en este repositorio. Sí está el flujo de
conexión que preparé para el robot (`p2/`).
