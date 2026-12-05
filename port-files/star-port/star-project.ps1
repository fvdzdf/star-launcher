<#
.SYNOPSIS
    Star Project — конфигурация под Intel Xeon E5-2690 v3 + RTX 3070 (8GB)
#>
param(
    [string]$Exe = "",
    [int]$TargetFps = 60
)

$ErrorActionPreference = "Stop"
$RootDir = $PSScriptRoot
$RepoDir = Split-Path -Parent $RootDir
$PackDir = Split-Path -Parent $RepoDir

# 1. Автопоиск game_scarlett_master.exe
if ([string]::IsNullOrWhiteSpace($Exe)) {
    $Candidates = @(
        (Join-Path $PackDir "Game\game_scarlett_master.exe"),
        (Join-Path $RootDir "game_scarlett_master.exe"),
        (Join-Path $RepoDir "game_scarlett_master.exe")
    )
    foreach ($Path in $Candidates) {
        if (Test-Path $Path) { $Exe = (Resolve-Path $Path).Path; break }
    }
}

if (-not (Test-Path $Exe)) {
    Add-Type -AssemblyName System.Windows.Forms
    $Dialog = New-Object System.Windows.Forms.OpenFileDialog
    $Dialog.Filter = "game_scarlett_master.exe|game_scarlett_master.exe"
    if ($Dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { $Exe = $Dialog.FileName } else { exit 1 }
}

# 2. Поиск рантайма
$RuntimeCandidates = @(
    (Join-Path $RootDir "star-project.exe"),
    (Join-Path $RootDir "victory.exe"),
    (Join-Path $RepoDir "target\release\victory.exe"),
    (Join-Path $PackDir "Launcher\victory-3d-rtx-pareto-residency.exe")
)
$RuntimeExe = $RuntimeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $RuntimeExe) { Write-Error "Рантайм victory.exe не найден."; exit 1 }

# 3. Настройка папок кэша и плагинов
$PluginsDir = Join-Path $RootDir "plugins"
$CacheDir   = Join-Path $RootDir "shader_cache"
New-Item -ItemType Directory -Path $PluginsDir, $CacheDir -Force | Out-Null

# 4. Оптимизация под 8 ГБ VRAM (RTX 3070) и 24 потока (Xeon E5-2690 v3)
$env:VICTORY_CACHE_DIR       = $CacheDir
$env:VICTORY_APP_NAME        = "Star Project [RTX 3070 Edition]"
$env:SL_PLUGIN_PATH          = $PluginsDir
$env:VICTORY_FORCE_SERIES_S  = "1"      # Обязательно: укладывает игру в 8 ГБ VRAM RTX 3070
$env:VICTORY_LOW_VRAM_MODE   = "1"      # Агрессивная выгрузка неиспользуемых текстур
$env:VICTORY_DISABLE_RT      = "1"      # Снимает нагрузку с ядер Xeon при построении BVH-деревьев
$env:VICTORY_SHARPENING      = "0.65"   # Чёткая картинка в режиме DLSS Performance
$env:RAYON_NUM_THREADS       = "20"     # Оставляет 4 потока системе, чтобы Xeon не зависал на 100%
$env:RUST_LOG                = "error"

# 5. Аргументы запуска: DLSS Performance + FSR 3 Frame Gen 2x
$ArgsList = @(
    "play",
    "--exe", "`"$Exe`"",
    "--series-s",
    "--dlss", "performance",
    "--frame-gen", "fsr3",
    "--fg-multiplier", "2",
    "--fps", $TargetFps,
    "--preload"
)

Write-Host "[GPU] RTX 3070 (8GB) -> Профиль Series S + DLSS Performance + FSR 3 FG (2x)" -ForegroundColor Green
Write-Host "[CPU] Xeon E5-2690 v3 -> Выделено 20 потоков, трассировка лучей отключена`n" -ForegroundColor Cyan

& $RuntimeExe $ArgsList