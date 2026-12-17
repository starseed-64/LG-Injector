@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Error: Node.js ^(^>= 18^) is required to run LG Injector.
  echo Install it from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing LG Injector dependencies...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

node src\server.mjs %*
if errorlevel 1 (
  echo.
  echo LG Injector exited with an error.
  pause
)
