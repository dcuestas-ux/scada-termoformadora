@echo off
rem SCADA con P1 y P2 en OTRAS redes: sus mensajes van por el broker publico broker.hivemq.com (sin clave:
rem cualquiera que conozca los topicos puede leerlos y mandar ordenes). El MES sigue en este PC.
rem Para volver a la red local: "Iniciar SCADA.cmd".
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar.ps1" -Modo internet
if errorlevel 1 (pause) else (timeout /t 6)
