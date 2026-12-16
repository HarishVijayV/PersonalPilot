param([switch]$Gpu, [switch]$Cpu, [switch]$Stop, [switch]$NoTunnel, [switch]$MaskerOnly)
$ErrorActionPreference = 'Stop'
$taskRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $taskRoot
if ($Gpu -and $Cpu) { throw 'Choose either -Gpu or -Cpu, not both.' }
$composeArgs = @('compose', '--project-name', 'careerlens-local', '--env-file', (Join-Path $taskRoot 'deployment/.env'), '-f', (Join-Path $taskRoot 'deployment/compose.yaml'))
$taskPython = Join-Path $taskRoot 'backend/.venv312/Scripts/python.exe'
$nativeScript = Join-Path $taskRoot 'scripts/native_masker.py'
$nativePidFile = Join-Path $taskRoot 'deployment/local-tools/native-masker.pid'
function Stop-NativeMasker {
    if (Test-Path -LiteralPath $nativePidFile) {
        $nativeId = [int](Get-Content -LiteralPath $nativePidFile)
        $nativeInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$nativeId" -ErrorAction SilentlyContinue
        if ($nativeInfo -and $nativeInfo.ExecutablePath -eq $taskPython -and $nativeInfo.CommandLine -like '*native_masker.py*') {
            $runtimeRoot = [System.IO.Path]::GetFullPath((Join-Path $taskRoot 'deployment/local-tools/llama-cuda12.4/'))
            Get-CimInstance Win32_Process -Filter "ParentProcessId=$nativeId" -ErrorAction SilentlyContinue | Where-Object {
                $_.Name -eq 'llama-server.exe' -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($runtimeRoot, [System.StringComparison]::OrdinalIgnoreCase)
            } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
            Stop-Process -Id $nativeId
        }
    }
}
if ($Stop) {
    Stop-NativeMasker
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
    if ([version]$driver -ge [version]'551.61') { $Gpu = $true }
    elseif (-not $Gpu) { Write-Host 'CUDA 12.4 needs a compatible NVIDIA driver. Using CPU; no driver settings were changed.' }
}
if ($Gpu) {
    $gpuDepsReady = $false
    try { & $taskPython -c 'import httpx,fastapi,uvicorn' *> $null; $gpuDepsReady = $LASTEXITCODE -eq 0 } catch { }
    if (-not $gpuDepsReady) {
        & $taskPython -m pip install httpx==0.29.0 fastapi==0.168.0 uvicorn==0.57.0
        if ($LASTEXITCODE -ne 0) { throw 'GPU bridge Python dependencies could not be installed.' }
    }
    & $taskPython $nativeScript --prepare
    if ($LASTEXITCODE -ne 0) { throw 'GPU preparation failed. Use -Cpu for CPU mode; no driver settings were changed.' }
    & docker @composeArgs stop mask-bridge
    if ($LASTEXITCODE -ne 0) { throw 'The previous CPU bridge could not be stopped.' }
    Stop-NativeMasker
    $nativeProcess = Start-Process -FilePath $taskPython -ArgumentList @(('"' + $nativeScript + '"')) -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskRoot 'deployment/local-tools/native-masker.log') -RedirectStandardError (Join-Path $taskRoot 'deployment/local-tools/native-masker-error.log')
    $nativeProcess.Id | Set-Content -LiteralPath $nativePidFile
    Write-Host 'Started the native Windows CUDA 12.4 model bridge. Actual GPU offload is checked during inference.'
    if (-not $MaskerOnly) {
        & docker @composeArgs up -d --build backend frontend
        if ($LASTEXITCODE -ne 0) { throw 'Local website/backend startup failed.' }
    }
} else {
    Stop-NativeMasker
    if ($MaskerOnly) {
        Write-Host 'Starting only the CPU model bridge. The hosted website and backend remain in use.'
        & docker @composeArgs up -d --build mask-bridge
    } else {
        Write-Host 'Starting the local website, backend and CPU model bridge.'
        & docker @composeArgs up -d --build
    }
    if ($LASTEXITCODE -ne 0) { throw 'Docker startup failed.' }
}
if (-not $MaskerOnly) {
    Write-Host 'Local website: http://localhost:3000'
    Write-Host 'Local API documentation: http://localhost:8000/docs'
}
Write-Host 'Waiting for the authenticated model bridge...'
$bridgeReady = $false
for ($i = 0; $i -lt 30; $i++) {
    try {
        $bridgeHealth = & $taskPython (Join-Path $taskRoot 'scripts/register_laptop.py') --health 2>$null
        if ($LASTEXITCODE -eq 0 -and $bridgeHealth -eq '200') { $bridgeReady = $true; break }
    } catch { }
    Start-Sleep -Seconds 2
}
if (-not $bridgeReady) { throw 'The model bridge did not become ready. Check Docker logs, then rerun this BAT.' }
if ($NoTunnel) { Write-Host 'Tunnel skipped. The local masker listens only on localhost:8011.'; exit 0 }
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
if ($LASTEXITCODE -eq 0) { Write-Host 'Ready. In the hosted Privacy Lab choose Local, then Check connection. Keep this laptop awake and the model/tunnel running.' }
else { Write-Host 'Local masker started, but hosted pairing failed.'; exit 1 }
