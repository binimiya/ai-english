@echo off
title aiEnglish launcher
cd /d "%~dp0"
if not exist "node_modules" (
  echo Installing dependencies, please wait...
  call npm install
)
set "SILENT="
if /I "%~1"=="--silent" set "SILENT=-Silent"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\dev-guard.ps1" %SILENT%
if errorlevel 1 (
  echo.
  echo Failed to start. See logs\dev-guard.log and logs\dev.log
  pause
  exit /b 1
)
if not defined SILENT timeout /t 2 >nul
