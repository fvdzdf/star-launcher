@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo [1/4] Зависимости...
call npm install --no-audit --no-fund || goto :err
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0prepare-build.ps1" || goto :err
if not exist "%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0\rcedit-x64.exe" goto :err

echo [2/4] Сборка...
call npm run build || goto :err
for %%F in ("dist\Star-Launcher-Setup-*.exe") do (
  if not exist "%%F" goto :err
)

echo.
echo ГОТОВО: установщик в папке dist. Ищите файл Star-Launcher-Setup-версия.exe
goto :eof

:err
echo.
echo ОШИБКА СБОРКИ — установщик НЕ собран. Прокрутите окно вверх и посмотрите,
echo на каком шаге случилось (чаще всего это npm install или electron-builder).
pause
exit /b 1
