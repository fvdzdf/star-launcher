$ErrorActionPreference = 'SilentlyContinue'
Get-Process mp-session -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 300
$tmp='C:\star-launcher\exp-tmp'; if(Test-Path $tmp){Remove-Item -Recurse -Force $tmp}
New-Item -ItemType Directory -Force -Path "$tmp\h","$tmp\c" | Out-Null
[IO.File]::WriteAllBytes("$tmp\h.av",(new-object byte[] 4096))
[IO.File]::WriteAllBytes("$tmp\c.av",(new-object byte[] 4096))
$exe='C:\star-launcher\port-files\mp-tool\mp-session.exe'
function Start-Mp($argsStr,$appdata){
  $psi=New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName=$exe;$psi.Arguments=$argsStr;$psi.WorkingDirectory='C:\star-launcher'
  $psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
  $psi.UseShellExecute=$false;$psi.CreateNoWindow=$true
  $psi.EnvironmentVariables['APPDATA']=$appdata
  return [System.Diagnostics.Process]::Start($psi)
}
$h=Start-Mp "host --port 49830 --room ExpRoom --name HostE --avatarfile `"$tmp\h.av`"" "$tmp\h"
Start-Sleep -Seconds 2
$c=Start-Mp "client --host 127.0.0.1 --port 49830 --name GuestE --avatarfile `"$tmp\c.av`"" "$tmp\c"
Start-Sleep -Seconds 2
Write-Host '-- connect, write both ready flags --'
Set-Content "$tmp\h\StarProject\mp-tool\host.ready.flag" 'ok'
Set-Content "$tmp\c\StarProject\mp-tool\client.ready.flag" 'ok'
Start-Sleep -Seconds 3
Write-Host '-- HOST state:'; Get-Content "$tmp\h\StarProject\mp-tool\state.json"
Write-Host '-- CLIENT state:'; Get-Content "$tmp\c\StarProject\mp-tool\state.json"
Write-Host '-- try reconnect like client does (HELLO after GO) --'
try{
  $tc=New-Object System.Net.Sockets.TcpClient('127.0.0.1',49830); $ns=$tc.GetStream()
  $sw=New-Object System.IO.StreamWriter($ns);$sw.AutoFlush=$true;$sw.WriteLine('HELLO ReTry')
  $sr=New-Object System.IO.StreamReader($ns,{$ns} | ForEach-Object{[System.Text.Encoding]::UTF8},$false) -ErrorAction SilentlyContinue
  if(-not $sr){$sr=New-Object System.IO.StreamReader($ns,[System.Text.Encoding]::ASCII,$false)}
  Write-Host ('reconnect got: ' + $sr.ReadLine())
}catch{Write-Host ('reconnect err: ' + $_.Exception.Message)}
$h2=Start-Mp "host --port 49830 --room ExpRoom2 --name HostE2 --avatarfile `"$tmp\h.av`"" "$tmp\h"
Stop-Process -Id $c.Id -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1
Write-Host '-- HOST stdout after kill test --'
$h.MainWindow | Out-Null; Start-Sleep -Milliseconds 200
Write-Host ('host exit code (alive?): ' + (-not $h.HasExited))
Stop-Process -Id $h.Id,$h2.Id,$c.Id -Force -ErrorAction SilentlyContinue
