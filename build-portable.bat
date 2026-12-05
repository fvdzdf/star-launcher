@echo off
cd /d "%~dp0"
call npm install
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0prepare-build.ps1"
call npm run build:portable
echo.
echo Done. Your single exe: dist\Star-Launcher-1.0.0.exe
pause
