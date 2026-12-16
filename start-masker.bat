@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-local.ps1" -MaskerOnly %*
if errorlevel 1 (
  echo.
  echo Masker startup failed. Read the message above.
)
pause
