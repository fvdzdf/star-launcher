# -*- coding: utf-8 -*-
import sys
p = 'mp-src/mp-session.cs'
t = open(p, 'r', encoding='utf-8').read()

stages = [
    ('sync-anchor',  '    static readonly object Sync = new object();\n'),
    ('log-body',     '        try { File.AppendAllText(Path.Combine(MpDir(), "log.txt"), DateTime.Now.ToString("HH:mm:ss") + "  " + s + "\n"); } catch {}'),
    ('rd-while',     'w.WriteLine(last ? "READY" : "NOREADY"); } catch {}\n                    while (true)\n'),
    ('end-close',    '                Close(tc);\n            }\n            catch (Exception ex)'),
]
for name, frag in stages:
    c = t.count(frag)
    print(name, '-> count', c)
    if c != 1:
        i = t.find(frag[:40])
        print('  context:', repr(t[max(0,i-80):i+120]))
sys.exit(0)
