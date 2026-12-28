@echo off
title Conversor EPUB a PDF

where node >nul 2>&1
if errorlevel 1 (
  echo.
  echo   No se encontro Node.js instalado en este ordenador.
  echo   Descargalo gratis en https://nodejs.org e intentalo de nuevo.
  echo.
  pause
  exit /b 1
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:3456/health' -UseBasicParsing -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if errorlevel 1 (
  wscript "%~dp0app\Iniciar_Silencioso.vbs"
  timeout /t 2 /nobreak >nul
)

start "" "http://localhost:3456"
exit
