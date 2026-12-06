// Разовая修补? нет — утилитка патча установленного лаунчера.
// Вызывается из tools\patch_installed.ps1 (нужны права администратора).
// Заменяет зашитый публичный ключ подписи обновлений в main.js внутри resourcespp
// (после переноса app.asar -> папка resourcespp). Старая версия клиента иначе
// отвергает новый манифест и автообновление больше не работает.
const fs = require('fs'), path = require('path');
const OLD = 'MCowBQYDK2VwAyEAW2WpiUSr6Sr3bFu//YLhy127AdnImJ4kdNgU9C1/hIk=';
const NEW = 'MCowBQYDK2VwAyEA2t44LhR/dizLAopzswBLfT/KjUHM1lxoMaaS98nMpTA=';
const f = path.join(process.argv[2], 'main.js');
let t = fs.readFileSync(f, 'utf8');
if (t.includes(NEW)) { console.log('patched already'); process.exit(0); }
if (!t.includes(OLD)) { console.error('old pubkey not found in main.js - abort'); process.exit(1); }
fs.writeFileSync(f, t.replace(OLD, NEW), 'utf8');
console.log('main.js patched');
