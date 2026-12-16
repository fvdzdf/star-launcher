const WS = process.argv[2];
let id = 0; const pend = new Map();
const ws = new WebSocket(WS);
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;

ws.onopen = async () => {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.reload', { ignoreCache: true });
  await sleep(13000);

  console.log('--- PS / PL state ---');
  console.log(JSON.stringify(await ev(`({
    PD: typeof PD!=='undefined'?PD:'undef',
    hasGame: !!(PS&&PS.game),
    plCount: (PL||[]).length,
    plIds: (PL||[]).map(p=>p.id),
    plInstalled: (PL||[]).map(p=>[p.id,!!p.installed,!!p.configured])
  })`), null, 1));

  console.log('\n--- GTA page ---');
  console.log(JSON.stringify(await ev(`(()=>{const e=document.getElementById('p-gta');
    return {len:e?e.innerHTML.length:0, pcards:document.querySelectorAll('.pcard').length,
      pchoose:!!document.querySelector('.pchoose'),
      hasPlay:!!document.getElementById('p-gta').querySelector('button')};})()`)));

  console.log('\n--- port dialog content ---');
  console.log(JSON.stringify(await ev(`(()=>{const o=document.getElementById('pgate2');if(!o)return 'no dialog';
    return {buttons:[...o.querySelectorAll('button')].map(b=>b.textContent), text:o.textContent.slice(0,300)};})()`), null, 1));

  console.log('\n--- click first port button in dialog ---');
  console.log(JSON.stringify(await ev(`(async()=>{
    const o=document.getElementById('pgate2'); if(!o) return 'no dialog';
    const btns=[...o.querySelectorAll('button')];
    if(!btns.length) return 'no buttons';
    btns[0].click();
    await new Promise(r=>setTimeout(r,2500));
    return {dialogStillOpen:!!document.getElementById('pgate2'), portid:(()=>{try{return LS('portid')}catch(e){return 'E'}})()};
  })()`), null, 1));

  process.exit(0);
};
