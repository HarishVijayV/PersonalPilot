param([switch]$Gpu, [switch]$Cpu, [switch]$Stop, [switch]$NoTunnel, [switch]$MaskerOnly)
$ErrorActionPreference = 'Stop'
$taskRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $taskRoot
if ($Gpu -and $Cpu) { throw 'Choose either -Gpu or -Cpu, not both.' }
$composeArgs = @('compose', '--project-name', 'careerlens-local', '--env-file', (Join-Path $taskRoot 'deployment/.env'), '-f', (Join-Path $taskRoot 'deployment/compose.yaml'))
if ($Stop) {
    if ($MaskerOnly) { & docker @composeArgs stop mask-bridge }
    else { & docker @composeArgs down }
    $stopResult = $LASTEXITCODE
    $pidPath = Join-Path $taskRoot 'deployment/local-tools/tunnel.pid'
    if (Test-Path -LiteralPath $pidPath) {
        $priorProcess = Get-Process -Id (Get-Content -LiteralPath $pidPath) -ErrorAction SilentlyContinue
        $expectedExe = Join-Path $taskRoot 'deployment/local-tools/cloudflared.exe'
        if ($priorProcess -and $priorProcess.Path -eq $expectedExe) { Stop-Process -Id $priorProcess.Id }
    }
    Write-Host 'Requested PersonalPilot containers and model tunnel stopped. Saved local data was kept.'
    exit $stopResult
}
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Install Docker Desktop first, then run this file again.' }
function Test-DockerReady {
    $ErrorActionPreference = 'Continue'
    & docker info *> $null
    return $LASTEXITCODE -eq 0
}
if (-not (Test-DockerReady)) {
    $dockerApp = Join-Path $env:ProgramFiles 'Docker/Docker/Docker Desktop.exe'
    if (-not (Test-Path -LiteralPath $dockerApp)) { throw 'Docker Desktop could not be found.' }
    Start-Process -FilePath $dockerApp -WindowStyle Hidden
    Write-Host 'Starting Docker Desktop...'
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        if (Test-DockerReady) { $ready = $true; break }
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
if ($Gpu) { $composeArgs += @('-f', (Join-Path $taskRoot 'deployment/compose.gpu.yaml')); Write-Host 'Requesting NVIDIA GPU offload. Privacy Lab reports GPU use only when verified. Pass -Cpu to use CPU.' }
if ($MaskerOnly) {
    Write-Host 'Starting only the local masker. The hosted website and backend remain in use.'
    & docker @composeArgs up -d --build mask-bridge
} else {
    Write-Host 'Starting the website, Python backend and local masker. The first build downloads dependencies.'
    & docker @composeArgs up -d --build
}
if ($LASTEXITCODE -ne 0) { throw 'Docker startup failed. If GPU support is unavailable, rerun this BAT with -Cpu.' }
if (-not $MaskerOnly) {
    Write-Host 'Local website: http://localhost:3000'
    Write-Host 'Local API documentation: http://localhost:8000/docs'
}
if ($NoTunnel) { Write-Host 'Tunnel skipped. The local masker listens only on localhost:8011.'; exit 0 }
Write-Host 'Waiting for the authenticated model bridge...'
$bridgeReady = $false
for ($i = 0; $i -lt 30; $i++) {
    try {
        $bridgeHealth = & docker @composeArgs exec -T mask-bridge /opt/bridge/bin/python -c "import os,urllib.request; r=urllib.request.Request('http://127.0.0.1:8011/health',headers={'Authorization':'Bearer '+os.environ['LOCAL_MASKER_TOKEN']}); print(urllib.request.urlopen(r,timeout=3).status)" 2>$null
        if ($LASTEXITCODE -eq 0 -and $bridgeHealth -eq '200') { $bridgeReady = $true; break }
    } catch { }
    Start-Sleep -Seconds 2
}
if (-not $bridgeReady) { throw 'The model bridge did not become ready. Check Docker logs, then rerun this BAT.' }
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
        $match = [regex]::Match([string](Get-Content -LiteralPath $log -Raw), 'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($match.Success) { $url = $match.Value; break }
    }
    Start-Sleep -Seconds 2
}
if (-not $url) { throw 'The masker started, but Cloudflare did not return a tunnel URL. Rerun to retry.' }
& $taskPython (Join-Path $taskRoot 'scripts/register_laptop.py') $url
if ($LASTEXITCODE -eq 0) { Write-Host 'Ready. In the hosted Privacy Lab choose Laptop, then Check connection. Keep this laptop awake and Docker/tunnel running.' }
else { Write-Host 'Local masker started, but hosted pairing failed.'; exit 1 }
