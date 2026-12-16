$stub = "C:\Users\hddrf\OneDrive\Desktop\star-launcher\dist\Star-Launcher-Setup-1.2.4.exe"
$env:__COMPAT_LAYER = "RunAsInvoker"
$j = Start-Job -ScriptBlock { param($s) $p = Start-Process -FilePath $s -PassThru; $p.WaitForExit(); "EXITCODE=" + $p.ExitCode } -ArgumentList $stub
Wait-Job $j -Timeout 25 | Out-Null
if ($j.State -eq 'Failed') { Receive-Job $j -ErrorAction SilentlyContinue } 
elseif ($j.State -eq 'Completed') { Receive-Job $j }
else { Write-Host "JOB_STILL_RUNNING -> killing"; Get-CimInstance Win32_Process | Where-Object {$_.CommandLine -like '*Star-Launcher-Setup-1.2.4.exe*'} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force } ; Receive-Job $j -ErrorAction SilentlyContinue }
Remove-Job $j -Force
