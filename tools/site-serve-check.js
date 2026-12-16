// Финальная проверка: открываем сайт с file:// и с http://localhost, ловим ошибки консоли.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { withPage, goto, evalJs } = require('./cdp');

const siteDir = path.join(__dirname, '..', 'website');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.exe': 'application/octet-stream' };

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(siteDir, rel === '/' ? 'index.html' : rel);
  if (!file.startsWith(siteDir) || !fs.existsSync(file)) { res.writeHead(404); res.end('404'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(8123, '127.0.0.1', r));

  for (const url of ['file:///' + path.join(siteDir, 'index.html').replace(/\\/g, '/'), 'http://127.0.0.1:8123/']) {
    await withPage({ width: 1440, height: 950 }, async (ctx) => {
      const errors = [];
      ctx.watch = true;
      await ctx.send('Log.enable').catch(() => {});
      await goto(ctx, url, 900);
      const info = await evalJs(ctx, `(function(){
        return {
          title: document.title,
          sections: [].map.call(document.querySelectorAll('section[id]'), function(s){ return s.id; }),
          linksOk: [].every.call(document.querySelectorAll('[data-link]'), function(a){ return a.href && a.href !== '#'; }),
          dl: document.getElementById('dlBtn').getAttribute('href'),
          stars: document.querySelectorAll('.bg .stars i').length,
          imgBroken: [].filter.call(document.images, function(i){ return !i.complete || i.naturalWidth === 0; }).length,
          year: document.getElementById('year').textContent
        };
      })()`);
      console.log(url.startsWith('file') ? 'file://' : 'http://', JSON.stringify(info));
    });
  }
  server.close();
})().catch((e) => { console.error('FAIL', e.message); server.close(); process.exit(1); });
