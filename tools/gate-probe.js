const WS = process.argv[2];
let id = 0; const pend = new Map();
const ws = new WebSocket(WS);
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result;

ws.onopen = async () => {
  await send('Runtime.enable');
  console.log(JSON.stringify(await ev(`(()=>{
    const out={};
    out.documentHidden = document.hidden;
    out.hasFocus = document.hasFocus ? document.hasFocus() : null;
    out.windowAcc = (typeof window.acc);
    out.windowAccVal = !!window.acc;
    out.authNow = (typeof authNow==='function') ? authNow() : 'no fn';
    out.portAskGate = (typeof portAskGate==='function') ? portAskGate() : 'no fn';
    out.portaskShown = !!window.__portaskShown;
    out.portid = (()=>{try{return LS('portid')}catch(e){return 'E:'+e.message}})();
    out.mainOn = !!document.querySelector('#main.on');
    out.fgate = !!document.getElementById('fgate');
    out.pgate2 = !!document.getElementById('pgate2');
    out.stepOn = (document.querySelector('.step.on')||{}).id;
    out.portaskOnceType = typeof window.portAskOnce;
    out.err = null;
    return out;
  })()`), null, 1));
  process.exit(0);
};
