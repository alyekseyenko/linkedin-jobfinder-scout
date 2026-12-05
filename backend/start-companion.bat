@echo off
title Neural Companion Watchdog (porta 3009)
cd /d "%~dp0"
echo.
echo  Watchdog: mantem o agente LinkedIn sempre ON (1 clique).
echo  Mantem ESTA janela aberta OU corre install-companion-task.ps1 uma vez.
echo.
npm run companion:watch
pause
