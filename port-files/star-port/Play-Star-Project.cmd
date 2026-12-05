@echo off
title Star Project - RTX 3070 60 FPS

reg add "HKLM\SYSTEM\CurrentControlSet\Control\GraphicsDrivers" /v HwSchMode /t REG_DWORD /d 2 /f >nul 2>&1

start "" /high /wait powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0star-project.ps1"
if %ERRORLEVEL% neq 0 pause