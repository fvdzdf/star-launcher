// Считает файлы и размер собранного лаунчера (для полосы прогресса установщика).
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', 'dist', 'win-unpacked');
let files = 0, bytes = 0;
const walk = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { files++; walk(p); } else { files++; bytes += fs.statSync(p).size; } } };
if (!fs.existsSync(src)) { console.error('Нет папки ' + src + ': сначала соберите лаунчер (npm run build:dir)'); process.exit(1); }
walk(src);
fs.writeFileSync(path.join(__dirname, 'payload', 'manifest.json'), JSON.stringify({ file: 'payload.zip', files, bytes }));
console.log('payload: ' + files + ' entries, ' + Math.round(bytes / 1048576) + ' MB');
