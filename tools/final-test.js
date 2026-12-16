const WS = process.argv[2];
let id = 0; const pend = new Map();
const ws = new WebSocket(WS);
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errs.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 250));
};
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result;

ws.onopen = async () => {
  await send('Runtime.enable'); await send('Page.enable');

  // СЦЕНАРИЙ A: абсолютно чисто, без аккаунта
  await ev(`(()=>{try{localStorage.clear()}catch(e){}return 1})()`);
  await send('Page.reload', { ignoreCache: true });
  await sleep(9000);
  const a = await ev(`(()=>{
    const A=document.getElementById('bgm');
    return {screens:[...document.querySelectorAll('.scr')].filter(s=>s.classList.contains('on')).map(s=>s.id),
      fgate:!!document.getElementById('fgate'),
      bgmPaused:A?A.paused:'no-el', bgmVol:A?A.volume:0};
  })()`);
  console.log('A) ЧИСТЫЙ ПРОФИЛЬ:', JSON.stringify(a.value));

  // Закрываем окно папки, чтобы дойти до входа
  await ev(`(()=>{const s=document.getElementById('fgskip'); if(s)s.click(); return !!document.getElementById('fgate')})()`);
  await sleep(1200);

  // Входим через подставной аккаунт (LS использует JSON)
  await ev(`(()=>{const u={login:'u1',ph:'x',code:'C1',role:'user'};
    localStorage.setItem('accounts', JSON.stringify({u1:u}));
    localStorage.setItem('session', JSON.stringify('u1')); return 1})()`);
  await send('Page.reload', { ignoreCache: true });
  await sleep(14000);

  const b = await ev(`(()=>{
    const A=document.getElementById('bgm');
    return {screens:[...document.querySelectorAll('.scr')].filter(s=>s.classList.contains('on')).map(s=>s.id),
      pgate2:!!document.getElementById('pgate2'),
      dialogButtons:(()=>{const o=document.getElementById('pgate2');return o?[...o.querySelectorAll('button')].map(x=>x.textContent):[]})(),
      pgate2Present:!!document.getElementById('pgate2'),
      bgmPaused:A?A.paused:'no-el',
      bgmVolPct:A?Math.round(A.volume*100):0,
      gtaCards:document.querySelectorAll('.pcard').length};
  })()`);
  console.log('B) ПОСЛЕ ВХОДА:', JSON.stringify(b.value, null, 1));

  // Выбираем Star Project в диалоге
  const c = await ev(`(async()=>{
    const o=document.getElementById('pgate2'); if(!o)return {err:'диалога нет'};
    const btns=[...o.querySelectorAll('button')];
    const star=btns.find(x=>/Выбрать|Select|Установить|Install/.test(x.textContent));
    if(!star)return {err:'нет кнопки выбора', all:btns.map(x=>x.textContent)};
    star.click(); await new Promise(r=>setTimeout(r,2500));
    return {dialogGone:!document.getElementById('pgate2'),
      portid:(()=>{try{return LS('portid')}catch(e){return 'E'}})(),
      gtaCards:document.querySelectorAll('.pcard').length};
  })()`);
  console.log('C) ВЫБОР ПОРТА:', JSON.stringify(c.value));

  console.log('D) ИСКЛЮЧЕНИЯ:', errs.length ? errs.slice(0,5).join(' | ') : '(нет)');
  process.exit(0);
};
ws.onerror = () => { console.log('WS ERROR'); process.exit(3); };
