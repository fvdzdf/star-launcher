@echo off
chcp 65001 >nul
rem Star Project: the two AMD FidelityFX DLLs that FSR 3 frame generation needs
rem (about 30 MB), fetched from AMD's own GitHub into amd-sdk\FidelityFX\bin beside this file.
rem They are AMD's files under AMD's licence, which is saved beside them. Each one is checked
rem against the SHA-256 of the copy the layer was tested with. Run it once.
rem
rem After this, the "max" and "balanced" profiles turn 2x frame generation on by themselves.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0source\scripts\get-amd-fsr.ps1" -To "%~dp0amd-sdk\FidelityFX\bin"
echo.
pause
