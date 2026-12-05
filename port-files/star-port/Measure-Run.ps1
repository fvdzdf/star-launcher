# Star Project - how much memory a run really took.
#
#   .\Measure-Run.ps1                      the "max" profile, watched every 2 seconds
#   .\Measure-Run.ps1 -Profile stable      the baseline, for the A/B
#   .\Measure-Run.ps1 -Profile max -EveryS 1
#
# Starts star-project.ps1 and, beside it, writes down the game's memory every few seconds:
# its working set (what the PC's RAM holds now), its private bytes (what it has committed, the
# number Windows' "Committed" counter is made of) and, where the performance counters allow,
# the card's own memory. At the end: the highest, the average, and a CSV next to the log so
# two runs can be put side by side.
param(
    [ValidateSet('max', 'balanced', 'lowram', 'stable')][string]$Profile = 'max',
    [int]$EveryS = 2,
    [switch]$Preload
)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
if (-not $here) { $here = (Get-Location).Path }
$launcher = Join-Path $here 'star-project.ps1'
if (-not (Test-Path -LiteralPath $launcher)) { Write-Host "No $launcher"; return }

$sampler = {
    param($every)
    $rows = @()
    $seen = $false
    $goneAt = $null
    $waitStart = Get-Date
    while ($true) {
        $p = Get-Process -Name victory -ErrorAction SilentlyContinue | Sort-Object StartTime -Descending | Select-Object -First 1
        if ($p) {
            $seen = $true
            $goneAt = $null
            $vram = $null
            try {
                $c = (Get-Counter ("\GPU Process Memory(pid_{0}_*)\Dedicated Usage" -f $p.Id) -ErrorAction Stop).CounterSamples
                if ($c) { $vram = [math]::Round((($c | Measure-Object CookedValue -Sum).Sum) / 1MB) }
            } catch { }
            $rows += [pscustomobject]@{
                Time   = (Get-Date).ToString('HH:mm:ss')
                RAM_MB = [math]::Round($p.WorkingSet64 / 1MB)
                PrivMB = [math]::Round($p.PrivateMemorySize64 / 1MB)
                VRAM_MB = $vram
                Threads = $p.Threads.Count
            }
        } else {
            if ($seen) {
                if ($null -eq $goneAt) { $goneAt = Get-Date }
                elseif (((Get-Date) - $goneAt).TotalSeconds -gt 10) { break }
            } elseif (((Get-Date) - $waitStart).TotalSeconds -gt 240) {
                break   # the game never started
            }
        }
        Start-Sleep -Seconds $every
    }
    , $rows
}

Write-Host "Watching the game's memory every $EveryS s while the $Profile profile runs."
$job = Start-Job -ScriptBlock $sampler -ArgumentList $EveryS
try {
    & $launcher -Profile $Profile -Preload:$Preload
} finally {
    $rows = $null
    try { $rows = Receive-Job $job -Wait -AutoRemoveJob } catch { }
    if (-not $rows) { $rows = Receive-Job $job -ErrorAction SilentlyContinue }
    Remove-Job $job -Force -ErrorAction SilentlyContinue
}

if ($rows -and $rows.Count -gt 0) {
    $ram = $rows | Measure-Object RAM_MB -Average -Maximum -Minimum
    $priv = $rows | Measure-Object PrivMB -Average -Maximum -Minimum
    Write-Host ''
    Write-Host '---- memory of that run ----'
    Write-Host ("  working set   average {0,6:N0} MB   highest {1,6:N0} MB   lowest {2,6:N0} MB" -f $ram.Average, $ram.Maximum, $ram.Minimum)
    Write-Host ("  private bytes average {0,6:N0} MB   highest {1,6:N0} MB   lowest {2,6:N0} MB" -f $priv.Average, $priv.Maximum, $priv.Minimum)
    $withVram = @($rows | Where-Object { $_.VRAM_MB })
    if ($withVram.Count -gt 0) {
        $v = $withVram | Measure-Object VRAM_MB -Average -Maximum
        Write-Host ("  card memory   average {0,6:N0} MB   highest {1,6:N0} MB" -f $v.Average, $v.Maximum)
    }
    $dir = Join-Path $env:LOCALAPPDATA 'victory\logs'
    New-Item -ItemType Directory -Force $dir | Out-Null
    $csv = Join-Path $dir ('memory-{0}-{1:yyyyMMdd-HHmmss}.csv' -f $Profile, (Get-Date))
    $rows | Export-Csv -LiteralPath $csv -NoTypeInformation -Encoding UTF8
    Write-Host "  per-sample CSV: $csv"
} else {
    Write-Host 'No samples: the game process was not seen (the launcher said why above).'
}
