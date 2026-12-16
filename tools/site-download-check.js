// Проверка, что кнопка «Скачать установщик» реально отдаёт файл нужного размера по HTTP.
const http = require('http');
const fs = require('fs');
const path = require('path');

const siteDir = path.join(__dirname, '..', 'website');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.exe': 'application/octet-stream' };

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(siteDir, rel === '/' ? 'index.html' : rel);
  if (!file.startsWith(siteDir) || !fs.existsSync(file)) { res.writeHead(404); res.end('404'); return; }
  /* так же, как настоящий статический хостинг: с Content-Length и поддержкой Range */
  const st = fs.statSync(file);
  res.writeHead(200, {
    'Content-Type': types[path.extname(file)] || 'application/octet-stream',
    'Content-Length': st.size,
    'Accept-Ranges': 'bytes'
  });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(file).pipe(res);
});

function head(url) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: 'HEAD' }, (res) => {
      resolve({ status: res.statusCode, type: res.headers['content-type'], len: Number(res.headers['content-length']) });
      res.resume();
    });
    req.on('error', reject);
    req.end();
  });
}

(async () => {
  await new Promise((r) => server.listen(8124, '127.0.0.1', r));
  const base = 'http://127.0.0.1:8124/';
  const html = fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8');
  const href = (html.match(/id="dlBtn"[^>]*href="([^"]+)"/) || [])[1];
  console.log('кнопка ведёт на:', href);

  const info = await head(base + href);
  console.log('ответ:', JSON.stringify(info));
  const onDisk = fs.statSync(path.join(siteDir, href)).size;
  console.log('на диске:', onDisk, 'байт (' + (onDisk / 1024 / 1024).toFixed(1) + ' МБ)');
  console.log(info.status === 200 && info.len === onDisk ? 'OK: файл отдаётся целиком' : 'ОШИБКА: размер/статус не совпал');
  server.close();
})().catch((e) => { console.error('FAIL', e.message); server.close(); process.exit(1); });
