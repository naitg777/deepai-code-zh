@echo off
chcp 65001 >nul
setlocal
set "PLUGIN=%~dp0"
set "PLUGIN=%PLUGIN:~0,-1%"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Please install Node.js 18 or newer: https://nodejs.org
  pause
  exit /b 1
)

if not exist "%PLUGIN%\runtime\injector.js" (
  echo Plugin files are incomplete: runtime\injector.js is missing.
  pause
  exit /b 1
)

if not exist "%PLUGIN%\config.json" (
  echo First run detected. Locating the target application...
  node "%PLUGIN%\scripts\setup.js"
  if errorlevel 1 (
    echo.
    echo Setup failed. Specify the app path manually:
    echo   npm run setup -- --app "C:\path\to\YourApp.exe"
    pause
    exit /b 1
  )
)

start "Electron ZH Injector" /min cmd /k node "%PLUGIN%\runtime\injector.js" --launch
exit /b 0
