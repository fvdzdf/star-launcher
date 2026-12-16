const WS = process.argv[2];
let id = 0; const pend = new Map();
const ws = new WebSocket(WS);
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;

ws.onopen = async () => {
  await send('Runtime.enable'); await send('Page.enable');
  await ev(`(()=>{try{localStorage.clear()}catch(e){}return 1})()`);
  await send('Page.reload', { ignoreCache: true });

  const timeline = [];
  for (let i = 0; i < 16; i++) {
    await sleep(700);
    timeline.push(await ev(`(()=>{const g=document.getElementById('fgate');const s=[...document.querySelectorAll('.scr')].filter(x=>x.classList.contains('on')).map(x=>x.id);
      return {t:${i * 0.7}, fgate:!!g, screens:s.join('+'), gamedir:(()=>{try{return LS('gamedir')}catch(e){return 'E'}})(), pd: (typeof PD!=='undefined'?PD:'undef')};})()`));
  }
  console.log(JSON.stringify(timeline, null, 1));

  // есть ли скрипт гейта вообще
  console.log('\n--- gate fn present? ---');
  console.log(JSON.stringify(await ev(`({gateFn: typeof gate, hasSkip: !!document.getElementById('fgskip')})`)));
  process.exit(0);
};
