// Мини-CDP: headless Chrome через remote debugging.
// Умеет: full — скриншот всей страницы (captureBeyondViewport), eval — выполнить выражение и
// вернуть результат, ограничив окно нужным размером (mobile-проверки).
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withPage(opts, fn) {
  const port = 9300 + Math.floor(Math.random() * 400);
  const profile = path.join(require('os').tmpdir(), 'cdp-' + port);
  const proc = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--disable-crash-reporter',
    '--allow-file-access-from-files', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + port, '--user-data-dir=' + profile,
    '--window-size=' + (opts.width || 1440) + ',' + (opts.height || 950), 'about:blank'
  ], { stdio: 'ignore' });

  try {
    let list = null;
    for (let i = 0; i < 80; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/json/list`);
        list = await r.json();
        if (list.length) break;
      } catch (e) { /* ещё не поднялся */ }
      await sleep(100);
    }
    if (!list || !list.length) throw new Error('CDP не ответил');

    const ws = new WebSocket(list[0].webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      }
    };
    const send = (method, params) => new Promise((res, rej) => {
      const n = ++id;
      pending.set(n, { res, rej });
      ws.send(JSON.stringify({ id: n, method, params: params || {} }));
    });

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: opts.width || 1440, height: opts.height || 950,
      deviceScaleFactor: opts.scale || 1, mobile: !!opts.mobile
    });

    await fn({ send, sleep });
    ws.close();
  } finally {
    try { proc.kill(); } catch (e) {}
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
}

async function goto(ctx, url, extraWait) {
  await ctx.send('Page.navigate', { url });
  await ctx.sleep(1200 + (extraWait || 0));
}

async function evalJs(ctx, expr) {
  const r = await ctx.send('Runtime.evaluate', {
    expression: expr, returnByValue: true, awaitPromise: true
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception || '').description);
  return r.result.value;
}

async function screenshot(ctx, file, opts) {
  let clip = opts && opts.clip;
  if (!clip) {
    const m = await ctx.send('Page.getLayoutMetrics');
    const size = m.cssContentSize || m.contentSize;
    clip = { x: 0, y: 0, width: size.width, height: size.height, scale: (opts && opts.scale) || 1 };
  }
  const r = await ctx.send('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: true, clip
  });
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  return clip;
}

module.exports = { withPage, goto, evalJs, screenshot, CHROME };
