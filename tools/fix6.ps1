$p = 'C:\star-launcher\mp-src\mp-session.cs'
$t = [IO.File]::ReadAllText($p)
# Remove orphan closing brace between ReadLine and Close, fix field indentation
$o = "        }`r`n    }`r`n`r`n    static void Close"
$n = "        }`r`n`r`n    static void Close"
if ($t.Contains($o)) { $t = $t.Replace($o, $n); Write-Host 'orphan removed' } else {
  $o2 = "        }`n    }`n`n    static void Close"
  if ($t.Contains($o2)) { $t = $t.Replace($o2, $n); Write-Host 'orphan removed (LF)' } else { Write-Host 'NOT FOUND' }
}
$t = $t.Replace("            static readonly System.Collections.Concurrent", "        static readonly System.Collections.Concurrent")
[IO.File]::WriteAllText($p, $t)
