@echo off
cd /d "C:\Users\usuario\.gemini\antigravity\scratch\kirby-island"
echo Iniciando Kirby Island...
call npx electron .
if errorlevel 1 pause
