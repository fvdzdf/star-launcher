$ErrorActionPreference = 'SilentlyContinue'
$root = 'C:\star-launcher'
$tmp  = Join-Path $root 'smoke-tmp'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Force -Path "$tmp\h", "$tmp\c" | Out-Null
$av = New-Object byte[] 4096
[IO.File]::WriteAllBytes("$tmp\host.av", $av)
[IO.File]::WriteAllBytes("$tmp\guest.av", $av)

function StartMp([string]$mode, [string]$appdata, [string]$tag) {
  $cmd = "set APPDATA=$appdata&& `"$root\port-files\mp-tool\mp-session.exe`" $mode >> `"$tmp\$tag.out`" 2>> `"$tmp\$tag.err`""
  return Start-Process cmd -ArgumentList '/c', $cmd -PassThru -WindowStyle Hidden
}

$p = 49801
Write-Host '--- host up ---'
$h = StartMp "host --port $p --room Diag --name HostPlayer --avatarfile `"$tmp\host.av`"" "$tmp\h" 'h'
Start-Sleep -Seconds 2
Write-Host '--- client joining ---'
$c = StartMp "client --host 127.0.0.1 --port $p --name FriendGuy --avatarfile `"$tmp\guest.av`"" "$tmp\c" 'c'
Start-Sleep -Seconds 3

Write-Host '=== HOST LOG (after connect) ==='
Get-Content "$tmp\h\StarProject\mp-tool\log.txt"
Write-Host '=== CLIENT LOG (after connect) ==='
Get-Content "$tmp\c\StarProject\mp-tool\log.txt"
Write-Host '=== netstat (port state) ==='
netstat -ano | Select-String ":$p\b"

# ready flags
New-Item -ItemType File -Force -Path "$tmp\h\StarProject\mp-tool\host.ready.flag", "$tmp\c\StarProject\mp-tool\client.ready.flag" | Out-Null
Write-Host '--- ready flags written, waiting 8s ---'
Start-Sleep -Seconds 8

Write-Host '=== HOST LOG (after ready) ==='
Get-Content "$tmp\h\StarProject\mp-tool\log.txt"
Write-Host '=== CLIENT LOG (after ready) ==='
Get-Content "$tmp\c\StarProject\mp-tool\log.txt"
$hs = Get-Content "$tmp\h\StarProject\mp-tool\state.json" | ConvertFrom-Json
$cs = Get-Content "$tmp\c\StarProject\mp-tool\state.json" | ConvertFrom-Json
Write-Host ("HOST: status={0} ready_self={1} players={2}" -f $hs.status, $hs.ready_self, $hs.players.Count)
foreach ($pl in $hs.players) { Write-Host ("  player: {0} ready={1}" -f $pl.name, $pl.ready) }
Write-Host ("CLIENT: status={0} self_idx={1} players={2}" -f $cs.status, $cs.self, $cs.players.Count)
foreach ($pl in $cs.players) { Write-Host ("  player: {0} ready={1}" -f $pl.name, $pl.ready) }
Write-Host '=== processes ==='
Write-Host ("host alive={0} client alive={1}" -f (-not $h.HasExited), (-not $c.HasExited))
Stop-Process -Id $h.Id, $c.Id -Force
