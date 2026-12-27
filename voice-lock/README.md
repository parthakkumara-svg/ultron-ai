# ULTRON Local Voiceprint Lock (Windows 11)

Lightweight local speaker verification backend powered by **FastAPI** and **Resemblyzer** (`VoiceEncoder`). Stores your biometric voiceprint strictly on your machine at `voice-lock/owner.npy` — no audio leaves your PC.

## Quick Setup (Windows PowerShell)

1. Open PowerShell inside the `voice-lock` folder:

```powershell
cd voice-lock
```

2. Create and activate a Python virtual environment (Python 3.10–3.12 recommended):

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
```

3. Install dependencies:

```powershell
python -m pip install --upgrade pip
pip install -r requirements.txt
```

> **Windows tip:** If `webrtcvad` fails to compile during `resemblyzer` install because Visual C++ Build Tools aren't installed, run:
> ```powershell
> pip install webrtcvad-wheels
> pip install resemblyzer --no-deps
> pip install librosa>=0.9.1 torch
> ```

4. Start the local server:

```powershell
.\start.bat
```

The server listens on `http://localhost:8765` (`http://127.0.0.1:8765`) with CORS enabled for:
- `http://localhost:5173`
- `http://127.0.0.1:5173`
- `https://ultron-ai-six-sigma.vercel.app`

## Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/status` | Returns `{ online: true, enrolled: boolean, threshold: 75.0, model_loaded: boolean }` |
| `POST` | `/enroll` | Accepts 3 WAV clips (`files` field), averages & L2-normalizes embeddings, saves `owner.npy` |
| `POST` | `/verify` | Accepts 1 WAV clip (`file` field), returns `{ ok: true, matched: boolean, score: 0-100 }` (default threshold `75%`) |
| `DELETE` | `/reset` | Deletes `owner.npy` so you can re-enroll |

## Using with ULTRON

1. Keep `start.bat` running in the background.
2. Open ULTRON → **Settings (⚙️)** → **VOICEPRINT LOCK**.
3. Confirm status reads **ONLINE**.
4. Click **Enroll Voice (3 Samples)** and say **"Jaago"** clearly during each 2.5-second recording.
5. Toggle **Voiceprint Lock** ON. Now whenever the **"Jaago"** wake word triggers, ULTRON verifies your voiceprint before running the command.

If the local server is closed/offline, ULTRON gracefully allows normal wake-word usage without errors.

## Note on HTTPS → localhost in Chrome

Modern Chrome allows `https://ultron-ai-six-sigma.vercel.app` to reach `http://localhost:8765` (Private Network Access). This server includes the `Access-Control-Allow-Private-Network: true` response header automatically. If Chrome prompts for local network permission, click **Allow**.

---

## Floating Desktop Orb (`overlay.py` — Live Web Sync)

A frameless, translucent, always-on-top circular ULTRON orb anchored above the Windows 11 taskbar. Embeds your live deployed web app (`https://ultron-ai-six-sigma.vercel.app`) via a persistent `QWebEngineView` bridge (`window.__ultronBridge`), so **all orb voice commands use your web Ultron brain, Gmail/Calendar/YouTube tools, Smart Notes, and sync directly into web Memory chat history**.

### Setup (Windows PowerShell)

```powershell
cd voice-lock
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements-orb.txt
copy .env.example .env
```

Optional: add `ELEVENLABS_API_KEY` and `ELEVENLABS_VOICE_ID` to `voice-lock\.env` for local ElevenLabs speech playback (otherwise it falls back automatically to **Windows SAPI `pyttsx3`**).

### Launch Silently (No Console Window)

Double-click `start-orb.bat` or run:

```powershell
.\start-orb.bat
```

### One-Time Sign-In Inside Mini Chat

1. Right-click the orb → **Show Mini Chat**.
2. Open **Settings (⚙️)** inside the Mini Chat panel and add your Gemini API key (and Google Workspace Client ID if you use Gmail/Calendar/YouTube).
3. Your keys, Google session, and all orb + chat history persist inside `voice-lock\.orb-web-profile\` across restarts.

### Controls

- **Click** the orb to start/stop listening or interrupt speaking/thinking.
- **Say `"Jaago"`** (variants: `jaago`, `jago`, `jagu`, `jaagu`, `जागो`) for hands-free voice queries synced straight into the web chat history.
- **Drag** the orb anywhere on screen (the subtitle pill follows right above it).
- **Right-click** for: *Start/Stop Listening*, *Show/Hide Mini Chat*, *Open Full Web Ultron*, *Toggle Always on Top*, and *Quit*.
- Diagnostic logs are written safely to `voice-lock\overlay.log`.

