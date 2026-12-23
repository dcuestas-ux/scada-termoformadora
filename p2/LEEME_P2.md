# P2 · Conectar el robot al SCADA

Son dos archivos: este y `flujo_ejemplo_P2.json`. El flujo ya trae resuelto todo lo que el SCADA del Portátil 3 espera.
**Tú solo conectas lo que lees del robot y lo que le ordenas.** No hay que instalar nada: usa nodos que vienen con
Node-RED. Se probó en Node-RED 5.0.

## 1. Importar (2 min)

1. En tu Node-RED: menú ☰ → **Import** → *select a file to import* → `flujo_ejemplo_P2.json` → **Import**.
2. Doble clic en un nodo morado (por ejemplo «Hacia el SCADA») → lápiz junto a *Server* → en **Server** cambia
   `IP_DEL_PORTATIL_3` por la dirección que te dé P3. Puerto 1883. **Client ID** vacío.
3. **Deploy.** Los nodos morados deben decir *connected* (con el hotspot compartido y el SCADA abierto).

Si no conecta, en PowerShell: `Test-NetConnection LA_IP -Port 1883` debe dar `TcpTestSucceeded : True`.

Si P3 activó claves: en el mismo sitio, pestaña **Security**, usuario `p2` y la clave que te pase.

## 2. Ensayo, sin RobotStudio (5 min)

Sirve para comprobar la conexión antes de tocar el robot.

1. Pulsa el botón del nodo **ENSAYO · encender**. El nodo «Puente» queda en amarillo: *ENSAYO (datos inventados)*.
2. En el SCADA de P3 aparece el robot, con el aviso **«Modo ENSAYO»**.
3. P3 pulsa **START robot ABB** y **STOP robot ABB**: deben quedar «CONFIRMADO».
4. Pulsa **ENSAYO · apagar**.

En ensayo **no se le manda nada a tu robot** y se ignoran tus lecturas. Lo que se ve es inventado: no sirve para el video
ni para la entrega. Si P1 está conectado, también recibirá respuestas inventadas. El ensayo nace apagado y se apaga solo
si vuelves a desplegar o reinicias Node-RED.

## 3. ① Conectar lo que se LEE del robot

**Lee cada 1 segundo** (por ejemplo: un *inject* que repite cada 1 s → tu nodo de lectura → el nodo con el nombre). El valor
tiene que llegar en `msg.payload`.

| Nodo | Qué conectar | ¿Hace falta? |
|---|---|---|
| `programa` | ¿el programa RAPID está corriendo? `true` / `false` | **Sí** (o `estado`) |
| `estado` | `EN_MARCHA`, `DETENIDO` o `FALLA`, si tu lectura ya lo da así. Si lo conectas, manda sobre `programa` | Alternativa |
| `falla` | puerta abierta, paro de emergencia o error: `true` / `false`. Con `true` el SCADA muestra **FALLA** | Recomendado |
| `piezas_cargadas` | contador de piezas dejadas en la termoformadora | **Sí** (este o `carga_ok`) |
| `tomas_fallidas` | contador de tomas fallidas | Opcional |
| `carga_ok` | si no tienes contador: señal que pasa de `false` a `true` al terminar una pieza | Alternativa |
| `carga_fallida` | lo mismo para una toma que falla | Opcional |
| `pieza_tomada` | el robot lleva la pieza | Opcional |
| `cavidad_llena` | acaba de dejar la pieza | Opcional |

Lo que no tengas, **déjalo sin conectar**. No pongas valores fijos.

- **Si usas señal en vez de contador:** el robot debe mantenerla en `true` **al menos 2 s** y volver a `false`. Si dura
  menos que el intervalo de lectura, se pierde. Un contador no tiene ese problema.
- **`programa` o `estado` son la señal de vida.** Si pasan **5 s** sin llegar, el flujo deja de publicar, el nodo se pone
  rojo y el SCADA dice «sin señal». Es a propósito: no repite un dato viejo como si fuera actual. Si te pasa, es que la
  lectura no llega cada segundo. Una suscripción que solo avisa cuando algo cambia **no sirve** así.
- El estado tiene que salir **del controlador**. Nunca lo armes a partir de la orden que llegó: el SCADA marcaría
  «CONFIRMADO» aunque el robot no se mueva.

## 4. ② Conectar lo que se le ORDENA al robot

Los nodos verdes solo muestran la orden en el panel de depuración. Desde **la misma salida** del nodo «Puente», conecta
además tu nodo que escribe en el robot:

| Salida | Cuándo sale | `msg.payload` |
|---|---|---|
| **ARRANCAR el robot** | el SCADA pulsa START | `"START"` |
| **DETENER el robot** | el SCADA pulsa STOP | `"STOP"` |
| **CARGAR la pieza** | P1 pide cargar una pieza y el robot está en marcha | el número de la pieza |

Después de obedecer, el estado nuevo debe leerse en **menos de 5 s**.

Al terminar de cargar, **no tienes que publicar nada**: cuando sube `piezas_cargadas` (o llega `carga_ok`), el flujo le
contesta a P1 con el número de la pieza pendiente más antigua. Si sube `tomas_fallidas` (o `carga_fallida`), contesta que
falló.

> El STOP del SCADA es **operativo**. Las seguridades de la celda (paro de emergencia, puertas, zonas) tienen que funcionar
> sin el SCADA y sin este flujo.

## 5. Antes de reunirse, comprueba

- [ ] El nodo «Puente» está en **verde** y dice *publicando*, sin ensayo.
- [ ] Al detener el robot **desde RobotStudio**, el SCADA pasa a DETENIDO.
- [ ] START y STOP desde el SCADA mueven y detienen el robot, y quedan «CONFIRMADO».
- [ ] Con el robot quieto 30 s, el SCADA **no** dice «sin señal».
- [ ] Si detienes tus lecturas, en unos 20 s el SCADA dice «sin señal».

## La línea como una sola

El SCADA trata la banda de P1 y tu robot como una línea. Si la línea de P1 se detiene, **te llegará un `STOP` aunque nadie lo
haya pulsado**, y el SCADA no deja arrancar el robot si la línea está parada. Para probar tu robot solo, P3 apaga el
interruptor «Línea acoplada». No tienes que cambiar nada en tu flujo. No reemplaza las seguridades de tu celda.

## El producto de la orden (opcional)

El SCADA envía en `apm/abb/config` el producto y el lote de la orden. El flujo de ejemplo ya los recibe:

- Por la salida **PRODUCTO de la orden** sale `Q1` o `Q2` cada vez que cambia. Si tu robot usa un programa distinto por
  producto, conecta ahí tu nodo de escritura (por ejemplo, una variable de RAPID).
- En la entrada **producto_robot** conecta la **lectura** de esa variable en el controlador. Con eso el SCADA muestra
  «Robot: aplicada ✔». **No unas la salida con la entrada:** sería decir que se aplicó sin comprobarlo.

Si no lo conectas, todo lo demás funciona y el SCADA muestra «Robot: sin confirmar». En el ensayo se responde solo, porque
todo lo del ensayo es inventado. Si tu robot hace lo mismo con los dos productos, puedes dejarlo sin conectar.
