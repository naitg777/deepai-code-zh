@echo off
chcp 65001 >nul
setlocal
set "PLUGIN=%~dp0"
set "PLUGIN=%PLUGIN:~0,-1%"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found.
  pause
  exit /b 1
)

node "%PLUGIN%\runtime\stop.js"
ping -n 4 127.0.0.1 >nul
