// Проверка появления блоков. Инвариант: если блок уже вошёл в экран (виден больше 60 px)
// или прокручен выше, он обязан быть полностью непрозрачным. Блоки ниже экрана могут быть скрыты.
const { withPage, goto, evalJs } = require('./cdp');
const path = require('path');
const siteDir = path.join(__dirname, '..', 'website');
const page = 'file:///' + path.join(siteDir, 'index.html').replace(/\\/g, '/');

(async () => {
  let fail = 0;
  await withPage({ width: 1440, height: 950 }, async (ctx) => {
    await goto(ctx, page, 600);

    const read = () => evalJs(ctx, `(function(){
      var vh = innerHeight, bad = [], entered = 0, els = [].slice.call(document.querySelectorAll('.reveal'));
      els.forEach(function(e){
        var r = e.getBoundingClientRect();
        var shown = Math.min(r.bottom, vh) - Math.max(r.top, 0);
        if (shown < 60) return;                       // блок ещё не вошёл в экран
        entered++;
        if (+getComputedStyle(e).opacity < 0.99) bad.push('op ' + getComputedStyle(e).opacity + ' [' + e.className + ']');
        if (r.width < 40 || r.height < 15) bad.push('size ' + Math.round(r.width) + 'x' + Math.round(r.height));
      });
      return { y: Math.round(scrollY), entered: entered, on: document.querySelectorAll('.reveal.on').length,
               pre: document.querySelectorAll('.reveal.pre').length, bad: bad.slice(0, 5) };
    })()`);

    for (const y of [0, 400, 900, 1200, 1800, 2400, 3000, 3600, 4200, 4588]) {
      await evalJs(ctx, `window.scrollTo({top:${y},behavior:'instant'});1`);
      await ctx.sleep(1100);
      const r = await read();
      if (r.bad.length) fail++;
      console.log('scrollY ' + String(r.y).padStart(5) + '  вошло в экран ' + r.entered +
        '  показано ' + r.on + '/' + r.pre + (r.bad.length ? '  ПРОБЛЕМЫ: ' + r.bad.join('; ') : '  всё видно'));
    }
  });
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
