// Распаковка app.asar в папку. Обходит нестандартные узлы {files:{...}} и пропускает unpacked-файлы,
// которые Electron хранит во внешнем app.asar.unpacked.
'use strict';
const fs = require('fs');
const path = require('path');

const srcAsar = process.argv[2];
const destDir = process.argv[3];
const unpackedOverride = process.argv[4] || null;
if (!srcAsar || !destDir) { console.error('usage: node unpack-asar.js <app.asar> <dest-dir> [unpacked-dir]'); process.exit(1); }
if (!fs.existsSync(srcAsar)) { console.error('[unpack] app.asar не найден:', srcAsar); process.exit(1); }

const asar = require('@electron/asar');
const header = asar.getRawHeader(srcAsar).header;
const buf = fs.readFileSync(srcAsar);

// секция данных начинается после JSON-заголовка (проверено на этом архиве)
let DATA = -1;
{
  const trailer = header.files['Grand Theft Auto VI Launch Trailer_1080p.mp4'];
  if (trailer && trailer.offset != null) {
    const i = buf.indexOf(Buffer.from('ftyp'), 0);
    if (i >= 0) DATA = i - parseInt(trailer.offset, 10);
  }
  if (DATA < 0 || !Number.isFinite(DATA)) { console.error('[unpack] не удалось определить смещение секции данных'); process.exit(1); }
}

function walk(map, prefix, out, unpk) {
  for (const [name, node] of Object.entries(map)) {
    const rel = prefix ? prefix + '/' + name : name;
    if (node && node.files) { // каталог
      walk(node.files, rel, out, unpk);
    } else if (node && node.size != null) { // файл
      if (node.unpacked === true) { unpk.push(rel); }
      else out.push({ rel, size: parseInt(node.size, 10), offset: parseInt(node.offset, 10) });
    } else { console.warn('[unpack] неизвестный узел:', rel); }
  }
}

const files = []; const unpackedList = [];
walk(header.files, '', files, unpackedList);

fs.mkdirSync(destDir, { recursive: true });
let total = 0;
for (const f of files) {
  const p = path.join(destDir, f.rel.replace(/\//g, path.sep));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, buf.slice(DATA + f.offset, DATA + f.offset + f.size));
  total++;
}
console.log('[unpack] файлов:', total, '| unpacked (во внешнем каталоге):', unpackedList.length);

// накатка внешнего app.asar.unpacked рядом с asar
const up = unpackedOverride ? unpackedOverride : path.join(path.dirname(srcAsar), 'app.asar.unpacked');
let copied = 0;
if (fs.existsSync(up)) {
  const stack = [[up, '']];
  while (stack.length) {
    const [dir, rel] = stack.pop();
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + ent.name : ent.name;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) stack.push([full, r]);
      else { const dst = path.join(destDir, r.replace(/\//g, path.sep)); fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(full, dst); copied++; }
    }
  }
  console.log('[unpack] накатано из app.asar.unpacked:', copied, 'файлов');
}
