param([switch]$Gpu, [switch]$Cpu, [switch]$Stop, [switch]$NoTunnel, [switch]$MaskerOnly)
$ErrorActionPreference = 'Stop'
$taskRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $taskRoot
if ($Gpu -and $Cpu) { throw 'Choose either -Gpu or -Cpu, not both.' }
$composeArgs = @('compose', '--project-name', 'personalpilot-local', '--env-file', (Join-Path $taskRoot 'deployment/.env'), '-f', (Join-Path $taskRoot 'deployment/compose.yaml'))
$taskPython = Join-Path $taskRoot 'backend/.venv312/Scripts/python.exe'
$nativeScript = Join-Path $taskRoot 'scripts/native_masker.py'
$nativePidFile = Join-Path $taskRoot 'deployment/local-tools/native-masker.pid'
function Test-DockerReady {
    $ErrorActionPreference = 'Continue'
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { return $false }
    & docker info *> $null
    return $LASTEXITCODE -eq 0
}
function Stop-NativeMasker {
    $taskSnapshot = @(Get-CimInstance Win32_Process)
    $taskNativePattern = '(?:^|\s)"?' + [regex]::Escape($nativeScript) + '"?(?:\s|$)'
    $taskNativeProcesses = @($taskSnapshot | Where-Object { $_.Name -in @('python.exe','pythonw.exe') -and $_.CommandLine -match $taskNativePattern })
    $taskOwnedIds = @($taskNativeProcesses | ForEach-Object ProcessId)
    $runtimeRoot = [System.IO.Path]::GetFullPath((Join-Path $taskRoot 'deployment/local-tools/llama-cuda12.4/'))
    $taskSnapshot | Where-Object {
        $_.ParentProcessId -in $taskOwnedIds -and $_.Name -eq 'llama-server.exe' -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($runtimeRoot, [System.StringComparison]::OrdinalIgnoreCase)
    } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
    foreach ($taskNative in ($taskNativeProcesses | Sort-Object CreationDate -Descending)) {
        Stop-Process -Id $taskNative.ProcessId -ErrorAction SilentlyContinue
    }
    if (Test-Path -LiteralPath $nativePidFile) { Remove-Item -LiteralPath $nativePidFile }
}
if ($Stop) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'connect-ngrok-masker.ps1') -Stop
    if ($LASTEXITCODE -ne 0) { throw 'The PersonalPilot ngrok tunnel could not be stopped.' }
    Stop-NativeMasker
    $stopResult = 0
    if (Test-DockerReady) {
        $renderJobs = @(& docker ps -q --filter 'label=com.personalpilot.latex-job=true')
        foreach ($renderJob in $renderJobs) {
            if ($renderJob -match '^[a-f0-9]{12,64}$') { & docker stop $renderJob | Out-Null }
        }
        if ($MaskerOnly) { & docker @composeArgs stop mask-bridge }
        else { & docker @composeArgs down }
        $stopResult = $LASTEXITCODE
    }
    $pidPath = Join-Path $taskRoot 'deployment/local-tools/tunnel.pid'
    if (Test-Path -LiteralPath $pidPath) {
        $priorProcess = Get-Process -Id (Get-Content -LiteralPath $pidPath) -ErrorAction SilentlyContinue
        $expectedExe = Join-Path $taskRoot 'deployment/local-tools/cloudflared.exe'
        if ($priorProcess -and $priorProcess.Path -eq $expectedExe) { Stop-Process -Id $priorProcess.Id }
    }
    Write-Host 'Requested PersonalPilot containers and model tunnel stopped. Saved local data was kept.'
    exit $stopResult
}
function Ensure-DockerReady {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Install Docker Desktop for the full local app or CPU mode.' }
    if (Test-DockerReady) { return }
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
if (-not ($MaskerOnly -and $Gpu)) { Ensure-DockerReady }
if ($Gpu) {
    $gpuDepsReady = $false
    try { & $taskPython -c 'import httpx,fastapi,uvicorn' *> $null; $gpuDepsReady = $LASTEXITCODE -eq 0 } catch { }
    if (-not $gpuDepsReady) {
        & $taskPython -m pip install httpx==0.29.0 fastapi==0.168.0 uvicorn==0.57.0
        if ($LASTEXITCODE -ne 0) { throw 'GPU bridge Python dependencies could not be installed.' }
    }
    & $taskPython $nativeScript --prepare
    if ($LASTEXITCODE -ne 0) { throw 'GPU preparation failed. Use -Cpu for CPU mode; no driver settings were changed.' }
    if (Test-DockerReady) {
        & docker @composeArgs stop mask-bridge
        if ($LASTEXITCODE -ne 0) { throw 'The previous CPU bridge could not be stopped.' }
    }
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
if (-not $bridgeReady) { throw 'The model bridge did not become ready. Check deployment/local-tools/native-masker-error.log for GPU mode, or Docker bridge logs for CPU mode, then rerun this BAT.' }
if ($Gpu) { try {
    Ensure-DockerReady
    $taskLatexRevision = ''
    try {
        $taskLatexImage = & docker image inspect 'personalpilot-latex:0.17.0' 2>$null
        if ($LASTEXITCODE -eq 0) {
            $taskLatexInfo = $taskLatexImage | ConvertFrom-Json
            $taskLatexRevision = $taskLatexInfo[0].Config.Labels.'com.personalpilot.latex-revision'
        }
    } catch { $taskLatexRevision = '' }
    if ($taskLatexRevision -ne '2') {
        Write-Host 'Preparing the isolated LaTeX renderer once. Resume packages are cached for offline rendering.'
        & docker build -t 'personalpilot-latex:0.17.0' -f (Join-Path $taskRoot 'deployment/latex.Dockerfile') (Join-Path $taskRoot 'deployment')
        if ($LASTEXITCODE -ne 0) { throw 'LaTeX image build failed.' }
    }
    Write-Host 'Local LaTeX renderer is ready. Resume previews use the same authenticated tunnel; stop-masker.bat stops active rendering jobs too.'
} catch {
    Write-Warning 'The masker is ready, but the optional LaTeX renderer is unavailable. Formatted text previews remain available.'
} } else {
    Write-Host 'CPU container mode uses formatted resume previews. Native Windows GPU mode also supports the isolated Docker LaTeX renderer.'
}
if ($NoTunnel) { Write-Host 'Tunnel skipped. The local masker listens only on localhost:8011.'; exit 0 }
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'connect-local-masker.ps1')
if ($LASTEXITCODE -eq 0) { Write-Host 'Ready. In the hosted Privacy Lab choose Local, then Check connection. Keep this laptop awake and the model/tunnel running.' }
else { Write-Host 'The local model bridge is running, but hosted pairing is unavailable. Rerun this BAT to retry the connection.'; exit 2 }
