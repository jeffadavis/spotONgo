@echo off
REM Double-click to start the spotONgo Eos helper and open the app.
REM Leave this window open while you work. Close it to stop the helper.
title spotONgo helper
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo spotONgo needs Node.js ^(free^) to talk to Eos.
  echo Install the LTS version from nodejs.org, then double-click Start spotONgo again.
  start "" "https://nodejs.org/"
  pause
  exit /b 1
)
echo spotONgo helper
echo Leave this window open while you work. Close it to stop.
echo.
node eos-bridge.js --open
pause
