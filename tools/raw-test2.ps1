$exe = Join-Path $root 'port-files\mp-tool\mp-session.exe' -ErrorAction SilentlyContinue
$exe = 'C:\star-launcher\port-files\mp-tool\mp-session.exe'
$tmp = 'C:\star-launcher\raw-tmp2'; if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
New-Item -ItemType Directory -Path $tmp | Out-Null
$envs = @{ APPDATA = Join-Path $tmp 'h' }
New-Item -ItemType Directory -Path $envs['APPDATA'] -Force | Out-Null
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $exe; $psi.Arguments = 'host --port 49831 --room Raw2 --name HostR'
$psi.UseShellExecute = $false; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
foreach ($k in $envs.Keys) { $psi.EnvironmentVariables[$k] = $envs[$k] }
$ps = New-Object System.Diagnostics.Process; $ps.StartInfo = $psi; [void]$ps.Start(); Start-Sleep -Milliseconds 700
try {
  $tc = New-Object System.Net.Sockets.TcpClient('127.0.0.1', 49831)
  $ns = $tc.GetStream(); $sw = New-Object System.IO.StreamWriter($ns); $sw.AutoFlush = $true
  $sw.WriteLine('HELLO RawGuy')
  Start-Sleep -Milliseconds 200
  $sw.WriteLine('AVI QUJDRVICg==')
  Start-Sleep -Milliseconds 300
  $sr = New-Object System.IO.StreamReader($ns)
  for ($i=0;$i-lt6;$i++) { if (-not $sr.EndOfStream) { Write-Host ('recv: ' + $sr.ReadLine()) } ; Start-Sleep -Milliseconds 150 }
  $tc.Close()
} catch { Write-Host ('ERR: ' + $_.Exception.Message) }
Stop-Process -Id $ps.Id -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300
Write-Host '=== HOST LOG ==='
Get-Content (Join-Path $tmp 'h\StarProject\mp-tool\log.txt') -ErrorAction SilentlyContinue
