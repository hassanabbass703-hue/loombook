@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 or newer from https://nodejs.org & pause & exit /b 1)
start "" cmd /c "timeout /t 3 >nul & start http://127.0.0.1:3000"
node scripts/demo.js
pause
