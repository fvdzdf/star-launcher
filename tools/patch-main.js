'use strict';
// Заменяет все вхождения старого публичного ключа на новый в main.js внутри каталога.
const fs = require('fs');
const path = require('path');

const OLD_KEY = 'MCowBQYDK2VwAyEAW2WpiUSr6Sr3bFu//YLhy127AdnImJ4kdNgU9C1/hIk=';
const NEW_KEY = 'MCowBQYDK2VwAyEA2t44LhR/dizLAopzswBLfT/KjUHM1lxoMaaS98nMpTA=';

const targetDir = process.argv[2];
if (!targetDir) { console.error('Использование: node tools/patch-main.js <папка>'); process.exit(1); }

const file = path.join(targetDir, 'main.js');
if (!fs.existsSync(file)) { console.error('[ОШИБКА] main.js не найден в ' + targetDir); process.exit(1); }

let src = fs.readFileSync(file, 'utf8');
if (src.includes(NEW_KEY)) { console.log('[ОК] Новый ключ уже на месте, ничего менять не нужно.'); process.exit(0); }

const count = src.split(OLD_KEY).length - 1;
if (!count) { console.error('[ОШИБКА] Старый ключ не найден в main.js'); process.exit(1); }

src = src.split(OLD_KEY).join(NEW_KEY);
fs.writeFileSync(file, src);
console.log('[ОК] Заменено вхождений старого ключа: ' + count);
