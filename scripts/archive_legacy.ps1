$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$boundary = $taskRoot.TrimEnd('\') + '\'
$archiveRoot = [IO.Path]::GetFullPath((Join-Path $taskRoot 'deployment/legacy/source'))
if (-not $archiveRoot.StartsWith($boundary, [StringComparison]::OrdinalIgnoreCase)) { throw 'Archive left workspace' }
New-Item -ItemType Directory -Path $archiveRoot -Force | Out-Null
foreach ($relative in @('services','pipeline','desktop','k8s','infra','tests')) {
    $source = [IO.Path]::GetFullPath((Join-Path $taskRoot $relative))
    $destination = [IO.Path]::GetFullPath((Join-Path $archiveRoot $relative))
    if (-not $source.StartsWith($boundary, [StringComparison]::OrdinalIgnoreCase) -or -not $destination.StartsWith($boundary, [StringComparison]::OrdinalIgnoreCase)) { throw 'Move left workspace' }
    if (Test-Path -LiteralPath $source) {
        if ((Get-Item -LiteralPath $source -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Refusing a reparse-point move' }
        if (Test-Path -LiteralPath $destination) { throw 'Archive destination already exists' }
        Move-Item -LiteralPath $source -Destination $destination
        Write-Host "Archived legacy source: $relative"
    }
}
$notes = Join-Path $taskRoot 'docs/history'
New-Item -ItemType Directory -Path $notes -Force | Out-Null
foreach ($name in @('ALL_IN_ONE.docx','ALL_IN_ONE.md','CAREERLENS_QUICKREF.md','CAREERLENS_SYSTEM_ARCHITECTURE_GUIDE.md','CHEATSHEET.md','HANDBOOK.md','INTERVIEW_GUIDE.docx','INTERVIEW_GUIDE.md','SETUP_CHECKLIST.md','image.png','image-1.png')) {
    $source = Join-Path $taskRoot $name
    if (Test-Path -LiteralPath $source) { Move-Item -LiteralPath $source -Destination (Join-Path $notes $name) }
}
foreach ($name in @('AGENTIC_AI.md','ARCHITECTURE.md','AUTH_AND_SECURITY.md','CLOUD_LEARNING_PLAN.md','CREDENTIALS.md','DATA_ENGINEERING.md','KUBERNETES.md','LESSONS.md','LOCAL_SETUP.md','PROJECT_STORY.md','ROADMAP.md','WEB_REBUILD_PLAN.md')) {
    $source = Join-Path $taskRoot ('docs/' + $name)
    if (Test-Path -LiteralPath $source) { Move-Item -LiteralPath $source -Destination (Join-Path $notes $name) }
}
foreach ($name in @('check_setup.py','frontend/src/lib/pendingRequests.ts','frontend/src/components/PrivacyFlow.tsx')) {
    $source = Join-Path $taskRoot $name
    if (Test-Path -LiteralPath $source) { Move-Item -LiteralPath $source -Destination (Join-Path $archiveRoot ([IO.Path]::GetFileName($name))) }
}
