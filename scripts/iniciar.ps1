# Arranca (o reinicia) el SCADA del Portátil 3.
#   -Modo real        (por defecto) sin simulador, para conectarse con P1 y P2 de verdad
#   -Modo simulador   con el simulador de P1 y P2 (para practicar sin ellos)
#   -Modo internet    como el real, pero P1 y P2 en otras redes: sus mensajes van por el broker público broker.hivemq.com
#   -SinNavegador     no abre el panel al terminar
# Panel: http://localhost:1881/dashboard/scada  ·  Editor: http://localhost:1881
param(
    [ValidateSet('real', 'simulador', 'internet')][string]$Modo = 'real',
    [switch]$SinNavegador
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$userDir = Join-Path $raiz 'node-red'
$puerto = 1881
$panel = "http://localhost:$puerto/dashboard/scada"
# Las comprobaciones van a 127.0.0.1: en este equipo «localhost» prueba primero IPv6 y puede tardar
$local = "http://127.0.0.1:$puerto"
$marcaModo = Join-Path $userDir '.modo'

Write-Host "SCADA del Portátil 3 · modo: $Modo" -ForegroundColor Cyan

# 1. Broker
$mosquitto = Get-Service mosquitto -ErrorAction SilentlyContinue
if (-not $mosquitto) { throw 'Mosquitto no está instalado como servicio de Windows.' }
if ($mosquitto.Status -ne 'Running') {
    try { Start-Service mosquitto } catch { throw 'Mosquitto está detenido. Ábrelo como administrador: Start-Service mosquitto' }
}
Write-Host '  · Mosquitto en marcha (puerto 1883)'

# 2. Si ya estaba corriendo, se detiene: así siempre arranca limpio (contadores, OEE y simulador en cero)
& (Join-Path $PSScriptRoot 'detener.ps1') -Silencioso

# 3. Dashboard instalado en la instancia
if (-not (Test-Path (Join-Path $userDir 'node_modules\@flowfuse\node-red-dashboard'))) {
    Write-Host '  · Instalando el Dashboard 2.0 (solo la primera vez)...'
    Push-Location $userDir; npm install --no-fund --no-audit; Pop-Location
}

# 4. Flujo según el modo (el generador de tools/ es la fuente del flujo)
$argumentos = @((Join-Path $raiz 'tools\generar_flujo.js'))
if ($Modo -eq 'simulador') { $argumentos += '--con-sim' }
if ($Modo -eq 'internet') { $argumentos += '--por-internet' }
& node @argumentos
if ($LASTEXITCODE -ne 0) { throw 'No se pudo generar el flujo.' }

# 5. Al pasar del simulador a la conexión real: borrar lo que el simulador dejó retenido en el broker, ANTES de arrancar
#    para que el modelo empiece vacío. Hacerlo antes de que P1 y P2 se conecten, o se borrarían sus últimos valores.
#    Va directo al broker: las funciones de administración de Node-RED pueden tener contraseña.
#    Contra un broker temporal de pruebas (APM_PUERTO_MQTT) no se toca la marca: la limpieza pendiente es la del real
$deVerdad = -not $env:APM_PUERTO_MQTT
$anterior = if (Test-Path $marcaModo) { (Get-Content $marcaModo -Raw).Trim() } else { '' }
$marca = if ($Modo -eq 'internet') { 'real' } else { $Modo }   # por internet también son equipos reales
if ($deVerdad -and $marca -eq 'real' -and $anterior -ne 'real') {
    & node (Join-Path $PSScriptRoot 'limpiar_retenidos.js')
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron borrar los retenidos del simulador: revisa Mosquitto.' }
    Write-Host '  · Retenidos del simulador borrados (arranca el SCADA antes que P1 y P2)'
}

# 6. Arrancar Node-RED en una ventana minimizada («SCADA P3»): cerrarla también lo apaga
# Node-RED NO escribe en la ventana, sino en node-red\scada.log. En Windows, un clic o una selección de texto en la consola
# detiene al programa que intente escribir en ella: el SCADA se congelaba, perdía el broker y todo llegaba con retraso.
$registro = Join-Path $userDir 'scada.log'
if (Test-Path $registro) { Move-Item -Force $registro (Join-Path $userDir 'scada.anterior.log') -ErrorAction SilentlyContinue }
$comando = "title SCADA P3 - cerrar esta ventana apaga el SCADA && echo SCADA en marcha. Los mensajes quedan en node-red\scada.log && node-red --userDir `"$userDir`" --port $puerto > `"$registro`" 2>&1"
Start-Process cmd.exe -ArgumentList '/c', $comando -WindowStyle Minimized
Write-Host -NoNewline '  · Arrancando Node-RED'
$listo = $false
for ($i = 0; $i -lt 180 -and -not $listo; $i++) {
    Start-Sleep -Seconds 1
    Write-Host -NoNewline '.'
    try { $listo = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$local/dashboard/scada").StatusCode -eq 200 } catch { }
}
Write-Host ''
if (-not $listo) { throw 'Node-RED no respondió en 3 min. Revisa la ventana «SCADA P3».' }
if ($deVerdad) { Set-Content -Path $marcaModo -Value $marca -Encoding ascii }

Write-Host "  · Listo: $panel" -ForegroundColor Green

# 7. Abrir el panel (Firefox si está instalado; si no, el navegador predeterminado)
if (-not $SinNavegador) {
    $firefox = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\firefox.exe' -ErrorAction SilentlyContinue).'(default)'
    if (-not $firefox) {
        $firefox = (Get-ItemProperty 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\firefox.exe' -ErrorAction SilentlyContinue).'(default)'
    }
    if ($firefox -and (Test-Path $firefox)) { Start-Process $firefox $panel } else { Start-Process $panel }
}
