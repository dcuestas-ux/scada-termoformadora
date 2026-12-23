@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\detener.ps1"
timeout /t 4
