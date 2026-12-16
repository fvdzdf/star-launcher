$p = 'C:\star-launcher\mp-src\mp-session.cs'
$t = [IO.File]::ReadAllText($p)
$o = '                else if (p[0] == "BYE") break;'
$n = $o + "`r`n" + '                else Log("guest unknown cmd: [" + p[0] + "] full=[" + ln.Substring(0, Math.Min(ln.Length, 40)) + "]");'
if ($t.Contains($o)) { $t = $t.Replace($o, $n); Write-Host 'patch ok' } else { Write-Host 'NOT FOUND' }
[IO.File]::WriteAllText($p, $t)
