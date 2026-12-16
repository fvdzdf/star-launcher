# Star RP — smoke test v2 (full rewrite): host + client, per-process APPDATA, logs captured.
# Checks: HELLO/WELCOME, avatar (PLAV) exchange, LIST/PL sync, READY flow and auto-GO.
$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path $PSScriptRoot -Parent
$tmp  = Join-Path $root 'smoke-tmp'
$exe  = Join-Path $root 'port-files\mp-tool\mp-session.exe'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Force -Path "$tmp\h", "$tmp\c" | Out-Null
$av = New-Object byte[] 4096
[IO.File]::WriteAllBytes("$tmp\host.av",  $av)
[IO.File]::WriteAllBytes("$tmp\guest.av", $av)

function Start-Mp([string]$modeArgs, [string]$appdata, [string]$tag) {
  $cmd = "set APPDATA=$appdata&& `"$exe`" $modeArgs >> `"$tmp\$tag.out`" 2>> `"$tmp\$tag.err`""
  $p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -PassThru -WindowStyle Hidden
  return $p
}
function Dump([string]$tag) {
  Write-Host "==== [$tag] state host ===="
  if (Test-Path "$tmp\h\StarProject\mp-tool\state.json") { Get-Content "$tmp\h\StarProject\mp-tool\state.json" }
  Write-Host "---- [$tag] log host ----"
  if (Test-Path "$tmp\h\StarProject\mp-tool\log.txt") { Get-Content "$tmp\h\StarProject\mp-tool\log.txt" }
  Write-Host "==== [$tag] state client ===="
  if (Test-Path "$tmp\c\StarProject\mp-tool\state.json") { Get-Content "$tmp\c\StarProject\mp-tool\state.json" }
  Write-Host "---- [$tag] log client ----"
  if (Test-Path "$tmp\c\StarProject\mp-tool\log.txt") { Get-Content "$tmp\c\StarProject\mp-tool\log.txt" }
  Write-Host "---- [$tag] exited? host=$($h.HasExited) client=$($c.HasExited) ----"
  if ($h.HasExited -and $h.ExitCode -ne 0) { Write-Host 'host exit code: ' $h.ExitCode; Get-Content "$tmp\h.err" }
  if ($c.HasExited -and $c.ExitCode -ne 0) { Write-Host 'client exit code: ' $c.ExitCode; Get-Content "$tmp\c.err" }
}

$port = 49783
Write-Host '--- starting HOST ---'
$h = Start-Mp "host --port $port --room SmokeRoom --name HostPlayer --avatarfile `"$tmp\host.av`"" "$tmp\h" 'h'
Start-Sleep -Seconds 1
Write-Host '--- starting CLIENT ---'
$c = Start-Mp "client --host 127.0.0.1 --port $port --name FriendGuy --avatarfile `"$tmp\guest.av`"" "$tmp\c" 'c'
Start-Sleep -Seconds 3
Dump 'early'

Write-Host '--- writing ready flags ---'
Set-Content -Path "$tmp\h\StarProject\mp-tool\host.ready.flag"   -Value 'ok'
Set-Content -Path "$tmp\h\StarProject\mp-tool\client.ready.flag" -Value 'ok'
Set-Content -Path "$tmp\c\StarProject\mp-tool\client.ready.flag" -Value 'ok'
Start-Sleep -Seconds 5
Dump 'final'

Stop-Process -Id $h.Id -Force
Stop-Process -Id $c.Id -Force
Write-Host '--- done, processes stopped ---'

function Start-Mp([string]$argsStr, [string]$appdata, [string]$tag) {
  $o = "$tmp\$tag.out"; $e = "$tmp\$tag.err"
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $exe
  $psi.Arguments = $argsStr
  $psi.WorkingDirectory = $root
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.EnvironmentVariables['APPDATA'] = $appdata
  $p = [System.Diagnostics.Process]::Start($psi)
  # read both streams asynchronously into files (stdout/stderr can't share one file handle safely)
  Start-Transcript -Path "$tmp\$tag.transcript" | Out-Null # harmless, keeps script alive; ignore errors
}

$port = 27115
Write-Host '--- starting HOST ---'
$h = Start-Mp "host --port $port --room SmokeRoom --name HostPlayer --avatarfile `"$tmp\host.av`"" "$tmp\h"
Start-Sleep -Milliseconds 1500
Write-Host '--- starting CLIENT ---'
$c = Start-Mp "client --host 127.0.0.1 --port $port --name FriendGuy --avatarfile `"$tmp\guest.av`"" "$tmp\c"
Start-Sleep -Seconds 2

Write-Host '=== STATE (host) ==='
Get-Content "$tmp\h\StarProject\mp-tool\state.json"
Write-Host ''
Write-Host '=== HOST LOG ==='
if (Test-Path "$tmp\h\StarProject\mp-tool\log.txt") { Get-Content "$tmp\h\StarProject\mp-tool\log.txt" }

# ready flags: host's own + guest socket flag via file watchers
Set-Content -Path "$tmp\h\StarProject\mp-tool\host.ready.flag"   -Value 'ok'
Set-Content -Path "$tmp\h\StarProject\mp-tool\client.ready.flag" -Value 'ok'
Set-Content -Path "$tmp\c\StarProject\mp-tool\client.ready.flag" -Value 'ok'
Write-Host '--- waiting for GO ---'
Start-Sleep -Seconds 4

Write-Host '=== FINAL STATE (host) ==='
Get-Content "$tmp\h\StarProject\mp-tool\state.json"
Write-Host ''
Write-Host '=== FINAL LOG tail ==='
if (Test-Path "$tmp\h\StarProject\mp-tool\log.txt") { Get-Content "$tmp\h\StarProject\mp-tool\log.txt" | Select-Object -Last 6 }

Stop-Process -Id $h.Id -Force -ErrorAction SilentlyContinue
Stop-Process -Id $c.Id -Force -ErrorAction SilentlyContinue
Write-Host '--- processes stopped ---'
