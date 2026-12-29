@echo off
set "NODEDIR="
if defined HABBLAUD_NODE_DIR if exist "%HABBLAUD_NODE_DIR%\node.exe" set "NODEDIR=%HABBLAUD_NODE_DIR%"
if not defined NODEDIR call :find "%~dp0"
if not defined NODEDIR call :find "%USERPROFILE%\Downloads\"
if not defined NODEDIR call :find "%USERPROFILE%\Desktop\"
if not defined NODEDIR call :find "%USERPROFILE%\Documents\"
if not defined NODEDIR call :find "%LOCALAPPDATA%\"
if defined NODEDIR (
  set "PATH=%NODEDIR%;%PATH%"
  echo Node portatil: %NODEDIR%
  exit /b 0
)
echo Node portatil nao encontrado.
echo 1) Abra o zip node-v26.15.1-win-x64.zip e clique em Extrair Tudo
echo 2) Deixe a pasta node-v26.15.1-win-x64 em Downloads ou na pasta do projeto
echo 3) Rode PREPARAR.cmd de novo
pause
exit /b 1

:find
for /d %%D in ("%~1node-v*-win-x64") do if exist "%%~fD\node.exe" set "NODEDIR=%%~fD"
exit /b 0
