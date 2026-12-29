@echo off
setlocal
call "%~dp0node-path.cmd" || exit /b 1
cd /d "%~dp0"
echo.
echo Abrindo o OpenCode em outra janela...
start "OpenCode (deixe aberto)" cmd /c "opencode serve --port 4096"
echo Abrindo o escritorio: http://localhost:4747
echo Quando abrir, use o OpenCode normalmente para ver as pessoas na sala.
echo.
call npm run start:opencode
pause
