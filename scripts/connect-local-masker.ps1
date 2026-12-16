$ErrorActionPreference = 'Stop'
$taskRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$taskNgrokPrivate = Join-Path $env:LOCALAPPDATA 'PersonalPilot'
$taskNgrokStaged = Join-Path $taskNgrokPrivate 'ngrok-token.txt'
$taskHasNgrokToken = (Test-Path -LiteralPath (Join-Path $taskNgrokPrivate 'ngrok-token.dpapi'))
if (-not $taskHasNgrokToken -and (Test-Path -LiteralPath $taskNgrokStaged)) {
    $taskHasNgrokToken = @(Get-Content -LiteralPath $taskNgrokStaged | Where-Object { $_.Trim() -and -not $_.Trim().StartsWith('#') }).Count -gt 0
}
if ($taskHasNgrokToken) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'connect-ngrok-masker.ps1')
    exit $LASTEXITCODE
}
$taskPython = Join-Path $taskRoot 'backend/.venv312/Scripts/python.exe'
$registerScript = Join-Path $PSScriptRoot 'register_laptop.py'
$cacheDir = Join-Path $taskRoot 'deployment/local-tools'
New-Item -ItemType Directory -Path $cacheDir -Force | Out-Null
$cloudflared = Join-Path $cacheDir 'cloudflared.exe'
$log = Join-Path $cacheDir 'tunnel.log'
$pidFile = Join-Path $cacheDir 'tunnel.pid'

function Get-OwnedTunnel {
    if (-not (Test-Path -LiteralPath $pidFile)) { return $null }
    $savedId = 0
    if (-not [int]::TryParse(([string](Get-Content -LiteralPath $pidFile)).Trim(), [ref]$savedId)) { return $null }
    $process = Get-Process -Id $savedId -ErrorAction SilentlyContinue
    if (-not $process -or $process.Path -ne $cloudflared) { return $null }
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$savedId" -ErrorAction SilentlyContinue
    if ($info.CommandLine -notmatch '--url\s+"?http://127\.0\.0\.1:8011(?:"|\s|$)') { return $null }
    return $process
}

function Get-TunnelUrl {
    if (-not (Test-Path -LiteralPath $log)) { return $null }
    $logText = Get-Content -LiteralPath $log -Raw
    if ([string]::IsNullOrEmpty($logText)) { return $null }
    $tunnelMatches = [regex]::Matches($logText, 'https://[a-z0-9-]+\.trycloudflare\.com')
    if ($tunnelMatches.Count) { return $tunnelMatches[$tunnelMatches.Count - 1].Value }
    return $null
}

function Test-PublicBridge([string]$Origin) {
    if (-not $Origin) { return $false }
    try {
        $reply = & $taskPython $registerScript --tunnel-health $Origin 2>$null
        return $LASTEXITCODE -eq 0 -and $reply -eq '200'
    } catch { return $false }
}

if (-not (Test-Path -LiteralPath $cloudflared)) {
    Write-Host 'Downloading the official Cloudflare tunnel client...'
    $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/cloudflare/cloudflared/releases/latest' -Headers @{'User-Agent'='PersonalPilot-local-setup'}
    $asset = $release.assets | Where-Object { $_.name -eq 'cloudflared-windows-amd64.exe' } | Select-Object -First 1
    if (-not $asset -or $asset.digest -notmatch '^sha256:[a-fA-F0-9]{64}$') { throw 'Cannot verify the official tunnel download.' }
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $cloudflared -UseBasicParsing
    if ((Get-FileHash -LiteralPath $cloudflared -Algorithm SHA256).Hash.ToLowerInvariant() -ne $asset.digest.Substring(7).ToLowerInvariant()) { throw 'Tunnel client checksum failed; it was not started.' }
}

$existing = Get-OwnedTunnel
$url = Get-TunnelUrl
if ($existing -and $url) {
    Write-Host "Current tunnel URL: $url"
    Write-Host 'Manual pairing: Technology map > Local model connection > paste this URL > Check and connect.'
}
if ($existing -and (Test-PublicBridge $url)) {
    Write-Host 'Reusing the verified, authenticated model tunnel.'
    & $taskPython $registerScript $url
    if ($LASTEXITCODE -eq 0) { exit 0 }
    if ($LASTEXITCODE -eq 3) { exit 3 }
} elseif ($existing -and $url) {
    Write-Host 'Checking the previous tunnel from the hosted backend (local DNS may be stale)...'
    & $taskPython $registerScript --register-once $url
    if ($LASTEXITCODE -eq 0) { exit 0 }
    if ($LASTEXITCODE -eq 3) { exit 3 }
}
if ($existing) {
    Write-Host 'The previous tunnel is no longer reachable. Replacing it automatically...'
    Stop-Process -Id $existing.Id -ErrorAction SilentlyContinue
    $existing.WaitForExit(5000) | Out-Null
}

for ($generation = 1; $generation -le 2; $generation++) {
    if (Test-Path -LiteralPath $log) {
        $logReady = $false
        for ($i = 0; $i -lt 20; $i++) {
            try { Clear-Content -LiteralPath $log -ErrorAction Stop; $logReady = $true; break }
            catch [System.IO.IOException] { Start-Sleep -Milliseconds 250 }
        }
        if (-not $logReady) {
            Write-Host 'The previous tunnel is still releasing its log. The local bridge is running; rerun the BAT to retry pairing.'
            exit 2
        }
    }
    Write-Host "Opening a fresh model tunnel ($generation/2)..."
    $process = Start-Process -FilePath $cloudflared -ArgumentList @('tunnel','--url','http://127.0.0.1:8011','--no-autoupdate','--logfile',('"' + $log + '"')) -WindowStyle Hidden -PassThru
    $process.Id | Set-Content -LiteralPath $pidFile
    $url = $null
    for ($i = 0; $i -lt 40; $i++) {
        if ($process.HasExited) { break }
        $url = Get-TunnelUrl
        if ($url) { break }
        Start-Sleep -Seconds 2
    }
    $reachable = $false
    if ($url) {
        Write-Host "Current tunnel URL: $url"
        Write-Host 'Manual pairing: Technology map > Local model connection > paste this URL > Check and connect.'
        Write-Host 'Waiting for the public, authenticated model connection...'
        for ($i = 0; $i -lt 3; $i++) {
            if ($process.HasExited) { break }
            if (Test-PublicBridge $url) { $reachable = $true; break }
            Start-Sleep -Seconds 2
        }
        if (-not $reachable) { Write-Host 'The public tunnel is not reachable from this computer yet. Asking the hosted backend to check DNS, routing and authentication...' }
        # The deployed backend's bearer-authenticated health check is authoritative.
        & $taskPython $registerScript $url
        if ($LASTEXITCODE -eq 0) { exit 0 }
        if ($LASTEXITCODE -eq 3) { exit 3 }
    }
    if ($generation -eq 2 -and $url -and -not $process.HasExited) {
        Write-Host 'Keeping the last tunnel running so its DNS/routing can finish. Rerun the BAT to recheck and pair it.'
        break
    }
    $owned = Get-OwnedTunnel
    if ($owned -and $owned.Id -eq $process.Id) {
        Stop-Process -Id $owned.Id -ErrorAction SilentlyContinue
        $owned.WaitForExit(5000) | Out-Null
    }
    Write-Host 'The tunnel did not become usable. Retrying with a new connection...'
}
Write-Host 'Local inference is running, but Cloudflare/hosted pairing is unavailable. Check internet/VPN/firewall, then rerun the BAT. No model credits were used for these checks.'
exit 2
