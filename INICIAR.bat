@echo off
title Controla KZ — Backend
color 0A

echo.
echo  ============================================
echo   CONTROLA KZ — BACKEND API (Demo JSON)
echo  ============================================
echo.
echo  A iniciar servidor...

cd /d "%~dp0"

REM Inicia o servidor Node.js
start /B node src/app.js > backend.log 2>&1

timeout /t 3 /nobreak >nul

echo  Servidor iniciado na porta 4000
echo.
echo  A abrir tunel publico...
echo  (URL: https://controlakz-api.loca.lt)
echo.

REM Abre o tunel localtunnel com subdomain fixo
lt --port 4000 --subdomain controlakz-api

echo.
echo  Tunel encerrado. O servidor pode ainda estar a correr.
pause
