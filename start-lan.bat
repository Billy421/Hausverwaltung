@echo off
chcp 65001 >nul
setlocal
set HOST=0.0.0.0
if "%PORT%"=="" set PORT=3000

echo.
echo Starte Hausverwaltung im LAN/VPN-Modus (HOST=%HOST%, PORT=%PORT%)...
echo Bitte stellen Sie sicher, dass der Passwortschutz in den Einstellungen aktiviert ist.
echo.

call npm.cmd start
