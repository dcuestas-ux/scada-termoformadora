# Detiene el Node-RED del SCADA (puerto 1881). Solo detiene un proceso de Node-RED:
# si otro programa ocupa el puerto, avisa y no lo toca.
param([switch]$Silencioso)
$puerto = 1881
$conexion = Get-NetTCPConnection -LocalPort $puerto -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $conexion) {
    if (-not $Silencioso) { Write-Host 'El SCADA no estaba corriendo.' }
    return
}
$proceso = Get-CimInstance Win32_Process -Filter "ProcessId=$($conexion.OwningProcess)"
if ($proceso.CommandLine -notmatch 'node-red') {
    throw "El puerto $puerto lo usa otro programa ($($proceso.Name)); no lo detengo."
}
Stop-Process -Id $conexion.OwningProcess -Force
for ($i = 0; $i -lt 20 -and (Get-NetTCPConnection -LocalPort $puerto -State Listen -ErrorAction SilentlyContinue); $i++) {
    Start-Sleep -Milliseconds 250
}
Write-Host 'SCADA detenido.'
