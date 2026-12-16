@echo off
rem Вернуть SmartScreen к настройкам Windows по умолчанию (двойной клик)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File smartscreen.ps1 -Action on
pause
