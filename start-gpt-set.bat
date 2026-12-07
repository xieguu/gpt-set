@echo off
setlocal
set "ROOT=%~dp0"
set "CLIENT_DIR=%ROOT%client"

echo [GPT Set] Launching GPT Set desktop client...
if exist "%CLIENT_DIR%\node_modules\electron\dist\electron.exe" (
  start "" /D "%CLIENT_DIR%" "%CLIENT_DIR%\node_modules\electron\dist\electron.exe" "%CLIENT_DIR%"
) else (
  cd /d "%CLIENT_DIR%"
  call npm start
)
endlocal
