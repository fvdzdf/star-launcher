# Prepares the electron-builder tool cache without needing admin rights / Developer Mode.
# (Windows blocks creating 2 symlinks from a macOS-only part of the archive; they are not needed on Windows.)
$ErrorActionPreference = "Continue"
$c = Join-Path $env:LOCALAPPDATA "electron-builder\Cache\winCodeSign"
$dst = Join-Path $c "winCodeSign-2.6.0"
if (Test-Path (Join-Path $dst "rcedit-x64.exe")) { Write-Host "Cache already prepared."; exit 0 }
Remove-Item -Recurse -Force $c -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $dst | Out-Null
$arc = Join-Path $c "winCodeSign-2.6.0.7z"
Write-Host "Downloading build tools..."
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-WebRequest "https://github.com/electron-userland/electron-builder-binaries/releases/download/winCodeSign-2.6.0/winCodeSign-2.6.0.7z" -OutFile $arc
$za = Join-Path $PSScriptRoot "node_modules\7zip-bin\win\x64\7za.exe"
& $za x -y $arc "-o$dst" | Out-Null   # exit code 2 here is expected (the 2 macOS symlinks)
if (Test-Path (Join-Path $dst "rcedit-x64.exe")) { Write-Host "Build tools are ready." } else { Write-Host "ERROR: tools were not extracted"; exit 1 }
