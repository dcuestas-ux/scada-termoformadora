# B2MML: la interfaz con el MES en ISA-95

B2MML es la versión XML de ISA-95, publicada por MESA International. El SCADA lo habla **además** del JSON de siempre
(contrato §5 y §5b): el MES puede usar cualquiera de los dos.

> **Estado de la verificación.** Los nombres y el orden de los elementos se tomaron de los esquemas oficiales versión 0701
> (repositorio `MESAInternational/B2MML-BatchML`, carpeta `Schema`), leídos en línea. El arnés comprueba esa secuencia
> sobre el XML que genera el SCADA. **No se ha validado con un validador XSD** contra los archivos oficiales: falta
> hacerlo. En particular, no se leyeron textualmente los valores de `ResponseState` ni la definición de `ValueType`.

## Tópicos

| Tópico | Dirección | Documento | MQTT |
|---|---|---|---|
| `apm/mes/b2mml/desempeno` | SCADA → MES | `OperationsPerformance` (uno por cierre de turno) | QoS 1, retenido |
| `apm/mes/b2mml/programa` | MES → SCADA | `OperationsSchedule` | QoS 1, **sin retener** |
| `apm/mes/orden/estado` | SCADA → MES | acuse de cada orden, en JSON (el de siempre) | |

También se descarga desde la página del informe («B2MML (XML)») o en `/informe/turno.b2mml.xml?id=…`, solo en el PC del
SCADA. Para convertir turnos ya archivados: `node scripts/exportar_b2mml.js`.

Ejemplos: [`ejemplos_b2mml/desempeno_ejemplo.xml`](ejemplos_b2mml/desempeno_ejemplo.xml) (turno simulado) y
[`ejemplos_b2mml/programa_ejemplo.xml`](ejemplos_b2mml/programa_ejemplo.xml).

## SCADA → MES: desempeño del turno

```
OperationsPerformance                     ID = id del turno · StartTime · Endtime (así se escribe en el esquema)
├─ OperationsResponse «…-TURNO»           los TOTALES DEL TURNO
│  └─ SegmentResponse «E16-TURNO»
│     ├─ SegmentData …                    OEE y sus factores, tiempos (s), pérdidas (piezas), peso, alarmas,
│     │                                   observaciones, ParoProgramado y RechazosPorCausa (con SegmentDataChild)
│     ├─ PersonnelActual …                responsable y trabajadores
│     ├─ EquipmentActual E16
│     └─ MaterialActual                   piezas buenas (Produced) y rechazadas (Other, OtherValue="Rejected")
└─ OperationsResponse «…-<orden>»         una por orden vigente o cerrada en el turno
   │                                      OperationsRequestID = id de la orden · ResponseState
   ├─ SegmentResponse «RESUMEN-ORDEN»     meta, procesadas, cumplimiento, producido en este turno, receta, tina
   └─ SegmentResponse «<id del lote>»     MaterialLotID, MaterialDefinitionID, piezas buenas y rechazadas
```

> **Cuidado para no contar dos veces.** Las cantidades de una orden y de sus lotes son **acumuladas de la orden**: si la
> orden cruza dos turnos, aparecen en los dos documentos. Para sumar producción por turno se usan los totales de la
> respuesta `…-TURNO`; `BuenasEnEsteTurno` y `RechazadasEnEsteTurno` dan la parte de cada orden.

| `ResponseState` | Estado en el SCADA (va además en `SegmentData` `EstadoEnElSCADA`) |
|---|---|
| `Completed` | `COMPLETADA`, `CUMPLIDA` |
| `Running` | `EN_CURSO` |
| `Aborted` | `CERRADA_INCOMPLETA`, `RETIRADA`, `REEMPLAZADA` |

No todo el registro JSON va en el XML: la línea de tiempo, el histograma de peso, el detalle de cada paro no programado y
el detalle de las alarmas siguen solo en el JSON (`apm/mes/turno`).

## MES → SCADA: programa de órdenes

| B2MML | Orden del SCADA |
|---|---|
| `OperationsRequest/ID` | `id` |
| `StartTime` · `EndTime` (o `EarliestStartTime` · `LatestEndTime` del segmento) | `inicio` · `fin` |
| `Priority` (1 = más urgente, 1 a 9) | `prioridad` |
| `EquipmentRequirement/EquipmentID` (o `HierarchyScope/EquipmentID`) | `linea`: solo se acepta `E16` |
| `MaterialRequirement/MaterialDefinitionID` | `producto_id` (`Q1`, `Q2`) |

**De vuelta (desempeño):** `MaterialDefinitionID` es el `producto_id` con el que llegó la orden, aunque haya llegado en JSON.
Solo si la orden no lo trajo se toma del nombre del producto.
| Un `MaterialRequirement` por lote, con `MaterialLotID` y `Quantity` | `lotes` y `piezas_por_lote` (todos iguales) |
| Un solo `MaterialRequirement` sin `MaterialLotID` | `meta_piezas` (múltiplo exacto del lote) |
| `SegmentParameter` con `ID` = `CicloIdeal_s`, `PesoMinimo_g`, `PesoObjetivo_g`, `Producto`, `Receta`, `Tina`, `Nota` | el campo del mismo nombre |

Reglas:

- **Las cantidades van en piezas.** Si llegan en kg o en litros, la orden se rechaza: el SCADA no convierte unidades.
- Un programa **nunca pisa la orden en curso**: sus órdenes se encolan. Si no hay ninguna, arranca la más urgente.
- Después de leerse, cada orden pasa por **las mismas validaciones** que una orden JSON y recibe el mismo acuse.
- Se rechaza el documento entero si llega retenido, si el XML está mal formado, si trae `DOCTYPE`, si pasa de 200 kB, si
  tiene más de 20 órdenes o si no es un `OperationsSchedule`. Una orden con datos malos se rechaza sola; las demás entran.
- Se aceptan documentos con prefijo de espacio de nombres (`b2:OperationsSchedule`).
- El esquema oficial exige en cada `SegmentRequirement` los elementos `ProcessSegmentID`, `OperationsDefinitionID` y
  `OperationsSegmentID`. El SCADA no los usa y no los exige; un MES que valide contra el XSD debe incluirlos (el ejemplo
  los trae).
- Para **retirar** una orden o programar un **paro** se usa el JSON (`apm/mes/orden`, `apm/mes/paro`). Las solicitudes y
  los acuses del registro de turno también siguen en JSON.
