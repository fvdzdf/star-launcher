$stub = "C:\Users\hddrf\AppData\Local\Temp\stub-test.exe"
Copy-Item -Force dist\Star-Launcher-Setup-1.2.4.exe $stub -ErrorAction SilentlyContinue
if (-not (Test-Path $stub)) { Write-Host "COPY_FAILED"; exit 1 }
$env:__COMPAT_LAYER = "RunAsInvoker"
$p = Start-Process -FilePath $stub -PassThru
$p.WaitForExit()
Write-Host ("EXITCODE=" + $p.ExitCode)
if (Test-Path "$stub.uninstaller") { Write-Host "UNINST_EXISTS" }
Get-MpComputerStatus | Select-Object AntivirusProtectionStatus, RealtimeProtectionEnabled, BehaviorMonitoringEnabled | Format-List
