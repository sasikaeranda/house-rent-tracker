@echo off
title House Rent Tracking System - Local Server
color 0A

echo =======================================================
echo          HOUSE RENT TRACKING SYSTEM
echo =======================================================
echo.
echo Starting local system server...
echo.

:: Change directory to current script folder
cd /d "%~dp0"

:: Check Node.js path
set NODE_EXE="C:\Program Files\nodejs\node.exe"
if not exist %NODE_EXE% (
    set NODE_EXE=node
)

:: Check if node_modules exists, install if missing
if not exist "node_modules" (
    echo [INFO] First time setup: Installing required server packages...
    set NPM_CMD="C:\Program Files\nodejs\npm.cmd"
    if not exist %NPM_CMD% (
        set NPM_CMD=npm
    )
    call %NPM_CMD% install
)

:: Open web browser after 2 seconds delay
start "" http://localhost:3000

:: Start Node Express Server
echo [SUCCESS] Server starting at http://localhost:3000
echo [INFO] System Password: admin123
echo.
echo Leave this window open while using the application.
echo Press Ctrl+C or close this window to stop the server.
echo =======================================================
echo.

%NODE_EXE% server.js

pause
