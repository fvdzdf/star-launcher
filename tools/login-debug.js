const WS = process.argv[2];
let id = 0; const pend = new Map();
const ws = new WebSocket(WS);
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result;

ws.onopen = async () => {
  await send('Runtime.enable'); await send('Page.enable');

  console.log('--- localStorage state ---');
  console.log(JSON.stringify((await ev(`(()=>{const o={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);o[k]=String(localStorage.getItem(k)).slice(0,60)}return o})()`)).value, null, 1));

  console.log('\n--- ALL() and LS("accounts") ---');
  console.log(JSON.stringify((await ev(`(()=>{return {accountsRaw:(()=>{try{return LS('accounts')}catch(e){return 'ERR '+e.message}})(),allKeys:(()=>{try{return Object.keys(ALL()||{})}catch(e){return 'ERR '+e.message}})()}})()`)).value));

  console.log('\n--- try enter() directly, capture error ---');
  const r = await ev(`(async()=>{
    try{
      const u={login:'testuser',ph:'x',code:'TESTCODE',role:'user'};
      enter(u);
      await new Promise(r=>setTimeout(r,1500));
      return {ok:true, screens:[...document.querySelectorAll('.scr')].filter(s=>s.classList.contains('on')).map(s=>s.id)};
    }catch(e){ return {ok:false, err:String(e&&e.stack||e).slice(0,600)} }
  })()`);
  console.log(JSON.stringify(r.value, null, 1));

  console.log('\n--- does enter() body throw on netInit? ---');
  const n = await ev(`(()=>{try{ typeof netInit; return 'netInit type: '+typeof netInit }catch(e){return 'ERR '+e.message}})()`);
  console.log(JSON.stringify(n.value));

  process.exit(0);
};
