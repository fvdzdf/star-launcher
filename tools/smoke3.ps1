$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path $PSScriptRoot -Parent
$tmp  = Join-Path $root 'smoke-tmp3'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Force -Path "$tmp\h", "$tmp\c" | Out-Null
$av = New-Object byte[] 4096
[IO.File]::WriteAllBytes("$tmp\h.av", $av)
[IO.File]::WriteAllBytes("$tmp\c.av", $av)
$exe = Join-Path $root 'port-files\mp-tool\mp-session.exe'

function Start-Mp([string]$argsStr, [string]$appdata) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $exe
  $psi.Arguments = $argsStr
  $psi.WorkingDirectory = $root
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.EnvironmentVariables['APPDATA'] = $appdata
  return [System.Diagnostics.Process]::Start($psi)
}
function Read-State([string]$p) {
  if (Test-Path "$p\StarProject\mp-tool\state.json") { Get-Content "$p\StarProject\mp-tool\state.json" } else { '(no state)' }
}

$port = 49821
Write-Host '--- HOST ---'
$h = Start-Mp "host --port $port --room TestRoom --name HostX --avatarfile `"$tmp\h.av`"" "$tmp\h"
Start-Sleep -Seconds 2
Write-Host '--- CLIENT ---'
$c = Start-Mp "client --host 127.0.0.1 --port $port --name GuestY --avatarfile `"$tmp\c.av`"" "$tmp\c"
Start-Sleep -Seconds 3
Write-Host '=== after connect ==='
Read-State "$tmp\h"
Read-State "$tmp\c"
Write-Host '--- writing ready flags ---'
Set-Content "$tmp\h\StarProject\mp-tool\host.ready.flag" 'ok'
Set-Content "$tmp\c\StarProject\mp-tool\client.ready.flag" 'ok'
Start-Sleep -Seconds 6
Write-Host '=== FINAL ==='
Read-State "$tmp\h"
Read-State "$tmp\c"
Write-Host '--- host log ---'
Get-Content "$tmp\h\StarProject\mp-tool\log.txt"
Stop-Process -Id $h.Id -Force -ErrorAction SilentlyContinue
Stop-Process -Id $c.Id -Force -ErrorAction SilentlyContinue
Write-Host '--- done ---'
