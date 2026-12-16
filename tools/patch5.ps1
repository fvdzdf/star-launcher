$p = 'C:\star-launcher\mp-src\mp-session.cs'
$t = [IO.File]::ReadAllText($p)
$newM = @"
        static readonly System.Collections.Concurrent.ConcurrentDictionary<NetworkStream, StringBuilder> LineBufs = new System.Collections.Concurrent.ConcurrentDictionary<NetworkStream, StringBuilder>();
        static readonly byte[] readBuf = new byte[4096];

        static string ReadLine(NetworkStream s)
        {
            StringBuilder sb = LineBufs.GetOrAdd(s, _ => new StringBuilder());
            lock (sb)
            {
                while (true)
                {
                    int nl = -1;
                    for (int i = 0; i < sb.Length; i++) if (sb[i] == '\n') { nl = i; break; }
                    if (nl >= 0)
                    {
                        string line = sb.ToString(0, nl).Trim('\r', ' ', '\t');
                        sb.Remove(0, nl + 1);
                        return line.Length > 0 ? line : null;
                    }
                    int n;
                    try { n = s.Read(readBuf, 0, readBuf.Length); } catch { return null; }
                    if (n <= 0) return null;
                    for (int i = 0; i < n; i++) sb.Append((char)readBuf[i]);
                }
            }
        }
"@
$m = [regex]::Match($t, 'static string ReadLine\(NetworkStream s\)\s*\{.*?\r\n        \}')
if ($m.Success) { $t = $t.Remove($m.Index, $m.Length).Insert($m.Index, $newM); Write-Host 'ReadLine replaced' } else { Write-Host 'ReadLine NOT FOUND' }
$o2 = '                else Log("guest unknown cmd: [" + p[0] + "] full=[" + ln.Substring(0, Math.Min(ln.Length, 40)) + "]");'
$n2 = '                else if (p[0] != "PING" && p[0] != "PONG") Log("guest unknown cmd: [" + p[0] + "] full=[" + ln.Substring(0, Math.Min(ln.Length, 40)) + "]");'
if ($t.Contains($o2)) { $t = $t.Replace($o2, $n2); Write-Host 'noise filter ok' } else { Write-Host 'noise NOT FOUND' }
[IO.File]::WriteAllText($p, $t)
