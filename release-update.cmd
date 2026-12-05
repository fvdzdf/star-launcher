@echo off
rem ==========================================
rem  Выпуск обновления лаунчера за одну команду.
rem  Запустите из папки star-launcher (двойной клик или cmd):
rem    release-update.cmd 1.0.2 "описание обновления"
rem ==========================================
setlocal
if "%~2"=="" (echo Использование: release-update.cmd ^<версия^> ^"что нового^" & echo Пример: release-update.cmd 1.0.2 "исправлены краши" & exit /b 1)
git pull --ff-only || git pull
node tools\make-update.js %~1 "%~2"
if errorlevel 1 (echo Ошибка сборки обновления & exit /b 1)
git add version.json package.json main.js index.html preload.js update
git commit -m "Update v%~1: %~2" || echo (nothing to commit)
git push origin main
echo.
echo Обновление разослано! Игроки увидят его при следующем запуске.
pause
