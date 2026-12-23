@echo off
rem Crea o quita los usuarios del SCADA. La contrasena no se ve al escribir y no se guarda tal cual.
chcp 65001 >nul
cd /d "%~dp0"
node scripts\usuarios.js
pause
