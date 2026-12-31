@echo off
setlocal
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  echo Install the 64-bit CPython 3.12 Windows launcher and reopen this console.
  pause
  exit /b 1
)
py -3.12 -m studio.launcher
if errorlevel 1 (
  echo.
  echo TrazoStudio could not start. Review the message above. No other local service was stopped.
  pause
  exit /b 1
)
endlocal
exit /b 0