// Сборка обновления лаунчера.
//   node tools/make-update.js --genkey                 один раз: создаёт пару ключей (update-private.pem хранить в секрете!)
//   node tools/make-update.js 1.0.3 "что нового"       собирает папку update-out: manifest.json + files\...
// Папку update-out выложите на хостинг по адресу UPDATE_URL (main.js). Игроки получат обновление при следующем запуске лаунчера.
// ВАЖНО: после первого релиза НИКОГДА не запускайте --genkey — публичный ключ зашит в app.asar
// установленных клиентов. Перевыпуск ключей ломает автообновление у всех!
// В этом случае используйте старый update-private.pem или переустанавливайте лаунчер.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..'), out = path.join(root, 'update-out');
if (process.argv[2] === '--genkey') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(path.join(root, 'update-private.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  fs.writeFileSync(path.join(root, 'update-public.pem'), pub);
  console.log('Ключи созданы. update-private.pem НИКОМУ не показывайте и не выкладывайте на хостинг.');
  console.log('\nВставьте в main.js (одной строкой):\nconst UPDATE_PUBKEY = ' + JSON.stringify(pub) + ';');
  process.exit(0);
}
const version = process.argv[2], notes = process.argv[3] || '';
if (!/^\d+\.\d+\.\d+$/.test(version || '')) { console.error('Использование: node tools/make-update.js 1.0.3 "что нового"'); process.exit(1); }
fs.writeFileSync(path.join(root, 'version.json'), JSON.stringify({ version }));
const list = ['index.html', 'main.js', 'preload.js', 'uninstall.html', 'update.html', 'fx.js', 'electric-logo.js', 'version.json', 'build/icon.png', 'port-files/mp-tool/mp-session.exe'];
const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else list.push(path.relative(root, p).replace(/\\/g, '/')); } };
walk(path.join(root, 'assets'));
fs.rmSync(out, { recursive: true, force: true });
const files = [];
for (const p of list) {
  const src = path.join(root, p); if (!fs.existsSync(src)) continue;
  const buf = fs.readFileSync(src), dst = path.join(out, 'files', p);
  fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.writeFileSync(dst, buf);
  files.push({ p, sha: crypto.createHash('sha256').update(buf).digest('hex'), size: buf.length });
}
const manifest = { version, notes, files };
const keyFile = path.join(root, 'update-private.pem');
if (fs.existsSync(keyFile)) manifest.sig = crypto.sign(null, Buffer.from(JSON.stringify({ version, files })), crypto.createPrivateKey(fs.readFileSync(keyFile))).toString('base64');
else console.warn('Внимание: нет update-private.pem, манифест не подписан. Сначала: node tools/make-update.js --genkey');
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log('Обновление ' + version + ': ' + files.length + ' файлов, ' + Math.round(files.reduce((a, f) => a + f.size, 0) / 1024) + ' КБ. Выложите папку update-out на хостинг (UPDATE_URL).');
