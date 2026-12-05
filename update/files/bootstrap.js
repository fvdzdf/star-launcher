// Точка входа лаунчера. Если в папке обновлений лежит версия новее вшитой, запускаем её, иначе вшитую.
// Этот файл не обновляется «на лету»: меняется только полной переустановкой (Setup.exe). Всё остальное обновляется через update-out.
const { app } = require('electron'), path = require('path'), fs = require('fs');
const ver = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'version.json'), 'utf8')).version || '0.0.0'; } catch (e) { return '0.0.0'; } };
const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const base = path.join(app.getPath('userData'), 'updates'), curFile = path.join(base, 'current.json');
let dir = __dirname;
try {
  const cur = JSON.parse(fs.readFileSync(curFile, 'utf8')), d = path.join(base, cur.dir);
  if (fs.existsSync(path.join(d, 'main.js')) && cmp(ver(d), ver(__dirname)) > 0) dir = d;
} catch (e) {}
try { require(path.join(dir, 'main.js')); }
catch (e) {   // обновление оказалось сломанным: помечаем его плохим и запускаем вшитую версию
  if (dir !== __dirname) { try { fs.renameSync(curFile, curFile + '.bad'); } catch (x) {} require(path.join(__dirname, 'main.js')); } else throw e;
}
