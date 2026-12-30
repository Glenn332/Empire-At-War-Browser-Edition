@echo off
title Empire at War server
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo The server needs Node 24 or newer. Get it from https://nodejs.org
) else (
  node start.mjs %*
)
pause
