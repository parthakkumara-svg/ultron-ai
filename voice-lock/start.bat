@echo off
setlocal
cd /d "%~dp0"

if exist "venv\Scripts\activate.bat" (
    call "venv\Scripts\activate.bat"
) else if exist ".venv\Scripts\activate.bat" (
    call ".venv\Scripts\activate.bat"
) else (
    echo [ULTRON Voice Lock] No virtual environment found. Using system Python.
    echo Run setup from voice-lock\README.md first if packages are missing.
)

echo [ULTRON Voice Lock] Starting local biometric server on http://127.0.0.1:8765 ...
uvicorn server:app --host 127.0.0.1 --port 8765
