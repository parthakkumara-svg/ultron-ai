# ULTRON Local Backend (FastAPI + FFmpeg)

Standalone local Python backend (`Option 2`) for running FFmpeg video tools safely on your Windows 11 machine without touching the Vercel web build.

> **Note:** `voice-lock/server.py` also defaults to port `8765`. If you run both at the same time, start one on a different port (e.g. `--port 8766`) and update **Settings → Local Bridge → Bridge URL**.

## Windows 11 Setup (PowerShell)

1. Install FFmpeg (includes `ffprobe`):
   ```powershell
   winget install Gyan.FFmpeg
   ```
   Restart PowerShell afterward and verify:
   ```powershell
   ffmpeg -version
   ffprobe -version
   ```

2. Create a virtual environment and install dependencies:
   ```powershell
   cd local_backend
   python -m venv .venv
   .venv\Scripts\activate
   pip install -r requirements.txt
   ```
   *(Optional)* Enable local **Whisper SRT caption generation** (`POST /tools/whisper/captions`):
   ```powershell
   pip install faster-whisper
   ```

3. Start the local backend:
   ```powershell
   uvicorn main:app --host 127.0.0.1 --port 8765 --reload
   ```

4. Connect from the ULTRON web app:
   - Open **Settings → INTEGRATIONS → Local Bridge**.
   - Confirm the Bridge URL (`http://127.0.0.1:8765`).
   - Click **Test Connection** to verify **Online** + **FFmpeg** (and **whisper**, if installed).

## Security & Configuration

- **CORS (`ALLOWED_ORIGINS`):** Defaults strictly to `localhost` dev/preview origins and `https://ultron-ai-six-sigma.vercel.app`. Override via a comma-separated environment variable if needed:
  ```powershell
  $env:ALLOWED_ORIGINS="http://localhost:5173,https://ultron-ai-six-sigma.vercel.app"
  ```
- **Workspace boundary:** Any `path` parameter passed to `/tools/*` is strictly validated to stay inside `local_backend/workspace/`. Uploaded files and rendered outputs are written to `workspace/uploads/` and `workspace/outputs/` (git-ignored).

## Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Returns `{ status: "ok", ffmpeg: { installed, version }, skills: ["ffmpeg", ...("whisper" if importable)] }` |
| `POST` | `/tools/ffmpeg/info` | Accepts video `file` upload or `path` inside `workspace/`; returns duration, resolution, fps, codecs |
| `POST` | `/tools/ffmpeg/trim` | Trims between `start` and `end` seconds (stream copy with safe H.264/AAC re-encode fallback) |
| `POST` | `/tools/ffmpeg/remove-silence` | Runs `silencedetect` + `select`/`aselect` (`noise="-35dB"`, `min_silence=0.5`, `pad=0.1`) without overwriting original |
| `POST` | `/tools/ffmpeg/captions` | Burns `srt_file`, `srt_text`, or `captions_json` (`[{ start, end, text }]`) onto a video |
| `POST` | `/tools/whisper/captions` | Generates `.srt` captions via `faster_whisper` (`WhisperModel("small", compute_type="int8")`); returns graceful HTTP `503` if not installed |
| `GET` | `/files/{filename}` | Downloads rendered outputs (`.mp4`, `.srt`) from `workspace/outputs/` |
