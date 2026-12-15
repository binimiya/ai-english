@echo off
cd /d "%~dp0.."
if not exist "logs" mkdir "logs"
echo ===== started %date% %time% ===== >> "logs\dev.log"
call "C:\Program Files\nodejs\npm.cmd" run dev >> "logs\dev.log" 2>&1
