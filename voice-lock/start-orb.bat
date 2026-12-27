@echo off
setlocal
cd /d "%~dp0"

if exist "venv\Scripts\pythonw.exe" (
    start "" "venv\Scripts\pythonw.exe" "%~dp0overlay.py"
    exit /b 0
)

if exist ".venv\Scripts\pythonw.exe" (
    start "" ".venv\Scripts\pythonw.exe" "%~dp0overlay.py"
    exit /b 0
)

where pythonw.exe >nul 2>nul
if %ERRORLEVEL%==0 (
    start "" pythonw.exe "%~dp0overlay.py"
    exit /b 0
)

echo [ULTRON Orb] Could not find pythonw.exe. Create a venv and install requirements-orb.txt first.
pause
