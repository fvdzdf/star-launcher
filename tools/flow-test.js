const WS = process.argv[2];
const MODE = process.argv[3] || 'fresh';
let id = 0; const pend = new Map();
const ws = new WebSocket(WS);
const errs = [];
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errs.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 300));
};

const probe = () => send('Runtime.evaluate', {
  expression: `(()=>{
    const on=[...document.querySelectorAll('.scr')].filter(s=>s.classList.contains('on')).map(s=>s.id);
    return {screens:on, loadOn:!!document.querySelector('#load.on'), authOn:!!document.querySelector('#auth.on'),
      mainOn:!!document.querySelector('#main.on'), fgate:!!document.getElementById('fgate'),
      pgate2:!!document.getElementById('pgate2'), portid:(()=>{try{return localStorage.getItem('portid')}catch(e){return 'E'}})(),
      gamedir:(()=>{try{return localStorage.getItem('gamedir')}catch(e){return 'E'}})(),
      gtaHtml: (document.getElementById('p-gta')||{}).innerHTML?.length||0};
  })()`, returnByValue: true, awaitPromise: true
});

ws.onopen = async () => {
  await send('Runtime.enable'); await send('Page.enable');

  if (MODE === 'fresh') {
    await send('Runtime.evaluate', { expression: `(()=>{try{localStorage.clear()}catch(e){}return 1})()` });
    await send('Page.reload', { ignoreCache: true });
    await sleep(9000);
    console.log('=== 1) FRESH PROFILE (no session) ===');
    console.log(JSON.stringify((await probe()).result.value));
  }

  // Имитируем вход: создаём локальный аккаунт и сессию, затем перезагружаем
  await send('Runtime.evaluate', {
    expression: `(()=>{
      const u={login:'testuser',ph:'x',code:'TESTCODE',role:'user'};
      localStorage.setItem('accounts', JSON.stringify({testuser:u}));
      localStorage.setItem('session', JSON.stringify('testuser'));
      return 1;
    })()`
  });
  await send('Page.reload', { ignoreCache: true });
  await sleep(11000);
  console.log('=== 2) LOGGED IN (expect main + port dialog) ===');
  console.log(JSON.stringify((await probe()).result.value));

  // Проверяем, что секция порта реально отрисовалась
  const g = await send('Runtime.evaluate', {
    expression: `(()=>{const e=document.getElementById('p-gta');
      return {len:e?e.innerHTML.length:0, hasPortCards:!!document.querySelector('.pcard'),
        pcardCount:document.querySelectorAll('.pcard').length,
        hasChoose:!!document.querySelector('.pchoose'),
        text:(e?e.textContent:'').slice(0,160)};})()`,
    returnByValue: true
  });
  console.log('=== 3) GTA PAGE CONTENT ===');
  console.log(JSON.stringify(g.result.value));

  console.log('=== EXCEPTIONS ===');
  console.log(errs.length ? errs.slice(0, 8).join('\n') : '(none)');
  process.exit(0);
};
ws.onerror = () => { console.log('WS ERROR'); process.exit(3); };
