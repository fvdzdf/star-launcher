$p = 'C:\star-launcher\mp-src\mp-session.cs'
$t = [IO.File]::ReadAllText($p)

# 1. ReadLine: не добавлять \n в строку до возврата (баг: однословные команды типа READY получают хвостовой \n)
$o1 = '                if (ch == ''\r'') continue;
                sb.Append(ch);
                if (ch == ''\n'') return sb.ToString();'
$n1 = "                if (ch == '\r') continue;`r`n                if (ch == '\n') return sb.ToString();`r`n                sb.Append(ch);"
if ($t.Contains($o1)) { $t = $t.Replace($o1, $n1); Write-Host 'fix ReadLine ok' } else { Write-Host 'fix ReadLine NOT FOUND' }

# 2. ServeGuest: подстраховка тримом строки после чтения
$o2 = '                string ln = ReadLine(s);
                if (ln == null || ln.Length == 0) break;'
$n2 = $o2 + "`r`n" + '                ln = ln.Trim('' '', ''\t'', ''\r'', ''\n'');'
if ($t.Contains($o2)) { $t = $t.Replace($o2, $n2); Write-Host 'fix trim ok' } else { Write-Host 'fix trim NOT FOUND' }

[IO.File]::WriteAllText($p, $t)
