@echo off
rem Como "Monitor de prueba.cmd", pero escuchando el broker publico de internet. Solo escucha. Ctrl+C para terminar.
chcp 65001 >nul
mode con: cols=150 lines=60 >nul 2>&1
cd /d "%~dp0"
node scripts\monitor_prueba.js --host broker.hivemq.com --internet %*
pause
