const WS = process.argv[2];
let id = 0; const pend = new Map();
const ws = new WebSocket(WS);
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } else if (m.method === 'Runtime.exceptionThrown') { console.log('EXCEPTION: ' + JSON.stringify(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 900)); } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') { console.log('CONSOLE ERROR: ' + m.params.args.map(a => a.value || a.description).join(' ').slice(0, 500)); } };

ws.onopen = async () => {
  await send('Runtime.enable');
  await send('Log.enable');
  // Перезагружаем страницу, чтобы поймать ошибки самого старта
  await send('Page.enable');
  await send('Page.reload', { ignoreCache: true });
  await new Promise(r => setTimeout(r, 9000));

  const r = await send('Runtime.evaluate', {
    expression: `(()=>{
      const vis=[...document.querySelectorAll('.scr')].filter(s=>s.classList.contains('on')).map(s=>s.id);
      const pf=document.getElementById('pf');
      return {
        visibleScreens: vis,
        loadBar: pf?pf.style.width:'',
        ltText: (document.getElementById('lt')||{}).textContent||'',
        hasApi: !!window.api,
        accSet: typeof acc!=='undefined' && !!acc,
        session: (()=>{try{return localStorage.getItem('session')}catch(e){return 'ERR'}})(),
        portaskShown: !!window.__portaskShown,
        portaskLS: (()=>{try{return localStorage.getItem('portask')}catch(e){return 'ERR'}})(),
        pgate2: !!document.getElementById('pgate2'),
        fgate: !!document.getElementById('fgate'),
        mainOn: !!document.querySelector('#main.on'),
        authOn: !!document.querySelector('#auth.on'),
        loadOn: !!document.querySelector('#load.on')
      };
    })()`, returnByValue: true, awaitPromise: true
  });
  console.log('\n=== STATE AFTER 9s ===');
  console.log(JSON.stringify(r.result.value, null, 2));
  process.exit(0);
};
ws.onerror = () => { console.log('WS ERROR'); process.exit(3); };
