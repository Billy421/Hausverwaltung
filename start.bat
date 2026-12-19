@echo off
setlocal
cd /d "%~dp0"

if not exist "server\dist\index.js" (
  echo Baue Anwendung...
  call npm.cmd run build
  if errorlevel 1 (
    echo Build fehlgeschlagen.
    pause
    exit /b 1
  )
)

if not exist "client\dist\index.html" (
  echo Baue Frontend...
  call npm.cmd run build
  if errorlevel 1 (
    echo Build fehlgeschlagen.
    pause
    exit /b 1
  )
)

echo Starte Hausverwaltung auf http://localhost:3000 ...
start "" http://localhost:3000
node server\dist\index.js
pause
