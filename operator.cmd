@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "BOT_NODE=%~dp0runtime\node.exe"
if exist "%BOT_NODE%" goto run
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 required. https://nodejs.org/
  pause
  exit /b 1
)
set "BOT_NODE=node"
:run
"%BOT_NODE%" --disable-warning=ExperimentalWarning "operator.js"
if errorlevel 1 pause
