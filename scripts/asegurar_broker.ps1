# Seguridad del broker MQTT del Portátil 3: usuarios con contraseña, permisos por tópico y puerto 1883 solo para
# la red local. Cambia ajustes del equipo (Mosquitto y firewall): por eso pide permisos de administrador y se puede deshacer.
#
#   .\scripts\asegurar_broker.ps1 -Estado       qué hay ahora (no cambia nada)
#   .\scripts\asegurar_broker.ps1 -Activar      exige usuario y contraseña
#   .\scripts\asegurar_broker.ps1 -Desactivar   vuelve a como estaba
#
# Las claves se generan aquí, en este equipo, y quedan en mqtt.local.json (fuera de Git). Al activar otra vez se
# reutilizan, para no tener que repartirlas de nuevo. Después de activar o desactivar, volver a abrir el SCADA.
#
# -SinSistema, -DirMosquitto, -Claves y -Puerto sirven para PROBAR el script contra un broker temporal:
# no tocan el servicio, el firewall ni la configuración real.
param(
    [switch]$Activar,
    [switch]$Desactivar,
    [switch]$Estado,
    [string]$DirMosquitto = 'C:\Program Files\mosquitto',
    [string]$Claves = '',
    [int]$Puerto = 1883,
    [switch]$SinSistema
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
if (-not $Claves) { $Claves = Join-Path $raiz 'mqtt.local.json' }
if (($Activar.IsPresent + $Desactivar.IsPresent + $Estado.IsPresent) -ne 1) {
    throw 'Indica una sola acción: -Estado, -Activar o -Desactivar.'
}
if ($SinSistema -and $DirMosquitto -eq 'C:\Program Files\mosquitto') {
    throw '-SinSistema es para pruebas: indica una carpeta temporal en -DirMosquitto.'
}
$conf = Join-Path $DirMosquitto 'mosquitto.conf'
$copia = "$conf.antes-scada"
$archivoUsuarios = Join-Path $DirMosquitto 'scada_usuarios.txt'
$archivoPermisos = Join-Path $DirMosquitto 'scada_permisos.txt'
$archivoFirewall = Join-Path $DirMosquitto 'scada_firewall.json'
$reglaScada = 'Mosquitto MQTT (SCADA P3)'
$herramientas = 'C:\Program Files\mosquitto'
$sinBom = New-Object Text.UTF8Encoding($false)

# Quién puede publicar (write) y escuchar (read) cada tópico. Lo que no esté aquí, el broker lo descarta EN SILENCIO.
$permisos = [ordered]@{
    scada   = @('readwrite apm/#', 'readwrite integramotion5/#')
    p1      = @('readwrite integramotion5/#', 'readwrite apm/nx/#', 'read apm/scada/online')
    p2      = @('read integramotion5/#', 'readwrite integramotion5/robot/#', 'readwrite apm/abb/#', 'read apm/scada/online')
    mes     = @('read apm/mes/#', 'read apm/scada/online', 'write apm/mes/orden', 'write apm/mes/solicitud', 'write apm/mes/paro',
                'write apm/mes/turno/ack', 'write apm/mes/online', 'write apm/mes/b2mml/programa')
    monitor = @('read apm/#', 'read integramotion5/#')
}

function Test-Administrador {
    $yo = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
    return $yo.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# ¿El broker deja publicar con estas credenciales? (sin usuario = anónimo)
function Test-Conexion {
    param([string]$Usuario, [string]$Clave)
    $argumentos = @('-h', '127.0.0.1', '-p', "$Puerto", '-t', 'apm/scada/prueba', '-n')
    if ($Usuario) { $argumentos += @('-u', $Usuario, '-P', $Clave) }
    $info = New-Object Diagnostics.ProcessStartInfo (Join-Path $herramientas 'mosquitto_pub.exe'), ($argumentos -join ' ')
    $info.UseShellExecute = $false; $info.RedirectStandardError = $true; $info.CreateNoWindow = $true
    $proceso = [Diagnostics.Process]::Start($info)
    if (-not $proceso.WaitForExit(8000)) { $proceso.Kill(); return $false }
    return $proceso.ExitCode -eq 0
}

function Restart-Broker {
    if ($SinSistema) { return }
    Restart-Service mosquitto -Force
    for ($i = 0; $i -lt 40 -and -not (Get-NetTCPConnection -LocalPort $Puerto -State Listen -ErrorAction SilentlyContinue); $i++) {
        Start-Sleep -Milliseconds 250
    }
    if ((Get-Service mosquitto).Status -ne 'Running') { throw 'Mosquitto no volvió a arrancar.' }
}

function New-Clave {
    # 12 caracteres sin los que se confunden al dictarlos (0/o, 1/l/i)
    $letras = 'abcdefghjkmnpqrstuvwxyz23456789'
    $bytes = New-Object byte[] 12
    $azar = [Security.Cryptography.RandomNumberGenerator]::Create()
    $azar.GetBytes($bytes)
    $azar.Dispose()
    return -join ($bytes | ForEach-Object { $letras[$_ % $letras.Length] })
}

function Read-Claves {
    if (-not (Test-Path $Claves)) { return $null }
    try { return Get-Content $Claves -Raw | ConvertFrom-Json } catch { throw "No se entiende $Claves. Bórralo para generar claves nuevas." }
}

function Save-Claves {
    param($Usuarios, [bool]$Activo)
    $datos = [ordered]@{ activo = $Activo; usuarios = $Usuarios }
    [IO.File]::WriteAllText($Claves, ($datos | ConvertTo-Json -Depth 4), $sinBom)
}

# Reglas del firewall activas que dejan ENTRAR al puerto del broker. Con administrador se parte del filtro de puerto
# (rápido); sin él Windows no deja listar los filtros y hay que preguntar regla por regla.
function Get-ReglasDelPuerto {
    try {
        $todas = @(Get-NetFirewallPortFilter -ErrorAction Stop | Where-Object { $_.LocalPort -contains "$Puerto" } | Get-NetFirewallRule)
        return $todas | Where-Object { "$($_.Direction)" -eq 'Inbound' -and "$($_.Action)" -eq 'Allow' -and "$($_.Enabled)" -eq 'True' }
    } catch {
        return Get-NetFirewallRule -Direction Inbound -Action Allow -Enabled True | Where-Object { ($_ | Get-NetFirewallPortFilter).LocalPort -contains "$Puerto" }
    }
}

function Show-Estado {
    Write-Host "Configuración: $conf"
    Get-Content $conf | Where-Object { $_ -match '^\s*(listener|allow_anonymous|password_file|acl_file)\b' } | ForEach-Object { Write-Host "  $_" }
    if (Test-Conexion) { Write-Host '  · Sin usuario: ENTRA (broker abierto)' -ForegroundColor Yellow }
    else { Write-Host '  · Sin usuario: rechazado (o el broker no responde)' -ForegroundColor Green }
    $c = Read-Claves
    if ($c -and $c.activo) {
        $ok = Test-Conexion -Usuario 'scada' -Clave $c.usuarios.scada
        Write-Host ('  · Con el usuario del SCADA: ' + $(if ($ok) { 'entra' } else { 'RECHAZADO' }))
    }
    if (-not $SinSistema) {
        Write-Host 'Reglas del firewall que dejan entrar al puerto 1883:'
        Get-ReglasDelPuerto | ForEach-Object {
            Write-Host ("  · {0} · perfil {1} · desde {2}" -f $_.DisplayName, $_.Profile, (($_ | Get-NetFirewallAddressFilter).RemoteAddress -join ', '))
        }
    }
}

if (-not (Test-Path $conf)) { throw "No encuentro $conf" }
if ($Estado) { Show-Estado; return }

# Cambiar la configuración exige administrador: si no lo es, se abre otra ventana que lo pide (aviso de Windows)
if (-not $SinSistema -and -not (Test-Administrador)) {
    $accion = if ($Activar) { '-Activar' } else { '-Desactivar' }
    Write-Host 'Hace falta permiso de administrador: acepta el aviso de Windows. El resultado sale en la ventana nueva.'
    Start-Process powershell.exe -Verb RunAs -ArgumentList @('-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", $accion)
    return
}

if ($Activar) {
    # 1 · copia de la configuración original (una sola vez: nunca se pisa con una ya modificada)
    if (-not (Test-Path $copia)) { Copy-Item $conf $copia }

    # 2 · claves: las de antes si existen
    $guardadas = Read-Claves
    $usuarios = [ordered]@{}
    foreach ($nombre in $permisos.Keys) {
        $anterior = if ($guardadas) { $guardadas.usuarios.$nombre } else { $null }
        $usuarios[$nombre] = if ($anterior) { [string]$anterior } else { New-Clave }
    }

    try {
        # 3 · archivo de usuarios: se escribe y mosquitto_passwd lo convierte en el sitio a claves cifradas (hash)
        $lineas = ($usuarios.Keys | ForEach-Object { "${_}:$($usuarios[$_])" }) -join "`n"
        [IO.File]::WriteAllText($archivoUsuarios, $lineas + "`n", $sinBom)
        & (Join-Path $herramientas 'mosquitto_passwd.exe') -U $archivoUsuarios
        if ($LASTEXITCODE -ne 0) { throw 'mosquitto_passwd falló.' }
        $cifrado = Get-Content $archivoUsuarios -Raw
        foreach ($nombre in $usuarios.Keys) {
            if ($cifrado.Contains($usuarios[$nombre]) -or -not $cifrado.Contains("${nombre}:`$")) { throw 'El archivo de usuarios no quedó cifrado.' }
        }

        # 4 · permisos por tópico
        $texto = @('# Generado por scripts/asegurar_broker.ps1 del SCADA (no editar a mano)')
        foreach ($nombre in $permisos.Keys) {
            $texto += ''; $texto += "user $nombre"
            $texto += $permisos[$nombre] | ForEach-Object { "topic $_" }
        }
        [IO.File]::WriteAllText($archivoPermisos, ($texto -join "`n") + "`n", $sinBom)

        # 5 · configuración: la original sin sus líneas de acceso, más las nuevas
        $base = @(Get-Content $copia | Where-Object { $_ -notmatch '^\s*(allow_anonymous|password_file|acl_file)\b' })
        if (-not ($base | Where-Object { $_ -match '^\s*listener\b' })) { $base += "listener $Puerto 0.0.0.0" }
        $base += @('', '# --- SCADA P3: acceso con usuario ---', 'allow_anonymous false', "password_file $archivoUsuarios", "acl_file $archivoPermisos")
        [IO.File]::WriteAllText($conf, ($base -join "`r`n") + "`r`n", $sinBom)

        Save-Claves -Usuarios $usuarios -Activo $true
        Restart-Broker

        # 6 · comprobación: sin usuario no entra y con usuario sí. Si no, se deshace todo
        if ($SinSistema) {
            Write-Host 'Archivos de prueba generados (sin servicio ni firewall).'
        } else {
            if (Test-Conexion) { throw 'El broker todavía deja entrar sin usuario.' }
            if (-not (Test-Conexion -Usuario 'scada' -Clave $usuarios.scada)) { throw 'El broker rechaza al usuario del SCADA.' }
        }
    } catch {
        Write-Host "No se pudo activar: $($_.Exception.Message)" -ForegroundColor Red
        Copy-Item $copia $conf -Force
        if (Test-Path $Claves) { Save-Claves -Usuarios $usuarios -Activo $false }
        Restart-Broker
        throw 'Se restauró la configuración original.'
    }

    # 7 · firewall: el 1883 solo desde la misma red local
    if (-not $SinSistema) {
        $registro = [ordered]@{ desactivadas = @(); reglaScadaCreada = $false; reglaScadaPerfil = $null; reglaScadaOrigen = $null }
        if (Test-Path $archivoFirewall) { $registro = Get-Content $archivoFirewall -Raw | ConvertFrom-Json }
        else {
            $abiertas = @(Get-ReglasDelPuerto | Where-Object { $_.DisplayName -ne $reglaScada })
            $registro.desactivadas = @($abiertas | ForEach-Object { $_.Name })
            $propia = Get-NetFirewallRule -DisplayName $reglaScada -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($propia) {
                $registro.reglaScadaPerfil = "$($propia.Profile)"
                $registro.reglaScadaOrigen = @(($propia | Get-NetFirewallAddressFilter).RemoteAddress)
            } else { $registro.reglaScadaCreada = $true }
            [IO.File]::WriteAllText($archivoFirewall, ($registro | ConvertTo-Json -Depth 4), $sinBom)
        }
        foreach ($id in @($registro.desactivadas)) { if ($id) { Disable-NetFirewallRule -Name $id } }
        if (Get-NetFirewallRule -DisplayName $reglaScada -ErrorAction SilentlyContinue) {
            Set-NetFirewallRule -DisplayName $reglaScada -Profile Any -RemoteAddress LocalSubnet -Enabled True
        } else {
            New-NetFirewallRule -DisplayName $reglaScada -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Puerto -Profile Any -RemoteAddress LocalSubnet | Out-Null
        }
        Write-Host "  · Firewall: el puerto $Puerto solo se alcanza desde la misma red local ($(@($registro.desactivadas).Count) regla(s) abierta(s) desactivada(s))"
    }
    Write-Host 'Broker asegurado: ya no entra nadie sin usuario.' -ForegroundColor Green
    Write-Host "  · Claves en: $Claves"
    Write-Host '    A P1 dale SOLO la clave «p1», a P2 la «p2» y al MES la «mes». La «scada» no se reparte.'
    Write-Host '  · Siguiente paso: abrir de nuevo el SCADA («Iniciar SCADA.cmd») para que use su usuario.'
}

if ($Desactivar) {
    if (-not (Test-Path $copia)) { throw 'No hay copia de la configuración original: no se había activado.' }
    Copy-Item $copia $conf -Force
    Remove-Item $archivoUsuarios, $archivoPermisos -Force -ErrorAction SilentlyContinue
    $guardadas = Read-Claves
    if ($guardadas) {
        $usuarios = [ordered]@{}
        foreach ($nombre in $permisos.Keys) { $usuarios[$nombre] = [string]$guardadas.usuarios.$nombre }
        Save-Claves -Usuarios $usuarios -Activo $false
    }
    Restart-Broker
    if (-not $SinSistema -and (Test-Path $archivoFirewall)) {
        $registro = Get-Content $archivoFirewall -Raw | ConvertFrom-Json
        foreach ($id in @($registro.desactivadas)) { if ($id) { Enable-NetFirewallRule -Name $id } }
        if ($registro.reglaScadaCreada) { Remove-NetFirewallRule -DisplayName $reglaScada }
        elseif ($registro.reglaScadaPerfil) {
            $origen = @($registro.reglaScadaOrigen)
            Set-NetFirewallRule -DisplayName $reglaScada -Profile (($registro.reglaScadaPerfil -split ',\s*')) -RemoteAddress $origen
        }
        Remove-Item $archivoFirewall -Force
    }
    Write-Host 'Broker como estaba antes (se conserva la clave de cada usuario para la próxima vez).' -ForegroundColor Yellow
    Write-Host '  · Abrir de nuevo el SCADA. P1, P2 y el MES deben quitar su usuario.'
}
