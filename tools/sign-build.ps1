# sign-build.ps1 — подпись сборок реальным сертификатом кодовой подписи.
#
# Если у проекта ЕСТЬ сертификат (pfx) — поставь его сюда:
#   build-tools\star-signing.pfx      и  build-tools\star-signing.pfx.pass  (текст пароля)
# или задай переменные окружения WIN_CSC_LINK / WIN_CSC_KEY_PASSWORD.
#
# Сертификата нет -> скрипт молча пропускает (сборка остаётся без подписи).
# Не критично: подпись влияет только на предупреждения SmartScreen/Defender у пользователей.

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot

function Get-PfxInfo {
  if ($env:WIN_CSC_LINK -and (Test-Path $env:WIN_CSC_LINK)) {
    return @{ Path = $env:WIN_CSC_LINK; Pass = if ($env:WIN_CSC_KEY_PASSWORD) { $env:WIN_CSC_KEY_PASSWORD } else { '' } }
  }
  $pfx = Join-Path $root 'build-tools\star-signing.pfx'
  if (Test-Path $pfx) {
    $passFile = Join-Path $root 'build-tools\star-signing.pfx.pass'
    $pass = if (Test-Path $passFile) { (Get-Content -Raw $passFile).Trim() } else { '' }
    return @{ Path = $pfx; Pass = $pass }
  }
  return $null
}

function Sign-Exe($path, $pfxPath, $password) {
  try {
    $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($pfxPath, $password)
    $res = Set-AuthenticodeSignature -FilePath $path -Certificate $cert -HashAlgorithm SHA256
    if ($res.Status -eq 'OK') { Write-Host "[sign] подписан: $(Split-Path $path -Leaf)" }
    else { Write-Host "[sign] НЕ удалось подписать $(Split-Path $path -Leaf): $($res.Status) $($res.StatusMessage)" }
  } catch {
    Write-Host "[sign] ошибка на $(Split-Path $path -Leaf): $_"
  }
}

$info = Get-PfxInfo
if (-not $info) {
  Write-Host '[sign] сертификат не найден — пропуск подписи (см. docs\SMARTSCREEN.md).'
  exit 0
}

$targets = @()
$distDir = Join-Path $root 'dist'
if (Test-Path $distDir) {
  $targets += Get-ChildItem -Path $distDir -Filter '*.exe' -File | Where-Object { $_.Length -gt 10MB }
}
if ($targets.Count -eq 0) {
  Write-Host '[sign] нечего подписывать — пропуск.'
  exit 0
}
foreach ($t in $targets) { Sign-Exe $t.FullName $info.Path $info.Pass }
exit 0
