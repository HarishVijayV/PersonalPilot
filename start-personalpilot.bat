@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-local.ps1" %*
set "startupResult=%errorlevel%"
if "%startupResult%"=="2" (
  echo.
  echo Local services started. Online model pairing is unavailable; rerun this file to retry.
) else if not "%startupResult%"=="0" (
  echo.
  echo Startup failed. Read the message above.
)
pause
exit /b %startupResult%
