@echo off
rem Doble clic para jugar: vigila tus Ctrl+C y te avisa si el objeto es mejora.
title PoE2 - vigilante de objetos
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto falta
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>23||(a===23&&b>=6)?0:1)"
if errorlevel 1 goto falta
node scripts\watch.ts
pause
exit /b
:falta
echo Falta configurar: abre primero instalar.cmd
pause
exit /b 1
