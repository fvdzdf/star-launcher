s=open('index.html',encoding='utf-8').read()
i=s.find('Preload shaders')
seg=s[i-70:i+16]
print(seg)
print([c for c in seg])
# build test string from the file itself
import re
m=re.search(r"Q\((.)(Прогрузить.)шейдеров(.),",s)
print('regex:', m, s[m.start():m.end()][:40] if m else None)
t=s[s.find('Прогрузить шейдеров'):]  # won't work; try building from seg
j=seg.find('Q')
print(repr(seg[j:j+50]))
