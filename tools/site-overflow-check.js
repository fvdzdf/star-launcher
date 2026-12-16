// Поиск элементов, вылезающих за экран на мобильной ширине.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const siteDir = path.join(__dirname, '..', 'website');
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tmp = path.join(siteDir, '_check3.html');

const probe = `
<script>
window.addEventListener('load', function () {
  setTimeout(function () {
    var d = document.documentElement, vw = d.clientWidth, out = [];
    document.querySelectorAll('body *').forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      if (r.right > vw + 1 || r.left < -1) {
        var cs = getComputedStyle(el);
        if (cs.position === 'fixed' && cs.visibility === 'hidden') return;
        out.push({ tag: el.tagName.toLowerCase(), cls: (el.className || '').toString().slice(0, 44), id: el.id,
          left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) });
      }
    });
    var el = document.createElement('pre'); el.id = '__res';
    el.textContent = JSON.stringify({ vw: vw, scrollW: d.scrollWidth, count: out.length, items: out.slice(0, 25) });
    document.body.appendChild(el);
  }, 1200);
});
</script>`;
fs.writeFileSync(tmp, fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8').replace('</body>', probe + '</body>'));
try {
  for (const w of [390, 700, 980]) {
    const dom = execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--disable-crash-reporter',
      '--window-size=' + w + ',900', '--virtual-time-budget=8000', '--dump-dom', 'file:///' + tmp.replace(/\\/g, '/')],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = dom.match(/<pre id="__res">([\s\S]*?)<\/pre>/);
    console.log('WIDTH ' + w + ': ' + (m ? m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&') : 'NO RESULT'));
  }
} finally { fs.unlinkSync(tmp); }
