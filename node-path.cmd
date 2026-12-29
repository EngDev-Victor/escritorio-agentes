@echo off
set "HERE=%~dp0"
set "NODEDIR="
for /d %%D in ("%HERE%node-v*-win-x64") do set "NODEDIR=%%~fD"
if not defined NODEDIR (
  echo Node portatil nao encontrado.
  echo 1) Baixe o zip do Node.js para Windows x64
  echo 2) Extrair Tudo dentro da pasta do projeto
  echo 3) Rode PREPARAR.cmd de novo
  pause
  exit /b 1
)
set "PATH=%NODEDIR%;%PATH%"
echo Node portatil: %NODEDIR%
