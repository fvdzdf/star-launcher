@echo off
cd /d "%~dp0"
call npm install
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0prepare-build.ps1"
call npm run build
echo.
echo Done. Look for the installer in the dist folder.
pause
