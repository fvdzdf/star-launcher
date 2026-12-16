// Скриншоты сайта: первый экран, вся страница целиком и мобильный вид.
// Перед полным снимком прокручиваем страницу — так проигрывается появление блоков.
const path = require('path');
const fs = require('fs');
const { withPage, goto, evalJs, screenshot } = require('./cdp');

const siteDir = path.join(__dirname, '..', 'website');
const outDir = path.join(siteDir, '_preview');
const page = 'file:///' + path.join(siteDir, 'index.html').replace(/\\/g, '/');
const scale = Number(process.argv[2] || 1);

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function warmUp(ctx) {
  const h = await evalJs(ctx, 'document.documentElement.scrollHeight');
  const vh = await evalJs(ctx, 'innerHeight');
  for (let y = 0; y < h; y += Math.round(vh * 0.7)) {
    await evalJs(ctx, `window.scrollTo({top:${y},behavior:'instant'});1`);
    await ctx.sleep(240);
  }
  await evalJs(ctx, `window.scrollTo({top:0,behavior:'instant'});1`);
  await ctx.sleep(900);
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });

  await withPage({ width: 1440, height: 950, scale }, async (ctx) => {
    await goto(ctx, page);
    await sleep(500);
    await screenshot(ctx, path.join(outDir, 'desk.png'), { scale, clip: { x: 0, y: 0, width: 1440, height: 950, scale } });
    await warmUp(ctx);
    const c = await screenshot(ctx, path.join(outDir, 'full.png'), { scale });
    console.log('desk.png  1440x950');
    console.log('full.png  ' + Math.round(c.width) + 'x' + Math.round(c.height));
  });

  await withPage({ width: 430, height: 932, mobile: true, scale }, async (ctx) => {
    await goto(ctx, page);
    await sleep(500);
    await screenshot(ctx, path.join(outDir, 'mobile.png'), { scale, clip: { x: 0, y: 0, width: 430, height: 932, scale } });
    await warmUp(ctx);
    const c = await screenshot(ctx, path.join(outDir, 'mobile-full.png'), { scale });
    console.log('mobile.png 430x932');
    console.log('mobile-full.png ' + Math.round(c.width) + 'x' + Math.round(c.height));
  });

  for (const f of ['desk.png', 'full.png', 'mobile.png', 'mobile-full.png']) {
    console.log('  ' + f, Math.round(fs.statSync(path.join(outDir, f)).size / 1024) + ' KB');
  }
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
