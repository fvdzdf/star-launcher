const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const UNINSTALL = process.argv.includes('--uninstall');   // запуск из «Приложений и возможностей»
// ====== САМООБНОВЛЕНИЕ: проверка при запуске, скачиваются только изменённые файлы, потом перезапуск ======
// Как выпустить обновление: node tools/make-update.js 1.0.3 "что нового", затем выложить папку update-out на хостинг по адресу UPDATE_URL.
// Игрок при запуске видит окно «Лаунчер обновляется» с процентами, скоростью и временем. Менять exe и ставить Setup заново не нужно.
const UPDATE_URL = 'https://raw.githubusercontent.com/fvdzdf/star-launcher/main/update/';   // папка update в репозитории GitHub
const UPDATE_PUBKEY = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA2t44LhR/dizLAopzswBLfT/KjUHM1lxoMaaS98nMpTA=\n-----END PUBLIC KEY-----\n";   // публичный ключ из `node tools/make-update.js --genkey` (без него проверяются только суммы файлов, это менее безопасно)
const nap = ms => new Promise(r => setTimeout(r, ms));
const curVer = () => { try { return JSON.parse(require('fs').readFileSync(path.join(__dirname, 'version.json'), 'utf8')).version || '0.0.0'; } catch (e) { return '0.0.0'; } };
const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const goodPath = p => typeof p === 'string' && p && !/^([\\/]|[a-zA-Z]:)/.test(p) && !p.split(/[\\/]/).includes('..');
function verifyManifest(m) {
  if (!UPDATE_PUBKEY) return true;
  try { return require('crypto').verify(null, Buffer.from(JSON.stringify({ version: m.version, files: m.files })), UPDATE_PUBKEY, Buffer.from(m.sig || '', 'base64')); } catch (e) { return false; }
}
async function checkUpdate() {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 5000);
  try {
    const r = await fetch(UPDATE_URL + 'manifest.json?t=' + Date.now(), { signal: ctl.signal, cache: 'no-store' }); if (!r.ok) return null;
    const m = await r.json();
    if (!m || !m.version || !Array.isArray(m.files) || !m.files.every(f => goodPath(f.p) && /^[0-9a-f]{64}$/.test(f.sha) && f.size >= 0) || !verifyManifest(m)) return null;
    return cmpVer(m.version, curVer()) > 0 ? m : null;
  } catch (e) { return null; } finally { clearTimeout(tm); }
}
async function applyUpdate(m, report) {
  const fs = require('fs'), crypto = require('crypto');
  const base = path.join(app.getPath('userData'), 'updates'), name = 'v' + m.version, target = path.join(base, name), tmp = target + '.part';
  fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(target, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const sha = f => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return ''; } };
  const need = m.files.filter(f => sha(path.join(__dirname, f.p)) !== f.sha);   // качаем только то, что изменилось
  const total = need.reduce((a, f) => a + f.size, 0), t0 = Date.now(); let got = 0, i = 0;
  for (const f of m.files) if (!need.includes(f)) { const d = path.join(tmp, f.p); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(path.join(__dirname, f.p), d); }   // остальное берём из текущей версии
  for (const f of need) {
    i++; const d = path.join(tmp, f.p); fs.mkdirSync(path.dirname(d), { recursive: true });
    const r = await fetch(UPDATE_URL + 'files/' + f.p, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + f.p);
    const h = crypto.createHash('sha256'), out = fs.createWriteStream(d), rd = r.body.getReader();
    for (;;) {
      const { done, value } = await rd.read(); if (done) break; out.write(value); h.update(value); got += value.length;
      const sp = got / Math.max((Date.now() - t0) / 1000, 0.2);
      report({ pct: total ? got / total * 100 : 100, got, total, speed: sp, eta: sp ? (total - got) / sp : 0, file: f.p, i, n: need.length, version: m.version });
    }
    await new Promise(res => out.end(res));
    if (h.digest('hex') !== f.sha) throw new Error('контрольная сумма не совпала: ' + f.p);
  }
  fs.renameSync(tmp, target);
  fs.writeFileSync(path.join(base, 'current.json'), JSON.stringify({ version: m.version, dir: name }));
}
function cleanOldUpdates() {   // при следующем запуске удаляем устаревшие папки обновлений
  try {
    const fs = require('fs'), base = path.join(app.getPath('userData'), 'updates'); let cur = ''; try { cur = JSON.parse(fs.readFileSync(path.join(base, 'current.json'), 'utf8')).dir; } catch (e) {}
    for (const e of fs.readdirSync(base)) if (/^v\d/.test(e) && e !== cur) fs.rmSync(path.join(base, e), { recursive: true, force: true });
  } catch (e) {}
}
async function runUpdate() {
  if (!UPDATE_URL || (!app.isPackaged && !process.env.STAR_UPDATE_TEST)) return false;
  // Без страницы прогресса обновление показать нечем: при её отсутствии тихо выходим,
  // иначе окно ждало бы did-finish-load, который при ошибке загрузки не наступает.
  if (!require('fs').existsSync(path.join(__dirname, 'update.html'))) return false;
  cleanOldUpdates();
  const m = await checkUpdate(); if (!m) return false;
  const w = new BrowserWindow({ width: 560, height: 360, frame: false, transparent: true, resizable: false, show: false, backgroundColor: '#00000000',
    icon: iconFile('png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), autoplayPolicy: 'no-user-gesture-required' } });
  await new Promise(r => { w.webContents.once('did-finish-load', r); w.webContents.once('did-fail-load', r); w.loadFile('update.html'); }); w.show();
  const send = d => { try { w.webContents.send('upd', d); } catch (e) {} };
  send({ pct: 0, version: m.version, from: curVer(), notes: m.notes || '' });
  try { await applyUpdate(m, send); send({ pct: 100, done: true }); await nap(900); w.destroy(); app.relaunch(); app.exit(0); return true; }
  catch (e) { send({ error: String(e.message || e).slice(0, 200) }); await nap(2800); w.destroy(); return false; }
}

// ====== НАСТРОЙКИ ПРОЕКТА ======
const DISCORD_CLIENT_ID = '1561337480328904829';           // discord.com/developers/applications
const DISCORD_PORT = 53682; // порт для возврата из браузера (адрес ниже нужно добавить в Redirects приложения Discord)
const DISCORD_REDIRECT = `http://127.0.0.1:${DISCORD_PORT}/cb`;
// ================================

let win;
// Путь к иконке окна: в собранном виде она лежит в resources (см. extraResources),
// при запуске из исходников — в build/. Без этой развилки окно оставалось без иконки.
const iconFile = ext => {
  const fio = require('fs');
  const packed = path.join(process.resourcesPath || '', 'icon.' + ext);
  if (app.isPackaged && fio.existsSync(packed)) return packed;
  const local = path.join(__dirname, 'build', 'icon.' + ext);
  return fio.existsSync(local) ? local : packed;
};
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 780, resizable: false,
    icon: iconFile('png'), frame: false, backgroundColor: '#05060f', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), autoplayPolicy: 'no-user-gesture-required' }
  });
  win.loadFile('index.html');
  win.once('ready-to-show', () => win.show());
  // Музыка в лаунчере играет только когда окно в фокусе: сообщаем об этом странице.
  const tellFocus = f => { try { if (win && !win.isDestroyed()) win.webContents.send('win-focus', !!f); } catch (e) {} };
  win.on('focus', () => tellFocus(true));
  win.on('blur', () => tellFocus(false));
  win.on('minimize', () => tellFocus(false));
  win.on('restore', () => tellFocus(win.isFocused()));
}
app.whenReady().then(() => {
  if (UNINSTALL) return createUninstall();
  createWindow(); ensureRuntimes();   // okno srazu — bez ozhidaniya seti i apdeita
  (async () => {                      // apostle i pervaya ustanovalka — v fone
    try { if (await runUpdate()) return; } catch {}
    try { if (await selfInstall()) app.quit(); } catch {}
  })();
});
app.on('window-all-closed', () => app.quit());

// Поднять окно игры на передний план: сворачивая лаунчер, Windows иногда отдаёт фокус рабочему столу.
ipcMain.on('game:focus', () => {
  if (process.platform !== 'win32') return;
  try { win.blur(); } catch (e) {}
  const ps = [
    "$ErrorActionPreference='SilentlyContinue'",
    "Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class W{[DllImport(\"user32.dll\")]public static extern bool SetForegroundWindow(IntPtr h);[DllImport(\"user32.dll\")]public static extern bool ShowWindow(IntPtr h,int n);}'",
    "Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.ProcessName -match 'game_scarlett_master|starproject' } | ForEach-Object { [W]::ShowWindow($_.MainWindowHandle,9) | Out-Null; [W]::SetForegroundWindow($_.MainWindowHandle) | Out-Null }"
  ].join(';');
  try { execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], { windowsHide: true, timeout: 4000 }); } catch (e) {}
});
ipcMain.on('win', (_, a) => { if (!win) return; if (a === 'min') win.minimize(); if (a === 'restore') { win.restore(); win.show(); } if (a === 'close') win.close(); });
ipcMain.on('open', (_, url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); });
ipcMain.handle('ver:get', () => curVer());   // реальная версия из version.json рядом с main.js — видна в лаунчере после обновления
let dcCancel = null;
ipcMain.handle('discord', () => new Promise((resolve, reject) => {
  // Настоящий вход через Discord без своего сервера и домена:
  // лаунчер на секунду поднимает локальный адрес, Discord возвращает туда игрока после подтверждения.
  const state = require('crypto').randomBytes(16).toString('hex');
  let srv, timer;
  const done = (err, val) => { clearTimeout(timer); try { srv.close(); } catch (e) {} if (dcCancel === cancel) dcCancel = null; err ? reject(err) : resolve(val); };
  const cancel = () => done(new Error('cancelled'));
  if (dcCancel) dcCancel();   // предыдущая попытка входа ещё держит порт: закрываем её
  dcCancel = cancel;
  srv = require('http').createServer(async (req, res) => {
    const u = new URL(req.url, DISCORD_REDIRECT);
    if (u.pathname === '/cb') {
      const er = u.searchParams.get('error');   // Discord может вернуть ошибку прямо в /cb без фрагмента токена
      if (er) { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end(er); done(new Error(er === 'access_denied' ? 'cancelled' : (/redirect|invalid/i.test(er) ? 'discord-redirect' : 'discord-' + String(er).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40)))); return; }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(`<body style="background:#000;color:#fff;font-family:sans-serif;text-align:center;padding-top:20vh"><h2>Star</h2><p id="m">...</p><script>
        const p=new URLSearchParams(location.hash.slice(1));
        fetch('/token?t='+encodeURIComponent(p.get('access_token')||'')+'&s='+encodeURIComponent(p.get('state')||''))
          .then(()=>document.getElementById('m').textContent='Готово! Можно закрыть это окно и вернуться в лаунчер')
          .catch(()=>document.getElementById('m').textContent='Не удалось связаться с окном лаунчера — закройте его и попробуйте ещё раз');
      </script></body>`);
    } else if (u.pathname === '/token') {
      res.end('ok');
      const t = u.searchParams.get('t');
      if (u.searchParams.get('s') !== state || !t) return done(new Error('discord-auth'));
      try {
        // oauth2/@me: заодно проверяем, что токен выдан именно нашему приложению, а не чужому
        const r = await fetch('https://discord.com/api/oauth2/@me', { headers: { Authorization: 'Bearer ' + t } });
        if (!r.ok) throw new Error('discord-api ' + r.status);
        const j = await r.json();
        if (!j.application || j.application.id !== DISCORD_CLIENT_ID || !j.user) throw new Error('discord-app');
        const d = j.user;
        done(null, { id: d.id, username: d.global_name || d.username, avatar: d.avatar });
      } catch (e) { done(e); }
    } else res.end();
  });
  // ВАЖНО: сервер обязан слушать сразу, иначе событие 'listening' не наступит и браузер авторизации
  // вообще не откроется. Ошибки запуска (порт занят и т.п.) уже ловятся ниже в srv.on('error').
  try { srv.listen(DISCORD_PORT, '127.0.0.1'); } catch (e) {}
  let tries = 0;
  // Порт может быть временно занят старым процессом лаунчера — при EADDRINUSE/EACCES пробуем ещё пару раз,
  // иначе честно сообщаем «порт занят» вместо молчаливого отказа.
  srv.on('error', e => {
    if ((e.code === 'EADDRINUSE' || e.code === 'EACCES') && tries < 2) {
      tries++;
      setTimeout(() => { try { srv.listen(DISCORD_PORT, '127.0.0.1'); } catch (e2) { done(e2); } }, 400);
    } else done(new Error(e.code === 'EADDRINUSE' ? 'discord-port' : 'discord-listen'));
  });
  srv.once('listening', () => {
    timer = setTimeout(() => done(new Error('dc-timeout')), 180000);   // вход не прошёл за 3 минуты — UI подсказывает, что делать
    openInBrowser('https://discord.com/oauth2/authorize?client_id=' + DISCORD_CLIENT_ID +
      '&response_type=token&scope=identify&state=' + state + '&redirect_uri=' + encodeURIComponent(DISCORD_REDIRECT));
  });
}));
ipcMain.handle('play', (_, exePath, args) => {
  // exePath — путь до игры; args: --user, --party, --members (группа, с которой игрок появится на карте)
  try { if (win) win.webContents.send('bgm-stop'); spawn(exePath, args || [], { detached: true, stdio: 'ignore' }).unref(); return true; }
  catch (e) { return false; }
});

// ====== СКАЧИВАНИЕ ИГРЫ ======
// Файл игры кладётся в папку game-files (имя ниже). Для раздачи игрокам выложите его на хостинг
// и укажите ссылку в DOWNLOAD_URL — тогда лаунчер будет скачивать по сети.
const fs = require('fs'), https = require('https'), http = require('http');
// Находим папку игры в выбранной директории или в подпапке Game/
function resolveGameDir(root, depth) { if (depth === undefined) depth = 1; try { if (!root || !fs.existsSync(root)) return null; if (fs.existsSync(path.join(root, GAME_EXE))) return root; const ents = fs.readdirSync(root, { withFileTypes: true }); for (const e of ents) { if (e.isDirectory() && /^(Game|game)$/i.test(e.name)) { const r = resolveGameDir(path.join(root, e.name), depth - 1); if (r) return r; } } for (const e of ents) { if (!e.isDirectory() || /^(Game|game|System|data|bin|cache|logs|StarPort)$/i.test(e.name)) continue; const r = resolveGameDir(path.join(root, e.name), depth - 1); if (r) return r; } return null; } catch (e) { return null; } }
function nearValid(d) { try { return !!(d && fs.existsSync(path.join(String(d), 'bin', 'launch.ps1'))); } catch (e) { return false; } }
const nearDir = () => { const s = stGet(); const d = s ? String(s.near_dir || '') : ''; return nearValid(d) ? d : ''; };
const GAME_FILE = 'gta6-client.zip';
const DOWNLOAD_URL = '';
let dl = null;
const send = (c, d) => win && win.webContents.send(c, d);
ipcMain.handle('dl:start', () => {
  if (!process.env.STAR_DL_ALLOW) return { ok: false, msg: 'GTA VI load temporarily suspended' };
  if (dl) return;
  const base = app.isPackaged ? process.resourcesPath : __dirname;
  const dir = path.join(app.getPath('documents'), 'Star', 'GTA');
  const dest = path.join(dir, GAME_FILE);
  let done = 0, total = 0, last = Date.now(), lastDone = 0, fin = false;
  fs.mkdirSync(dir, { recursive: true });
  const out = fs.createWriteStream(dest);
  const tick = setInterval(() => {
    const n = Date.now(), sp = (done - lastDone) / ((n - last) / 1000);
    last = n; lastDone = done; send('dl', { done, total, speed: sp });
  }, 500);
  const finish = (err) => {
    if (fin) return; fin = true; clearInterval(tick); dl = null;
    send('dl', { done, total: total || done, speed: 0, end: err ? 'error' : 'ok', dir, msg: err && String(err.message || err) });
  };
  const pipe = (rs, t) => {
    total = t; dl = { rs, out, tick, dest };
    rs.on('data', c => done += c.length); rs.on('error', finish);
    out.on('finish', () => finish()); rs.pipe(out);
  };
  if (DOWNLOAD_URL) {
    (DOWNLOAD_URL.startsWith('https') ? https : http).get(DOWNLOAD_URL, res => {
      if (res.statusCode !== 200) return finish(new Error('HTTP ' + res.statusCode));
      pipe(res, +res.headers['content-length'] || 0);
    }).on('error', finish);
  } else {
    const src = path.join(base, 'game-files', GAME_FILE);
    if (!fs.existsSync(src)) { out.destroy(); return finish(new Error('NOFILE')); }
    pipe(fs.createReadStream(src), fs.statSync(src).size);
  }
  return true;
});
ipcMain.on('dl:pause', (_, p) => { if (dl) p ? dl.rs.pause() : dl.rs.resume(); });
ipcMain.on('dl:cancel', () => {
  if (!dl) return;
  clearInterval(dl.tick); dl.rs.destroy(); dl.out.destroy(); fs.unlink(dl.dest, () => {});
  dl = null; send('dl', { end: 'cancel' });
});
ipcMain.on('openPath', (_, p) => { if (p) shell.openPath(p); });

// ====== НАСТРОЙКИ GTA ======
// gta:info — параметры ПК для подбора профиля; gta:apply — сохраняет выбранные настройки.
// Когда пришлёшь файл настроек, запись в него добавляется внутри gta:apply (место отмечено TODO).
const PS_INFO = String.raw`$o=Get-CimInstance Win32_OperatingSystem
$cpu=Get-CimInstance Win32_Processor | Select-Object -First 1
$vr=@{}
try { Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*' -ErrorAction SilentlyContinue | ForEach-Object { if ($_.'HardwareInformation.qwMemorySize') { $vr[$_.DriverDesc]=[math]::Round($_.'HardwareInformation.qwMemorySize'/1GB,1) } } } catch {}
$g=@(Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Microsoft|Basic|Remote' } | ForEach-Object { [pscustomobject]@{n=$_.Name;v=$vr[$_.Name]} })
$d=@(Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' } | ForEach-Object { $l=$_.DriveLetter; $t='Unknown'; try { $p=Get-Partition -DriveLetter $l -ErrorAction Stop; $pd=Get-PhysicalDisk -ErrorAction Stop | Where-Object { $_.DeviceId -eq "$($p.DiskNumber)" } | Select-Object -First 1; if ($pd) { $t=[string]$pd.MediaType } } catch {}; [pscustomobject]@{l="$l";t=$t;free=[math]::Round($_.SizeRemaining/1GB)} })
$pf=(Get-CimInstance Win32_PageFileUsage -ErrorAction SilentlyContinue | Measure-Object AllocatedBaseSize -Sum).Sum
[pscustomobject]@{ramGB=[math]::Round($o.TotalVisibleMemorySize/1MB);commitGB=[math]::Round($o.TotalVirtualMemorySize/1MB);pageMB=[int]$pf;cpu=$cpu.Name;cores=[int]$cpu.NumberOfLogicalProcessors;mhz=[int]$cpu.MaxClockSpeed;gpu=$g;drives=$d} | ConvertTo-Json -Depth 4 -Compress`;
// Данные о ПК для автоподбора: ОЗУ, лимит подкачки, видеокарта и её память, ядра, тип дисков (SSD/HDD).
ipcMain.handle('gta:info', () => new Promise(res => {
  const fb = { ramGB: Math.round(os.totalmem() / 1073741824), cores: os.cpus().length, cpu: (os.cpus()[0] || {}).model || '', mhz: (os.cpus()[0] || {}).speed || 0, commitGB: 0, gpu: [], drives: [] };
  if (process.platform !== 'win32') return res(fb);
  execFile('powershell', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + PS_INFO], { windowsHide: true, timeout: 25000, maxBuffer: 1 << 22 }, (e, out) => {
    try { const j = JSON.parse(out); j.gpu = [].concat(j.gpu || []); j.drives = [].concat(j.drives || []); res(Object.assign(fb, j)); } catch (x) { res(fb); }
  });
}));
ipcMain.on('sys:pagefile', () => exec('control sysdm.cpl,,3'));
ipcMain.handle('gta:apply', (_, cfg, d0) => {   // cfg — настройки лаунчера; d0 — папка с игрой (если передана)
  try {
    const dir = path.join(app.getPath('documents'), 'Star', 'GTA');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'star-settings.json'), JSON.stringify(cfg, null, 2));
    stSet(Object.assign(stGet() || {}, cfg || {}));   // настройки лаунчера тоже сохраняются
    // Применяем к реальному файлу настроек порта — чтобы игра увидела то, что игрок менял в лаунчере.
    const P = portOf();
    try {
      if (P.bundle) {   // Port 2.0: options.ini рядом с exe порта
        const ini = bundleIni('options.ini');
        if (ini && fs.existsSync(ini)) {
          let t = fs.readFileSync(ini, 'utf8').split('\n');
          for (const [k, v] of Object.entries(cfg || {})) {
            if (typeof v === 'number') continue;
            const key = String(k).toLowerCase();
            const line = t.findIndex(l => l.toLowerCase().startsWith(key + ' ='));
            if (line >= 0) t[line] = k + ' = ' + v;
          }
          fs.writeFileSync(ini, t.join('\n'), { mode: 0o644 });
        }
      } else {
        // LarpCity (встроенный или добавленный из архива): настройки лаунчера → settings.ini порта.
        const s0 = Object.assign({}, cfg || {}, stGet() || {});
        let cdir = ''; try { const v = stGet(); if (v && v.custom_dir) cdir = String(v.custom_dir); } catch (e) {}
        const gd2 = (() => { try { if (d0) { const r = resolveGameDir(String(d0)); if (r) return r; } const v = stGet() || {}; for (const k of ['game_dir','gamedir']) { if (typeof v[k] === 'string' && v[k]) { const r = resolveGameDir(v[k]); if (r) return r; } } } catch (e) {} return ''; })();
        const pd = (cdir && fs.existsSync(path.join(cdir, 'bin', 'larp.exe'))) ? cdir : (gd2 ? path.join(path.dirname(gd2), P.dir) : '');
        // В settings.ini LarpCity идут только ключи, которые порт понимает: VICTORY_* и прочее туда не пишем.
        const keep = Object.keys(s0).filter(k => k in LARP_CHOICES || /^(res|fps|xbox|gfx|fullscreen|volume|lang|larp_)/i.test(k));
        const sub = {}; for (const k of keep) sub[k] = s0[k];
        if (pd && fs.existsSync(pd)) larpApplySettings(pd, gd2 || '', sub);
      }
    } catch (e) {}
    return true;
  } catch (e) { return false; }
});

// ====== ВХОД ЧЕРЕЗ DISCORD: ОТКРЫВАЕМ НЕ В EDGE ======
// Если браузер по умолчанию не Edge — открываем его. Если Edge — ищем Chrome, Brave, Firefox, Opera или Яндекс.Браузер.
function openInBrowser(url) {
  if (process.platform !== 'win32') return shell.openExternal(url);
  require('child_process').exec('reg query "HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice" /v ProgId', (e, out) => {
    if (!e && !/MSEdge/i.test(out)) return shell.openExternal(url);
    const pf = process.env['ProgramFiles'], pf86 = process.env['ProgramFiles(x86)'], la = process.env['LOCALAPPDATA'];
    const rel = ['Google\\Chrome\\Application\\chrome.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe',
      'Mozilla Firefox\\firefox.exe', 'Programs\\Opera\\opera.exe', 'Programs\\Opera GX\\opera.exe', 'Yandex\\YandexBrowser\\Application\\browser.exe'];
    const found = rel.flatMap(r => [pf, pf86, la].map(b => b && path.join(b, r))).find(f => f && require('fs').existsSync(f));
    if (found) spawn(found, [url], { detached: true, stdio: 'ignore' }).unref(); else shell.openExternal(url);
  });
}

// ====== САМОУСТАНОВКА (для portable exe) ======
// Первый запуск Star-Launcher-1.0.0.exe: копирует себя в C:\Program Files\Star Launcher (Windows спросит разрешение),
// создаёт ярлык на рабочем столе и в меню «Пуск» и запускает установленную копию.
// Если разрешение не дали — ставит в AppData без прав администратора. Лог: %TEMP%\nebula-setup.log
const PS_SETUP = `param($Src,$Dir,$Desktop,$Menu,$IconSrc)
$ErrorActionPreference='Stop'
try {
  New-Item -ItemType Directory -Force $Dir | Out-Null
  $Dest = Join-Path $Dir 'Star Launcher.exe'
  Copy-Item -LiteralPath $Src -Destination $Dest -Force
  $Ico = Join-Path $Dir 'icon.ico'
  if (Test-Path -LiteralPath $IconSrc) { Copy-Item -LiteralPath $IconSrc -Destination $Ico -Force }
  $sh = New-Object -ComObject WScript.Shell
  foreach ($p in @((Join-Path $Desktop 'Star Launcher.lnk'), (Join-Path $Menu 'Star Launcher.lnk'))) {
    $l = $sh.CreateShortcut($p); $l.TargetPath = $Dest; $l.WorkingDirectory = $Dir
    if (Test-Path -LiteralPath $Ico) { $l.IconLocation = $Ico }
    $l.Save()
  }
} catch { $_ | Out-String | Out-File (Join-Path $env:TEMP 'nebula-setup.err') }
`;
const logSetup = m => { try { require('fs').appendFileSync(path.join(app.getPath('temp'), 'nebula-setup.log'), new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} };
async function selfInstall() {
  const fs = require('fs');
  let src = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!src && process.env.PORTABLE_EXECUTABLE_DIR && process.env.PORTABLE_EXECUTABLE_APP_FILENAME)
    src = path.join(process.env.PORTABLE_EXECUTABLE_DIR, process.env.PORTABLE_EXECUTABLE_APP_FILENAME + '.exe');
  if (!src || process.platform !== 'win32') return false;
  const dir = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Star Launcher');
  const dest = path.join(dir, 'Star Launcher.exe');
  const userDir = path.join(process.env.LOCALAPPDATA, 'Programs', 'Star Launcher');
  const userDest = path.join(userDir, 'Star Launcher.exe');
  const here = path.resolve(src).toLowerCase();
  if (here === dest.toLowerCase() || here === userDest.toLowerCase()) return false;   // уже установленная копия
  logSetup('install from ' + src);
  const splash = new BrowserWindow({ width: 420, height: 150, frame: false, resizable: false, alwaysOnTop: true, backgroundColor: '#000000' });
  splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body style="margin:0;background:#000;color:#fff;font-family:Segoe UI,sans-serif;display:grid;place-items:center;height:100vh"><div style="text-align:center"><div style="font-size:22px;font-weight:800;letter-spacing:.35em">STAR RP</div><p style="color:#999;font-size:13px">Установка лаунчера… если Windows спросит разрешение, нажмите «Да»</p></div></body>'));
  const desktop = app.getPath('desktop');
  const menuAll = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  const tmp = app.getPath('temp'), iconTmp = path.join(tmp, 'nebula-icon.ico'), ps1 = path.join(tmp, 'nebula-setup.ps1'), errf = path.join(tmp, 'nebula-setup.err');
  try { fs.copyFileSync(iconFile('ico'), iconTmp); } catch (e) { logSetup('icon: ' + e.message); }
  try { fs.unlinkSync(errf); } catch (e) {}
  fs.writeFileSync(ps1, '\ufeff' + PS_SETUP);
  const args = `-NoProfile -ExecutionPolicy Bypass -File "${ps1}" -Src "${src}" -Dir "${dir}" -Desktop "${desktop}" -Menu "${menuAll}" -IconSrc "${iconTmp}"`;
  const cmd = `Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '${args.replace(/'/g, "''")}'`;
  await new Promise(r => require('child_process').execFile('powershell', ['-NoProfile', '-Command', cmd], e => { if (e) logSetup('elevate: ' + e.message); r(); }));
  try { if (fs.existsSync(errf)) logSetup('setup error: ' + fs.readFileSync(errf, 'utf8')); } catch (e) {}
  let ok = fs.existsSync(dest) && fs.existsSync(path.join(desktop, 'Star Launcher.lnk')), launch = dest;
  logSetup('program files install ok=' + ok);
  if (!ok) {   // без прав администратора: ставим в профиль пользователя
    try {
      fs.mkdirSync(userDir, { recursive: true });
      fs.copyFileSync(src, userDest);
      const ico = path.join(userDir, 'icon.ico');
      try { fs.copyFileSync(iconTmp, ico); } catch (e) {}
      const o = { target: userDest, cwd: userDir, icon: fs.existsSync(ico) ? ico : userDest, iconIndex: 0, description: 'Star Launcher' };
      shell.writeShortcutLink(path.join(desktop, 'Star Launcher.lnk'), 'create', o);
      shell.writeShortcutLink(path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Star Launcher.lnk'), 'create', o);
      launch = userDest; ok = true; logSetup('user install ok');
    } catch (e) { logSetup('user install failed: ' + e.message); }
  }
  splash.close();
  if (!ok) { dialog.showErrorBox('Star Launcher', 'Не удалось установить лаунчер.\nПодробности в файле:\n' + path.join(tmp, 'nebula-setup.log')); return false; }
  spawn(launch, [], { detached: true, stdio: 'ignore' }).unref();
  return true;
}

// ====== НУЖНЫЕ КОМПОНЕНТЫ ======
// Проверяем Microsoft Visual C++ Redistributable (нужен GTA VI и большинству модов) и при отсутствии ставим.
// Windows один раз спросит разрешение (UAC).
async function ensureRuntimes() {
  if (process.platform !== 'win32') return;
  const have = await new Promise(r => require('child_process').exec(
    'reg query "HKLM\\SOFTWARE\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\x64" /v Installed',
    (e, out) => r(!e && /0x1/.test(out))));
  if (have) return;
  try {
    const res = await fetch('https://aka.ms/vs/17/release/vc_redist.x64.exe');
    const f = path.join(app.getPath('temp'), 'vc_redist.x64.exe');
    require('fs').writeFileSync(f, Buffer.from(await res.arrayBuffer()));
    require('child_process').exec(`powershell -NoProfile -Command "Start-Process -FilePath '${f}' -ArgumentList '/install','/quiet','/norestart' -Verb RunAs -Wait"`);
  } catch (e) {}
}

// ====== ПОРТЫ (VIctory / GTAC / Portheon): ставятся РЯДОМ с папкой игры, не внутрь неё ======
// Каждый порт: архив port-files/<file> (кладётся внутрь лаунчера) ИЛИ ссылка url на ваш хостинг. sha256 необязателен (нижний регистр).
// launch: файл запуска внутри порта (.cmd/.bat/.exe). check: файлы, по которым узнаём, что порт установлен. menu: порт читает victory-settings.txt (F1-меню VIctory).
// Игру лаунчер не качает и не раздаёт: игрок указывает папку со своей копией (game_scarlett_master.exe).
const crypto = require('crypto'), os = require('os');
const { exec, execFile } = require('child_process');
const GAME_EXE = 'game_scarlett_master.exe';
// Порты. Port 2.0 встроен в установщик (resources/port-files) и работает сразу.
// LarpCity — второй порт: архив лежит в port-files, при установке распаковывается РЯДОМ с папкой игры,
// в папку ..\LarpCity. Игрок выбирает порт в настройках GTA, лаунчер запускает выбранный.
const PORTS = {
  starport: { id: 'starport', name: 'Port 2.0', desc: 'Встроен в лаунчер: графика VIctory, меню F10, готов к запуску', dir: '', file: '', url: '', altUrl: '', sha256: '', launch: null, check: [], menu: false, bundle: true, win: 'starproject.exe' },
};
let activePort = 'starport', portInit = false;
// Папка добавленного вручную порта (кнопка «Добавить порт»). Один слот: держим отдельно от PORTS.
const customDir = () => { try { const s = stGet(); return s && s.custom_dir ? String(s.custom_dir) : ''; } catch (e) { return ''; } };
// Порт, добавленный вручную, — такой же порт, как встроенные: у него свои файлы и свой файл запуска.
function customPort() {
  const d = customDir();
  if (!d || !fs.existsSync(d)) return null;
  const larp = fs.existsSync(path.join(d, 'bin', 'larp.exe'));
  if (larp) return null; // LarpCity больше не поддерживается
  const f = findLaunchFile(d, 3);
  if (!f) return null;
  return { id: 'custom', name: path.basename(d) || 'Свой порт', desc: 'Добавлен вручную: ' + d, dir: d, custom: true,
    bundle: false, menu: false, win: path.basename(f.exe), launch: f.exe, check: [path.relative(d, f.exe)] };
}
// Выбранный порт запоминается в настройках лаунчера: после перезапуска запускается тот же.
const portOf = () => {
  if (!portInit) { portInit = true; try { const p = stGet().port; if (PORTS[p] || p === 'custom') activePort = p; } catch (e) {} }
  if (activePort === 'custom') { const c = customPort(); if (c) return c; activePort = 'starport'; }   // удалили папку — откатываемся
  return PORTS[activePort] || PORTS.starport;
};
// Файлы, по которым видно, что порт установлен: сначала probe, потом check, потом файл запуска.
const portProbe = P => (Array.isArray(P.probe) && P.probe.length) ? P.probe
  : (Array.isArray(P.check) && P.check.length) ? P.check : (P.launch ? [P.launch] : []);
const portValid = (P, dir) => { try { const pr = portProbe(P); return !!dir && pr.length > 0 && pr.every(f => fs.existsSync(path.join(String(dir), f))); } catch (e) { return false; } };
const portFileOf = P => path.join(app.isPackaged ? process.resourcesPath : __dirname, 'port-files', P.file);
// Порт может лежать папкой (P.pkg) — тогда архив не нужен, копируем готовые файлы.
const portPkgOf = P => P && P.pkg ? path.join(app.isPackaged ? process.resourcesPath : __dirname, 'port-files', P.pkg) : '';
// Port 2.0 уже лежит внутри установщика (resources/port-files): папку рядом с игрой не создаём.
const bundleRoot = () => path.join(app.isPackaged ? process.resourcesPath : __dirname, 'port-files', 'star-port');
const bundleMain = () => { const n = nearDir(); if (n) return n; return path.join(bundleRoot(), 'port-main'); };
const psq = s => String(s).replace(/'/g, "''");
let portSinker = null;   // при тихой установке (по кнопке «Играть») ход установки пишется в экран запуска игры вместо плашки скачивания
const pSend = (msg, pct, extra) => { send('port', { msg, pct, ...(extra || {}) }); if (portSinker && typeof msg === 'string') try { portSinker(msg + (pct != null ? ' · ' + Math.round(pct) + '%' : '')); } catch (e) {} };
const tarBin = () => process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
const psUnzip = (zip, dst) => new Promise((ok, no) => execFile('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${psq(zip)}' -DestinationPath '${psq(dst)}' -Force`], { windowsHide: true }, e => e ? no(e) : ok()));
// Быстрая распаковка встроенным tar.exe (Windows 10/11) с процентами по числу файлов; если его нет, запасной путь через PowerShell
function extractZip(zip, dst, onPct) {
  return new Promise(ok => {
    fs.mkdirSync(dst, { recursive: true });
    execFile(tarBin(), ['-tf', zip], { maxBuffer: 1 << 27, windowsHide: true }, (e, out) => {
      if (e && e.code === 'ENOENT') return psUnzip(zip, dst).then(ok, er => ok(er));
      const total = e ? 0 : out.split('\n').filter(Boolean).length, c = spawn(tarBin(), ['-xvf', zip, '-C', dst], { windowsHide: true });
      let n = 0, tail = ''; const feed = b => { const s = b.toString(); tail = (tail + s).slice(-300); n += (s.match(/\n/g) || []).length; if (total) onPct(Math.min(99, n / total * 100)); };
      c.stdout.on('data', feed); c.stderr.on('data', feed);
      c.on('error', () => psUnzip(zip, dst).then(ok, er => ok(er)));
      c.on('close', code => ok(code === 0 ? undefined : new Error(tail.trim().split('\n').pop() || 'tar ' + code)));
    });
  }).then(r => { if (r instanceof Error) throw r; });
}

async function httpGet(url, headers, depth) {           // https-zapros s 30x i Range
  if (depth > 6) throw new Error('too many redirects');
  return new Promise((res, rej) => {
    let u = new URL(url);
    const req = https.request({ method: 'GET', headers, path: u.pathname + u.search, host: u.host }, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume(); res(null);
        httpGet(new URL(r.headers.location, url).href, headers, depth + 1).then(res, rej); return;
      }
      let b = ''; r.on('data', c => b += c); r.on('end', () => res({ r, body: b }));
    }).on('error', rej);
    req.setTimeout(25000, () => { req.destroy(); rej(new Error('timeout')); });
  });
}
function shaOf(p) {                              // sha256 faila potokovo
  const h = crypto.createHash('sha256'), s = fs.createReadStream(p);
  return new Promise((res, rej) => { s.on('data', c => h.update(c)); s.on('end', () => res(h.digest('hex'))); s.on('error', rej); });
}
async function getFileGDrive(url, dest, label, base, span) {
  const cookies = new Map();
  const headers = { 'User-Agent': 'StarLauncher/1.0' };
  
  async function gdRequest(reqUrl, depth = 0) {
    if (depth > 8) throw new Error('too many redirects');
    return new Promise((res, rej) => {
      const u = new URL(reqUrl);
      const req = https.request({ 
        method: 'GET', 
        headers: { ...headers, Cookie: [...cookies.entries()].map(([k,v])=>`${k}=${v}`).join('; ') },
        path: u.pathname + u.search, 
        host: u.host 
      }, r => {
        let b = '';
        r.on('data', c => b += c);
        r.on('end', () => {
          // Collect cookies from response
          const setCookies = r.headers['set-cookie'];
          if (setCookies) {
            for (const sc of setCookies) {
              const [k, v] = sc.split(';');
              cookies.set(k.trim(), v);
            }
          }
          
          // Check for redirect
          if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
            r.resume();
            gdRequest(new URL(r.headers.location, reqUrl).href, depth + 1).then(res, rej);
            return;
          }
          
          // Check for confirmation page (large file from Google Drive)
          if (r.statusCode === 200 && b.includes('id="downloadForm"')) {
            const tokenMatch = b.match(/name="confirm" value="(.*?)"/i);
            const confirmToken = tokenMatch ? tokenMatch[1] : '';
            r.resume();
            const nextUrl = new URL(reqUrl).href + (reqUrl.includes('?') ? '&' : '?') + 'confirm=' + (confirmToken || 't');
            gdRequest(nextUrl, depth + 1).then(res, rej);
            return;
          }
          
          res({ r, body: b });
        });
      }).on('error', rej);
      req.setTimeout(30000, () => { req.destroy(); rej(new Error('timeout')); });
    });
  }
  
  // First try with confirm=t (skip confirmation)
  let result = await gdRequest(url + '&confirm=t');
  
  if (!result || !result.r.ok) {
    // If that failed, try without any params first to get cookies/redirect info
    result = await gdRequest(url);
    if (!result || !result.r.ok) throw new Error('HTTP ' + (result ? result.r.status : '?'));
  }
  
  const out = fs.createWriteStream(dest);
  let got = 0;
  const t0 = Date.now();
  
  // Get total size from content-length header
  let totalSize = 0;
  if (result.r.headers['content-length']) {
    totalSize = parseInt(result.r.headers['content-length']);
  }
  
  // Stream download with progress and speed
  await new Promise((res, rej) => {
    result.body.on('data', c => { 
      got += c.length; 
      out.write(c); 
      const pct = totalSize ? Math.min(99, (got / totalSize) * 100) : 0;
      const elapsed = Math.max((Date.now() - t0) / 1000, .01);
      pSend(label, base + (pct / 100) * span, { speed: got / elapsed }); 
    });
    result.body.on('end', () => res());
    result.body.on('error', rej);
  });
  
  return shaOf(dest);
}

async function getFileSlow(url, dest, label, base, span) {   // rezerv: odnopotok
  const r = await httpGet(url, { 'User-Agent': 'StarLauncher' }, 0); if (!r.r.ok) throw new Error('HTTP ' + r.r.status);
  const out = fs.createWriteStream(dest); let got = 0;
  await new Promise((res, rej) => { r.body.on('data', c => { got += c.length; out.write(c); pSend(label, base + (got / (+r.body.length || 1)) * span); }); r.body.on('end', () => res()); r.body.on('error', rej); });
  return shaOf(dest);
}
async function getFile(url, dest, label, base, span) {       // paralel'nye segmenty Range — skorost' x2-x8 na GitHub
  const CH = 32 * 1024 * 1024, W = 8; let size = 0;
  try {                                                    // uznat' obshchii razmer segmentom bytes=0..CH-1
    const hr = await httpGet(url, { 'Range': `bytes=0-${CH - 1}`, 'User-Agent': 'StarLauncher' }, 0);
    if (!hr || !hr.r.headers['content-range']) throw new Error('no range');
    size = +String(hr.r.headers['content-range']).split('/').pop();
  } catch { size = 0; }
  if (!size) return getFileSlow(url, dest, label, base, span);
  const fd = await new Promise((res, rej) => fs.open(dest, 'w', (e, f) => e ? rej(e) : res(f)));
  const segs = []; for (let s = 0; s < size; s += CH) segs.push(s);
  let got = 0; const t0 = Date.now();
  const worker = async (i) => {
    for (let a = i; a < segs.length; a += W) {
      const s = segs[a], e = Math.min(s + CH - 1, size - 1);
      for (let att = 0; att < 4; att++) {
        try {
          const rr = await httpGet(url, { 'Range': `bytes=${s}-${e}`, 'User-Agent': 'StarLauncher' }, 0);
          if (!rr || !rr.r.ok) throw new Error('HTTP ' + (rr ? rr.r.status : '?'));
          await new Promise((r2, j2) => fs.write(fd, rr.body, 0, rr.body.length, s, err => err ? j2(err) : r2()));
          got += Math.min(CH, size - s); pSend(label, base + (got / size) * span, { speed: got / Math.max((Date.now() - t0) / 1000, .01) });
        } catch (ex) { if (att === 3) throw ex; await new Promise(rs => setTimeout(rs, 500)); }
      }
    }
  };
  try { await Promise.all(Array.from({ length: W }, (_, i) => worker(i))); } catch (e) { try { fs.closeSync(fd); } catch {} throw e; }
  const hex = await shaOf(dest);          // sha256 vsego faila odnim chteniem
  try { fs.closeSync(fd); } catch {}
  return hex;
}
const portDirFor = (d, P) => (P && P.bundle) ? bundleMain() : ((P && P.custom) ? P.dir : path.join(path.dirname(d), P.dir));   // встроенный порт — прямо в ресурсы установщика
const portDirOf = d => portDirFor(d, portOf());
function migratePorts(d) {   // старые установки внутри папки игры переносим на уровень выше
  for (const P of Object.values(PORTS)) { const old = path.join(d, P.dir), neu = portDirFor(d, P); try { if (!P.bundle && fs.existsSync(old) && !fs.existsSync(neu)) fs.renameSync(old, neu); } catch (e) {} }
}
// как в play-gta6-framegen.ps1: нужны game_scarlett_master.exe и shaders.rpf или MicrosoftGame.config
const gameCheck = d => !d || !fs.existsSync(path.join(d, GAME_EXE)) ? 'В папке нет game_scarlett_master.exe'
  : (fs.existsSync(path.join(d, 'shaders.rpf')) || fs.existsSync(path.join(d, 'MicrosoftGame.config'))) ? '' : 'Это не папка с игрой: нет shaders.rpf или MicrosoftGame.config';
const findRoot = (dir, marker, depth = 0) => {
  if (marker ? fs.existsSync(path.join(dir, marker)) : depth > 0) return dir;
  if (depth > 2) return null;
  const ents = fs.readdirSync(dir, { withFileTypes: true });
  if (!marker && depth === 0) { const ds = ents.filter(e => e.isDirectory()); return ds.length === 1 && ents.length === 1 ? findRoot(path.join(dir, ds[0].name), marker, 1) : dir; }
  for (const f of ents) if (f.isDirectory()) { const r = findRoot(path.join(dir, f.name), marker, depth + 1); if (r) return r; }
  return null;
};
// ---- поиск папки с игрой ----
const SKIP = /^(\$|System Volume|Windows|Program Files|ProgramData|node_modules|AppData|StarPort)/i;
function scanGames(root, depth) {
  const out = [];
  const walk = (dir, n) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    if (ents.some(e => e.isFile() && e.name.toLowerCase() === GAME_EXE) && !gameCheck(dir)) { out.push(dir); return; }
    if (n <= 0) return;
    for (const e of ents) if (e.isDirectory() && !SKIP.test(e.name)) walk(path.join(dir, e.name), n - 1);
  };
  walk(root, depth); return out;
}
ipcMain.handle('game:scan', (_, parent) => parent ? scanGames(parent, 3) : []);
// проверка «это папка с игрой» для первого запуска (вопрос про папку перед входом)
// Строгая проверка: exe должен лежать ровно в выбранной папке (ручная настройка).
ipcMain.handle('game:strict', (_, d0) => { try { const err = gameCheck(d0); return err ? { ok:false, msg:err } : { ok:true }; } catch(e){ return {ok:false,msg:String((e&&e.message)||e)}; } });
// Определяем папку игры внутри выбранной корневой папки.
ipcMain.handle('dir:locate', (_, d0) => { try { const r = resolveGameDir(d0); if (!r) return { ok:false, msg:'В этой папке и в подпапках нет game_scarlett_master.exe' }; return { ok:true, dir:r }; } catch(e){ return {ok:false,msg:String((e&&e.message)||e)}; } });
ipcMain.handle('game:check', (_, d0) => { try { const d = resolveGameDir(d0) || d0; const e = gameCheck(d); return e ? { ok: false, msg: e } : { ok: true }; } catch (e) { return { ok: false, msg: 'Не удалось проверить эту папку' }; } });
// ручное указание папки с игрой: dir:pick возвращает выбранную папку, а resolveGameDir
// сам находит в ней папку Game с game_scarlett_master.exe
ipcMain.handle('dir:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: 'Star: выберите папку, рядом с которой лежит папка Game' });
  if (r.canceled || !r.filePaths[0]) return null;
  // всегда возвращаем ровно выбранную папку: Star Port ставится РЯДОМ с ней, а не внутрь игры.
  // Спуск в подпапки Game/ делают обработчики port:* и game:check сами
  return r.filePaths[0];
});
// ===== свой (скачанный вручную) порт =====
const CUST_SKIP = new Set(['node_modules', '.git', 'target', 'obj']);
// Единая проверка «окно этого процесса уже на экране».
// Важно: окно инициализации порта тоже имеет заголовок, поэтому одного попадания мало —
// требуем, чтобы окно прожило заданное время. Иначе экран запуска гас раньше игры.
function watchWindow(names, t0, onDone, opts) {
  const o = opts || {}, every = o.every || 500, need = o.need || 1000, limit = o.limit || 45000;
  const exes = [...new Set((names || []).filter(n => n && /\.exe$/i.test(n)).map(n => n.toLowerCase()))];
  if (!exes.length || process.platform !== 'win32') return { stop() {}, ready: false };
  let hits = 0, at = 0, done = false, iv = 0;
  const stop = () => { if (iv) clearInterval(iv); iv = 0; };
  iv = setInterval(() => {
    if (done) return stop();
    if (Date.now() - t0 > limit) return stop();
    const args = ['/V', '/FO', 'CSV', '/NH'];
    for (const n of exes) args.push('/FI', 'IMAGENAME eq ' + n);
    execFile('tasklist', args, { windowsHide: true }, (e, out) => {
      if (done || e || !out) return;
      let titled = false;
      for (const row of out.split(/\r?\n/)) {
        if (row.charAt(0) !== '"') continue;
        const cols = row.match(/"([^"]*)"/g) || [];
        const nm = (cols[0] || '').replace(/"/g, '').toLowerCase();
        if (!exes.includes(nm)) continue;
        const title = (cols[cols.length - 1] || '').replace(/"/g, '');
        if (title && title !== 'N/A') { titled = true; break; }
      }
      if (!titled) { hits = 0; return; }
      hits++; if (!at) at = Date.now();
      if (hits >= 2 && Date.now() - at >= need) { done = true; stop(); try { onDone(); } catch (e) {} }
    });
  }, every);
  return { stop, get ready() { return done; } };
}
function findLaunchFile(dir, depth) {
  if (!dir || !fs.existsSync(dir)) return null;
  const pri = [/^(play|star|start|run|game)[\w .-]*\.(cmd|bat)$/i, /(starproject|port-main|victory|gta6?[a-z]?|scarlett|[\w ]*game)[\w .-]*\.exe$/i];
  let best = null;
  const walk = (d, lv) => {
    if (best || !fs.existsSync(d)) return;
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      if (best) break;
      const full = path.join(d, e.name);
      if (e.isFile()) { let s=9; for(let i=0;i<pri.length&&s===9;i++) if(pri[i].test(e.name)) s=i; if(s<9) best={exe:full,dir:d}; }
      else if (!CUST_SKIP.has(e.name.toLowerCase()) && lv < depth) walk(full, lv+1);
    }
  };
  walk(dir, 0);
  return best;
}
function launchCustomPort(f, d) {
  gsend({ phase: 'start' });
  try { fs.writeFileSync(path.join(f.dir, 'game-dir.txt'), String(d || '') + String.fromCharCode(13, 10)); } catch (e) {}
  const base = path.basename(f.exe).toLowerCase();
  const env = Object.assign({}, process.env, { GAME_DIR: d || '', VICTORY_GAME_DIR: d || '' });
  let c; try { c = require('child_process').spawn(f.exe, [], { cwd: f.dir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { return { ok: false, msg: String(e.message || e).slice(0, 120) }; }
  const t0 = Date.now(); let seen = false, q = [], sentWait = false;
  c.on('error', () => gsend({ phase: 'exit', error: true, hint: 'Не удалось запустить свой порт (' + base + ')' }));
  const feed = b => { for (const l of b.toString().split(/\r?\n/)) if (l.trim()) q.push(l.slice(0, 200)); };
  c.stdout.on('data', feed); c.stderr.on('data', feed);
  c.on('close', code => { if (!seen && Date.now() - t0 > 4000) gsend({ phase: 'exit', error: true, hint: 'Свой порт завершился с кодом ' + (code || 0) }); });
  // Окно ищем по процессу порта и по процессу игры: у части сборок exe игры запускается отдельно.
  const w = watchWindow([base, GAME_EXE], t0, () => { seen = true; gsend({ phase: 'window' }); try { win.minimize(); } catch (e) {} });
  const iv = setInterval(() => {
    while (q.length) gsend({ line: q.shift() });
    if (seen) { if (c.exitCode !== null || c.signalCode) { clearInterval(iv); w.stop(); } return; }
    if (!sentWait && Date.now() - t0 > 35000) { sentWait = true; gsend({ line: 'Свой порт ещё запускается — подождите…' }); }
    if ((c.exitCode !== null || c.signalCode) && Date.now() - t0 > 4000) { clearInterval(iv); w.stop(); gsend({ phase: 'exit', error: true, hint: 'Свой порт закрылся сразу после запуска. Откройте «Логи».' }); }
  }, 1000);
  return { ok: true };
}
ipcMain.handle('port:custom', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: 'Star: папка со своим (скачанным) портом' });
  if (r.canceled || !r.filePaths[0]) return null;
  try { const o = stGet() || {}; o.custom_dir = r.filePaths[0]; stSet(o); } catch (e) {}
  const f = findLaunchFile(r.filePaths[0], 3);
  return { ok: true, dir: r.filePaths[0], exe: f ? path.basename(f.exe) : '' };
});
ipcMain.handle('port:customclear', () => { try { const o = stGet() || {}; delete o.custom_dir; stSet(o); } catch (e) {} return { ok: true }; });
ipcMain.handle('port:customstatus', () => { let dir = ''; try { const s = stGet(); if (s && s.custom_dir) dir = String(s.custom_dir); } catch (e) {} return { ok: true, dir }; });

// Автопоиск: папки лаунчера (Документы\Star) и типичные папки игр на дисках
ipcMain.handle('game:auto', () => {
  const docs = app.getPath('documents'), out = new Set();
  [path.join(docs, 'Star', 'GTA'), path.join(docs, 'Star')].forEach(r => scanGames(r, 3).forEach(x => out.add(x)));
  for (const L of 'CDEFGH') for (const n of ['Games', 'XboxGames', 'GTA', 'GTA6', 'GTA VI']) { const r = L + ':\\' + n; if (fs.existsSync(r)) scanGames(r, 3).forEach(x => out.add(x)); }
  return [...out];
});
// ---- порты ----
ipcMain.handle('port:select', (_, id) => { if (PORTS[id] || id === 'custom') { activePort = id; stSet({ port: id }); } return activePort; });
// Порт «настроен», если его файлы есть внутри лаунчера (встроенная папка pkg или архив file) либо задан url.
const portConfigured = P => !!P.bundle || !!P.pkg || !!P.url || (P.file ? fs.existsSync(portFileOf(P)) : false);
ipcMain.handle('port:list', (_, d) => {
  if (d) migratePorts(d);
  const out = Object.entries(PORTS).map(([id, P]) => ({ id, name: P.name, desc: P.desc, menu: !!P.menu,
    configured: portConfigured(P),
    installed: P.bundle || (!!d && portValid(P, portDirFor(d, P))) }));
  // Добавленный вручную порт показываем отдельной карточкой, иначе его нельзя ни выбрать, ни убрать.
  const c = customPort();
  if (c) out.push({ id: 'custom', name: c.name, desc: c.desc, menu: false, custom: true, configured: true,
    installed: !!c.launch || fs.existsSync(path.join(c.dir, 'bin', 'larp.exe')) });
  return out;
});
ipcMain.handle('port:status', (_, d0) => {
  const d = resolveGameDir(d0) || d0;
  const why = gameCheck(d); if (why) return { game: false, why };
  migratePorts(d);
  const P = portOf(), p = portDirOf(d), x = f => fs.existsSync(path.join(p, f));
  return { game: true, id: activePort, dir: p, port: P.bundle || portValid(P, p), built: P.menu ? x('target/release/victory.exe') : true,
    larp: P.id === 'larp', dlss: x('nvidia-sdk/Streamline/bin/x64/sl.interposer.dll') || x('bin/dlss'), fsr: x('amd_fidelityfx_framegeneration_dx12.dll') || x('bin/fsr'), warm: x('.warmed') };
});
let portBusy = false;

// Куда ставить порт: по умолчанию — рядом с игрой (<родитель игры>\LarpCity).
// Возвращает каталог установки либо null, если пользователь отменил выбор.
async function choosePortDir(gd, P) {
  const def = path.join(path.dirname(gd), P.dir);
  const res = await dialog.showMessageBox({
    type: 'question', noLink: true, cancelId: 1, defaultId: 0,
    title: Q('Установка порта ' + P.name, 'Install port ' + P.name),
    message: Q('Куда установить порт?', 'Where to install the port?'),
    detail: Q('По умолчанию — рядом с папкой игры:\n' + def, 'Default location, next to the game folder:\n' + def),
    buttons: [Q('Установить сюда', 'Install here'), Q('Выбрать другую папку', 'Choose another folder')]
  });
  if (res.response === 0) return def;
  const pick = await dialog.showOpenDialog(win, {
    properties: ['openDirectory', 'createDirectory'],
    title: Q('Выберите папку для порта ' + P.name, 'Choose a folder for port ' + P.name),
    defaultPath: def, buttonLabel: Q('Установить сюда', 'Install here')
  });
  return !pick.canceled && pick.filePaths[0] ? pick.filePaths[0] : null;
}

// Установка порта из встроенного архива/папки (P.file или P.pkg) рядом с игрой: ..\LarpCity
const portInstallRun = async (d, customDir) => {
  const why = d ? gameCheck(d) : '';   // без папки игры проверять нечего: larp спросит место установки сам
  if (why) return { ok: false, msg: why };
  if (portBusy) return { ok: false, msg: 'уже идёт установка' };
  const P = portOf(); if (P.bundle) return { ok: true, msg: 'Port 2.0 уже встроен в лаунчер' };
  if (!P.launch && !P.pkg && !P.file) return { ok: false, msg: 'порт ' + P.name + ' ещё не настроен в main.js (PORTS)' };
  portBusy = true;
  // Папка игры: из аргумента; если не пришла — берём сохранённую рядом с игрой (near_dir),
  // иначе game-dir.txt запишется словом 'null' и порт потом сам не найдёт игру.
  const gd = (d && resolveGameDir(d)) || nearDir() || '';
  let targetDir = customDir;
  
  // Если нет архива и пользователь хочет выбрать папку вручную
  if (!targetDir && P.file === '') {
    try { targetDir = await choosePortDir(gd, P); } 
    catch(e) { throw new Error(Q('Ошибка выбора папки', 'Folder selection error')); }
  }
  
  // Если не выбран - используем стандартную позицию рядом с игрой
  if (!targetDir) targetDir = path.join(path.dirname(gd), P.dir);
  
  console.log('[Установка] Порт в:', targetDir);
  const work = path.join(path.dirname(targetDir), '.star-port-work'), pd = targetDir;   // рабочая папка на том же диске: перенос в конце мгновенный
  try {
    fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
    let root = '';
    if (P.pkg) {
      // Готовая папка порта внутри лаунчера: копируем как есть, без распаковки.
      const src = portPkgOf(P);
      if (!fs.existsSync(src)) throw new Error('файлы порта ' + P.name + ' не найдены внутри лаунчера — переустановите лаунчер');
      pSend('Копируем порт ' + P.name, 5);
      root = path.join(work, 'x');
      await starStreamCopy(src, root, p => pSend('Копируем порт ' + P.name, 5 + p / 100 * 88));
    } else {
      const zip = path.join(work, P.file); let hash = '';
      if (P.url) {
        pSend('Скачиваем порт ' + P.name, 0);
        const drv = P.altUrl && !/YOUR_LINK/i.test(P.altUrl) ? P.altUrl : '';   // основной источник: Google Drive — незаметно для игрока
        let gotDrive = false;
        if (drv) { try { hash = await getFileGDrive(drv, zip, 'Скачиваем порт ' + P.name, 0, 55); gotDrive = true; } catch (e) {} }
        if (!gotDrive && P.url) { try { hash = await getFile(P.url, zip, 'Скачиваем порт ' + P.name, 0, 55); } catch (e) {} }   // резерв — тоже тихо, без текста источника
        if (!hash) throw new Error('не удалось скачать архив порта');
      }
      else {
        const src = portFileOf(P);
        if (!fs.existsSync(src)) throw new Error('нет файла порта: положите ' + P.file + ' в папку port-files или впишите url в PORTS');
        pSend('Подготовка', 2); fs.copyFileSync(src, zip);
        if (P.sha256) hash = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
      }
      if (P.sha256 && hash !== P.sha256.toLowerCase()) throw new Error('контрольная сумма архива не совпала');
      const a = P.url ? 55 : 5;
      pSend('Распаковываем', a); await extractZip(zip, path.join(work, 'x'), p => pSend('Распаковываем', a + p / 100 * (93 - a)));
      root = findRoot(path.join(work, 'x'), P.check[0] || P.launch); if (!root) throw new Error('в архиве нет ' + (P.check[0] || P.launch));
    }
    pSend('Устанавливаем', 94);
    // Настройки игрока, прогретый кэш и папку данных не теряем при переустановке
    for (const keep of ['cache', 'data', 'game-dir.txt', 'settings.ini', 'controls.ini', 'victory-settings.txt', 'bindings.ini', 'nvidia-sdk', 'amd-sdk', 'D3D12'])
      try { if (fs.existsSync(path.join(pd, keep)) && !fs.existsSync(path.join(root, keep))) fs.renameSync(path.join(pd, keep), path.join(root, keep)); } catch (e) {}
    fs.rmSync(pd, { recursive: true, force: true });
    try { fs.renameSync(root, pd); } catch (e) { fs.cpSync(root, pd, { recursive: true }); }
    try { if (gd) fs.writeFileSync(path.join(pd, 'game-dir.txt'), gd + '\r\n'); } catch (e) {}   // порт находит игру без вопросов
    for (const d2 of (P.dirs || [])) { try { fs.mkdirSync(path.join(pd, d2), { recursive: true }); } catch (e) {} }   // cache, data — порт ждёт их рядом с собой
    for (const f of portProbe(P)) if (!fs.existsSync(path.join(pd, f))) throw new Error('в порте нет ' + f);
    pSend('Готово', 100); return { ok: true, dir: pd };
  } catch (e) { return { ok: false, msg: String(e.message || e).slice(0, 220) }; }
  finally { portBusy = false; try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) {} }
};
ipcMain.handle('port:install', (_, d0, customDir) => portInstallRun(d0, customDir));
  
// Отдельная функция для установки с выбором папки (если нужно отдельно от обычного)
ipcMain.handle('port:installWithChoice', (_, id, d) => {
  const P = Object.values(PORTS).find(p => p.id === id);
  if (!P) return { ok: false, msg: 'Порт не найден' };
  activePort = id; stSet({ port: id });
  return portInstallRun(d || '', null); // null означает показать диалог выбора
});
// ---- настройки лаунчера → порт LarpCity: пишем в data\<ID>\settings.ini, который читает сам порт ----
// Разрешение, частота кадров и консоль выбираются в лаунчере и попадают в игру, а не только в Port 2.0.
function larpTitleDir(pd, gd) {
  const base = path.join(pd, 'data'); fs.mkdirSync(base, { recursive: true });
  // Папка с уже существующими настройками (её создаёт сам порт после первого запуска) — самый точный признак
  try { const ex = fs.readdirSync(base).find(n => /^[0-9A-F]{8}$/i.test(n) && fs.existsSync(path.join(base, n, 'settings.ini'))); if (ex) return path.join(base, ex); } catch (e) {}
  try { const ex = fs.readdirSync(base).find(n => /^[0-9A-F]{8}$/i.test(n)); if (ex) return path.join(base, ex); } catch (e) {}
  // Иначе берём ID из манифеста игры так же, как сам порт: <Game><TitleId>
  let id = '7952987A';
  try {
    const man = fs.readFileSync(path.join(gd, 'MicrosoftGame.config'), 'utf8');
    const m = man.match(/<TitleId>\s*([0-9A-Fa-f]{1,8})\s*<\/TitleId>/i);
    if (m) id = m[1].toUpperCase().padStart(8, '0');
  } catch (e) {}
  return path.join(base, id);
}
// Записать строки key = value в settings.ini, не трогая остальное (порт дописывает свои значения сам).
function iniMerge(file, pairs) {
  let L = []; try { L = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/); } catch (e) {}
  while (L.length && L[L.length - 1] === '') L.pop();
  for (const k of Object.keys(pairs)) {
    if (pairs[k] == null) continue;
    const i = L.findIndex(l => new RegExp('^\\s*' + k + '\\s*=', 'i').test(l));
    const line = k + ' = ' + pairs[k];
    if (i >= 0) L[i] = line; else L.push(line);
  }
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, L.join('\n') + '\n'); } catch (e) {}
}
// Значения настроек порта, как их понимает LarpCity (crates\larp-game\src\settings.rs): только они попадут в игру.
const LARP_RES = ['3840x2160', '5120x1440', '3440x1440', '3840x1200', '2560x1440', '1920x1080', '1664x936', '1280x720'];
const LARP_KEYS = ['language', 'resolution', 'frame_rate', 'upscaler', 'upscaler_mode', 'upscaler_sharpening', 'taa', 'texture_detail',
  'motion_blur', 'motion_blur_limit', 'first_person', 'vignette', 'film_grain', 'lens_flares', 'hud_scale', 'hud_placement',
  'frame_generation', 'frame_generator', 'reflex', 'nvapi_cvv', 'hdr', 'hdr_peak_nits', 'hdr_paper_white', 'gamma', 'exposure',
  'sync_interval', 'scaling_mode', 'weather_fix'];
// Допустимые значения каждого ключа — ровно те, что принимает порт; чужое значение он бы просто проигнорировал.
const LARP_CHOICES = {
  language: ['en', 'de', 'fr', 'pl', 'tr', 'zh-CN', 'zh-TW', 'es', 'pt-BR', 'ru', 'it'],
  resolution: LARP_RES,
  frame_rate: ['30', '40', '60'],
  upscaler: ['off', 'dlss', 'fsr', 'dittosr'],
  upscaler_mode: ['native', 'ultra quality', 'quality', 'balanced', 'performance', 'ultra performance'],
  upscaler_sharpening: ['off', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1'],
  taa: ['0', '1', '2'],
  texture_detail: ['full', '1 level down', '2 levels down'],
  motion_blur: ['on', 'off'],
  motion_blur_limit: ['4', '8', '12', '16', '24', '32'],
  first_person: ['on', 'off'],
  vignette: ['on', 'off'],
  film_grain: ['on', 'off'],
  lens_flares: ['on', 'off'],
  frame_generation: ['off', '2x', '3x', '4x', '5x', '6x'],
  frame_generator: ['dlss', 'fsr', 'mvfg', 'ditto'],
  reflex: ['off', 'on', 'boost'],
  nvapi_cvv: ['off', 'on'],
  hdr: ['off', 'on'],
  sync_interval: ['1', '2', '3', '4']
};
// Вызывается при запуске LarpCity и при сохранении настроек: игрок настраивает всё в лаунчере.
// Уже выбранное в самом порте (F10) не перетираем — дописываем только то, чего в settings.ini ещё нет.
function larpApplySettings(pd, gd, st) {
  const s = st || stGet();
  const file = path.join(larpTitleDir(pd, gd), 'settings.ini');
  const have = (() => { const o = {}; try { for (const l of fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) { const m = l.match(/^\s*([A-Za-z0-9_.\-]+)\s*=/); if (m) o[m[1].toLowerCase()] = 1; } } catch (e) {} return o; })();
  const pairs = {};
  if (!have.resolution && LARP_RES.includes(s.larp_res)) pairs.resolution = s.larp_res;
  if (!have.frame_rate) pairs.frame_rate = ['30', '40', '60'].includes(String(s.fps)) ? String(s.fps) : '60';  // Графика «как на консоли» — ничего не пишем; «максимум» — полная детализация текстур.
  if (!have.texture_detail && s.gfx === 'ultra') pairs.texture_detail = 'full';
  if (Object.keys(pairs).length) iniMerge(file, pairs);
}
ipcMain.handle('larp:apply', (_, d0) => {
  const gd = resolveGameDir(d0) || d0; if (!gd || gameCheck(gd)) return { ok: false };
  const pd = path.join(path.dirname(gd), 'LarpCity'); if (!fs.existsSync(pd)) return { ok: false };
  try { larpApplySettings(pd, gd); return { ok: true, file: path.join(larpTitleDir(pd, gd), 'settings.ini') }; } catch (e) { return { ok: false, msg: String(e.message || e).slice(0, 160) }; }
});
// Чтение настроек LarpCity для экрана лаунчера: settings.ini порта + корневой controls.ini
ipcMain.handle('larp:read', (_, d0) => {
  const gd = resolveGameDir(d0) || d0, pd = gd ? path.join(path.dirname(gd), 'LarpCity') : '';
  const out = { ok: true, ini: {}, dir: pd, exists: false };
  if (!pd || !fs.existsSync(pd)) return out;
  out.exists = true;
  const parse = f => { const o = {}; try { for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Za-z0-9_.\-]+)\s*=\s*(.*?)\s*$/); if (m) o[m[1].toLowerCase()] = m[2]; } } catch (e) {} return o; };
  out.ini = Object.assign(parse(path.join(pd, 'settings.ini')), parse(path.join(larpTitleDir(pd, gd), 'settings.ini')));
  out.controls = parse(path.join(pd, 'controls.ini'));
  return out;
});
// Запись одного пункта в settings.ini LarpCity (то же, что игрок сделал бы в F10)
ipcMain.handle('larp:set', (_, d0, k, v) => {
  k = String(k || '').toLowerCase();
  if (!/^[a-z0-9_]+$/.test(k) || !LARP_CHOICES[k]) return { ok: false };
  const val = String(v);
  if (!LARP_CHOICES[k].some(c => c.toLowerCase() === val.toLowerCase())) return { ok: false, msg: 'недопустимое значение' };
  const gd = resolveGameDir(d0) || d0, pd = gd ? path.join(path.dirname(gd), 'LarpCity') : '';
  if (!pd || !fs.existsSync(pd)) return { ok: false };
  try { iniMerge(path.join(larpTitleDir(pd, gd), 'settings.ini'), { [k]: val }); return { ok: true }; }
  catch (e) { return { ok: false, msg: String(e.message || e).slice(0, 120) }; }
});
// ---- «Добавить порт»: игрок скачал архив порта, лаунчер спрашивает, куда его поставить ----
// Куда ставить по умолчанию: папка-соседка папки игры, названная по имени порта.
const portPlaceNear = (g, name) => path.join(path.dirname(g), String(name || 'StarPort').replace(/[\\/:*?"<>|]/g, '').trim() || 'StarPort');
// Ждём, пока игрок выберет архив в диалоге: Загрузки открываются сразу, но путь можно взять любой.
const pickPortZip = async () => {
  const dl = app.getPath('downloads');
  const r = await dialog.showOpenDialog(win, {
    title: 'Star: выберите архив порта (скачанный .zip)', defaultPath: fs.existsSync(dl) ? dl : undefined,
    properties: ['openFile'], filters: [{ name: 'Архив порта', extensions: ['zip'] }]
  });
  return (!r.canceled && r.filePaths[0]) || '';
};
// Ядро установки из архива: распаковка во временную папку → поиск корня порта → перенос в выбранную папку.
async function portInstallFromZip(zip, gd, onStep, destDir, isLarp) {
  const step = onStep || (() => {});
  if (!zip || !fs.existsSync(zip)) return { ok: false, msg: 'архив не найден: ' + String(zip || '') };
  if (!/\.zip$/i.test(zip)) return { ok: false, msg: 'выберите архив .zip — например, скачанный с сайта порта' };
  const pd = destDir || portPlaceNear(gd, 'StarPort'), work = path.join(path.dirname(pd), '.star-port-work');
  try {
    fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
    step('Распаковываем архив', 8);
    const x = path.join(work, 'x');
    await extractZip(zip, x, p => step('Распаковываем архив', 8 + p / 100 * 80));
    step('Ищем файл запуска', 90);
    // В архивах лаунчеров LarpCity корень — папка с bin\larp.exe; в чужих сборках берём любую папку с .exe
    const larpExe = findFileNamed(x, 'larp.exe') || findFileNamed(x, 'victory.exe');
    let root = larpExe ? path.dirname(path.dirname(larpExe)) : null;
    if (!root) { const f = findLaunchFile(x, 4); root = f ? f.dir : null; }
    if (!root) throw new Error('в архиве нет исполняемого файла порта (bin\\larp.exe или .exe/.cmd запуска). Скачайте полную сборку порта, а не исходники.');
    step('Устанавливаем порт', 94);
    // Старые настройки игрока и закешированные папки не теряем при переустановке
    if (fs.existsSync(pd)) for (const keep of ['cache', 'data', 'game-dir.txt', 'settings.ini', 'controls.ini'])
      try { if (fs.existsSync(path.join(pd, keep)) && !fs.existsSync(path.join(root, keep))) fs.renameSync(path.join(pd, keep), path.join(root, keep)); } catch (e) {}
    fs.rmSync(pd, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(pd), { recursive: true });
    try { fs.renameSync(root, pd); } catch (e) { fs.cpSync(root, pd, { recursive: true }); }
    try { fs.writeFileSync(path.join(pd, 'game-dir.txt'), gd + '\r\n'); } catch (e) {}   // так порт находит игру без вопросов при запуске
    // Файл запуска ищем уже ВНУТРИ установленной папки — он нужен лаунчеру, чтобы играть без настроек.
    const exe = fs.existsSync(path.join(pd, 'bin', 'larp.exe')) ? 'bin\\larp.exe' : (findLaunchFile(pd, 3) || {}).exe;
    step('Готово', 100);
    return { ok: true, dir: pd, exe: exe ? (path.relative(pd, exe) || path.basename(exe)) : '', game: gd };
  } catch (e) { return { ok: false, msg: String((e && e.message) || e).slice(0, 240) }; }
  finally { try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) {} }
}
// Первый файл с заданным именем (без учёта регистра) в дереве — bin\larp.exe бывает глубоко в архиве
function findFileNamed(dir, name) {
  const want = String(name).toLowerCase(); let hit = null;
  const walk = (d, lv) => {
    if (hit || lv > 6 || !fs.existsSync(d)) return;
    let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of es) { if (hit) return; const p = path.join(d, e.name);
      if (e.isFile() && e.name.toLowerCase() === want) { hit = p; return; }
      if (e.isDirectory() && !CUST_SKIP.has(e.name.toLowerCase())) walk(p, lv + 1); }
  };
  walk(dir, 0); return hit;
}
// Куда поставить порт: спрашиваем ДО установки (рядом с игрой или своя папка), возвращаем путь.
async function askPortPlace(gd, name) {
  const near = portPlaceNear(gd, name || 'StarPort');
  const r = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Установить рядом с игрой', 'Выбрать другую папку…', 'Отмена'],
    defaultId: 0, cancelId: 2, noLink: true,
    title: 'Куда установить порт',
    message: 'Куда установить порт «' + String(name || 'StarPort') + '»?',
    detail: 'Рядом с игрой: ' + near + '\n\nИгра: ' + (gd || 'не выбрана')
  });
  if (r.response === 2) return { cancel: true };
  if (r.response === 0) return { dir: near };
  const p = await dialog.showOpenDialog(win, {
    properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Установить сюда',
    title: 'Выберите папку для установки порта', defaultPath: path.dirname(gd)
  });
  if (p.canceled || !p.filePaths[0]) return { cancel: true };
  // Выбранная папка = папка, ВНУТРИ которой появится папка порта (чтобы не засорять корень диска).
  return { dir: path.join(p.filePaths[0], String(name || 'StarPort').replace(/[\\/:*?"<>|]/g, '').trim() || 'StarPort') };
}
// Список портов для экрана «Добавить порт»: что можно поставить из архива и что уже стоит.
ipcMain.handle('port:catalog', () => {
  const out = [
    { id: 'custom', name: 'Другой порт', desc: 'Любой скачанный порт с .exe или .cmd запуском.', need: 'zip' }
  ];
  let cur = ''; try { const s = stGet(); if (s && s.custom_dir) cur = String(s.custom_dir); } catch (e) {}
  return { ok: true, list: out, custom: cur };
});
// «Добавить порт»: выбрать архив → выбрать папку установки → распаковать → найти файл запуска.
ipcMain.handle('port:addzip', async (_, d0, name0) => {
  const zip = await pickPortZip(); if (!zip) return { ok: false, cancel: true };
  const gd = resolveGameDir(d0) || d0;
  if (!gd || !fs.existsSync(path.join(gd, GAME_EXE))) return { ok: false, msg: 'Сначала выберите папку игры в настройках GTA — порт ставится рядом с ней.' };
  const name = String(name0 || 'StarPort');
  const place = await askPortPlace(gd, name);
  if (place.cancel) return { ok: false, cancel: true };
  portSinker = m => { try { gsend({ line: '⟳ ' + m }); } catch (e) {} };
  let out;
  try { out = await portInstallFromZip(zip, gd, (msg, pct) => { pSend(msg, pct); }, place.dir); }
  finally { portSinker = null; }
  if (!out.ok) return out;
  stSet({ custom_dir: out.dir, port: 'larp' });   // добавленный порт сразу становится активным
  return Object.assign({ ok: true, zip }, out);
});
// настройки встроенного порта (options.ini) и параметры запуска, сохранённые в settings.json
const bundleIni = n => path.join(bundleMain(), /^[A-Za-z0-9_.\-]+$/.test(String(n)) ? String(n) : 'options.ini');
ipcMain.handle('ini:read', (_, name) => { try { const f = bundleIni(name); if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8'); } catch (e) {} return null; });
ipcMain.handle('ini:write', (_, name, text) => { try { fs.writeFileSync(bundleIni(name), String(text).replace(/\r\n/g, '\n')); } catch (e) {} });
ipcMain.handle('settings:set', (_, o) => { stSet(o && typeof o === 'object' ? o : {}); return true; });
ipcMain.handle('settings:get', () => stGet());
// Установка Star Port рядом с игрой: копируем встроенный порт в папку «StarPort» внутри выбранной директории.
// Установка Star Port рядом с игрой: статус установки для плашки при запуске
// Копия идёт потоком по кусочкам с процентами — синхронный fs.cpSync подвешивал окно на копировании нескольких гигабайт.
function starCopyWalk(src, dst, list) {
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const p = path.join(src, e.name), rel = path.join(dst, e.name);
    if (e.isDirectory()) starCopyWalk(p, rel, list); else list.push({ from: p, to: rel });
  }
}
async function starStreamCopy(src, dst, onPct) {
  const list = []; starCopyWalk(src, dst, list);
  let total = 0; for (const f of list) { try { total += fs.statSync(f.from).size; } catch (e) {} }
  let done = 0; const CH = 8 * 1024 * 1024; const t0 = Date.now();
  for (const f of list) {
    if (f.from === f.to || !fs.existsSync(f.from)) continue;
    await new Promise((ok, no) => {
      try { fs.mkdirSync(path.dirname(f.to), { recursive: true }); } catch (e) { return no(e); }
      const rs = fs.createReadStream(f.from, { highWaterMark: CH }), ws = fs.createWriteStream(f.to);
      let fin = false;
      const bump = n => { done += n; try { const pc = Math.max(0, Math.min(99.4, total ? (done / total) * 100 : 0)); const rate = (Date.now() - t0) > 3000 ? done / (Date.now() - t0) : 0; const eta = rate > 0 ? Math.max(0, Math.round((total - done) / rate)) : 0; onPct(pc, eta); } catch (e) {} };
      rs.on('data', c => bump(c.length));
      rs.on('error', e => { if (!fin) { fin = true; try { ws.close(); } catch (_) {} no(e); } });
      ws.on('finish', () => { if (!fin) { fin = true; ok(); } });
      ws.on('error', e => { if (!fin) { fin = true; try { rs.destroy(); } catch (_) {} no(e); } });
      rs.pipe(ws);
    });
  }
}
let nearBusy = false;
ipcMain.handle('port:nearStatus', () => ({ ok: true, installed: !!nearDir(), dir: nearDir() }));
// Установка Star Port рядом с игрой: статус установки для плашки при запуске
// Копия идёт потоком по кусочкам с процентами — синхронный fs.cpSync подвешивал окно на копировании нескольких гигабайт.
ipcMain.handle('port:nearInstall', async (_, d) => {
  try {
    if (!d || !fs.existsSync(d)) return { ok: false, msg: 'папка не существует' };
    const g = resolveGameDir(d);
    if (!g) return { ok: false, msg: 'в этой папке нет папки с game_scarlett_master.exe — укажите папку, рядом с которой (или содержащую) лежит папка Game' };
    // Star Port всегда кладём РЯДОМ с папкой игры, а не внутрь неё:
    // даже если пользователь выбрал саму папку Game, ставим в её родителя
    const dest = path.join(path.dirname(g), 'StarPort');
    if (nearValid(dest)) { try { fs.writeFileSync(path.join(dest, 'game-dir.txt'), g + '\r\n'); } catch (e) {} stSet({ near_dir: dest }); return { ok: true, msg: 'Star Port уже установлен рядом с игрой' }; }
    if (nearBusy) return { ok: false, msg: 'Копирование Star Port уже идёт — подождите немного и попробуйте ещё раз.' };
    const src = bundleMain();
    if (!fs.existsSync(src)) return { ok: false, msg: 'Файлы Star Port не найдены внутри лаунчера — обновите лаунчер или переустановите его.' };
    nearBusy = true;
    try {
      try { if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true }); } catch (e) {}
      await starStreamCopy(src, dest, m => send('near-prog', { msg: 'Копирование Star Port', pct: m }));
      try { fs.writeFileSync(path.join(dest, 'game-dir.txt'), g + '\r\n'); } catch (e) {}
      stSet({ near_dir: dest });
      return { ok: true, msg: 'Star Port скопирован рядом с игрой' };
    } finally { nearBusy = false; }
  } catch (e) { return { ok: false, msg: String((e && e.message) || e).slice(0, 220) }; }
});

// «Скачать порт» — кнопка под «СКАЧАТЬ» на странице загрузки. Всегда VIctory, тот же поток с прогрессом и проверкой sha256.
// Скачивание порта с выбором папки и прогрессом
async function downloadPortWithProgress(url, destDir, progressCallback) {
  return new Promise((resolve, reject) => {
    const http = require('https');
    let downloaded = 0, total = 0, startTime = Date.now();
    
    https.get(url, { headers: { 'User-Agent': 'Star-Launcher/1.2' } }, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage || ''}`));
        return;
      }
      
      const contentLength = parseInt(res.headers['content-length'] || '0', 10);
      total = contentLength;
      const chunks = [];
      
      res.on('data', (chunk) => {
        chunks.push(chunk);
        downloaded += chunk.length;
        
        if (progressCallback && total > 0) {
          const pct = Math.floor((downloaded / total) * 100);
          const elapsed = (Date.now() - startTime) / 1000;
          const speed = downloaded / 1024 / elapsed; // KB/s
          const remaining = total > 0 ? (total - downloaded) / (speed * 1024 || 1) : 0; // seconds
          progressCallback({ pct, speed, remaining, downloaded, total });
        }
      });
      
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const destPath = path.join(destDir, 'larp-port.zip');
        fs.writeFileSync(destPath, buffer);
        resolve(destPath);
      });
    }).on('error', (err) => {
      reject(new Error(`Ошибка соединения: ${err.message}`));
    });
  });
}

ipcMain.handle('port:download', async (_, portId) => {
  try {
    const P = PORTS[portId];
    if (!P || !P.url) {
      return { ok: false, msg: `Порт ${portId} не имеет URL для скачивания` };
    }
    
    // Выбор папки для сохранения
    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory'],
      title: 'Выберите папку для скачивания',
      button1: 'Скачать сюда'
    });
    
    if (result.canceled || !result.filePaths[0]) {
      return { ok: false, cancel: true };
    }
    
    const destDir = result.filePaths[0];
    pSend('Скачиваем порт...', 0);
    
    // Прогресс в реальном времени
    let lastProgress = null;
    const progressCallback = (p) => {
      lastProgress = p;
      if (p.pct >= 1) { // Показываем прогресс с первого процента
        send('dl-progress', { 
          pct: p.pct, 
          speed: Math.floor(p.speed), 
          remaining: Math.max(0, Math.floor(p.remaining)),
          downloaded: p.downloaded,
          total: p.total
        });
      }
    };
    
    const zipPath = await downloadPortWithProgress(P.url, destDir, progressCallback);
    
    pSend('Распаковываем архив...', 0);
    
    // Распаковка во временную папку
    const tempDir = path.join(destDir, '.star-temp-' + Date.now());
    fs.mkdirSync(tempDir, { recursive: true });
    
    try {
      await extractZip(zipPath, tempDir);
      
      // Поиск корня порта (bin/larp.exe или victory.exe)
      let root = findFileNamed(tempDir, 'larp.exe') ? path.dirname(path.dirname(findFileNamed(tempDir, 'larp.exe'))) : null;
      if (!root) {
        const launchFile = findLaunchFile(tempDir, 3);
        root = launchFile ? launchFile.dir : null;
      }
      
      if (!root) {
        throw new Error('В архиве нет исполняемого файла порта (larp.exe или victory.exe)');
      }
      
      // Перемещение в целевую папку
      const finalPath = path.join(destDir, P.dir || portId);
      if (fs.existsSync(finalPath)) {
        fs.rmSync(finalPath, { recursive: true, force: true });
      }
      
      try {
        fs.renameSync(root, finalPath);
      } catch (e) {
        fs.cpSync(root, finalPath, { recursive: true });
      }
      
      // Очистка временных файлов
      fs.rmSync(tempDir, { recursive: true, force: true });
      fs.unlinkSync(zipPath);
      
      pSend('Готово', 100);
      
      return {
        ok: true,
        dir: finalPath,
        exe: findLaunchFile(finalPath, 2)?.exe || 'larp.exe'
      };
    } catch (e) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      throw e;
    }
    
  } catch (e) {
    pSend('Ошибка', 0);
    return { ok: false, msg: String(e.message || e).slice(0, 240) };
  }
});
// ---- запуск с экраном «Игра запускается»: вывод порта пишется в лог и показывается в лаунчере, ошибки понятны ----
const lstamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const lkeep = (dir, n) => { try { fs.readdirSync(dir).sort().slice(0, -n).forEach(f => fs.rmSync(path.join(dir, f), { force: true })); } catch (e) {} };
const gsend = m => send('game', m);
const hintFor = t => /cargo|rustc|rustup|link\.exe/i.test(t) ? 'Порт не собран: нужен target\\release\\victory.exe (или Rust и Visual Studio Build Tools).'
  : /game.?dir|game_scarlett|Test-GameDir|не найден[аы]? папк/i.test(t) ? 'Порт не нашёл папку игры. Выберите игру заново в настройках GTA.'
  : /D3D12Core|Agility|0x8007007E|DLL/i.test(t) ? 'Не хватает системных файлов (D3D12Core.dll, SDK). Проверьте интернет и запустите ещё раз: скрипт докачает их.'
  : /outofmemory|out of memory|0x8007000E|commit/i.test(t) ? 'Не хватает памяти. Увеличьте файл подкачки и включите «Экономию памяти».'
  : /Execution|policy|ExecutionPolicy/i.test(t) ? 'Windows блокирует запуск скриптов PowerShell. Запустите лаунчер от имени администратора или разрешите скрипты.'
  : 'Порт завершился с ошибкой. Откройте лог и пришлите его разработчику.';
let gameWatch = null;
// Окно игры на весь экран (Windows): фоновый скрипт ловит окно victory.exe и тянет его на границы основного экрана.
const FS_POWERSHELL = `Add-Type -AssemblyName System.Windows.Forms
$scr=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds
Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd,IntPtr after,int x,int y,int w,int h,uint flags);' -Name U32P -Namespace StarWin
$seen=$false; $deadline=(Get-Date).AddMinutes(15)
while ((Get-Date) -lt $deadline) {
  try {
    $procs = @(Get-CimInstance Win32_Process -Filter "name='victory.exe'" -ErrorAction SilentlyContinue)
    if ($procs.Count -gt 0) {
      $seen=$true
      foreach ($p in $procs) { try { $h=(Get-Process -Id $p.ProcessId).MainWindowHandle; if ($h -and $h -ne [IntPtr]::Zero) { [StarWin.U32P]::SetWindowPos($h,[IntPtr]::Zero,0,0,$scr.Width,$scr.Height,0x0010) } } catch {} }
    } elseif (-not $seen) { Start-Sleep -Milliseconds 700; continue }
    else { break }
  } catch {}
  foreach ($p in $procs) { try { $h=(Get-Process -Id $p.ProcessId).MainWindowHandle; if ($h -and $h -ne [IntPtr]::Zero) { [StarWin.U32P]::SetWindowPos($h,[IntPtr]::Zero,0,0,$scr.Width,$scr.Height,0) } } catch {} }
  Start-Sleep -Milliseconds 600
}
`;
function startFsWatcher(proc) {
  try {
    const f = path.join(app.getPath('temp'), 'star-fs-' + Date.now() + '.ps1');
    fs.writeFileSync(f, proc ? FS_POWERSHELL.split('victory.exe').join(proc) : FS_POWERSHELL);
    const c = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', f], { windowsHide: true, stdio: 'ignore' });
    c.on('exit', () => { try { fs.rmSync(f, { force: true }); } catch (e) {} });
  } catch (e) {}
}
async function launchPort(d, mode) {
  const gd = resolveGameDir(d) || d;
  if (!fs.existsSync(path.join(gd, GAME_EXE))) return { ok: false, msg: 'в этой папке нет game_scarlett_master.exe — укажите папку, где лежит папка Game' }
  // свободный мир: переносим сюжетные паки (story-skip.txt != off), иначе карта закрыта миссиями
  try { if (storySkipOn()) storyStash(gd); } catch {};
  // Порт берём ровно один: выбранный игроком. Добавленный вручную лежит в PORTS-подобном объекте
  // с собственной папкой, поэтому он больше не перебивает выбор и не ломает карточки портов.
  const P = portOf();
  // Свой порт без bin\larp.exe (обычная сборка с .exe/.cmd) запускаем его собственным файлом.
  if (P.custom && P.launch) {
    const f = { exe: P.launch, dir: P.dir };
    return launchCustomPort(f, gd);
  }
  const appd = process.env.APPDATA ? path.join(process.env.APPDATA, 'StarProject') : null;
  if (P.bundle && appd && !fs.existsSync(path.join(appd, 'cache-dir.txt'))) {   // кэш шейдеров: отдельная папка без вопросов о месте хранения
    try { fs.mkdirSync(path.join(appd, 'cache'), { recursive: true }); fs.writeFileSync(path.join(appd, 'cache-dir.txt'), path.join(appd, 'cache')); } catch (e) {}
  }
  // ускоренный запуск игры: 'shader_wait = full' → skip. Идемпотентно: если уже skip — не трогаем
  try { const iniPath = bundleIni('options.ini'); if (iniPath && fs.existsSync(iniPath)) { let t2 = fs.readFileSync(iniPath, 'utf8').split('\n'), hit = false; for (let i = 0; i < t2.length; i++) { const m = t2[i].match(/^shader_wait\s*=\s*(.+?)\s*$/i); if (m && m[1].trim().toLowerCase() !== 'skip') { t2[i] = 'shader_wait = skip'; hit = true; break; } } if (hit) fs.writeFileSync(iniPath, t2.join('\n')); } } catch (e) {}
  const pd = portDirFor(gd, P);   // порт всегда рядом с папкой игры (или в своей папке, если добавлен вручную)
  if (!P.custom && !P.bundle && !portValid(P, pd)) {
    gsend({ phase: 'start' });   // порт не установлен: ставим тихонько в фоне — без плашки скачивания
    portSinker = m => { try { gsend({ line: '⟳ ' + m }); } catch (e) {} };
    let r;
    try { r = await portInstallRun(d); } finally { portSinker = null; }
    if (!r || !r.ok) { gsend({ phase: 'exit', error: true, hint: (r && r.msg ? String(r.msg).slice(0, 220) : 'Не удалось установить порт') + '. Проверьте интернет и попробуйте ещё раз.' }); return { ok: false, msg: (r && r.msg) || 'Порт не установлен' }; }
    if (!portValid(P, pd)) { gsend({ phase: 'exit', error: true, hint: 'В порте нет файла запуска ' + portProbe(P).join(', ') }); return { ok: false, msg: 'Порт не установлен' }; }
  }
  if (P.menu && !fs.existsSync(path.join(pd, 'target', 'release', 'victory.exe'))) {
    let cargo = true; try { require('child_process').execFileSync(process.platform === 'win32' ? 'where' : 'which', ['cargo'], { stdio: 'ignore' }); } catch (e) { cargo = false; }
    if (!cargo) return { ok: false, msg: hintFor('cargo') };
  }
  const n = /^[1-6]$/.test(String(mode)) ? String(mode) : '1';
  try {
    const env = { ...process.env, VICTORY_GAME_DIR: gd, GAME_DIR: gd };
    if (P.menu) fs.writeFileSync(path.join(pd, 'game_dir.txt'), gd + '\r\n');
    const logs = path.join(app.getPath('documents'), 'Star', 'logs'); fs.mkdirSync(logs, { recursive: true }); lkeep(logs, 9);
    const logf = path.join(logs, 'launch-' + lstamp() + '.log'), lg = fs.createWriteStream(logf);
    const isCmd = /\.(cmd|bat)$/i.test(P.launch);
    let c;
    if (P.bundle) {
      // встроенный порт: game-dir.txt для launch.ps1; сразу в игру — без меню Xbox/разрешений и запросов админа
      try { fs.writeFileSync(path.join(pd, 'game-dir.txt'), gd + '\r\n'); } catch (e) {}
      const s = stGet();
      // Список разрешений встроенного порта: те же значения, что в настройках лаунчера (RES в index.html).
      const RES = LARP_RES;
      const ri = Number.isFinite(+s.res) ? +s.res : RES.indexOf('1920x1080');   // нет настройки → 1920×1080
      const resv = RES[Math.max(0, Math.min(ri, RES.length - 1))];   // s.res — индекс в списке (выбирается в настройках)
      const ps = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(pd, 'bin', 'launch.ps1'), '-Resolution', resv];
      if (String(s.xbox).toLowerCase() === 's') ps.push('-SeriesS');   // Series S вместо Series X — в настройках
      c = spawn('powershell.exe', ps, { cwd: pd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } else if (P.build) {
      // Порт со своей моделью запуска (LarpCity): exe + аргументы + переменные окружения, БЕЗ cmd — консоль не мигает.
      larpApplySettings(pd, gd);   // настройки из лаунчера → settings.ini порта, до старта игры
      const sp = P.build({ pd, gd, st: stGet() });
      try { fs.writeFileSync(path.join(pd, 'game-dir.txt'), gd + '\r\n'); } catch (e) {}
      c = spawn(sp.exe, sp.args, { cwd: sp.cwd || pd, env: { ...env, ...(sp.env || {}) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } else if (isCmd) {
      c = spawn('cmd.exe', ['/c', P.launch].concat(P.menu ? [n] : []), { cwd: pd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } else {
      c = spawn(path.join(pd, P.launch), [], { cwd: pd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    }
    const tail = [], t0 = Date.now(); let seen = false, buf = '', lastAct = t0; let pendLine = null, pLast = 0;
    const feed = b => { lg.write(b); buf += b.toString(); const ls = buf.split(/\r?\n/); buf = ls.pop(); for (const l of ls) { if (!l.trim()) continue; tail.push(l.slice(0, 200)); if (tail.length > 30) tail.shift(); lastAct = Date.now(); const s2 = l.trim(); pendLine = s2; if (Date.now() - pLast > 140) { pLast = Date.now(); if (pendLine) { gsend({ line: pendLine }); pendLine = null; } } } };
    c.stdout.on('data', feed); c.stderr.on('data', feed);
    // Процессы, у которых появится окно игры: сам порт и процесс игры.
    let sentWait = false;
    gameWatch = watchWindow([P.win || (P.bundle ? 'starproject.exe' : 'victory.exe'), GAME_EXE], t0, () => {
      seen = true; gsend({ phase: 'window' }); try { win.minimize(); } catch (e) {}
    }, { every: 500, need: 1200, limit: 120000 });
    // Сторож: порт упал или завис без вывода — экран запуска не должен висеть вечно.
    const guard = setInterval(() => {
      if (seen) { clearInterval(guard); return; }
      if (!sentWait && Date.now() - t0 > 25000) { sentWait = true; gsend({ line: 'Порт ещё запускается — подождите…' }); }
      if ((c.exitCode !== null || c.signalCode) && Date.now() - t0 > 4000) {
        clearInterval(guard); try { gameWatch.stop(); } catch (e) {}
        gsend({ phase: 'exit', error: true, hint: 'Порт закрылся сразу после запуска. Откройте «Логи».' });
        return;
      }
      if (Date.now() - t0 > 90000 && Date.now() - lastAct > 180000) {
        clearInterval(guard); try { gameWatch.stop(); } catch (e) {} try { c.kill(); } catch (e) {}
        gsend({ phase: 'exit', error: true, hint: 'Порт не смог запуститься. Откройте «Логи» и попробуйте ещё раз.' });
      }
    }, 1000);
    const fsOn = P.bundle ? stGet().fullscreen !== false : true;   // «во весь экран» можно выключить в настройках GTA
    if (P.fs && process.platform === 'win32' && fsOn) startFsWatcher(P.bundle ? (P.win || 'starproject.exe') : undefined);   // окно игры → на весь экран
    c.on('error', e => { clearInterval(guard); try { gameWatch.stop(); } catch (_) {} gsend({ phase: 'exit', error: true, hint: 'Не удалось запустить файл порта: ' + e.message, tail: tail.slice(-12) }); });
    c.on('close', code => {
      clearInterval(guard); try { gameWatch.stop(); } catch (e) {} lg.end();
      const bad = code !== 0 && !seen;
      if (!bad && pd) try { fs.writeFileSync(path.join(pd, '.warmed'), new Date().toISOString()); } catch (e) {}   // первый успешный запуск: шейдеры прогреты больше не требуется
      gsend({ phase: 'exit', code, error: bad, tail: tail.slice(-12), hint: bad ? hintFor(tail.join('\n')) : '', log: logf, secs: Math.round((Date.now() - t0) / 1000) });
      try { if (bad && win) { if (win.isMinimized()) win.restore(); win.show(); } } catch (e) {}   // при ошибке возвращаем лаунчер, иначе он остаётся свёрнутым в тени игры
    });
    gsend({ phase: 'start' });
    return { ok: true };
  } catch (e) { return { ok: false, msg: String(e.message || e) }; }
}
ipcMain.handle('port:run', async (_, d, mode) => { try { return await launchPort(d, mode); } catch (e) { return { ok: false, msg: String((e && e.message) || e).slice(0, 200) }; } });
ipcMain.handle('port:restart', async (_, d, mode) => {   // «Сохранить и перезапустить игру»
  const tname = portOf().win || (portOf().bundle ? 'starproject.exe' : 'victory.exe');
  await new Promise(r => execFile('taskkill', ['/IM', tname, '/F'], { windowsHide: true }, () => r()));
  await nap(1200); try { return await launchPort(d, mode); } catch (e) { return { ok: false, msg: String((e && e.message) || e).slice(0, 200) }; }
});
ipcMain.on('launch:logs', () => { const l = path.join(app.getPath('documents'), 'Star', 'logs'); try { fs.mkdirSync(l, { recursive: true }); } catch (e) {} shell.openPath(l); });
// Прогрузка шейдеров: victory.exe warm (список шейдеров пишется во время игры).
ipcMain.handle('port:warm', (_, d, nv) => new Promise(res => {
  if (portOf() && portOf().bundle) return res({ ok: true });
  const pd = portDirOf(d), exe = path.join(pd, 'target', 'release', 'victory.exe');
  if (gameCheck(d) || !fs.existsSync(exe)) return res({ ok: false, msg: 'нет target\\release\\victory.exe: сначала запустите игру один раз' });
  const env = { ...process.env, VICTORY_GAME_DIR: d }; if (nv) env.VICTORY_HOST_WAVE = '32';
  const c = spawn(exe, ['warm'], { cwd: pd, env, windowsHide: true });
  let last = ''; const feed = b => b.toString().split(/\r?\n/).filter(Boolean).forEach(l => { last = l.slice(0, 160); pSend(last); });
  c.stdout.on('data', feed); c.stderr.on('data', feed);
  c.on('error', e => res({ ok: false, msg: String(e.message) })); c.on('close', code => res({ ok: code === 0, msg: last }));
}));
ipcMain.handle('port:fsr', (_, d) => {
  const pd = portDirOf(d); if (!fs.existsSync(path.join(pd, 'Get-AMD-FSR.cmd'))) return false;
  try { spawn('cmd.exe', ['/c', `start "FSR 3" /D "${pd}" cmd /c Get-AMD-FSR.cmd`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).unref(); return true; } catch (e) { return false; }
});
ipcMain.on('port:logs', () => { const l = path.join(app.getPath('documents'), 'Star', 'logs'); try { fs.mkdirSync(l, { recursive: true }); } catch (e) {} shell.openPath(l); });
// ---- сохранения игры: экспорт в папку StarSaves рядом с игрой и импорт оттуда (как пункты F1-меню) ----
// Игра StarProject хранит сохранения в %APPDATA%\StarProject\data (env STARPROJECT_DATA_DIR в launch.ps1).
// Старый путь victory\data — только запасной вариант для не-port-сборок.
const dataDir = () => {
  const cands = [
    process.env.VICTORY_DATA_DIR,
    process.env.STARPROJECT_DATA_DIR,
    path.join(app.getPath('appData'), 'StarProject', 'data'),
    process.env.VICTORY_HOME ? path.join(process.env.VICTORY_HOME, 'data') : null,
    path.join(process.env.LOCALAPPDATA || '', 'victory', 'data')
  ].filter(Boolean);
  for (const c of cands) { try { if (fs.existsSync(c) && fs.readdirSync(c).length) return c; } catch (e) {} }
  return cands[0];
};
const savesDir = d => path.join(path.dirname(d), 'StarSaves'), stampS = () => new Date().toISOString().replace(/[:.]/g, '-');
ipcMain.handle('save:export', (_, d) => {
  try { const src = dataDir(); if (!fs.existsSync(src)) return { ok: false, code: 'none' }; const dest = path.join(savesDir(d), stampS()); fs.mkdirSync(dest, { recursive: true }); fs.cpSync(src, dest, { recursive: true }); return { ok: true, dest }; } catch (e) { return { ok: false, code: 'err' }; }
});
ipcMain.handle('save:list', (_, d) => { try { return fs.readdirSync(savesDir(d), { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('_')).map(e => e.name).sort().reverse(); } catch (e) { return []; } });
ipcMain.handle('save:import', (_, d, name) => {
  try {
    if (!/^[\w.\- ]+$/.test(name) || name.startsWith('.')) return false;
    const src = path.join(savesDir(d), name), dst = dataDir(); if (!fs.existsSync(src)) return false;
    if (fs.existsSync(dst)) { const bk = path.join(savesDir(d), '_backup-' + stampS()); fs.mkdirSync(bk, { recursive: true }); fs.cpSync(dst, bk, { recursive: true }); }   // текущие сохранения не теряются
    fs.mkdirSync(dst, { recursive: true }); fs.cpSync(src, dst, { recursive: true, force: true }); return true;
  } catch (e) { return false; }
});
// ---- настройки (victory-settings.txt): тот же файл, что пишет F1-меню в игре ----
const cfgPath = d => path.join(portDirOf(d), 'victory-settings.txt');
ipcMain.handle('cfg:read', (_, d) => {
  const vals = {};
  try { fs.readFileSync(cfgPath(d), 'utf8').split(/\r?\n/).forEach(l => { const m = l.match(/^\s*(VICTORY_[A-Z0-9_]+)\s*=(.*)$/); if (m) vals[m[1]] = m[2].trim(); }); } catch (e) {}
  return { vals, file: cfgPath(d) };
});
ipcMain.handle('cfg:write', (_, d, o) => {
  try {
    const f = cfgPath(d); let L = [];
    try { L = fs.readFileSync(f, 'utf8').split(/\r?\n/); } catch (e) {}
    while (L.length && L[L.length - 1] === '') L.pop();
    for (const k of Object.keys(o)) {
      if (!/^VICTORY_[A-Z0-9_]+$/.test(k)) continue;
      const i = L.findIndex(l => new RegExp('^\\s*' + k + '\\s*=').test(l));
      if (o[k] === null) { if (i >= 0) L.splice(i, 1); } else if (i >= 0) L[i] = k + '=' + o[k]; else L.push(k + '=' + o[k]);
    }
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, L.join('\r\n') + '\r\n'); return true;
  } catch (e) { return false; }
});
ipcMain.handle('cfg:reset', (_, d) => { try { fs.mkdirSync(path.dirname(cfgPath(d)), { recursive: true }); fs.writeFileSync(cfgPath(d), ''); return true; } catch (e) { return false; } });
// Универсальные KEY=VALUE для «своих» портов: o === null → прочитать весь файл, o = объект → записать/удалить (null-значение удаляет строку)
ipcMain.handle('pkv', (_, d, file, o) => { try { const p = path.join(portDirOf(d), String(file || '')); if (!p || fs.statSync(p).isDirectory()) return false;
  if (o === undefined || o === null) { const r = {}; try { fs.readFileSync(p,'utf8').split(/\r?\n/).forEach(l => { const mm=l.match(/^\s*([A-Za-z0-9_.]+)\s*=\s*(.*?)\s*$/); if(mm)r[mm[1]]=mm[2]; }); }catch(e){} return r; }
  let L = []; try { L = fs.readFileSync(p,'utf8').split(/\r?\n/); }catch(e){} while(L.length&&L[L.length-1]==='')L.pop();
  const esc=r=>r.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  for(const k of Object.keys(o)){ const i=L.findIndex(l=>new RegExp('^\\s*'+esc(k)+'\\s*=').test(l));
   if(o[k]===null){ if(i>=0)L.splice(i,1); } else if(i>=0){ L[i]=k+'='+o[k]; } else L.push(k+'='+o[k]); }
  fs.mkdirSync(path.dirname(p),{recursive:true}); fs.writeFileSync(p,L.join('\r\n')+'\r\n'); return true; } catch(e){ return false; } });
// ---- Настройки StarProject (F10): %APPDATA%\StarProject\data\<id>\settings.ini, куда игра пишет меню F10 ----
function starprojectSettings(){ const root = path.join(app.getPath('appData'), 'StarProject', 'data'); let best = null, bm = 0;
  try{ if(!fs.existsSync(root)) return null; for(const d of fs.readdirSync(root)){ const dir = path.join(root, d);
    try{ if(fs.statSync(dir).isDirectory()){ for(const f of fs.readdirSync(dir)){ const fp = path.join(dir, f);
      try{ if(/^settings\.ini$/i.test(f) && fs.statSync(fp).isFile()){ const mt = fs.statSync(fp).mtimeMs; if(!best || mt > bm){ best = fp; bm = mt; } } }catch(e2){} } }
    } catch(e3){} } } catch(e){} return best; }
function spParse(t){ const secs = []; let cur = null;
  String(t).split(/\r?\n/).forEach(l => {
    const h = l.match(/^\s*\[([^\]]+)\]\s*$/); if(h){ cur = { sec: h[1].trim(), keys: [] }; secs.push(cur); return; }
    const kv = l.match(/^\s*([A-Za-z0-9_.]+)\s*=\s*(.*?)\s*$/); if(kv && cur) cur.keys.push({ k: kv[1], v: (kv[2]||'').trim() });
  }); return secs; }
ipcMain.handle('sp:get', () => { const p = starprojectSettings(); if(!p) return { ok: false };
  try{ return { ok: true, file: p, secs: spParse(fs.readFileSync(p, 'utf8')) }; }catch(e){ return { ok: false, error: String((e && e.message) || e).slice(0,120) }; } });
ipcMain.handle('sp:set', (_, key, value) => { try{ const p = starprojectSettings(); if(!p) return { ok: false, error: 'settings.ini не найдена' };
  const L = fs.readFileSync(p, 'utf8').split(/\r?\n/); while(L.length && L[L.length-1] === '') L.pop();
  const esc = s => String(s).replace(/[.*+?^${}()|[\\]/g, '\\$&');
  let i = L.findIndex(l => new RegExp('^\s*' + esc(key) + '\s*=').test(l));
  if(i >= 0) L[i] = key + '=' + value; else L.push(key + '=' + value);
  fs.writeFileSync(p, L.join('\r\n') + '\r\n'); return { ok: true }; } catch(e){ return { ok: false, error: String((e && e.message) || e).slice(0,120) }; } });
// Авто настройки: одна запись сразу всех ключей в settings.ini (как sp:set, но пакетом).
ipcMain.handle('sp:auto', (_, keys) => { try{ const p = starprojectSettings(); if(!p) return { ok:false, error:'settings.ini не найдена' };
  const NL = String.fromCharCode(10), CR = String.fromCharCode(13);
  let L = fs.readFileSync(p, 'utf8').split(NL).map(x => x.trimEnd()); while(L.length && L[L.length-1] === '') L.pop();
  let n = 0;
  for(const [k, val] of Object.entries(keys || {})){
    if(typeof k !== 'string' || k.length < 1 || k.length > 64 || !/^[A-Za-z0-9_. -]+$/.test(k)) continue;
    const i = L.findIndex(l => { const q = l.split('='); return q.length > 1 && q[0].trim() === k; });
    if(i >= 0){ L[i] = k + '=' + String(val); } else { L.push(k + '=' + String(val)); }
    n++;
  }
  const sep = CR + NL;
  fs.writeFileSync(p, L.join(sep) + sep); return { ok:true, count:n }; } catch(e){ return { ok:false, error: String((e && e.message) || e).slice(0,120) }; } });

// ---- управление (bindings.ini) ----
const stFile = () => path.join(app.getPath('userData'), 'star-launcher.json');
const stGet = () => { try { return JSON.parse(fs.readFileSync(stFile(), 'utf8')); } catch (e) { return {}; } };
const stSet = o => { try { fs.writeFileSync(stFile(), JSON.stringify({ ...stGet(), ...o })); } catch (e) {} };
const BIND_DEFAULT = ['# Edit while the game is closed, or save for your next launch.', '# Multiple keys for one button are separated by commas. Mouse1 = left, Mouse2 = right.',
  '# A-Z, 0-9, named keys below, or Windows virtual key codes such as 0xA2.', '# Sensitivity is stick deflection per cursor pixel over an 8 ms polling interval.',
  'Sensitivity = 0.135', 'MoveUp = W', 'MoveDown = S', 'MoveLeft = A', 'MoveRight = D', 'RT = Mouse1', 'LT = Mouse2', 'A = Shift, Enter', 'B = R, Backspace', 'X = Space', 'Y = F',
  'LB = Tab', 'RB = Q', 'LS = Ctrl', 'RS = Mouse3', 'Menu = Esc', 'View = V', 'DpadUp = Up', 'DpadDown = Down', 'DpadLeft = Left', 'DpadRight = Right'].join('\r\n') + '\r\n';
// Где порт читает bindings.ini, в присланных файлах не указано: ищем рядом с портом и в %LOCALAPPDATA%\victory, иначе создаём там.
function bindFile(d) {
  if (portOf() && portOf().bundle) { const b = typeof bundleMain === 'function' ? bundleMain() : ''; return path.join(b || '', 'bin', 'bindings.ini'); }
  const la = process.env.LOCALAPPDATA || '', pd = portDirOf(d);
  if (portOf().bundle) return path.join(pd, 'bin', 'bindings.ini');   // встроенный порт читает бинды из binindings.ini
  const c = [stGet().bindFile, path.join(pd, 'bindings.ini'), path.join(pd, 'target', 'release', 'bindings.ini'), path.join(la, 'victory', 'bindings.ini'), path.join(d, 'bindings.ini')].filter(Boolean);
  return c.find(f => fs.existsSync(f)) || path.join(la, 'victory', 'bindings.ini');
}
function bindRead(d) {
  const f = bindFile(d);
  if (!fs.existsSync(f)) { try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, BIND_DEFAULT); } catch (e) {} }
  const vals = {};
  try { fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach(l => { if (l.trim().startsWith('#')) return; const m = l.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/); if (m) vals[m[1]] = m[2]; }); } catch (e) {}
  return { file: f, vals };
}
// Сканирование настроек порта: настройки лежат в любых *.ini/*.cfg внутри папки порта, не только в пяти известных именах.
// Служебные/кэш-папки пропускаем; записи сразу содержат текущие значения — UI делает лишних чтений ноль.
const CFG_SCAN_SKIP = new Set(['cache','data','saves','logs','temp','tmp','.git','.github','node_modules','__macosx','backups','shaders','dlss','fsr','shader-replace']);
const CFG_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.\-]*\s*=\s*(.*)$/;
function cfgScan(dir, depth) {
  const found = new Map(); let files = 0;
  const walk = (d, lv) => {
    if (files >= 10 || !d || !fs.existsSync(d)) return;
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      if (files >= 10) break;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { const nlow = e.name.toLowerCase(); const isJunkDir = /^(cargo|target|node_modules|.git|.vs|build|dist|temp|tmp)$/i.test(nlow) || /_(src|crates|apps)/.test(nlow); if (!CFG_SCAN_SKIP.has(nlow) && !isJunkDir && lv < 3) walk(p, lv + 1); continue; }
      const ext = path.extname(e.name).toLowerCase();
      const isKnown = /^(settings\.ini|options\.ini|victory-settings\.txt|launcher-cfg\.ini|gameconfig\.cfg)$/i.test(e.name);
      const isGen = (ext === '.ini' || ext === '.cfg' || ext === '.txt') && lv <= 2;
      // служебные файлы — не настройки игры
      if(/^(bindings|.*-ui)\.(ini)$/i.test(e.name) || /^extra-env\.txt$/i.test(e.name)) continue;
      if (!isKnown && !isGen) continue;
      let st; try { st = fs.statSync(p); } catch (e) { continue; }
      if (!st.isFile() || st.size > 2 * 1024 * 1024) continue;
      const rel = path.relative(dir, p).split(path.sep).join('/');
      let txt; try { txt = fs.readFileSync(p, 'utf8'); } catch (e) { continue; }
      const entries = [];
      for (const line of txt.split(/\r?\n/)) {
        const m = CFG_NAME_RE.exec(line);
        if (m && entries.length < 80) entries.push({ key: m[1].trim(), value: (m[2] || '').trim() });
      }
      if (entries.length) { files++; found.set(rel, { score: isKnown ? 0 : 1, file: rel, entries }); }
    }
  };
  walk(dir, 0);
  const list = [...found.values()].sort((a, b) => a.score - b.score);
  const keys = []; for (const f of list) for (const e of f.entries) keys.push({ file: f.file, key: e.key, value: e.value });
  return { type: 'generic', keys, files: list.map(f => f.file) };
}
ipcMain.handle('port:schema', async (_, d) => { try { const dir = (typeof d === 'string' ? d : '') || ''; if (!dir || !fs.existsSync(dir)) return { type: 'victory', keys: [] }; return cfgScan(dir); } catch (e) { return { type: 'error', msg: String((e && e.message) || e).slice(0, 200) }; } });
ipcMain.handle('bind:read', (_, d) => bindRead(d));
ipcMain.handle('bind:write', (_, d, o) => {
  try {
    const f = bindRead(d).file; let L = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    while (L.length && L[L.length - 1] === '') L.pop();
    for (const k of Object.keys(o)) {
      if (!/^[A-Za-z0-9_]+$/.test(k)) continue;
      const i = L.findIndex(l => !l.trim().startsWith('#') && new RegExp('^\\s*' + k + '\\s*=').test(l)), line = k + ' = ' + o[k];
      if (i >= 0) L[i] = line; else L.push(line);
    }
    fs.writeFileSync(f, L.join('\r\n') + '\r\n'); return true;
  } catch (e) { return false; }
});
ipcMain.handle('bind:pick', async (_, d) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'INI', extensions: ['ini'] }] });
  if (r.canceled || !r.filePaths[0]) return null; stSet({ bindFile: r.filePaths[0] }); return bindRead(d);
});

// ====== УДАЛЕНИЕ (Star Launcher.exe --uninstall) ======
function createUninstall() {
  win = new BrowserWindow({ width: 620, height: 400, frame: false, transparent: true, resizable: false, show: false, backgroundColor: '#00000000',
    icon: path.join(__dirname, 'build', 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), autoplayPolicy: 'no-user-gesture-required' } });
  win.loadFile('uninstall.html'); win.once('ready-to-show', () => win.show());
}
ipcMain.handle('uninstall:run', async (_, o) => {
  const exe = process.execPath, dir = path.dirname(exe);
  if (path.basename(exe).toLowerCase() !== 'star launcher.exe') return false;   // защита: удаляем только установленную копию
  for (const f of [path.join(app.getPath('desktop'), 'Star RP.lnk'), path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Star RP.lnk')]) { try { fs.unlinkSync(f); } catch (e) {} }
  await new Promise(r => require('child_process').execFile('reg', ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\StarRP', '/f'], { windowsHide: true }, () => r()));
  if (o && o.data) { try { fs.rmSync(path.join(app.getPath('documents'), 'Star'), { recursive: true, force: true }); } catch (e) {} }
  // exe занят, пока процесс жив: папка удаляется отдельной командой через пару секунд после выхода
  spawn('cmd.exe', ['/c', `ping 127.0.0.1 -n 3 >nul & rmdir /s /q "${dir}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return true;
});
ipcMain.on('uninstall:close', () => app.quit());

// ====== ПИСЬМА С КОДОМ (EmailJS), запасной путь ======
ipcMain.handle('mail', async (_, body) => {
  try {
    const r = await fetch('https://api.emailjs.com/api/v1.0/email/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return r.ok;
  } catch (e) { return false; }
});

// ===== exe game_scarlett_master.exe: auto-search / manual select / warm marker =====
const EXE_SKIP = ['target', 'node_modules', '.git', 'System Volume Information', '$RECYCLE.BIN'];
function findExe(dir, depth) {
  if (depth > 6) return null;
  let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of ents) { const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (EXE_SKIP.some(n => e.name.toLowerCase().startsWith(n.toLowerCase()))) continue; const r = findExe(p, depth + 1); if (r) return r; }
    else if (/^game_scarlett_master/i.test(e.name)) return p; }
  return null;
}
ipcMain.handle('exe:auto', (_, d) => {
  let p = d && findExe(d, 0);
  const par = d ? path.dirname(d) : null; if (!p && par && /^[A-Za-z]:/.test(par)) p = findExe(par, 0);   // game papka ryadom s StarPort
  return p ? { path: p, dir: path.dirname(p) } : null;
});
ipcMain.handle('exe:pick', async () => {
  const r = await dialog.showOpenDialog({ title: 'game_scarlett_master.exe', filters: [{ name: '*.exe' }], properties: ['openFile'] });
  return !r.canceled ? r.filePaths[0] : null;
});
ipcMain.handle('port:warmdone', (_, d) => {
  const f = path.join(portDirOf(d), '.warmed');
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, new Date().toISOString()); } catch {}
  return { ok: true };
});

// ==== Свободный мир (пропуск сюжета) + защита от второго окна игры ====
const SPROJ = () => process.env.APPDATA ? path.join(process.env.APPDATA, 'StarProject') : null;
const STASH_DIR = () => { const a = SPROJ(); return a ? path.join(a, '_starport_stash') : ''; };
function storySkipOn() {  // по умолчанию ВКЛ; чтобы вернуть сюжет — писать "off" в %APPDATA%\StarProject\story-skip.txt
  try { const f = path.join(SPROJ(), 'story-skip.txt'); if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim().toLowerCase() !== 'off'; } catch {}
  return true;
}
function gameRunning() {
  try { const out = require('child_process').execSync('tasklist /FI "IMAGENAME eq game_scarlett_master.exe" /NH', { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    return /game_scarlett_master/i.test(out); } catch (e) { return false; }
}
function storyStash(gd) {  // переносим pack/story000* в тайник → запуск без сюжета, свободная карта
  const a = STASH_DIR(); if (!a || !gd) return [];
  const srcDir = path.join(gd, 'pack'); let moved = [];
  try { for (const name of fs.readdirSync(srcDir)) {
    if (!/^story000/i.test(name)) continue;
    const from = path.join(srcDir, name), to = path.join(a, 'story', name);
    try { fs.mkdirSync(path.dirname(to), { recursive: true }); if (fs.existsSync(from) && !fs.existsSync(to)) fs.renameSync(from, to); moved.push(name); } catch {}
  } } catch {}
  if (moved.length) { try { fs.writeFileSync(path.join(a, 'marker.txt'), String(Date.now())); fs.writeFileSync(path.join(a, 'game.txt'), gd); } catch {} }
  return moved;
}
function storyRestore() {  // возвращаем сюжетные паки обратно, когда игра закрыта
  const a = STASH_DIR(); if (!a || !fs.existsSync(a)) return false;
  let ok = false;
  try { let gd = ''; try { gd = fs.readFileSync(path.join(a, 'game.txt'), 'utf8').trim(); } catch {}
    const stDir = path.join(a, 'story');
    if (gd && fs.existsSync(stDir)) for (const name of fs.readdirSync(stDir)) {
      const from = path.join(stDir, name), to = path.join(gd, 'pack', name);
      try { if (!fs.existsSync(to)) { fs.renameSync(from, to); ok = true; } } catch {}
    }
    if (ok) { try { fs.rmSync(a, { recursive: true, force: true }); } catch {} }
  } catch {}
  return ok;
}

// ==== Multiplayer (rooms up to 5 people): mp-session.exe from port-files/mp-tool ====
const MP_DIR = () => path.join(app.getPath('appData'), 'StarProject', 'mp-tool');
// exe берём рядом с main.js (в обновлении это папка updates\vX.Y.Z со свежими port-files),
// а если там его нет (установленный лаунчер без обновления) — из resources рядом с app.asar.
const MP_EXE_SRC = () => {
  const local = path.join(__dirname, 'port-files', 'mp-tool', 'mp-session.exe');
  try { if (require('fs').existsSync(local)) return local; } catch (e) {}
  return path.join(app.isPackaged ? process.resourcesPath : __dirname, 'port-files', 'mp-tool', 'mp-session.exe');
};
let mpProc = null;

ipcMain.handle('mp:status', async () => {
  const fs2 = require('fs');
  try { mpEnsureExe(); } catch (e) {}
  const installed = fs2.existsSync(path.join(MP_DIR(), 'mp-session.exe'));
  let st = null;
  try { st = JSON.parse(fs2.readFileSync(path.join(MP_DIR(), 'state.json'), 'utf8')); } catch (e) {}
  if (st && Date.now() - (st.updated || 0) > 6000) st.status = 'offline'; // heartbeat expired => session already closed
  return { installed, state: st };
});

ipcMain.handle('mp:install', async () => {
  try {
    const fs2 = require('fs');
    const src = MP_EXE_SRC();
    if (!fs2.existsSync(src)) return { ok: false, error: 'File not found inside the launcher (update required)' };
    fs2.mkdirSync(MP_DIR(), { recursive: true });
    try { if (mpProc) mpProc.kill(); } catch {}
    mpProc = null;
    fs2.copyFileSync(src, path.join(MP_DIR(), 'mp-session.exe'));
    return { ok: true };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 150) }; }
});

// Прошлый запуск лаунчера мог оставить сироту mp-session.exe, которая держит порт
// («listen fail: ... адрес сокета» — это она). Убиваем до старта нового.
const mpKillOrphan = () => { try { require('child_process').execSync('taskkill /F /IM mp-session.exe >nul 2>&1', { stdio: 'ignore', windowsHide: true }); } catch (e) {} };

// Перед каждым запуском сессии гарантируем, что в MP_DIR лежит актуальный exe.
// Если старая сессия ещё работает или файл заблокирован системой — копия не пройдёт,
// поэтому убиваем процесс и пробуем снова. Так «комната для 2» больше никогда
// не откроется old-версией exe с max=5, а READY не запустит игру без гостей.
const mpEnsureExe = () => {
  try {
    const fsE = require('fs'), cryptoE = require('crypto');
    const s = MP_EXE_SRC(), d = path.join(MP_DIR(), 'mp-session.exe');
    if (!s || !fsE.existsSync(s)) return false;
    const sb = fsE.readFileSync(s);
    const sha = b => cryptoE.createHash('sha256').update(b).digest('hex');
    let db = null; try { if (fsE.existsSync(d)) db = fsE.readFileSync(d); } catch (e) {}
    if (db && db.length === sb.length && sha(sb) === sha(db)) return true; // уже актуальная версия
    fsE.mkdirSync(path.dirname(d), { recursive: true });
    for (let i = 0; i < 3; i++) {
      try { mpKillOrphan(); fsE.copyFileSync(s, d); } catch (e) {}
      if (!fsE.existsSync(d)) continue;
      try { if (sha(fsE.readFileSync(d)) === sha(sb)) return true; } catch (e) {}
    }
    return false;
  } catch (e) { return false; }
};

const mpSpawn = args => {
  const role = String((args && args[0]) || '');
  try {
    if (mpProc) { try { mpProc.kill(); } catch {} mpProc = null; }
    mpKillOrphan();
    mpEnsureExe();
    // Состояние прошлой сессии не должно ни блокировать запуск, ни показывать в UI мёртвую комнату
    const fsS0 = require('fs');
    ['state.json', 'role.txt'].forEach(f => { try { const p = path.join(MP_DIR(), f); if (fsS0.existsSync(p)) fsS0.unlinkSync(p); } catch (e) {} });
    const fsS = require('fs');
    // Помним собственную роль: если state.json ещё не написан (гонка старта),
    // кнопка «Готов» не запишет лишний готовность-файл и не потеряет готовность.
    if (role === 'host' || role === 'client') { try { fsS.mkdirSync(MP_DIR(), { recursive: true }); fsS.writeFileSync(path.join(MP_DIR(), 'role.txt'), role); } catch (e) {}
      // Старые флаг-готовности прошлой сессии не должны сразу «засчитывать» готовность
      ['host.ready.flag', 'client.ready.flag'].forEach(f => { try { const p = path.join(MP_DIR(), f); if (fsS.existsSync(p)) fsS.unlinkSync(p); } catch (e) {} });
    }
    const exe = path.join(MP_DIR(), 'mp-session.exe');
    if (!require('fs').existsSync(exe)) return null;
    mpProc = spawn(exe, args, { detached: true, stdio: 'ignore' });
    mpProc.unref();
    return mpProc.pid || null;
  } catch (e) { mpProc = null; return null; }
};

ipcMain.handle('mp:create', (_, room, port, avatarPath, maxPlayers, name) => {
  const r = String(room || '').trim().slice(0, 40) || 'Star Room';
  let p = parseInt(port) || 27015; if (p < 1024 || p > 65535) p = 27015;
  const hn = String(name || '').trim().slice(0, 24) || 'Игрок';
  const a = ['host', '--port', String(p), '--room', r, '--name', hn];
  const mx = Math.max(2, Math.min(5, parseInt(maxPlayers) || 5)); a.push('--max', String(mx));   // от 2 до 5: в одиночку комната не стартует
  const ap = String(avatarPath || '');
  try { if (ap && fs.existsSync(ap)) a.push('--avatarfile', ap); } catch {}
  const pid = mpSpawn(a);
  return new Promise(res => setTimeout(() => res({ ok: !!pid, pid }), 900));
});

ipcMain.handle('mp:join', (_, host, port, name, avatarPath) => {
  const h = String(host || '').trim().slice(0, 253);
  let p = parseInt(port) || 27015; if (p < 1024 || p > 65535) p = 27015;
  const n = String(name || '').trim().slice(0, 24) || 'Игрок';
  const a = ['client', '--host', h, '--port', String(p), '--name', n];
  const ap = String(avatarPath || '');
  try { if (ap && fs.existsSync(ap)) a.push('--avatarfile', ap); } catch {}
  const pid = mpSpawn(a);
  return new Promise(res => setTimeout(() => res({ ok: !!pid, pid }), 900));
});

// сохранить аватар игрока как сырые RGBA 32x32 (4096 байт) -> путь для --avatarfile
ipcMain.handle('mp:saveAvatar', (_, buf) => {
  try {
    const b = Buffer.from(buf || []);
    if (b.length !== 4096) return { ok: false, error: 'аватар: неверный размер ' + b.length };
    fs.mkdirSync(MP_DIR(), { recursive: true });
    fs.writeFileSync(path.join(MP_DIR(), 'avatar.bin'), b);
    return { ok: true, path: path.join(MP_DIR(), 'avatar.bin') };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});

// кнопка «Готов»: пишет/снимает ready.flag для роли текущей сессии (host/client)
ipcMain.handle('mp:ready', (_, on) => {
  let role = 'client';
  try { const r = fs.readFileSync(path.join(MP_DIR(), 'role.txt'), 'utf8').trim(); if (r === 'host' || r === 'client') role = r; } catch (e) {}
  try { const st = JSON.parse(fs.readFileSync(path.join(MP_DIR(), 'state.json'), 'utf8')); if (st && Date.now() - (st.updated || 0) < 60000 && st.mode) role = st.mode === 'host' ? 'host' : 'client'; } catch (e) {}
  const f = path.join(MP_DIR(), role + '.ready.flag');
  try {
    fs.mkdirSync(MP_DIR(), { recursive: true });
    if (on) fs.writeFileSync(f, '1'); else if (fs.existsSync(f)) fs.unlinkSync(f);
    return { ok: true, role };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});

// порт + IP машины для отображения в лобби («твой порт», Tailscale/LAN)
ipcMain.handle('mp:netinfo', () => {
  let port = 0;
  try { const st = JSON.parse(fs.readFileSync(path.join(MP_DIR(), 'state.json'), 'utf8')); if (st) port = st.port | 0; } catch (e) {}
  let ts = '', lan = '';
  try {
    const ifs = require('os').networkInterfaces();
    for (const n in ifs) for (const a of (ifs[n] || [])) {
      if (a.family === 'IPv4' && !a.internal) {
        if (/^100\./.test(a.address)) ts = a.address;
        else if (!lan) lan = a.address;
      }
    }
  } catch (e) {}
  return { port, tailscale: ts, lan };
});

// Автозапуск игры у ВСЕХ машин, когда сессия перешла в статус go.
// state.json пишет mp-session.exe на каждой машине; здесь следим и запускаем игру локально.
let mpLaunched = false, mpErrLogged = false;

// Папка с игрой для автозапуска. near_dir обычно указывает на StarPort,
// а game_scarlett_master.exe лежит в соседней папке Game — поэтому смотрим:
// 1) game-dir.txt рядом с портом (порт сам записал путь к игре),
// 2) саму папку и её родителей по дереву.
function autoGameDir() {
  const cands = [];
  for (const base of [customDir(), nearDir()].filter(Boolean)) {
    try { const t = path.join(base, 'game-dir.txt'); if (fs.existsSync(t)) { const g = fs.readFileSync(t, 'utf8').trim(); if (g) cands.push(g); } } catch (e) {}
    cands.push(base);
    let p = path.dirname(base), up = 0;
    while (p && p.length > 1 && up < 3) { cands.push(p); p = path.dirname(p); up++; }
  }
  for (const c of cands) {
    const g = resolveGameDir(c) || c;
    if (g && fs.existsSync(path.join(g, GAME_EXE))) return g;
  }
  return null;
}

// Ошибки автозапуска раньше молчали (console в установленной сборке не видно).
// Пишем их в StarProject\logs\mp-auto-launch.log — один раз за сессию.
function mpErrLog(msg) {
  if (mpErrLogged) return;
  mpErrLogged = true;
  try {
    const d = path.join(app.getPath('appData'), 'StarProject', 'logs');
    fs.mkdirSync(d, { recursive: true });
    fs.appendFileSync(path.join(d, 'mp-auto-launch.log'), '[' + new Date().toISOString() + '] ' + msg + '\n');
  } catch (e) {}
}

setInterval(() => {
  try {
    const st = JSON.parse(fs.readFileSync(path.join(MP_DIR(), 'state.json'), 'utf8'));
    if (st && st.status === 'go' && !mpLaunched) {
      mpLaunched = true;
      // одно окно игры за раз: если игра уже запущена — не открываем ещё одну
      try { if (gameRunning()) { console.log('[mp] game already running — skip second launch'); return; } } catch {}
      setTimeout(() => {
        try {
          const gd = autoGameDir();
          if (!gd) { mpLaunched = false; mpErrLog('game dir not found (custom=' + (customDir() || '-') + ', near=' + (nearDir() || '-') + ')'); return; }
          launchPort(gd, 1).then(r => {
            if (!r || r.ok === false) { mpLaunched = false; mpErrLog('launch failed: ' + ((r && r.msg) || 'unknown')); }
          }).catch(() => {});
        } catch (e) { mpLaunched = false; mpErrLog('failed: ' + String(e && e.message || e)); }
      }, 2000);
    } else if (!st || (st.status !== 'go' && mpLaunched)) { mpLaunched = false; mpErrLogged = false; }
  } catch (e) {}
}, 1500);

// раз в тик: если сюжет спрятан (после мультиплеерного запуска) и игра уже закрыта — возвращаем паки сюжета
const mpStorySweeper = setInterval(() => {
  try { const a = STASH_DIR(); if (!a || !fs.existsSync(a)) return;
    const mpath = path.join(a, 'marker.txt'); if (!fs.existsSync(mpath)) return;
    let age = 0; try { age = Date.now() - parseInt(fs.readFileSync(mpath, 'utf8')) || Infinity; } catch {}
    if (age > 120000 && !gameRunning()) storyRestore(); } catch {}
}, 5000);

// ручной запуск игры из лобби (кнопка «Запустить игру вручную» / «Открыть игру ещё раз»):
// тот же launchPort, что и авто-старт, но по явному нажатию; второй экземпляр игры не открываем
ipcMain.handle('mp:launch', async () => {
  try {
    if (gameRunning()) return { ok: true, already: true };
    const gd = autoGameDir();
    if (!gd) return { ok: false, msg: 'Не найдена папка игры (game_scarlett_master.exe). Укажите её в настройках лаунчера.' };
    const r = await launchPort(gd, 1);
    if (r && r.ok === false) return { ok: false, msg: r.msg || 'Не удалось запустить игру' };
    mpLaunched = true;
    return { ok: true };
  } catch (e) { return { ok: false, msg: String((e && e.message) || e) }; }
});

ipcMain.handle('mp:leave', () => {
  try { mpKillOrphan(); } catch {}
  try { if (mpProc) mpProc.kill(); } catch {}
  mpProc = null;
  // Чистим и старую сессию: флаг готовности, состояние и разрешение авто-запуска
  const fsL = require('fs');
  // Сразу убираем состояние сессии: иначе UI продолжает показывать «старую» комнату
  // и кнопка закрытия выглядит так, что срабатывает только через ~5 секунд.
  ['state.json', 'role.txt'].forEach(f => { try { const p = path.join(MP_DIR(), f); if (fsL.existsSync(p)) fsL.unlinkSync(p); } catch (e) {} });
  ['host.ready.flag', 'client.ready.flag'].forEach(f => { try { const p = path.join(MP_DIR(), f); if (fsL.existsSync(p)) fsL.unlinkSync(p); } catch (e) {} });
  try { mpLaunched = false; } catch (e) {}
  // Если игра ещё идёт — сюжетные паки вернутся, когда она закроется (mpStorySweeper);
  // если игра уже не запущена — возвращаем сразу, не оставляя игру без сюжета навсегда.
  try { if (!gameRunning()) storyRestore(); } catch (e) {}
  return { ok: true };
});

// Закрытие лаунчера не должно оставлять сироту mp-session.exe, которая держит порт
// и продолжает писать state.json уже после выхода из приложения.
app.on('before-quit', () => { try { mpKillOrphan(); try { if (!gameRunning()) storyRestore(); } catch (e) {} } catch (e) {} });

// Авто-развёртывание модуля MP: игрокам, обновившим лаунчер через пакет обновления,
// он появляется сам — без новой полной установки установщика.
app.whenReady().then(() => {
  try {
    const fsA = require('fs');
    const exeD = path.join(MP_DIR(), 'mp-session.exe');
    if (fsA.existsSync(exeD)) return;
    const cands = [path.join(__dirname, 'port-files', 'mp-tool', 'mp-session.exe')];
    if (app.isPackaged) cands.push(path.join(process.resourcesPath, 'port-files', 'mp-tool', 'mp-session.exe'));
    for (const c of cands) {
      try { if (c && fsA.existsSync(c)) { fsA.mkdirSync(path.dirname(exeD), { recursive: true }); fsA.copyFileSync(c, exeD); return; } } catch {}
    }
  } catch (e) {}
});
