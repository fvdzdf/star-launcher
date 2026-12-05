# Star Project - what a run actually did, from its own log.
#
#   .\Analyze-Log.ps1                       the newest log in %LOCALAPPDATA%\victory\logs
#   .\Analyze-Log.ps1 -Log 'C:\...\star-max-20261130-150429.log'
#   .\Analyze-Log.ps1 -Samples 30           average the last 30 one-second lines instead of 15
#
# Prints the frame rate the layer saw (median, and the 10th and 90th percentile of the
# one-second medians), then the per-frame costs from the last one-second lines of the run:
# what the submitting thread did, what the card did, and where the rest went. Compare two
# runs of the same save and the same place; different scenes are not comparable.
param(
    [string]$Log = '',
    [int]$Samples = 15
)
$ErrorActionPreference = 'Stop'
if (-not $Log) {
    $dir = Join-Path $env:LOCALAPPDATA 'victory\logs'
    $Log = (Get-ChildItem $dir -Filter '*.log' | Where-Object { $_.Length -gt 100kb } | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
}
if (-not (Test-Path -LiteralPath $Log)) { Write-Host "No log at $Log"; return }
$lines = Get-Content -LiteralPath $Log
Write-Host ''
Write-Host "Log: $Log"
Write-Host ("{0:N1} MB, {1} lines" -f ((Get-Item $Log).Length / 1MB), $lines.Count)

$header = $lines | Where-Object { $_ -like '# console=*' } | Select-Object -First 1
if ($header) {
    if ($header -match 'console=(series-[xs])') { Write-Host "Console profile: $($Matches[1])" }
    if ($header -match 'VICTORY_THIN_THREADS=(\d+)') { Write-Host "List threads: $($Matches[1])" }
    if ($header -match 'VICTORY_TEXTURE_ROOM_PERCENT=(\d+)') { Write-Host "Texture room: $($Matches[1]) %" }
    if ($header -match 'VICTORY_FRAMEGEN_X=(\d+)') { Write-Host "Frame generation: x$($Matches[1])" }
}

# ---- the frame rate the layer counted, once a second
$med = @()
foreach ($l in $lines) {
    if ($l -match 'frame times:.*?median ([\d.]+) ms') {
        $v = [double]$Matches[1]
        if ($v -gt 20) { $med += $v }     # below that are menus and video, not gameplay
    }
}
if ($med.Count -ge 3) {
    $s = $med | Sort-Object
    $at = { param($q) $s[[int][math]::Floor(($s.Count - 1) * $q)] }
    $p50 = & $at 0.5; $p10 = & $at 0.1; $p90 = & $at 0.9
    Write-Host ''
    Write-Host '---- frames a second (gameplay seconds only) ----'
    Write-Host ("  median            {0,7:N1} fps   ({1,6:N1} ms a frame)" -f (1000 / $p50), $p50)
    Write-Host ("  best 10 %         {0,7:N1} fps   ({1,6:N1} ms)" -f (1000 / $p10), $p10)
    Write-Host ("  worst 10 %        {0,7:N1} fps   ({1,6:N1} ms)" -f (1000 / $p90), $p90)
    Write-Host ("  seconds measured  {0,7}" -f $med.Count)
} else {
    Write-Host 'No frame times in this log (the run ended before the first one-second line).'
}

# ---- the last few one-second lines: where a frame went
function LastNumbers([string]$pattern, [int]$group = 1, [int]$take = 0) {
    $out = @()
    foreach ($l in $lines) { if ($l -match $pattern) { $out += [double]$Matches[$group] } }
    if ($take -le 0) { $take = $Samples }
    if ($out.Count -eq 0) { return $null }
    $o = @($out | Select-Object -Last $take)
    return ($o | Measure-Object -Average).Average
}
function Show([string]$name, $value, [string]$unit, [string]$note = '') {
    if ($null -eq $value) { return }
    Write-Host ("  {0,-34} {1,8:N1} {2,-4} {3}" -f $name, $value, $unit, $note)
}

Write-Host ''
Write-Host ("---- per frame, the last $Samples one-second lines ----")
Show 'the submitting thread' (LastNumbers 'preparing per frame, the submitting thread: ([\d.]+) ms') 'ms' 'its own work, the frame waits for it'
Show '  of it: list steps' (LastNumbers "in the lists' steps .*?refreshes ([\d.]+)") 'ms'
Show '  of it: heap records' (LastNumbers 'descriptor records the title copied.*?([\d.]+) ms \(') 'ms'
Show '  of it: write watch' (LastNumbers '([\d.]+) asking the write watch') 'ms'
Show 'texture refreshes' (LastNumbers 'texture refreshes per frame, all threads: ([\d.]+) ms') 'ms'
Show 'the card, nothing of ours queued' (LastNumbers "the card's clock per frame: nothing of ours queued ([\d.]+) ms") 'ms' 'the card idle behind us'
Show 'list calls translated' (LastNumbers 'list calls translated by threads of ours per frame .*?: (\d+) in ([\d.]+) ms' 2) 'ms' 'all threads together'
Show 'DLSS upscalings a frame' (LastNumbers 'DLSS per frame: ([\d.]+) upscalings') '' ''

# ---- memory, the last line the layer wrote about it
$room = $lines | Where-Object { $_ -match "the texture queue's room: (.*)$" } | Select-Object -Last 1
if ($room -and $room -match "the texture queue's room: (.*)$") {
    Write-Host ''
    Write-Host '---- the card''s memory, last line ----'
    Write-Host "  $($Matches[1].Trim())"
}
$waits = $lines | Where-Object { $_ -match 'new memory waited for .*since the start: (\d+) times, ([\d.]+) ms' } | Select-Object -Last 1
if ($waits -and $waits -match 'since the start: (\d+) times, ([\d.]+) ms, the longest ([\d.]+) ms') {
    Write-Host ("  title memory waited for: {0:N0} times, {1:N0} ms in all, longest {2:N0} ms" -f [double]$Matches[1], [double]$Matches[2], [double]$Matches[3])
}
Write-Host ''
