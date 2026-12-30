@echo off
setlocal
call "%~dp0node-path.cmd" || exit /b 1
cd /d "%~dp0"
echo.
echo [1/2] Preparando o escritorio...
call npm install
if errorlevel 1 goto :fail
echo.
echo [2/2] Preparando o OpenCode (versao 2, sem administrador)...
call npm install -g @opencode/cli
if errorlevel 1 goto :fail
echo.
echo TUDO PRONTO! Agora e so dar dois cliques em LIGAR.cmd
pause
exit /b 0
:fail
echo.
echo Deu erro. Copie o que apareceu acima e mande para o Victor.
pause
exit /b 1
