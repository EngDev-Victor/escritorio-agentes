@echo off
setlocal
call "%~dp0node-path.cmd" || exit /b 1
cd /d "%~dp0"
node "%~dp0scripts\abrir.mjs"
pause
