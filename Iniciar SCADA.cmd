@echo off
rem Abre el SCADA del Portatil 3 (modo real: espera a P1 y P2).
rem Si ya estaba abierto, lo reinicia en limpio. Abrirlo ANTES de que P1 y P2 se conecten.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar.ps1" -Modo real
if errorlevel 1 (pause) else (timeout /t 6)
