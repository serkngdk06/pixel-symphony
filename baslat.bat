@echo off
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:5173
  node sunucu.js
) else (
  start "" index.html
)
