# -*- coding: utf-8 -*-
t = open('mp-src/mp-session.cs', 'r', encoding='utf-8').read()
anchor = '        try { File.AppendAllText(Path.Combine(MpDir(), "log.txt"), DateTime.Now.ToString("HH:mm:ss") + "  " + s + "\n"); } catch {}'
i = t.find('File.AppendAllText')
actual = t[i-18:i+len(anchor)+30]
# compare char by char from anchor start
ja = anchor[0:18]  # '        try { File.'
print('anchor head:', repr(ja))
print('actual head:', repr(actual[:18]))
for k in range(len(anchor)):
    a = actual[k:k+1] if False else None
# simpler: locate where they diverge
import difflib
sm = difflib.SequenceMatcher(None, anchor, actual[len(anchor)-len(anchor):])
print('ratio', sm.ratio())
idx = t.find(anchor[:60])
print('prefix60 found at', idx)
# build actual from prefix start
act2 = t[idx:idx+len(anchor)]
for k,(ca,cb) in enumerate(zip(anchor, act2)):
    if ca != cb:
        print('DIFF at', k, repr(ca), repr(cb))
        print('anchor:', repr(anchor[max(0,k-30):k+30]))
        print('actual :', repr(act2[max(0,k-30):k+30]))
        break
else:
    print('no diff -> identical')
