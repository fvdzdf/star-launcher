// Star RP Setup: установщик со своим дизайном («запуск миссии»).
// Внутри лежит payload\payload.zip (собранный лаунчер). Установка: распаковка tar.exe (есть в Windows 10/11),
// ярлыки, запись в «Приложения и возможности». Права администратора не нужны: по умолчанию ставим в профиль пользователя.
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path'), fs = require('fs');
const { spawn, execFile } = require('child_process');

const EXE = 'Star Launcher.exe', NAME = 'Star RP Launcher', REGKEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\StarRP';
const res = n => app.isPackaged ? path.join(process.resourcesPath, n) : path.join(__dirname, n);
const defDir = () => path.join(process.env.LOCALAPPDATA || app.getPath('home'), 'Programs', NAME);
const manifest = () => { try { return JSON.parse(fs.readFileSync(res('payload/manifest.json'), 'utf8')); } catch (e) { return null; } };
const tarBin = () => process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

let win;
app.whenReady().then(() => {
  win = new BrowserWindow({ width: 860, height: 540, frame: false, transparent: true, resizable: false, show: false, backgroundColor: '#00000000',
    icon: path.join(__dirname, 'build', 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.loadFile('index.html'); win.once('ready-to-show', () => win.show());
});
app.on('window-all-closed', () => app.quit());

ipcMain.on('win', (_, a) => { if (!win) return; if (a === 'min') win.minimize(); if (a === 'close') win.close(); });
const existing = d => { let p = path.resolve(d); while (p && !fs.existsSync(p)) { const n = path.dirname(p); if (n === p) break; p = n; } return p; };
const freeBytes = d => { try { const s = fs.statfsSync(existing(d)); return s.bavail * s.bsize; } catch (e) { return 0; } };
ipcMain.handle('inst:info', () => {
  const m = manifest(), dir = defDir();
  return { platform: process.platform, defDir: dir, hasOld: fs.existsSync(path.join(dir, EXE)), free: freeBytes(dir), payload: m && fs.existsSync(res('payload/' + m.file)) ? m : null };
});
ipcMain.handle('inst:free', (_, d) => freeBytes(d));
ipcMain.handle('inst:pick', async (_, d) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: existing(d || defDir()), title: 'Star RP: папка установки' });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});
const send = (pct, phase) => win && win.webContents.send('prog', { pct, phase });
const run = (cmd, args) => new Promise(ok => execFile(cmd, args, { windowsHide: true }, () => ok()));

ipcMain.handle('inst:install', async (_, o) => {
  const m = manifest(); if (!m) return { ok: false, code: 'nopayload' };
  let dir = path.resolve(String((o && o.dir) || ''));
  if (!dir || path.dirname(dir) === dir) return { ok: false, code: 'path' };   // не корень диска
  if (path.basename(dir).toLowerCase() !== NAME.toLowerCase() && fs.existsSync(dir) && fs.readdirSync(dir).length) dir = path.join(dir, NAME);   // не сваливаем в чужую непустую папку
  if (freeBytes(dir) < m.bytes * 1.1) return { ok: false, code: 'space' };
  try {
    if (process.platform === 'win32') await run('taskkill', ['/IM', EXE, '/F']);   // обновление: закрываем запущенный лаунчер
    fs.mkdirSync(dir, { recursive: true });
    send(1, 0);
    await new Promise((ok, no) => {
      const c = spawn(tarBin(), ['-xvf', res('payload/' + m.file), '-C', dir], { windowsHide: true });
      let n = 0, tail = ''; const feed = b => { const s = b.toString(); tail = (tail + s).slice(-400); n += (s.match(/\n/g) || []).length; send(Math.min(92, 1 + n / Math.max(1, m.files) * 91)); };
      c.stdout.on('data', feed); c.stderr.on('data', feed);
      c.on('error', e => no(new Error('tar: ' + e.message)));
      c.on('close', code => code === 0 ? ok() : no(new Error(/Permission|EBUSY|used by another/i.test(tail) ? 'busy' : tail.trim().split('\n').pop() || 'tar ' + code)));
    });
    const exe = path.join(dir, EXE);
    if (!fs.existsSync(exe)) throw new Error('не найден ' + EXE + ' после распаковки');
    send(94, 1);
    if (process.platform === 'win32') {
      const link = { target: exe, cwd: dir, description: 'Star RP Launcher', icon: exe, iconIndex: 0 };
      if (o.desk) shell.writeShortcutLink(path.join(app.getPath('desktop'), 'Star RP.lnk'), 'create', link);
      if (o.menu) shell.writeShortcutLink(path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Star RP.lnk'), 'create', link);
      send(97, 2);
      const reg = (n, t, v) => run('reg', ['add', REGKEY, '/v', n, '/t', t, '/d', String(v), '/f']);
      await reg('DisplayName', 'REG_SZ', 'Star RP Launcher'); await reg('DisplayVersion', 'REG_SZ', app.getVersion()); await reg('Publisher', 'REG_SZ', 'Star RP');
      await reg('InstallLocation', 'REG_SZ', dir); await reg('DisplayIcon', 'REG_SZ', exe); await reg('UninstallString', 'REG_SZ', '"' + exe + '" --uninstall');
      await reg('NoModify', 'REG_DWORD', 1); await reg('NoRepair', 'REG_DWORD', 1); await reg('EstimatedSize', 'REG_DWORD', Math.round(m.bytes / 1024));
    }
    send(100, 3);
    return { ok: true, exe, dir };
  } catch (e) { const s = String(e.message || e); return { ok: false, code: s === 'busy' ? 'busy' : 'fail', msg: s.slice(0, 200) }; }
});
ipcMain.on('inst:launch', (_, exe) => { try { spawn(exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) }).unref(); } catch (e) {} setTimeout(() => app.quit(), 400); });
ipcMain.on('inst:open', (_, d) => { if (d) shell.openPath(d); });
