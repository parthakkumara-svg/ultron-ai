@echo off
cd /d "%~dp0"

if exist ".venv\Scripts\activate.bat" (
    call ".venv\Scripts\activate.bat"
)

echo Starting ULTRON Local Backend (FastAPI + FFmpeg) on http://127.0.0.1:8765 ...
uvicorn main:app --host 127.0.0.1 --port 8765 --reload
