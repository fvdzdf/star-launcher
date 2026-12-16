$p = 'C:\star-launcher\mp-src\mp-session.cs'
$t = [IO.File]::ReadAllText($p)
$o1 = '                string ln = ReadLine(s);
                if (ln == null || ln.Length == 0) break;'
$n1 = $o1 + "`r`n" + '                Log("guest line received: " + ln.Substring(0, Math.Min(ln.Length, 80)));'
if ($t.Contains($o1)) { $t = $t.Replace($o1, $n1); Write-Host 'patchA ok' } else { Write-Host 'patchA NOT FOUND' }
$o2 = '        catch { }
        finally { RemoveGuestByStream(s); Close(tc); }'
$n2 = '        catch (Exception ex) { Log("ServeGuest exception: " + ex.Message); }
        finally { RemoveGuestByStream(s); Close(tc); }'
if ($t.Contains($o2)) { $t = $t.Replace($o2, $n2); Write-Host 'patchB ok' } else { Write-Host 'patchB NOT FOUND' }
[IO.File]::WriteAllText($p, $t)
