# -*- coding: utf-8 -*-
p = 'mp-src/mp-session.cs'
t = open(p, 'r', encoding='utf-8').read()

# --- Fix 1a: lock field after Sync declaration ---
sync = '    static readonly object Sync = new object();\n'
assert t.count(sync) == 1
t = t.replace(sync, sync +
    '    // потокобезопасная блокировка лога: Tick/ServeGuest/rd пишут одновременно,\n'
    '    // без неё строки теряются при параллельной записи (потерялся Log("GO..."))\n'
    '    static readonly object LogSync = new object();\n', 1)

# --- Fix 1b: wrap Log body in lock — surgery on the real line from file ---
i = t.find('File.AppendAllText')
start = t.rfind('\n', 0, i) + 1                 # начало строки тела Log
end = t.find('} catch {}', i) + len('} catch {}')  # конец строки
body = t[start:end]
assert body.startswith('        try { File.AppendAllText'), repr(body[:20])
new_body = body.replace('try {', 'lock (LogSync) {', 1).replace('} catch {}', '}', 1)
t = t[:start] + new_body + t[end:]

# --- Fix 2: rd-thread stops after GO ---
rd_a = 'w.WriteLine(last ? "READY" : "NOREADY"); } catch {}\n'
assert t.count(rd_a) == 1, t.count(rd_a)
rd_new = rd_a + '                    while (!_goSeen) // после GO игра уже стартовала — поток готовности не нужен\n'
t = t.replace('w.WriteLine(last ? "READY" : "NOREADY"); } catch {}\n                    while (true)\n', rd_new, 1)

# --- Fix 3: no reconnect after GO ---
end_a = '                Close(tc);\n            }\n            catch (Exception ex)'
assert t.count(end_a) == 1, t.count(end_a)
t = t.replace(end_a,
    '                Close(tc);\n'
    '                if (_goSeen) return; // игра стартовала — не переподключаться и не слать HELLO заново\n'
    '            }\n'
    '            catch (Exception ex)', 1)

open(p, 'w', encoding='utf-8', newline='\n').write(t)
print('OK: all 3 fixes applied')
