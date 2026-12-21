@echo off
rem Doble clic la primera vez: deja todo configurado para tu PC y tu personaje.
title PoE2 - instalacion
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto sinnode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>23||(a===23&&b>=6)?0:1)"
if errorlevel 1 goto sinnode
if not exist "node_modules\@modelcontextprotocol" call npm install --omit=dev --no-audit --no-fund
node scripts\instalar.ts
pause
exit /b
:sinnode
echo Falta Node.js 23.6 o mas nuevo. Bajalo gratis de https://nodejs.org (version LTS),
echo instalalo con las opciones que trae y vuelve a abrir este archivo.
pause
