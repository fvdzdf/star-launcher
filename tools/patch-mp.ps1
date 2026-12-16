$p = 'C:\star-launcher\mp-src\mp-session.cs'
$t = [IO.File]::ReadAllText($p)
$old = '                    bool last = ReadyFlag("client");'
$new = $old + "`r`n" + '                    Log("rd-thread start, flag=" + (last ? "true" : "false") + ", name=" + myName);'
if ($t.Contains($old)) { $t = $t.Replace($old, $new); Write-Host 'patch1 ok' } else { Write-Host 'patch1 NOT FOUND' }
$old2 = '                            if (cur != last) { w.WriteLine(cur ? "READY" : "NOREADY"); last = cur; }'
$new2 = $old2 + ' Log("rd flag changed -> " + cur);'
if ($t.Contains($old2)) { $t = $t.Replace($old2, $new2); Write-Host 'patch2 ok' } else { Write-Host 'patch2 NOT FOUND' }
[IO.File]::WriteAllText($p, $t)
