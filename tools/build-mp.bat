@echo off
cd /d C:\star-launcher
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /out:"port-files\mp-tool\mp-session.exe" mp-src\mp-session.cs
if %errorlevel%==0 (echo BUILD_OK) else (echo BUILD_FAIL)
