@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   STAR RP: сборка лаунчера и установщика
echo ============================================
echo.
echo [1/4] Зависимости лаунчера...
call npm install || goto :err
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0prepare-build.ps1"
echo.
echo [2/4] Сборка лаунчера...
call npm run build:dir || goto :err
echo.
echo [3/4] Упаковка файлов для установщика...
cd installer
if exist payload rmdir /s /q payload
mkdir payload
tar -a -cf payload\payload.zip -C "..\dist\win-unpacked" . || goto :err
node make-manifest.js || goto :err
echo.
echo [4/4] Сборка установщика...
call npm install || goto :err
call npm run build || goto :err
cd ..
copy /y "installer\dist\Star-RP-Setup.exe" "Star-RP-Setup.exe" >nul
echo.
echo ГОТОВО: Star-RP-Setup.exe лежит в этой папке. Его и отдавайте игрокам.
pause
exit /b 0
:err
echo.
echo ОШИБКА СБОРКИ. Прокрутите окно вверх и посмотрите, на каком шаге она случилась.
pause
exit /b 1
