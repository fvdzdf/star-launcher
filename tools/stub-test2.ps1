$stub = "C:\Users\hddrf\OneDrive\Desktop\star-launcher\dist\Star-Launcher-Setup-1.2.4.exe"
$env:__COMPAT_LAYER = "RunAsInvoker"
$p = Start-Process -FilePath $stub -PassThru
$p.WaitForExit()
Write-Host ("EXITCODE=" + $p.ExitCode)
Write-Host ("UNINSTALLER=" + (Test-Path "dist\__uninstaller-nsis-star-launcher.exe"))
