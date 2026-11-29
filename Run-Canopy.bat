@echo off
rem Runs Canopy from the source in this folder (no build) and opens it in the browser.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing packages the first time...
  call npm install
)
start "" http://localhost:5179/
call npx vite --port 5179 --strictPort
pause
