// Проверка мобильной вёрстки на реальной ширине через iframe (headless Chrome не даёт окно < 500px).
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const siteDir = path.join(__dirname, '..', 'website');
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tmp = path.join(siteDir, '_check4.html');

const page = `<!DOCTYPE html><html><body style="margin:0;background:#000">
<iframe id="f" src="index.html" style="width:390px;height:844px;border:0"></iframe>
<script>
window.addEventListener('load', function () {
  setTimeout(function () {
    var w = document.getElementById('f').contentWindow, d = w.document.documentElement, vw = d.clientWidth, out = [];
    // отключаем анимации: в headless с virtual-time переходы не проигрываются
    var st = w.document.createElement('style');
    st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
    w.document.head.appendChild(st);
    w.document.querySelectorAll('body *').forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      if (r.right > vw + 1 || r.left < -1) {
        var cs = w.getComputedStyle(el);
        if (cs.position === 'fixed' && cs.visibility === 'hidden') return;
        if (el.closest('.bg')) return;
        if (cs.position === 'fixed' && cs.opacity === '0') return;
        out.push({ tag: el.tagName.toLowerCase(), cls: (el.className || '').toString().slice(0, 40), id: el.id,
          left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) });
      }
    });
    var burger = w.document.getElementById('burger');
    var menu = w.document.getElementById('mobileMenu');
    var res = {
      vw: vw, scrollW: d.scrollWidth, height: d.scrollHeight, overflow: out.slice(0, 20),
      burger: w.getComputedStyle(burger).display,
      menuHidden: w.getComputedStyle(menu).visibility,
      heroH: Math.round(w.document.getElementById('home').getBoundingClientRect().height),
      dlBtnW: Math.round(w.document.getElementById('dlBtn').getBoundingClientRect().width),
      formW: Math.round(w.document.getElementById('recruitForm').getBoundingClientRect().width),
      specsCols: w.getComputedStyle(w.document.querySelector('.specs')).gridTemplateColumns,
      modesCols: w.getComputedStyle(w.document.querySelector('.modes')).gridTemplateColumns,
      footCols: w.getComputedStyle(w.document.querySelector('.foot')).gridTemplateColumns
    };
    burger.click();
    setTimeout(function () {
      res.headerClass = w.document.getElementById('header').className;
      res.matchesSel = w.document.getElementById('mobileMenu').matches('header.open ~ .mobile-menu');
      res.display = w.getComputedStyle(menu).display;
      res.cssRule = (function () {
        var found = [];
        for (var i = 0; i < w.document.styleSheets.length; i++) {
          var sh = w.document.styleSheets[i];
          try {
            for (var j = 0; j < sh.cssRules.length; j++) {
              var r = sh.cssRules[j];
              if (r.cssRules) for (var k = 0; k < r.cssRules.length; k++) {
                if (r.cssRules[k].selectorText && r.cssRules[k].selectorText.indexOf('mobile-menu') > -1) found.push(r.cssRules[k].selectorText);
              }
            }
          } catch (e) { found.push('ERR ' + e.message); }
        }
        return found;
      })();
      res.menuAfterClick = w.getComputedStyle(menu).visibility;
      res.menuOpacity = w.getComputedStyle(menu).opacity;
      res.prevSibling = menu.previousElementSibling ? menu.previousElementSibling.id : null;
      res.parent = menu.parentElement.tagName;
      res.lock = w.document.body.classList.contains('lock');
      burger.click();
      setTimeout(function () {
        res.menuAfterClose = w.getComputedStyle(menu).visibility;
        var el = document.createElement('pre'); el.id = '__res'; el.textContent = JSON.stringify(res);
        document.body.appendChild(el);
      }, 600);
    }, 600);
  }, 2000);
});
</script></body></html>`;
fs.writeFileSync(tmp, page);
try {
  const dom = execFileSync(chrome, ['--headless=new', '--disable-gpu', '--disable-crash-reporter', '--allow-file-access-from-files',
    '--window-size=900,950', '--virtual-time-budget=14000', '--dump-dom', 'file:///' + tmp.replace(/\\/g, '/')],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const m = dom.match(/<pre id="__res">([\s\S]*?)<\/pre>/);
  console.log(m ? m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>') : 'NO RESULT');
} finally { fs.unlinkSync(tmp); }
