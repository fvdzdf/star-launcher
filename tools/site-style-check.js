// Проверка вычисленных стилей ключевых блоков.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const siteDir = path.join(__dirname, '..', 'website');
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tmp = path.join(siteDir, '_check5.html');

const probe = `
<script>
window.addEventListener('load', function () {
  setTimeout(function () {
    var q = function (s) { return document.querySelector(s); };
    var cs = function (s, props) {
      var el = q(s); if (!el) return 'NO ' + s;
      var c = getComputedStyle(el), o = {};
      props.forEach(function (p) { o[p] = c[p]; });
      return o;
    };
    var res = {
      body: cs('body', ['backgroundColor', 'fontFamily', 'color', 'overflowX']),
      header: cs('header', ['position', 'height', 'zIndex']),
      heroH1: cs('.hero h1', ['fontSize', 'lineHeight', 'fontWeight', 'letterSpacing']),
      heroEm: cs('.hero h1 em', ['color', 'display', 'backgroundImage']),
      pan: cs('.dl-main', ['backgroundColor', 'borderColor', 'borderRadius', 'backdropFilter']),
      btn: cs('#dlBtn', ['backgroundColor', 'color', 'borderRadius', 'height']),
      lbl: cs('.lbl', ['color', 'fontSize']),
      mode: cs('.mode.story', ['minHeight', 'borderRadius', 'overflow']),
      modeBg: cs('.mode.story .mbg', ['backgroundImage', 'zIndex']),
      modeSoonBg: cs('.mode.soon .mbg', ['backgroundImage', 'filter']),
      modeUpdBg: cs('.mode.upd .mbg', ['backgroundImage']),
      modesCols: cs('.modes', ['gridTemplateColumns']),
      socBg: cs('.soc', ['backgroundColor', 'borderRadius']),
      faqA: cs('.faq .q .a', ['maxHeight', 'overflow']),
      copyBox: cs('#copyBox', ['display']),
      toast: cs('#toast', ['position', 'opacity']),
      orb: cs('.orb', ['width', 'borderRadius']),
      logoImg: (function(){ var i = q('.logo img'); return { w: i.clientWidth, h: i.clientHeight, natural: i.naturalWidth + 'x' + i.naturalHeight }; })(),
      dlFile: null
    };
    var el = document.createElement('pre'); el.id = '__res'; el.textContent = JSON.stringify(res, null, 1);
    document.body.appendChild(el);
  }, 1200);
});
</script>`;
fs.writeFileSync(tmp, fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8').replace('</body>', probe + '</body>'));
try {
  const dom = execFileSync(chrome, ['--headless=new', '--disable-gpu', '--disable-crash-reporter', '--window-size=1440,950',
    '--virtual-time-budget=8000', '--dump-dom', 'file:///' + tmp.replace(/\\/g, '/')],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const m = dom.match(/<pre id="__res">([\s\S]*?)<\/pre>/);
  console.log(m ? m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>') : 'NO RESULT');
} finally { fs.unlinkSync(tmp); }
