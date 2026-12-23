@echo off
rem Escucha el broker y dice que llega de P1 y P2, que falta y que corregir. No envia ordenes.
rem Abrirlo junto al SCADA ("Iniciar SCADA.cmd"). Ctrl+C para terminar.
chcp 65001 >nul
mode con: cols=150 lines=60 >nul 2>&1
cd /d "%~dp0"
node scripts\monitor_prueba.js %*
pause
