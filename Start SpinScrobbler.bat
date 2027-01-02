@echo off
cd /d "%~dp0"

where bash >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo Git Bash is required to run SpinScrobbler on Windows.
    echo Install Git for Windows from https://git-scm.com/download/win
    pause
    exit /b 1
)

bash -lc "./start.sh --open"
pause
