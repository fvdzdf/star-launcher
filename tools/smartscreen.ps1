# smartscreen.ps1 — включить/выключить Windows SmartScreen на этом ПК
# Запуск:  powershell -ExecutionPolicy Bypass -File tools\smartscreen.ps1 -Action off|on|status
# Или просто двойной клик по tools\smartscreen-off.cmd / smartscreen-on.cmd / smartscreen-status.cmd
#
# Что делает: ставит/снимает значение EnableSmartScreen в политиках Windows
# (HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Windows\System).
# Это официальный механизм, тот же переключатель, что в Parameters:
#   Конфиденциальность и безопасность -> Безопасность Windows ->
#   Управление приложениями и веб-браузером.
# Влияет ТОЛЬКО на этот компьютер. Откат — smartscreen-on.cmd.

param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('off', 'on', 'status')]
  [string]$Action = 'status'
)

$ErrorActionPreference = 'Stop'

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  (New-Object Security.Principal.WindowsPrincipal $id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-IsAdmin) -and $Action -ne 'status') {
  Write-Host 'Для изменения нужны права администратора. Откроется окно запроса UAC — нажмите «Да».'
  Start-Process powershell.exe -Verb RunAs -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$PSScriptRoot\smartscreen.ps1", '-Action', $Action
  exit 0
}

$key = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\System'
if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }

switch ($Action) {
  'off' {
    Set-ItemProperty -Path $key -Name EnableSmartScreen -Value 0 -Type DWord
    Write-Host ''
    Write-Host '[OK] Windows SmartScreen отключён на этом ПК.'
    Write-Host '    Предупреждения «Система Windows защитила ваш компьютер» больше не появятся.'
    Write-Host '    Вернуть обратно: tools\smartscreen-on.cmd'
  }
  'on' {
    Remove-ItemProperty -Path $key -Name EnableSmartScreen -ErrorAction SilentlyContinue
    Write-Host ''
    Write-Host '[OK] Значение сброшено — SmartScreen работает по умолчанию.'
  }
  'status' {
    $v = (Get-ItemProperty -Path $key -Name EnableSmartScreen -ErrorAction SilentlyContinue).EnableSmartScreen
    if ($null -eq $v) { Write-Host 'SmartScreen: включён (по умолчанию Windows)' }
    elseif ($v -eq 0) { Write-Host 'SmartScreen: отключён на этом ПК' }
    else { Write-Host "SmartScreen: значение =$v" }
  }
}
