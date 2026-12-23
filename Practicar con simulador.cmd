@echo off
rem Abre el SCADA con el simulador de P1 y P2, para practicar sin ellos.
rem Para volver al modo real, usa "Iniciar SCADA.cmd".
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar.ps1" -Modo simulador
if errorlevel 1 (pause) else (timeout /t 6)
