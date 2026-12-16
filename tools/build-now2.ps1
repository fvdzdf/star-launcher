$ErrorActionPreference = 'SilentlyContinue'
Set-Location 'C:\star-launcher'
$p = Start-Process cmd.exe -ArgumentList '/c','npm run build > buildlog5.txt 2>&1' -WorkingDirectory 'C:\star-launcher' -PassThru -WindowStyle Hidden
Write-Host ('started pid: ' + $p.Id)
