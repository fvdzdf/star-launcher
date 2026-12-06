# Разовая патч-утилита установленного лаунчера (запускать от администратора).
# Проблема: у установленных клиентов v1.0.x публичный ключ подписи зашит в app.asar,
# а приватный ключ, которым я бы подписал новый манифест, к нему не подходит ->
# лаунчер молча отвергает обновления. Скрипт меняет зашитый ключ в main.js
# и переводитresources\app из asar-архива в обычную папку (для Electron это равнозначно).
$ErrorActionPreference = 'Stop'
$res   = 'C:\Program Files\Star Launcher\resources'
$asar  = Join-Path $res 'app.asar'
$stamp = Get-Date -Format 'yyyyMMddHHmmss'
$bak   = "$asar.bak-$stamp"
$tmp   = Join-Path $res '_patch_tmp'
$node  = 'C:\Program Files\nodejs\node.exe'
$asarMod = 'C:\Users\hddrf\OneDrive\Desktop\star-launcher\node_modules\@electron\asar'

# 1. Резервная копия
Copy-Item $asar $bak -Force

# 2. Чистая распаковка app.asar
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Path $tmp | Out-Null
& $node -e "require('$asarMod').extractAll('$asar', '$tmp')"

# 3. Замена публичного ключа в main.js
& $node 'C:\Users\hddrf\OneDrive\Desktop\star-launcher\tools\patch-main.js' $tmp
if ($LASTEXITCODE -ne 0) { Remove-Item $tmp -Recurse -Force; exit 1 }

# 4. Перевод: app.asar -> резервная копия, активная точка входа — папка resources\app
if (Test-Path (Join-Path $res 'app')) { Remove-Item (Join-Path $res 'app') -Recurse -Force }
Move-Item $asar $bak -Force
Move-Item $tmp (Join-Path $res 'app')

Write-Host "=== Готово. Оригинал архива: $bak ==="
