// Точечная проверка формы анкеты.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const siteDir = path.join(__dirname, '..', 'website');
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tmp = path.join(siteDir, '_check2.html');

const probe = `
<script>
window.addEventListener('load', function () {
  setTimeout(function () {
    var res = {}, q = function (s) { return document.querySelector(s); };
    var form = q('#recruitForm');
    var set = function (sel, v) { var el = q(sel); el.value = v; el.dispatchEvent(new Event('input', {bubbles: true})); el.dispatchEvent(new Event('change', {bubbles: true})); };
    set('#rName', 'Тест'); set('#rAge', '18'); set('#rRole', 'Скриптер (Lua / JS / C#)');
    set('#rContact', '@tester'); set('#rAbout', 'Пишу на Lua пять лет, делал моды для GTA V.');
    res.beforeValues = ['. rName:'.slice(2) + q('#rName').value, q('#rAge').value, q('#rRole').value, q('#rContact').value, q('#rAbout').value.slice(0, 10)];
    var opened = null; window.open = function (u) { opened = u; return null; };
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    res.afterSubmitImmediate = { reset: q('#rName').value === '' };
    setTimeout(function () {
      res.afterSubmit = { toast: q('#toast').textContent, opened: opened, reset: q('#rName').value === '' };
      var box = q('#copyBox');
      res.copyBox = { hidden: box.hidden, display: getComputedStyle(box).display, len: box.querySelector('textarea').value.length };
      res.copyText = box.querySelector('textarea').value.slice(0, 90);
      // клик по кнопке submit
      set('#rName', 'Тест2'); set('#rAge', '20'); set('#rRole', 'Маппер'); set('#rContact', '@t2'); set('#rAbout', 'Делал интерьеры для GTA V, есть портфолио.');
      form.querySelector('button[type=submit]').click();
      setTimeout(function () {
        res.byClick = { toast: q('#toast').textContent, opened: opened === null ? null : String(opened).slice(0, 40), reset: q('#rName').value === '' };
        var el = document.createElement('pre'); el.id = '__res'; el.textContent = JSON.stringify(res);
        document.body.appendChild(el);
      }, 1500);
    }, 1500);
  }, 800);
});
</script>`;
fs.writeFileSync(tmp, fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8').replace('</body>', probe + '</body>'));
try {
  const dom = execFileSync(chrome, ['--headless=new', '--disable-gpu', '--disable-crash-reporter', '--window-size=1440,950',
    '--virtual-time-budget=9000', '--dump-dom', 'file:///' + tmp.replace(/\\/g, '/')],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const m = dom.match(/<pre id="__res">([\s\S]*?)<\/pre>/);
  console.log(m ? JSON.stringify(JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&')), null, 2) : 'NO RESULT');
} finally { fs.unlinkSync(tmp); }
