@echo off
setlocal
call "%~dp0node-path.cmd" || exit /b 1
cd /d "%~dp0"
echo.
echo [1/2] Preparando o escritorio...
call npm install
if errorlevel 1 goto :fail
echo.
echo [2/2] Preparando o OpenCode (sem precisar de administrador)...
call npm install -g opencode-ai
if errorlevel 1 goto :fail
echo.
echo TUDO PRONTO! Agora d^! dois cliques em LIGAR.cmd
pause
exit /b 0
:fail
echo.
echo Deu erro. Copie o que apareceu acima e mande para o Victor.
pause
exit /b 1
