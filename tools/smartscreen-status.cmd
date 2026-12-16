@echo off
rem Проверить состояние SmartScreen (двойной клик)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File smartscreen.ps1 -Action status
pause
