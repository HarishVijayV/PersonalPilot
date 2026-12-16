@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-local.ps1" -MaskerOnly %*
set "startupResult=%errorlevel%"
if "%startupResult%"=="0" echo To stop the local model and tunnel, use stop-masker.bat.
if "%startupResult%"=="2" (
  echo.
  echo The local model bridge is running. Online pairing is unavailable; rerun this file to retry.
) else if not "%startupResult%"=="0" (
  echo.
  echo Masker startup failed. Read the message above.
)
pause
exit /b %startupResult%
