$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path $PSScriptRoot -Parent
$tmp = Join-Path $root 'raw-tmp'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$exe = Join-Path $root 'port-files\mp-tool\mp-session.exe'
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $exe; $psi.Arguments = "host --port 49831 --room RawRoom --name HostR"
$psi.EnvironmentVariables['APPDATA'] = $tmp
$psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
$h = [System.Diagnostics.Process]::Start($psi)
Start-Sleep -Seconds 2
$tcp = New-Object System.Net.Sockets.TcpClient('127.0.0.1', 49831)
$s = $tcp.GetStream()
$w = New-Object System.IO.StreamWriter($s); $w.AutoFlush = $true
Write-Host 'sending HELLO...'
$w.WriteLine('HELLO RawGuy')
Start-Sleep -Milliseconds 500
Write-Host 'sending READY...'
$w.WriteLine('READY')
Start-Sleep -Seconds 2
$buf = New-Object byte[] 4096
$s.Read($buf, 0, $buf.Length) | Out-Null
Write-Host ('received: ' + [System.Text.Encoding]::UTF8.GetString($buf).Trim() -replace 'AAAAAAAA.*','<av>')
Stop-Process -Id $h.Id -Force
Get-Content "$tmp\StarProject\mp-tool\log.txt"
