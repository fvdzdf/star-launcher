#Requires -Version 5.1
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'

$res    = 'C:\Program Files\Star Launcher\resources'
$root   = Split-Path $MyInvocation.MyCommand.Path | Split-Path -Parent
$node   = 'C:\Program Files\nodejs\node.exe'
if (-not (Test-Path $node)) { $node = (Get-Command node -ErrorAction SilentlyContinue).Source }
if (-not $node) { Write-Host '[ОШИБКА] Node.js не найден. Установи: https://nodejs.org'; exit 1 }

$asar   = Join-Path $res 'app.asar'
$unp    = Join-Path $res 'app.asar.unpacked'
$bakDir = Join-Path $root ('_launcher_backup_' + (Get-Date -Format 'yyyyMMdd_HHmmss'))
$tmp    = if ($DryRun) { Join-Path $root '_patch_dryrun' } else { Join-Path $root '_patch_tmp' }

Write-Host '=== Патч лаунчера: ключ обновлений ==='

# Источник для восстановления app.asar, если он потерян (например, после неудачного патча).
$srcRestore = Join-Path $root 'dist\win-unpacked\resources\app.asar'
if (-not (Test-Path $srcRestore)) { $srcRestore = Join-Path $root '_launcher_backup_20261206_080729\app.asar' }

if (-not (Test-Path $asar)) {
  if (-not $DryRun) {
    # Возвращаем точку входа, чтобы лаунчер хотя бы запускался.
    if (-not (Test-Path $srcRestore)) {
      Write-Host '[ОШИБКА] app.asar не найден и восстановить негде. Переустанови лаунчер или верни оригинальный asar.'
      exit 1
    }
    New-Item -ItemType Directory -Force $bakDir | Out-Null
    Copy-Item $srcRestore $asar -Force
    Write-Host '[ОК] app.asar восстановлен из проекта.'
  } else {
    # Dry-run ничего не пишет: проверяем, читая напрямую из проекта.
    if (-not (Test-Path $srcRestore)) {
      Write-Host '[ОШИБКА] app.asar не найден в resources и восстановить негде.'
      exit 1
    }
    Write-Host "[DRY-RUN] app.asar не найден в resources; проверка идёт на копию из проекта: $srcRestore"
    $asar = $srcRestore
  }
}

# Старые резервные копии, оставшиеся в resources, убираем на склад (только реальная работа).
if (-not $DryRun) {
  Get-ChildItem -LiteralPath $res -Filter 'app.asar.bak-*' -File | ForEach-Object {
    New-Item -ItemType Directory -Force $bakDir | Out-Null
    Move-Item -LiteralPath $_.FullName (Join-Path $bakDir ($_.Name + '.moved')) -Force
  }
}

New-Item -ItemType Directory -Force $bakDir | Out-Null
Copy-Item $asar (Join-Path $bakDir 'app.asar') -Force
Write-Host 'Копия app.asar сохранена в' $bakDir

if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
New-Item -ItemType Directory -Force $tmp | Out-Null

& $node (Join-Path $root 'tools\unpack-asar.js') $asar $tmp $unp
if ($LASTEXITCODE -ne 0) { exit 1 }

& $node (Join-Path $root 'tools\patch-main.js') $tmp
if ($LASTEXITCODE -ne 0) { exit 1 }

if ($DryRun) { Write-Host '[DRY-RUN] Проверка прошла успешно, лаунчер не изменён.'; exit 0 }

$appDir = Join-Path $res 'app'
if (Test-Path $appDir) { Remove-Item -Recurse -Force $appDir }
Move-Item -LiteralPath $tmp -Destination $appDir -Force
Move-Item -LiteralPath $asar -Destination (Join-Path $bakDir 'app.asar.old') -Force
Write-Host '[ОК] Готово. Старый app.asar тоже сохранён рядом.'
Write-Host 'Запускай Star Launcher.exe как обычно.'
