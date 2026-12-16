// Функциональная проверка сайта в headless Chrome: меню, FAQ, форма, кнопка скачивания.
// Запуск: node tools/site-func-check.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const siteDir = path.join(__dirname, '..', 'website');
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tmp = path.join(siteDir, '_check.html');

const probe = `
<script>
window.addEventListener('load', function () {
  setTimeout(function () {
    var res = {}, q = function (s) { return document.querySelector(s); };
    // в headless переходы не проигрываются по времени — отключаем анимации, чтобы видеть конечные значения
    var st = document.createElement('style');
    st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
    document.head.appendChild(st);

    // 1. бургер
    var bg = q('#burger'), mob = q('#mobileMenu');
    bg.click();
    res.burgerOpen = {
      headerOpen: q('#header').classList.contains('open'),
      bodyLock: document.body.classList.contains('lock'),
      aria: bg.getAttribute('aria-expanded'),
      menuOpacity: getComputedStyle(mob).opacity,
      menuVisible: getComputedStyle(mob).visibility
    };
    bg.click();
    res.burgerClosed = {
      headerOpen: q('#header').classList.contains('open'),
      bodyLock: document.body.classList.contains('lock'),
      menuVisible: getComputedStyle(mob).visibility
    };

    // 2. FAQ аккордеон
    var qs = document.querySelectorAll('.faq .q');
    qs[1].querySelector('button').click();
    res.faq = {
      opened: qs[1].classList.contains('open'),
      maxH: getComputedStyle(qs[1].querySelector('.a')).maxHeight,
      othersClosed: !qs[0].classList.contains('open') && !qs[2].classList.contains('open')
    };

    // 3. кнопка скачивания (переход по ссылке отменяем, чтобы headless не начал файл)
    var clicked = null, origOpen = window.open;
    window.open = function (u) { res.__lastOpen = u; return null; };
    q('#dlBtn').addEventListener('click', function (e) { clicked = q('#dlBtn').getAttribute('href'); e.preventDefault(); }, true);
    q('#dlBtn').click();
    res.download = {
      href: clicked,
      panelShown: q('#dlp').classList.contains('on'),
      status: q('#dlGot').textContent,
      toast: q('#toast').classList.contains('on'),
      barInd: q('#dlBar').classList.contains('ind')
    };

    // 4. форма: отправка пустой и заполненной
    var form = q('#recruitForm');
    form.querySelector('button[type=submit]').click();
    res.formEmpty = { toast: q('#toast').textContent, fieldsOk: form.checkValidity() };

    q('#rName').value = 'Тест';
    q('#rAge').value = '18';
    q('#rRole').value = 'Скриптер (Lua / JS / C#)';
    q('#rContact').value = '@tester';
    q('#rAbout').value = 'Пишу на Lua пять лет, делал моды для GTA V.';
    var opened = null; window.open = function (u) { opened = u; return null; };
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    setTimeout(function () {
      res.formFilled = {
        reset: q('#rName').value === '',
        toast: q('#toast').textContent,
        telegramOpened: opened,
        copyBoxVisible: !q('#copyBox').hidden
      };

    // 5. скроллспай и reveal после прокрутки
    window.scrollTo(0, document.querySelector('#download').offsetTop + 10);
    res.revealOnScroll = [].filter.call(document.querySelectorAll('.reveal'), function (e) {
      return e.classList.contains('on');
    }).length + ' / ' + document.querySelectorAll('.reveal').length;

    // 6. ссылки
    res.links = [].map.call(document.querySelectorAll('[data-link]'), function (a) {
      return a.dataset.link + '=' + a.getAttribute('href') + (a.target ? '|' + a.target : '');
    });

    window.scrollTo(0, 0);
      window.__done = JSON.stringify(res);
      var el = document.createElement('pre'); el.id = '__res'; el.textContent = window.__done;
      document.body.appendChild(el);
    }, 1200);
  }, 1000);
});
</script>`;

let html = fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8');
fs.writeFileSync(tmp, html.replace('</body>', probe + '</body>'));

try {
  const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--disable-crash-reporter',
    '--window-size=1440,950', '--virtual-time-budget=8000', '--dump-dom',
    'file:///' + tmp.replace(/\\/g, '/')];
  const dom = execFileSync(chrome, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const m = dom.match(/<pre id="__res">([\s\S]*?)<\/pre>/);
  if (!m) { console.error('Нет результата. Длина DOM:', dom.length); process.exit(1); }
  console.log(JSON.stringify(JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')), null, 2));
} finally {
  fs.unlinkSync(tmp);
}
