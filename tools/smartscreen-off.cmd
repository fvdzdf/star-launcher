@echo off
rem Отключить SmartScreen на этом ПК (двойной клик)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File smartscreen.ps1 -Action off
pause
