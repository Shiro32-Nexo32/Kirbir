@echo off
cd /d "%~dp0"
echo Iniciando Kirby Island...
"%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
if errorlevel 1 pause
