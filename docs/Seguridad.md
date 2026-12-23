# Seguridad del SCADA del Portátil 3

## Estado

| Qué | Cómo queda | ¿Quién lo aplica? |
|---|---|---|
| Editor y panel de Node-RED (1881) | ✔ **Solo responden en el propio PC** (`uiHost: '127.0.0.1'`) | Ya aplicado |
| Inicio de sesión en el panel | Operador y supervisor. Se activa al crear usuarios | **Tú**, con `Usuarios del SCADA.cmd` |
| Contraseña del editor de Node-RED | Usuario `admin`. Protege también sus funciones de administración | **Tú**, opción 3 del mismo programa |
| Broker sin usuario (1883) | Usuario y contraseña por equipo, con permisos por tópico | **Tú**, con `scripts\asegurar_broker.ps1 -Activar` |
| Regla de firewall «MQTT» abierta a cualquier red | Se desactiva; el 1883 queda solo para la red local | El mismo script |
| Cifrado (TLS) | ✘ No está | Pendiente |

Quien entra al editor puede cambiar los flujos, ejecutar cosas en el equipo y mandar START y STOP. Por eso se cerró a la red y
puede llevar contraseña. P1, P2 y el MES no lo necesitan: hablan con el broker.

## Inicio de sesión en el panel

Doble clic en **`Usuarios del SCADA.cmd`** → «crear usuario». El primero es siempre supervisor. La contraseña no se ve al
escribirla y no se guarda: solo su resumen (`scrypt` con sal) en `usuarios.local.json`, que git ignora. El cambio vale al
momento, sin reiniciar. **Sin ningún usuario, el panel no pide sesión** (así estaba antes).

En la barra aparece la celda **«Entrar»**.

| Sin sesión | Operador | Supervisor (además de lo del operador) |
|---|---|---|
| Ver todo · **STOP** de la línea y del robot y **Parar línea** · apagar el modo automático · cancelar o dejar en espera un arranque · silenciar el sonido | START y **Arrancar línea** · reconocer alarmas y quitar una supresión · paros programados · datos del turno · decidir sobre órdenes y paros del MES · rechazar una solicitud del MES · rechazo de prueba | **Cerrar** y **reiniciar** el turno (también si lo pide el MES) · **suprimir** alarmas · activar el modo automático · acoplar o separar la línea |

El criterio: **lo que detiene o evita un movimiento nunca pide sesión.**

La **línea acoplada** (si un equipo se detiene, STOP al otro) es coordinación operativa por la red: si se cae la red o este
computador, no actúa. **No reemplaza un enclavamiento** entre el PLC y el controlador del robot ni la seguridad de la celda.

- La sesión es de **esa pestaña** del navegador. Se cierra al recargar, al reiniciar el SCADA o tras **30 min** sin usarla.
- Cinco contraseñas erradas seguidas bloquean ese usuario 60 s.
- Cada acción con sesión queda en la bitácora con nombre y rol; lo negado también. El registro del turno
  (`control_de_acceso`) y el informe dicen quién lo cerró, quién operó y cuántas órdenes se negaron. Una supresión queda a
  nombre de quien tiene la sesión.
- Si el archivo de usuarios se daña, nadie puede iniciar sesión y solo funciona lo que no la pide. Para empezar de nuevo,
  borrarlo.
- **Olvidó la contraseña:** en el mismo programa, «crear usuario» con el mismo nombre de usuario la cambia.

**Cómo está protegido.** El control está en el servidor, delante de cada grupo de botones: esconder un botón en la pantalla
no sería protección. La identidad de la pestaña la escribe el servidor del Dashboard, y cualquier «usuario» que venga en el
mensaje se borra.

**Hasta dónde llega.** Evita que alguien sin permiso opere **desde el panel**. Contra el **editor** de Node-RED protege su
propia contraseña (arriba). Ninguna de las dos protege contra quien pueda editar los archivos del proyecto en este PC (por
ejemplo, borrar los archivos de contraseñas), ni contra órdenes enviadas
**directamente al broker**: eso lo cubren las claves del broker (abajo). El `.json` de entrega, importado sin los archivos del
proyecto, no pide sesión.

## Contraseña del editor de Node-RED

`Usuarios del SCADA.cmd` → **3 · contraseña del editor** (mínimo 8 caracteres; no se ve al escribir). Después **hay que
volver a abrir el SCADA**. Al entrar en <http://localhost:1881>: usuario **`admin`** y esa contraseña.

- Sin contraseña no se puede ver ni cambiar el flujo, ni pulsar los *inject*, ni usar las funciones de administración de
  Node-RED. El panel del SCADA y los informes **no** la piden.
- La sesión del editor dura 12 h. Cinco contraseñas erradas seguidas hacen esperar un minuto. Cambiarla o quitarla cierra
  las sesiones abiertas.
- Solo se guarda su resumen en `editor.local.json` (fuera de Git). **Si se olvida:** en el mismo programa se puede cambiar
  o quitar sin saber la anterior. Si el archivo se daña, nadie entra: borrarlo.
- `Iniciar SCADA.cmd`, el monitor y la limpieza del simulador funcionan igual con contraseña.
- Para el video: tenerla a mano, porque hay que **mostrar el flujo en el editor**. Con la contraseña puesta, los botones
  del simulador (que son *inject* del editor) piden haber entrado.

## Activar las claves del broker

En PowerShell, dentro de la carpeta del proyecto. Windows pedirá permiso de administrador y el resultado sale en una
ventana nueva.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\asegurar_broker.ps1 -Estado
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\asegurar_broker.ps1 -Activar
```

Después, abrir de nuevo el SCADA (`Iniciar SCADA.cmd`) para que entre con su usuario.

Para volver a como estaba:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\asegurar_broker.ps1 -Desactivar
```

`-Estado` no cambia nada; sin administrador puede tardar un minuto en revisar el firewall.

### Qué hace `-Activar`

1. Guarda una copia de `mosquitto.conf` (`mosquitto.conf.antes-scada`).
2. Genera las claves **en tu PC** y las guarda en `mqtt.local.json` (git lo ignora). En Mosquitto quedan cifradas.
3. Escribe los permisos, desactiva el acceso sin usuario y reinicia el servicio.
4. Comprueba que sin usuario no se entra y que el SCADA sí. **Si algo falla, restaura la configuración original.**
5. Desactiva las reglas de firewall que abrían el 1883 a cualquiera y deja una sola: solo desde la red local.

Activar otra vez reutiliza las mismas claves.

### Qué puede hacer cada usuario

| Usuario | Para quién | Publica | Escucha |
|---|---|---|---|
| `scada` | el SCADA (no se reparte) | `apm/#`, `integramotion5/#` | lo mismo |
| `p1` | línea NX | `integramotion5/#`, `apm/nx/#` | lo mismo y `apm/scada/online` |
| `p2` | robot ABB | `integramotion5/robot/#`, `apm/abb/#` | `integramotion5/#`, `apm/abb/#`, `apm/scada/online` |
| `mes` | el MES | órdenes, paros, solicitudes, acuses y programa B2MML (`apm/mes/…`) | `apm/mes/#`, `apm/scada/online` |
| `monitor` | revisar qué llega | nada | todo |

Así P2 no puede mandar la línea, P1 no puede mandar el robot, y el MES no puede mandar equipos ni falsificar el registro
que entrega el SCADA.

> **Ojo:** el broker **descarta en silencio** lo que no está permitido. Si con claves deja de llegar algo que sin claves
> llegaba, es un tópico que falta en los permisos: desactivar, anotar el tópico y añadirlo en `$permisos` del script.

### Qué cambian P1, P2 y el MES

En el nodo `mqtt-broker` de su Node-RED: pestaña **Security** → *Username* y *Password*. Darle a cada uno **solo su clave**
(está en `mqtt.local.json`). Nada más cambia.

## Cuándo activarlo

Hay tres equipos y todavía no se ha probado con P1 ni P2 reales. Recomendación:

1. Primera prueba de conexión **sin claves**: así un problema de red no se confunde con uno de permisos.
2. Cuando todo funcione, `-Activar`, cada uno pone su usuario y **se repite la prueba completa**.
3. Si el día de grabar algo no entra, `-Desactivar` lo devuelve en un paso.

Mientras el broker esté abierto: no usar el equipo como broker en redes que no sean tuyas (`Detener SCADA.cmd` no apaga
Mosquitto: es un servicio de Windows).

## Cómo se probó

- Contraseña del editor (`node pruebas/editor.js`): 18 comprobaciones de la regla, del programa y de la limpieza; con
  `--vivo`, contra el SCADA abierto con una contraseña de prueba, 12 más (sin contraseña, las funciones de administración
  responden 401 y el panel sigue abierto). Se entró en el editor desde el navegador y se pasó del simulador al modo real.
- Inicio de sesión: en el arnés (qué pasa y qué no con cada rol, intentos de colarse, contraseñas que no deben quedar en
  ningún lado, vencimiento, bloqueo, archivo dañado) y en el navegador con usuarios de prueba: START y reinicio negados y
  permitidos según el rol, botón de rechazo bloqueado y STOP sin sesión.
- `pruebas/permisos_broker.js` mira si el mensaje **llega**: 30 de 30 (sin usuario y con clave equivocada no se entra; cada
  parte hace su trabajo y no puede suplantar a otra).
- El SCADA completo con el simulador, entrando con claves a un Mosquitto temporal: el START de la línea y el del robot
  confirmados desde el panel, la orden del MES respondida y P1 ↔ P2 funcionando.
- El camino de administrador, en un **simulacro** con firewall y servicio falsos y un broker temporal real: activar,
  activar dos veces, desactivar (queda idéntico) y fallo a mitad (se deshace).
- **No se ha ejecutado sobre el Mosquitto ni el firewall reales de este equipo.**

Para repetir la matriz contra tu broker ya asegurado:

```powershell
node pruebas\permisos_broker.js mqtt.local.json
```

Esa prueba publica mensajes de verdad (incluidos `START` y órdenes de prueba): hacerla solo **con P1, P2 y el SCADA
apagados**.

## Lo que esto no cubre

- **Sin TLS:** las claves y los datos viajan sin cifrar dentro de la red. En un hotspot propio con clave el riesgo es bajo;
  en una planta real hace falta TLS.
- **Los archivos del proyecto:** quien tenga acceso a la cuenta de Windows puede borrar los archivos de contraseñas. La
  protección de fondo es la sesión de Windows del equipo.
- Las reglas «Node.js JavaScript Runtime» del firewall dejan que **cualquier** programa de Node reciba conexiones en redes
  públicas. El SCADA ya no depende de eso, pero otro Node-RED que tengas en el equipo sí queda expuesto. No se tocaron.
- El Portátil 3 sigue siendo un punto único de falla: si cae el broker, P1 y P2 pierden el enlace.
