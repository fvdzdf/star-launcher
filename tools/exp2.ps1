$ErrorActionPreference='SilentlyContinue'
Get-Process mp-session -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep -Milliseconds 400
$tmp='C:\star-launcher\exp2'; if(Test-Path $tmp){Remove-Item -Recurse -Force $tmp}
New-Item -ItemType Directory -Force -Path "$tmp\h","$tmp\c" | Out-Null
[IO.File]::WriteAllBytes("$tmp\h.av",(new-object byte[] 4096))
[IO.File]::WriteAllBytes("$tmp\c.av",(new-object byte[] 4096))
$exe='C:\star-launcher\port-files\mp-tool\mp-session.exe'
function Start-Mp($a,$apd){
  $psi=New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName=$exe;$psi.Arguments=$a;$psi.WorkingDirectory='C:\star-launcher'
  $psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
  $psi.UseShellExecute=$false;$psi.CreateNoWindow=$true
  $psi.EnvironmentVariables['APPDATA']=$apd
  return [System.Diagnostics.Process]::Start($psi)
}
$h=Start-Mp "host --port 49840 --room R2 --name HostR2 --avatarfile `"$tmp\h.av`"" "$tmp\h"
Write-Host ("host pid " + $h.Id + " started " + (Get-Date).ToString('HH:mm:ss'))
Start-Sleep -Seconds 2
$c=Start-Mp "client --host 127.0.0.1 --port 49840 --name GuestR2 --avatarfile `"$tmp\c.av`"" "$tmp\c"
Write-Host ("client pid " + $c.Id + " started " + (Get-Date).ToString('HH:mm:ss'))
Start-Sleep -Seconds 2
Set-Content "$tmp\h\StarProject\mp-tool\host.ready.flag" 'ok'
Set-Content "$tmp\c\StarProject\mp-tool\client.ready.flag" 'ok'
Write-Host ('flags written ' + (Get-Date).ToString('HH:mm:ss.fff'))
$prev=''; $t0=Get-Date; $lastCh=($t0.AddMilliseconds(500))
while(((Get-Date)-$t0).TotalSeconds -lt 12){
  $st=Get-Content "$tmp\h\StarProject\mp-tool\state.json" -Raw
  if($st -and ($st -match '"status":\s*"(\w+)"')){
    $cur=$Matches[1]
    if($cur -ne $prev){ Write-Host ('[' + (Get-Date).ToString('HH:mm:ss.fff') + '] host status -> ' + $cur); $prev=$cur; $lastCh=(Get-Date) }
    elseif((Get-Date)-$lastCh -gt [TimeSpan]::FromSeconds(1)){ Write-Host ('[' + (Get-Date).ToString('HH:mm:ss.fff') + '] still ' + $cur) ; $lastCh=(Get-Date) }
  }
  Start-Sleep -Milliseconds 300
}
Write-Host '--- CLIENT state ---'; Get-Content "$tmp\c\StarProject\mp-tool\state.json" -Raw | ForEach-Object { if($_ -match '"status":\s*"(\w+)"'){'client status: '+$Matches[1]} }
Write-Host '--- HOST LOG ---'; Get-Content "$tmp\h\StarProject\mp-tool\log.txt"
Write-Host '--- CLIENT LOG ---'; Get-Content "$tmp\c\StarProject\mp-tool\log.txt" | Select-Object -Last 8
Stop-Process -Id $h.Id,$c.Id -Force -ErrorAction SilentlyContinue
