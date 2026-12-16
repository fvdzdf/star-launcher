// Проверка, что все локальные ссылки на файлы из index.html и style.css существуют.
const fs = require('fs');
const path = require('path');
const siteDir = path.join(__dirname, '..', 'website');
const html = fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(siteDir, 'css', 'style.css'), 'utf8');
const refs = new Set();

for (const m of html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)) refs.add(m[1]);
for (const m of css.matchAll(/url\("([^"]+)"\)/g)) if (!m[1].startsWith('data:')) refs.add('css/' + m[1]);

let bad = 0;
for (const r of refs) {
  if (/^(https?:|mailto:|data:)/.test(r) || r.startsWith('#')) continue;
  const p = path.resolve(siteDir, r);
  const ok = fs.existsSync(p);
  if (!ok) bad++;
  console.log((ok ? 'OK   ' : 'MISS ') + r + (ok ? '' : '  -> ' + p));
}
console.log(bad ? '\nОТСУТСТВУЕТ: ' + bad : '\nВсе локальные ресурсы на месте.');
