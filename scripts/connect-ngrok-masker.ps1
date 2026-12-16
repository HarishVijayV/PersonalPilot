param([switch]$Stop)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1') -Force
$taskRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$taskPrivateDir = Join-Path $env:LOCALAPPDATA 'PersonalPilot'
$taskNgrok = Join-Path $taskPrivateDir 'tools/ngrok.exe'
$taskPidFile = Join-Path $taskPrivateDir 'ngrok.pid'
$taskConfig = Join-Path $taskPrivateDir 'ngrok.yml'
$taskLog = Join-Path $taskPrivateDir 'ngrok.log'
$taskTokenFile = Join-Path $taskPrivateDir 'ngrok-token.txt'
$taskProtectedToken = Join-Path $taskPrivateDir 'ngrok-token.dpapi'
$taskPython = Join-Path $taskRoot 'backend/.venv312/Scripts/python.exe'

function Get-OwnedNgrok {
    if (-not (Test-Path -LiteralPath $taskPidFile)) { return $null }
    $taskSavedId = 0
    if (-not [int]::TryParse(([string](Get-Content -LiteralPath $taskPidFile)).Trim(), [ref]$taskSavedId)) { return $null }
    $taskProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$taskSavedId" -ErrorAction SilentlyContinue
    if ($taskProcess -and $taskProcess.ExecutablePath -eq $taskNgrok -and $taskProcess.CommandLine.Contains($taskConfig) -and $taskProcess.CommandLine.Contains('http://127.0.0.1:8011')) { return $taskProcess }
    return $null
}

if ($Stop) {
    $taskOwned = Get-OwnedNgrok
    if ($taskOwned) { Stop-Process -Id $taskOwned.ProcessId -ErrorAction Stop }
    if (Test-Path -LiteralPath $taskPidFile) { Remove-Item -LiteralPath $taskPidFile }
    Write-Host 'PersonalPilot ngrok tunnel stopped.'
    exit 0
}

New-Item -ItemType Directory -Path (Join-Path $taskPrivateDir 'tools') -Force | Out-Null
if (Test-Path -LiteralPath $taskTokenFile) {
    $taskLines = @(Get-Content -LiteralPath $taskTokenFile | Where-Object { $_.Trim() -and -not $_.Trim().StartsWith('#') })
    if ($taskLines.Count) {
        if ($taskLines.Count -ne 1 -or $taskLines[0].Trim() -notmatch '^[A-Za-z0-9_-]{20,200}$') { throw 'Paste only the ngrok authtoken in the private token file, not a shell command.' }
        $taskSecure = ConvertTo-SecureString $taskLines[0].Trim() -AsPlainText -Force
        ConvertFrom-SecureString $taskSecure | Set-Content -LiteralPath $taskProtectedToken -Encoding ascii
        Set-Content -LiteralPath $taskTokenFile -Value '# Token imported into Windows DPAPI storage. No token remains in this file.' -Encoding utf8
        $taskLines = $null
    }
}
if (-not (Test-Path -LiteralPath $taskProtectedToken)) { throw 'Save your ngrok authtoken in %LOCALAPPDATA%/PersonalPilot/ngrok-token.txt first.' }

if (-not (Test-Path -LiteralPath $taskNgrok)) {
    $taskZip = Join-Path $taskPrivateDir 'ngrok-download.zip'
    Write-Host 'Downloading ngrok from its official distribution...'
    Invoke-WebRequest -Uri 'https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-windows-amd64.zip' -OutFile $taskZip -UseBasicParsing
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $taskBundle = [System.IO.Compression.ZipFile]::OpenRead($taskZip)
    try {
        $taskEntry = $taskBundle.GetEntry('ngrok.exe')
        if (-not $taskEntry) { throw 'The official archive did not contain ngrok.exe.' }
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($taskEntry, $taskNgrok, $false)
    } finally { $taskBundle.Dispose() }
    Remove-Item -LiteralPath $taskZip
}
$taskSignature = Get-AuthenticodeSignature -LiteralPath $taskNgrok
if ($taskSignature.Status -ne 'Valid' -or $taskSignature.SignerCertificate.Subject -notmatch 'ngrok, Inc\.') { throw 'The official ngrok publisher signature could not be verified. The agent was not launched.' }

$taskOwned = Get-OwnedNgrok
if (-not $taskOwned) {
    if (Get-NetTCPConnection -State Listen -LocalPort 4041 -ErrorAction SilentlyContinue) { throw 'Port 4041 is occupied by another process. It was not stopped.' }
    @('version: "3"','agent:','  web_addr: "127.0.0.1:4041"','  update_check: false') | Set-Content -LiteralPath $taskConfig -Encoding ascii
    $taskSecure = ConvertTo-SecureString (Get-Content -LiteralPath $taskProtectedToken -Raw).Trim()
    $taskPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskSecure)
    $taskPreviousToken = [Environment]::GetEnvironmentVariable('NGROK_AUTHTOKEN', 'Process')
    try {
        [Environment]::SetEnvironmentVariable('NGROK_AUTHTOKEN', [Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPointer), 'Process')
        $taskArguments = @('http','http://127.0.0.1:8011','--config',('"' + $taskConfig + '"'),'--inspect=false','--log',('"' + $taskLog + '"'),'--log-format=json')
        $taskStarted = Start-Process -FilePath $taskNgrok -ArgumentList $taskArguments -WindowStyle Hidden -PassThru
        $taskStarted.Id | Set-Content -LiteralPath $taskPidFile
    } finally {
        [Environment]::SetEnvironmentVariable('NGROK_AUTHTOKEN', $taskPreviousToken, 'Process')
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPointer)
        $taskSecure = $null
    }
    Write-Host 'Started the verified ngrok agent in the background; traffic inspection is disabled.'
} else { Write-Host 'Reusing the PersonalPilot ngrok agent and its fixed account address.' }

$taskUrl = $null
for ($taskAttempt = 0; $taskAttempt -lt 40; $taskAttempt++) {
    if (-not (Get-OwnedNgrok)) { break }
    try {
        $taskApi = Invoke-RestMethod -Uri 'http://127.0.0.1:4041/api/tunnels' -TimeoutSec 2
        $taskTunnel = $taskApi.tunnels | Where-Object { $_.public_url -match '^https://[a-z0-9-]+\.ngrok-free\.(app|dev)$' -and $_.config.addr -eq 'http://127.0.0.1:8011' } | Select-Object -First 1
        if ($taskTunnel) { $taskUrl = $taskTunnel.public_url; break }
    } catch { }
    Start-Sleep -Milliseconds 500
}
if (-not $taskUrl) { Write-Host "The ngrok agent did not expose its assigned HTTPS address. Check $taskLog for the account or connection error; no token was printed."; exit 2 }
Write-Host "Fixed model URL: $taskUrl"
Write-Host 'The address stays the same when this ngrok account reconnects. Keep the computer awake.'
& $taskPython (Join-Path $PSScriptRoot 'register_laptop.py') $taskUrl
if ($LASTEXITCODE -ne 0) { Write-Host 'The tunnel remains running. Technology map > Local model connection can check this same URL.'; exit 2 }

$taskCloudPid = Join-Path $taskRoot 'deployment/local-tools/tunnel.pid'
if (Test-Path -LiteralPath $taskCloudPid) {
    $taskCloudId = 0
    if ([int]::TryParse(([string](Get-Content -LiteralPath $taskCloudPid)).Trim(), [ref]$taskCloudId)) {
        $taskOld = Get-CimInstance Win32_Process -Filter "ProcessId=$taskCloudId" -ErrorAction SilentlyContinue
        if ($taskOld -and $taskOld.ExecutablePath -eq (Join-Path $taskRoot 'deployment/local-tools/cloudflared.exe') -and $taskOld.CommandLine.Contains('http://127.0.0.1:8011')) { Stop-Process -Id $taskCloudId -ErrorAction SilentlyContinue }
    }
}
Write-Host 'Ready. Closing this launcher window keeps the model and tunnel running. Use stop-masker.bat to stop them.'
exit 0
