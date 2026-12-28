@echo off
cd /d "%~dp0"
echo Iniciando Conversor de EPUB a PDF...
node server.js --open
pause
