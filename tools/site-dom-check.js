// Проверка вёрстки сайта: измеряем DOM в headless Chrome (без картинок).
// Запуск: node tools/site-dom-check.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const siteDir = path.join(__dirname, '..', 'website');
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tmp = path.join(siteDir, '_check.html');

const probe = `
<script>
window.__probe = function(){
  var q=function(s){return document.querySelector(s)};
  var r=function(s){var e=q(s);if(!e)return null;var b=e.getBoundingClientRect();return {w:Math.round(b.width),h:Math.round(b.height)}};
  var d=document.documentElement;
  var out={
    title:document.title,
    lang:document.documentElement.lang,
    scrollW:d.scrollWidth, clientW:d.clientWidth,
    height:d.scrollHeight,
    sections:[].map.call(document.querySelectorAll('section[id]'),function(s){return s.id}),
    links:[].map.call(document.querySelectorAll('[data-link]'),function(a){return a.dataset.link+' -> '+a.getAttribute('href')}),
    version:[].map.call(document.querySelectorAll('[data-cfg="version"]'),function(e){return e.textContent}),
    hiddenReveal:[].filter.call(document.querySelectorAll('.reveal'),function(e){return getComputedStyle(e).opacity==='0'}).length,
    revealTotal:document.querySelectorAll('.reveal').length,
    hero:r('#home'), dlBtn:r('#dlBtn'), form:r('#recruitForm'), heroArt:r('.hero-art'),
    headerH:r('header'), menuVisible:getComputedStyle(q('.menu')).display,
    burgerVisible:getComputedStyle(q('#burger')).display,
    faqCount:document.querySelectorAll('.faq .q').length,
    formFields:document.querySelectorAll('#recruitForm input,#recruitForm select,#recruitForm textarea').length,
    dlHref:q('#dlBtn').getAttribute('href'),
    stars:document.querySelectorAll('#stars i').length,
    imgsBroken:[].filter.call(document.images,function(i){return i.complete&&i.naturalWidth===0}).map(function(i){return i.getAttribute('src')})
  };
  var el=document.createElement('pre');el.id='__res';el.textContent=JSON.stringify(out);
  document.body.appendChild(el);
};
window.addEventListener('load',function(){setTimeout(window.__probe,900)});
</script>`;

let html = fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8');
fs.writeFileSync(tmp, html.replace('</body>', probe + '</body>'));

function run(width, height) {
  const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--disable-crash-reporter',
    '--allow-file-access-from-files', '--window-size=' + width + ',' + height,
    '--virtual-time-budget=6000', '--dump-dom',
    'file:///' + tmp.replace(/\\/g, '/')];
  const dom = execFileSync(chrome, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const m = dom.match(/<pre id="__res">([\s\S]*?)<\/pre>/);
  return m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) : null;
}

try {
  const desktop = run(1440, 950);
  const tablet = run(820, 1000);
  const mobile = run(390, 844);
  console.log(JSON.stringify({ desktop, tablet, mobile }, null, 2));
} finally {
  fs.unlinkSync(tmp);
}
