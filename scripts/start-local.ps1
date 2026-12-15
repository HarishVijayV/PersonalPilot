param([switch]$Gpu, [switch]$Cpu, [switch]$Stop, [switch]$NoTunnel)
$ErrorActionPreference = 'Stop'
$taskRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $taskRoot
$composeArgs = @('compose', '--project-name', 'careerlens-local', '--env-file', (Join-Path $taskRoot 'deployment/.env'), '-f', (Join-Path $taskRoot 'deployment/compose.yaml'))
if ($Stop) {
    & docker @composeArgs down
    $pidPath = Join-Path $taskRoot 'deployment/local-tools/tunnel.pid'
    if (Test-Path -LiteralPath $pidPath) {
        $priorProcess = Get-Process -Id (Get-Content -LiteralPath $pidPath) -ErrorAction SilentlyContinue
        $expectedExe = Join-Path $taskRoot 'deployment/local-tools/cloudflared.exe'
        if ($priorProcess -and $priorProcess.Path -eq $expectedExe) { Stop-Process -Id $priorProcess.Id }
    }
    Write-Host 'PersonalPilot local containers stopped. Your saved local data was kept.'
    exit $LASTEXITCODE
}
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Install Docker Desktop first, then run this file again.' }
& docker info *> $null
if ($LASTEXITCODE -ne 0) {
    $dockerApp = Join-Path $env:ProgramFiles 'Docker/Docker/Docker Desktop.exe'
    if (-not (Test-Path -LiteralPath $dockerApp)) { throw 'Docker Desktop could not be found.' }
    Start-Process -FilePath $dockerApp -WindowStyle Hidden
    Write-Host 'Starting Docker Desktop...'
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        & docker info *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 2
    }
    if (-not $ready) { throw 'Docker is not ready. Open Docker Desktop to check its WSL/virtualization setup.' }
}
$taskPython = Join-Path $taskRoot 'backend/.venv312/Scripts/python.exe'
if (-not (Test-Path -LiteralPath $taskPython)) {
    & py -3.12 -m venv (Join-Path $taskRoot 'backend/.venv312')
    if ($LASTEXITCODE -ne 0) { throw 'Install Python 3.12 from python.org, then run this launcher again.' }
    & $taskPython -m pip install python-dotenv certifi
}
& $taskPython (Join-Path $taskRoot 'scripts/configure_local.py')
if ($LASTEXITCODE -ne 0) { throw 'Local configuration failed.' }
if (-not (Test-Path -LiteralPath (Join-Path $taskRoot 'personal-info-masker/pii-masking-Q4_K_M.gguf'))) { throw 'The local masking model file is missing from personal-info-masker.' }
if (-not $Cpu -and (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) {
    $driver = (& nvidia-smi --query-gpu=driver_version --format=csv,noheader | Select-Object -First 1).Trim()
    if ([version]$driver -ge [version]'570.0') { $Gpu = $true }
    elseif (-not $Gpu) { Write-Host 'The installed NVIDIA driver is older than the current CUDA image requires. Using CPU; no driver settings were changed.' }
}
if ($Gpu) { $composeArgs += @('-f', (Join-Path $taskRoot 'deployment/compose.gpu.yaml')); Write-Host 'Using the NVIDIA Docker GPU runtime. Pass -Cpu to use CPU instead.' }
Write-Host 'Starting the website, Python backend and local masker. The first build downloads dependencies.'
& docker @composeArgs up -d --build
if ($LASTEXITCODE -ne 0) { throw 'Docker startup failed. If GPU support is unavailable, rerun start-personalpilot.bat -Cpu.' }
Write-Host 'Local website: http://localhost:3000'
Write-Host 'Local API documentation: http://localhost:8000/docs'
if ($NoTunnel) { Write-Host 'Tunnel skipped. The complete local app is available on this laptop.'; exit 0 }
$cacheDir = Join-Path $taskRoot 'deployment/local-tools'
New-Item -ItemType Directory -Path $cacheDir -Force | Out-Null
$cloudflared = Join-Path $cacheDir 'cloudflared.exe'
if (-not (Test-Path -LiteralPath $cloudflared)) {
    Write-Host 'Downloading the official Cloudflare tunnel client...'
    $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/cloudflare/cloudflared/releases/latest' -Headers @{'User-Agent'='PersonalPilot-local-setup'}
    $asset = $release.assets | Where-Object { $_.name -eq 'cloudflared-windows-amd64.exe' } | Select-Object -First 1
    if (-not $asset -or $asset.digest -notmatch '^sha256:[a-fA-F0-9]{64}$') { throw 'Cannot verify the tunnel download. Install cloudflared from Cloudflare and put cloudflared.exe in deployment/local-tools.' }
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $cloudflared -UseBasicParsing
    $actualHash = (Get-FileHash -LiteralPath $cloudflared -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $asset.digest.Substring(7).ToLowerInvariant()) { throw 'The downloaded tunnel executable failed its SHA256 check. It was not started.' }
}
$log = Join-Path $cacheDir 'tunnel.log'
$pidFile = Join-Path $cacheDir 'tunnel.pid'
$reuse = $false
if (Test-Path -LiteralPath $pidFile) {
    $priorId = Get-Content -LiteralPath $pidFile -ErrorAction SilentlyContinue
    $prior = Get-Process -Id $priorId -ErrorAction SilentlyContinue
    if ($prior -and $prior.Path -eq $cloudflared) { $reuse = $true }
}
if (-not $reuse) {
    if (Test-Path -LiteralPath $log) { Clear-Content -LiteralPath $log }
    $process = Start-Process -FilePath $cloudflared -ArgumentList @('tunnel','--url','http://127.0.0.1:8011','--no-autoupdate','--logfile',('"' + $log + '"')) -WindowStyle Hidden -PassThru
    $process.Id | Set-Content -LiteralPath $pidFile
}
$url = $null
for ($i = 0; $i -lt 40; $i++) {
    if (Test-Path -LiteralPath $log) {
        $match = [regex]::Match((Get-Content -LiteralPath $log -Raw), 'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($match.Success) { $url = $match.Value; break }
    }
    Start-Sleep -Seconds 2
}
if (-not $url) { throw 'The local app started, but Cloudflare did not return a tunnel URL. Rerun to retry.' }
& $taskPython (Join-Path $taskRoot 'scripts/register_laptop.py') $url
if ($LASTEXITCODE -eq 0) { Write-Host 'Ready. Keep this laptop awake and Docker/tunnel running while the deployed app uses the fallback.' }
else { Write-Host 'Local mode works, but hosted fallback pairing failed.'; exit 1 }
