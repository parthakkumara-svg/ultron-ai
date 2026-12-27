"""ULTRON standalone floating desktop voice assistant orb for Windows 11.

Embeds the live deployed ULTRON web app (https://ultron-ai-six-sigma.vercel.app)
inside a persistent PyQt6 QWebEngineView bridge so every spoken orb command:
  - Uses the web app's Gemini brain, memory, Gmail/Calendar/YouTube tools, and settings
  - Syncs automatically into the web chat history (localStorage)
  - Never duplicates Gemini calls inside Python

Audio playback uses the web app's own ElevenLabs (eleven_multilingual_v2) player
inside QWebEngineView (PlaybackRequiresUserGesture=False); Python pyttsx3 fallback
is disabled while the web app is loaded, and JS audio console errors are logged to
stdout and voice-lock/overlay.log.

Launch silently with voice-lock/start-orb.bat (pythonw.exe, no console window).
"""

from __future__ import annotations

import io
import json
import logging
import math
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import webbrowser
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

# Configure Qt WebEngine Chromium GPU flags BEFORE importing PyQt6 or creating QApplication
os.environ.setdefault(
    "QTWEBENGINE_CHROMIUM_FLAGS",
    "--enable-gpu-rasterization --enable-zero-copy --ignore-gpu-blocklist --enable-webgl --disable-software-rasterizer",
)

from dotenv import load_dotenv
from PyQt6.QtCore import QObject, QPoint, QPointF, QRectF, Qt, QTimer, QUrl, pyqtSignal
from PyQt6.QtGui import (
    QAction,
    QBrush,
    QColor,
    QConicalGradient,
    QFont,
    QGuiApplication,
    QMouseEvent,
    QPainter,
    QPainterPath,
    QPen,
    QRadialGradient,
)
from PyQt6.QtWebEngineCore import (
    QWebEnginePage,
    QWebEngineProfile,
    QWebEngineScript,
    QWebEngineSettings,
)
from PyQt6.QtWebEngineWidgets import QWebEngineView
from PyQt6.QtWidgets import (
    QApplication,
    QGraphicsDropShadowEffect,
    QHBoxLayout,
    QLabel,
    QMenu,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"
LOG_PATH = BASE_DIR / "overlay.log"
PROFILE_DIR = BASE_DIR / ".orb-web-profile"

if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from orchestrator import (
    VALID_ROLES,
    classify_with_optional_groq,
    has_explicit_open_youtube_intent,
    is_creator_content_prompt,
    strip_surrounding_quotes,
)

load_dotenv(ENV_PATH)

# Safe file logging so pythonw.exe (where stdout/stderr are None) never crashes
logging.basicConfig(
    filename=str(LOG_PATH),
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("ultron-orb")

ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY", "").strip()
ELEVENLABS_VOICE_ID = os.getenv("ELEVENLABS_VOICE_ID", "").strip()
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
ULTRON_WEB_URL = os.getenv("ULTRON_WEB_URL", "https://ultron-ai-six-sigma.vercel.app").strip()

BRIDGE_POLL_INTERVAL_MS = 180
BRIDGE_TIMEOUT_SEC = 22.0
BRIDGE_READY_WAIT_MS = 10000
FORCE_NO_BLUR = os.getenv("ULTRON_ORB_NO_BLUR", "").strip().lower() in ("1", "true", "yes")

# Fast wake-word VAD tuning (low latency for "jaago", slightly longer pause for full commands)
WAKE_ENERGY_THRESHOLD = 180
WAKE_PAUSE_THRESHOLD = 0.42
WAKE_NON_SPEAKING_DURATION = 0.25
WAKE_PHRASE_THRESHOLD = 0.12
WAKE_LISTEN_TIMEOUT_SEC = 0.9
WAKE_PHRASE_TIME_LIMIT_SEC = 1.8
WAKE_SD_CHUNK_SEC = 0.05
WAKE_SD_RMS_THRESHOLD = 0.008

CMD_PAUSE_THRESHOLD = 0.62
CMD_NON_SPEAKING_DURATION = 0.35

FOLLOW_UP_WINDOW_SEC = 7.0
FOLLOW_UP_ECHO_GUARD_SEC = 0.22
MIC_DEVICE_CHECK_INTERVAL_SEC = 3.5

WAKE_WORD_VARIANTS = (
    "jaago",
    "jago",
    "jagao",
    "jaag",
    "jag",
    "jaagu",
    "jagu",
    "djago",
    "ago",
    "ja go",
    "जागो",
    "जगो",
    "जाग",
    "जगाओ",
)
WAKE_PATTERNS = [
    # Distinctive multi-character Latin STT variants (longest first, case-insensitive partial matching)
    re.compile(
        r"(?:(?:hey|hay|hi|hello|ok|okay|yo|oye|are|arre|sun|suno|ultron)\s+)?"
        r"(?:jaago|jago|jagao|jaagu|djago|ja\s+go|jaag)[,.!?\s]*",
        re.IGNORECASE,
    ),
    # Short/prefix-ambiguous Latin STT mishearings with safe word boundaries (avoids "dragon", "chicago", "jaguar")
    re.compile(
        r"\b(?:(?:hey|hay|hi|hello|ok|okay|yo|oye|are|arre|sun|suno|ultron)\s+)?"
        r"(?:jagu|jag|ago)\b[,.!?\s]*",
        re.IGNORECASE,
    ),
    # Devanagari variants (Unicode-safe partial matching)
    re.compile(
        r"(?:अरे\s+|ओये\s+|सुनो\s+|हे\s+)?(?:जागो|जगो|जगाओ|जाग)[,.!?।\s]*",
        re.UNICODE,
    ),
]

STOP_PATTERN = re.compile(
    r"^(?:(?:hey|hay|ok|okay)\s+)?(?:jaago|jago|jagao|jaagu|jagu|jaag|jag|djago|ago|ja\s+go|जागो|जगो|जगाओ|जाग|ultron)?[,.!\s]*"
    r"(?:stop|chup|quiet|ruko|ruk\s+jao|ruk\s+ja|bas|bass|so\s+jao|so\s+ja|bye|bye\s+bye|"
    r"good\s*bye|good\s*night|alvida|go\s+to\s+sleep|sleep|shut\s*up|be\s*quiet|"
    r"bas\s+karo|bass\s+karo|band\s+karo|chup\s+ho\s*jao|chup\s+karo|shant|"
    r"that'?s\s+all|never\s*mind|nothing|no\s+thanks|"
    r"रुक\s+जाओ|रुक\s+जा|रुको|बस|सो\s+जाओ|सो\s+जा|बाय|अलविदा|चुप|शांत)[.!?।]*$",
    re.IGNORECASE | re.UNICODE,
)


def _console_log(message: str) -> None:
    """Log to overlay.log and print live to stdout (safe under pythonw.exe)."""
    logger.info(message)
    if sys.stdout is not None:
        try:
            print(message, flush=True)
        except Exception:
            pass

# ---------------------------------------------------------------------------
# Detached Browser Launcher (Default: Google Chrome + Explicit Overrides)
# ---------------------------------------------------------------------------

_BROWSER_OVERRIDE_PATTERNS: list[tuple[re.Pattern, str]] = [
    (re.compile(r"\b(?:microsoft\s+edge|ms\s+edge|edge)\s+(?:mein|me|pe|par)\b|\b(?:in|on|using|via|with)\s+(?:microsoft\s+edge|ms\s+edge|edge)\b", re.IGNORECASE), "edge"),
    (re.compile(r"\b(?:mozilla\s+firefox|firefox|mozilla)\s+(?:mein|me|pe|par)\b|\b(?:in|on|using|via|with)\s+(?:mozilla\s+firefox|firefox|mozilla)\b", re.IGNORECASE), "firefox"),
    (re.compile(r"\b(?:brave(?:\s+browser)?)\s+(?:mein|me|pe|par)\b|\b(?:in|on|using|via|with)\s+(?:brave(?:\s+browser)?)\b", re.IGNORECASE), "brave"),
    (re.compile(r"\b(?:google\s+chrome|chrome)\s+(?:mein|me|pe|par)\b|\b(?:in|on|using|via|with)\s+(?:google\s+chrome|chrome)\b", re.IGNORECASE), "chrome"),
]

_BROWSER_CANDIDATES: dict[str, tuple[str, ...]] = {
    "chrome": ("chrome", "chrome.exe", "google-chrome", "google-chrome-stable"),
    "edge": ("msedge", "msedge.exe", "microsoft-edge"),
    "firefox": ("firefox", "firefox.exe"),
    "brave": ("brave", "brave.exe", "brave-browser"),
}

_recent_urls_lock = threading.Lock()
_recent_opened_urls: dict[str, float] = {}
_browser_hint_lock = threading.Lock()
_pending_browser_hint: tuple[Optional[str], float] = (None, 0.0)


def detect_browser_override(text: str) -> Optional[str]:
    """Detect explicit browser override in English or Hinglish commands."""
    if not text:
        return None
    for pattern, browser in _BROWSER_OVERRIDE_PATTERNS:
        if pattern.search(text):
            return browser
    return None


def set_pending_browser_hint(browser: Optional[str]) -> None:
    """Temporarily record an explicit browser override for QWebEngine createWindow()."""
    with _browser_hint_lock:
        global _pending_browser_hint
        _pending_browser_hint = (browser, time.monotonic())


def _consume_pending_browser_hint(max_age_sec: float = 10.0) -> Optional[str]:
    with _browser_hint_lock:
        global _pending_browser_hint
        browser, ts = _pending_browser_hint
        if browser and (time.monotonic() - ts) <= max_age_sec:
            _pending_browser_hint = (None, 0.0)
            return browser
        return None


def _windows_browser_paths(browser: str) -> list[Path]:
    pf = Path(os.environ.get("PROGRAMFILES", r"C:\Program Files"))
    pfx86 = Path(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"))
    local = Path(os.environ.get("LOCALAPPDATA", ""))
    rel_map: dict[str, list[Path]] = {
        "chrome": [
            pf / "Google" / "Chrome" / "Application" / "chrome.exe",
            pfx86 / "Google" / "Chrome" / "Application" / "chrome.exe",
            local / "Google" / "Chrome" / "Application" / "chrome.exe",
        ],
        "edge": [
            pfx86 / "Microsoft" / "Edge" / "Application" / "msedge.exe",
            pf / "Microsoft" / "Edge" / "Application" / "msedge.exe",
            local / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        ],
        "firefox": [
            pf / "Mozilla Firefox" / "firefox.exe",
            pfx86 / "Mozilla Firefox" / "firefox.exe",
            local / "Mozilla Firefox" / "firefox.exe",
        ],
        "brave": [
            pf / "BraveSoftware" / "Brave-Browser" / "Application" / "brave.exe",
            pfx86 / "BraveSoftware" / "Brave-Browser" / "Application" / "brave.exe",
            local / "BraveSoftware" / "Brave-Browser" / "Application" / "brave.exe",
        ],
    }
    return rel_map.get(browser, [])


def find_browser_executable(browser: str) -> Optional[str]:
    """Locate a browser executable via PATH first, then standard Windows install locations."""
    key = browser.lower().strip()
    for name in _BROWSER_CANDIDATES.get(key, ()):
        found = shutil.which(name)
        if found:
            return found

    if os.name == "nt":
        for path in _windows_browser_paths(key):
            if str(path) and path.exists():
                return str(path)
    return None


def _launch_detached_browser(executable: str, url: str) -> bool:
    """Spawn a browser as a fully detached process so closing it never quits the orb."""
    kwargs: dict = {
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "close_fds": True,
    }
    if os.name == "nt":
        detached_flag = getattr(subprocess, "DETACHED_PROCESS", 0)
        new_group_flag = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        kwargs["creationflags"] = detached_flag | new_group_flag
    else:
        kwargs["start_new_session"] = True

    try:
        subprocess.Popen([executable, url], **kwargs)
        return True
    except Exception as exc:
        logger.warning("Failed to launch detached browser '%s': %s", executable, exc)
        return False


def open_url_in_browser(
    url: str,
    preferred_browser: Optional[str] = None,
    query_hint: str = "",
    dedupe_sec: float = 4.0,
) -> str:
    """Open an http(s) URL in Google Chrome by default, or in an explicitly requested browser."""
    clean_url = (url or "").strip()
    if not clean_url:
        return "invalid"
    parsed = urlparse(clean_url)
    if parsed.scheme not in ("http", "https"):
        logger.warning("Blocked non-http(s) URL launch: %s", clean_url)
        return "blocked"

    now = time.monotonic()
    with _recent_urls_lock:
        expired = [u for u, ts in _recent_opened_urls.items() if (now - ts) > dedupe_sec]
        for u in expired:
            del _recent_opened_urls[u]
        if clean_url in _recent_opened_urls:
            logger.info("Skipped duplicate URL launch within %.1fs: %s", dedupe_sec, clean_url)
            return "deduped"
        _recent_opened_urls[clean_url] = now

    target = (preferred_browser or "").strip().lower() or detect_browser_override(query_hint) or "chrome"
    if target not in _BROWSER_CANDIDATES:
        target = "chrome"

    exe = find_browser_executable(target)
    if exe and _launch_detached_browser(exe, clean_url):
        logger.info("Opened %s in detached %s (%s)", clean_url, target, exe)
        return target

    if target != "chrome":
        logger.warning("Requested browser '%s' not found; falling back to Google Chrome.", target)
        chrome_exe = find_browser_executable("chrome")
        if chrome_exe and _launch_detached_browser(chrome_exe, clean_url):
            logger.info("Opened %s in detached chrome (%s)", clean_url, chrome_exe)
            return "chrome"

    logger.warning("Chrome executable not found; falling back to OS default browser.")
    try:
        webbrowser.open(clean_url)
        return "default"
    except Exception as exc:
        logger.warning("Fallback webbrowser.open failed: %s", exc)
        return "failed"


STATE_IDLE = "IDLE"
STATE_LISTENING = "LISTENING"
STATE_THINKING = "THINKING"
STATE_SPEAKING = "SPEAKING"


def sanitize_for_speech(text: str) -> str:
    """Strip markdown, URLs, and emojis so speech output stays crisp."""
    cleaned = re.sub(r"```[\s\S]*?```", " ", text)
    cleaned = re.sub(r"`([^`]*)`", r"\1", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\((?:https?://[^)]+)\)", r"\1", cleaned)
    cleaned = re.sub(r"https?://\S+", "", cleaned)
    cleaned = re.sub(r"[*_#~`>|]+", "", cleaned)
    cleaned = re.sub(
        r"[\U0001F300-\U0001FAFF\U00002600-\U000027BF\uFE0F\u200D]+",
        "",
        cleaned,
    )
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def match_wake_word(transcript: str) -> tuple[bool, str]:
    """Return (matched, trailing_command) for the Jaago wake word."""
    clean = transcript.strip()
    if not clean:
        return False, ""
    for pattern in WAKE_PATTERNS:
        m = pattern.search(clean)
        if m:
            trailing = clean[m.end() :].lstrip(" ,.;:!-–—।\t").strip()
            return True, trailing
    return False, ""


# ---------------------------------------------------------------------------
# Audio Capture (SpeechRecognition + PyAudio, cached sounddevice fallback)
# ---------------------------------------------------------------------------

_pyaudio_available: Optional[bool] = None
_ambient_calibrated = False


def get_default_input_device(
    prefer_pyaudio: bool = True,
) -> tuple[Optional[int], str, str]:
    """Query the current OS default input microphone freshly (detects newly plugged/BT headsets)."""
    if prefer_pyaudio:
        pa = None
        try:
            import pyaudio

            pa = pyaudio.PyAudio()
            info = pa.get_default_input_device_info()
            idx = info.get("index")
            name = str(info.get("name") or "Default Input").strip()
            return (int(idx) if idx is not None else None, name, "PyAudio")
        except Exception:
            pass
        finally:
            if pa is not None:
                try:
                    pa.terminate()
                except Exception:
                    pass

    try:
        import sounddevice as sd

        info = sd.query_devices(kind="input")
        if isinstance(info, dict):
            idx = info.get("index")
            name = str(info.get("name") or "Default Input").strip()
            return (int(idx) if idx is not None else None, name, "sounddevice")
    except Exception:
        pass

    return (None, "System Default", "unknown")


def _record_audio_with_sounddevice(
    duration_sec: float = 5.0,
    silence_stop_sec: float = WAKE_PAUSE_THRESHOLD,
    sample_rate: int = 16000,
    stop_event: Optional[threading.Event] = None,
    rms_threshold: float = WAKE_SD_RMS_THRESHOLD,
    chunk_sec: float = WAKE_SD_CHUNK_SEC,
    device_index: Optional[int] = None,
):
    """Fast-VAD fallback recorder using sounddevice when PyAudio is absent."""
    import numpy as np
    import sounddevice as sd
    import speech_recognition as sr

    chunk_samples = max(256, int(sample_rate * chunk_sec))
    max_chunks = max(1, int(duration_sec / chunk_sec))
    silence_chunks_limit = max(2, int(silence_stop_sec / chunk_sec))

    frames = []
    speech_started = False
    silence_chunks = 0

    stream_kwargs = {
        "samplerate": sample_rate,
        "channels": 1,
        "dtype": "float32",
        "blocksize": chunk_samples,
    }
    if device_index is not None:
        stream_kwargs["device"] = device_index

    with sd.InputStream(**stream_kwargs) as stream:
        for _ in range(max_chunks):
            if stop_event and stop_event.is_set():
                return None
            data, _overflow = stream.read(chunk_samples)
            mono = data[:, 0].copy()
            frames.append(mono)
            rms = float(np.sqrt(np.mean(mono * mono))) if mono.size else 0.0
            if rms >= rms_threshold:
                speech_started = True
                silence_chunks = 0
            elif speech_started:
                silence_chunks += 1
                if silence_chunks >= silence_chunks_limit:
                    break

    if not frames or not speech_started:
        return None

    pcm = np.concatenate(frames)
    pcm = np.clip(pcm, -1.0, 1.0)
    int16_bytes = (pcm * 32767.0).astype(np.int16).tobytes()
    return sr.AudioData(int16_bytes, sample_rate, 2)


def capture_utterance(
    recognizer,
    timeout: float = 4.0,
    phrase_time_limit: float = 7.5,
    stop_event: Optional[threading.Event] = None,
    silence_stop_sec: float = CMD_PAUSE_THRESHOLD,
    persistent_source=None,
    device_index: Optional[int] = None,
):
    """Capture one utterance using a persistent PyAudio source if available, else sounddevice."""
    global _pyaudio_available, _ambient_calibrated
    import speech_recognition as sr

    if persistent_source is not None:
        return recognizer.listen(
            persistent_source,
            timeout=timeout,
            phrase_time_limit=phrase_time_limit,
        )

    if _pyaudio_available is not False:
        try:
            with sr.Microphone(device_index=device_index) as source:
                if not _ambient_calibrated:
                    recognizer.adjust_for_ambient_noise(source, duration=0.15)
                    _ambient_calibrated = True
                _pyaudio_available = True
                return recognizer.listen(
                    source,
                    timeout=timeout,
                    phrase_time_limit=phrase_time_limit,
                )
        except sr.WaitTimeoutError:
            raise
        except (AttributeError, OSError, ModuleNotFoundError, ImportError) as exc:
            _pyaudio_available = False
            logger.info("PyAudio microphone unavailable (%s); using sounddevice fallback.", exc)

    return _record_audio_with_sounddevice(
        duration_sec=phrase_time_limit,
        silence_stop_sec=silence_stop_sec,
        stop_event=stop_event,
        device_index=device_index,
    )


def transcribe_audio(recognizer, audio, language: str = "en-IN") -> str:
    """Transcribe AudioData using Google Speech Recognition tuned for Indian accents."""
    import speech_recognition as sr

    if audio is None:
        return ""
    try:
        return recognizer.recognize_google(audio, language=language).strip()
    except sr.UnknownValueError:
        return ""
    except sr.RequestError as exc:
        logger.warning("Speech recognition request failed: %s", exc)
        return ""


# ---------------------------------------------------------------------------
# Local TTS Playback (ElevenLabs via pygame, Windows SAPI pyttsx3 fallback)
# ---------------------------------------------------------------------------

class UltronSpeaker:
    def __init__(self, api_key: str, voice_id: str) -> None:
        self.api_key = api_key
        self.voice_id = voice_id
        self._stop_event = threading.Event()
        self._lock = threading.Lock()
        self._gen_lock = threading.Lock()
        self._generation = 0
        self._queue: queue.Queue[Optional[tuple[int, str]]] = queue.Queue()
        self._worker_thread: Optional[threading.Thread] = None
        self._idle_event = threading.Event()
        self._idle_event.set()
        self._shutdown_requested = False
        self._pygame_ready = False
        self._active_sapi_engine = None

    def _ensure_worker(self) -> None:
        with self._gen_lock:
            if self._shutdown_requested:
                return
            if self._worker_thread is None or not self._worker_thread.is_alive():
                self._worker_thread = threading.Thread(
                    target=self._worker_loop,
                    name="ultron-tts-queue",
                    daemon=True,
                )
                self._worker_thread.start()

    def _worker_loop(self) -> None:
        while not self._shutdown_requested:
            try:
                item = self._queue.get(timeout=0.5)
            except queue.Empty:
                if self._queue.empty():
                    self._idle_event.set()
                continue
            if item is None:
                self._queue.task_done()
                self._idle_event.set()
                break
            item_gen, clean_text = item
            try:
                with self._gen_lock:
                    if item_gen != self._generation:
                        continue
                    self._stop_event.clear()
                self._speak_now(clean_text)
            except Exception as exc:
                logger.exception("TTS worker recovered from unexpected error: %s", exc)
            finally:
                self._queue.task_done()
                if self._queue.empty():
                    self._idle_event.set()

    def wait_until_idle(
        self,
        timeout: float = 45.0,
        cancel_event: Optional[threading.Event] = None,
    ) -> bool:
        """Wait until queued TTS playback completes so follow-up listening never hears Ultron."""
        deadline = time.monotonic() + timeout
        while not self._idle_event.is_set():
            if cancel_event is not None and cancel_event.is_set():
                return False
            if self._shutdown_requested:
                return False
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return False
            self._idle_event.wait(timeout=min(0.1, remaining))
        return True

    def enqueue(self, text: str, interrupt: bool = False) -> None:
        """Queue a spoken reply safely so rapid responses never overlap or get dropped."""
        clean = sanitize_for_speech(text)
        if not clean:
            return
        if interrupt:
            self.stop()
        with self._gen_lock:
            if self._shutdown_requested:
                return
            gen = self._generation
        self._idle_event.clear()
        self._queue.put((gen, clean))
        self._ensure_worker()

    def stop(self) -> None:
        with self._gen_lock:
            self._generation += 1
        # Drain pending queued replies without blocking
        while True:
            try:
                self._queue.get_nowait()
                self._queue.task_done()
            except queue.Empty:
                break
        self._stop_event.set()
        try:
            import pygame

            if pygame.mixer.get_init():
                pygame.mixer.music.stop()
        except Exception:
            pass
        engine = self._active_sapi_engine
        if engine is not None:
            try:
                engine.stop()
            except Exception:
                pass
        self._idle_event.set()

    def shutdown(self) -> None:
        with self._gen_lock:
            self._shutdown_requested = True
        self.stop()
        self._queue.put(None)

    def _ensure_pygame(self) -> bool:
        try:
            import pygame

            if not pygame.mixer.get_init():
                pygame.mixer.init(frequency=44100, size=-16, channels=2, buffer=1024)
            self._pygame_ready = True
            return True
        except Exception as exc:
            self._pygame_ready = False
            logger.warning("pygame mixer init failed: %s", exc)
            return False

    def _play_mp3_bytes(self, audio_bytes: bytes) -> bool:
        if not self._ensure_pygame():
            return False
        import pygame

        tmp_path: Optional[str] = None
        try:
            time.sleep(0.12)
            if self._stop_event.is_set():
                return True

            # Always force full volume so a prior interrupt or system glitch never leaves playback muted
            try:
                pygame.mixer.music.set_volume(1.0)
            except Exception:
                pass

            try:
                pygame.mixer.music.load(io.BytesIO(audio_bytes), "mp3")
            except Exception:
                with tempfile.NamedTemporaryFile(delete=False, suffix=".mp3") as tmp:
                    tmp.write(audio_bytes)
                    tmp_path = tmp.name
                pygame.mixer.music.load(tmp_path)

            pygame.mixer.music.play()
            while pygame.mixer.music.get_busy():
                if self._stop_event.is_set():
                    pygame.mixer.music.stop()
                    break
                time.sleep(0.05)
            try:
                pygame.mixer.music.unload()
            except Exception:
                pass
            return True
        except Exception as exc:
            self._pygame_ready = False
            logger.warning("pygame MP3 playback failed: %s", exc)
            return False
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass

    def _speak_elevenlabs(self, text: str) -> bool:
        if not self.api_key or not self.voice_id:
            return False

        import requests

        endpoint = f"https://api.elevenlabs.io/v1/text-to-speech/{self.voice_id}"
        for attempt in range(1, 3):
            if self._stop_event.is_set():
                return True
            try:
                resp = requests.post(
                    endpoint,
                    headers={
                        "xi-api-key": self.api_key,
                        "Content-Type": "application/json",
                        "Accept": "audio/mpeg",
                    },
                    json={
                        "text": text,
                        "model_id": "eleven_multilingual_v2",
                        "voice_settings": {
                            "stability": 0.48,
                            "similarity_boost": 0.78,
                            "style": 0.2,
                            "use_speaker_boost": True,
                        },
                    },
                    timeout=15,
                )
                if resp.status_code in (429, 502, 503, 504) and attempt < 2:
                    logger.warning(
                        "ElevenLabs HTTP %s (%s) — retrying once in 0.35s...",
                        resp.status_code,
                        resp.text[:140],
                    )
                    time.sleep(0.35)
                    continue
                if resp.status_code != 200:
                    logger.warning(
                        "ElevenLabs HTTP %s (%s) — falling back to pyttsx3.",
                        resp.status_code,
                        resp.text[:140],
                    )
                    return False
                if not resp.content or len(resp.content) < 64:
                    if attempt < 2:
                        logger.warning("ElevenLabs returned empty audio — retrying once in 0.35s...")
                        time.sleep(0.35)
                        continue
                    logger.warning("ElevenLabs returned empty audio — falling back to pyttsx3.")
                    return False
                return self._play_mp3_bytes(resp.content)
            except Exception as exc:
                if attempt < 2 and not self._stop_event.is_set():
                    logger.warning("ElevenLabs error (%s) — retrying once in 0.35s...", exc)
                    time.sleep(0.35)
                    continue
                logger.warning("ElevenLabs error (%s) — falling back to pyttsx3.", exc)
                return False
        return False

    def _speak_pyttsx3(self, text: str) -> None:
        if self._stop_event.is_set():
            return
        com_initialized = False
        try:
            try:
                import pythoncom

                pythoncom.CoInitialize()
                com_initialized = True
            except Exception:
                pass

            import pyttsx3

            engine = pyttsx3.init()
            self._active_sapi_engine = engine
            engine.setProperty("rate", 182)
            engine.setProperty("volume", 1.0)

            try:
                voices = engine.getProperty("voices") or []
                for voice in voices:
                    vid = f"{getattr(voice, 'id', '')} {getattr(voice, 'name', '')}".lower()
                    if "en-in" in vid or "india" in vid or "heera" in vid or "ravi" in vid:
                        engine.setProperty("voice", voice.id)
                        break
            except Exception:
                pass

            if not self._stop_event.is_set():
                logger.info("Playing reply via local pyttsx3 fallback TTS.")
                engine.say(text)
                engine.runAndWait()
        except Exception as exc:
            logger.warning("pyttsx3 playback failed: %s", exc)
        finally:
            self._active_sapi_engine = None
            if com_initialized:
                try:
                    import pythoncom

                    pythoncom.CoUninitialize()
                except Exception:
                    pass

    def _speak_now(self, clean: str) -> None:
        with self._lock:
            if self._stop_event.is_set():
                return
            if self._speak_elevenlabs(clean):
                return
            self._speak_pyttsx3(clean)

    def speak(self, text: str) -> None:
        clean = sanitize_for_speech(text)
        if not clean:
            return
        with self._gen_lock:
            self._stop_event.clear()
        self._speak_now(clean)


# ---------------------------------------------------------------------------
# Embedded QWebEngineView Bridge + Expandable Mini Chat Window
# ---------------------------------------------------------------------------

class UltronWebPage(QWebEnginePage):
    """Routes external target=_blank links to the user's browser while keeping app/OAuth inside."""

    def __init__(self, profile: QWebEngineProfile, parent: Optional[QObject] = None) -> None:
        super().__init__(profile, parent)
        self.featurePermissionRequested.connect(self._on_permission_requested)

    def javaScriptConsoleMessage(
        self,
        level: QWebEnginePage.JavaScriptConsoleMessageLevel,
        message: str,
        lineNumber: int,
        sourceID: str,
    ) -> None:
        level_map = {
            QWebEnginePage.JavaScriptConsoleMessageLevel.InfoMessageLevel: "INFO",
            QWebEnginePage.JavaScriptConsoleMessageLevel.WarningMessageLevel: "WARN",
            QWebEnginePage.JavaScriptConsoleMessageLevel.ErrorMessageLevel: "ERROR",
        }
        level_name = level_map.get(level, "LOG")
        source_short = sourceID.rsplit("/", 1)[-1] if sourceID else "page"
        formatted = f"[JS {level_name}] {message} ({source_short}:{lineNumber})"

        # Highlight audio/TTS/ElevenLabs/autoplay messages and all warnings/errors to stdout
        lower_msg = message.lower()
        is_audio_related = any(
            tok in lower_msg
            for tok in (
                "tts",
                "elevenlabs",
                "audio",
                "play(",
                "notallowed",
                "autoplay",
                "speech",
                "audiocontext",
                "voice",
                "media",
            )
        )

        if (
            level
            in (
                QWebEnginePage.JavaScriptConsoleMessageLevel.WarningMessageLevel,
                QWebEnginePage.JavaScriptConsoleMessageLevel.ErrorMessageLevel,
            )
            or is_audio_related
        ):
            if sys.stdout is not None:
                try:
                    print(formatted, flush=True)
                except Exception:
                    pass
            if level == QWebEnginePage.JavaScriptConsoleMessageLevel.ErrorMessageLevel:
                logger.error(formatted)
            elif level == QWebEnginePage.JavaScriptConsoleMessageLevel.WarningMessageLevel:
                logger.warning(formatted)
            else:
                logger.info(formatted)

    def _on_permission_requested(self, origin: QUrl, feature: QWebEnginePage.Feature) -> None:
        if feature == QWebEnginePage.Feature.MediaAudioCapture:
            self.setFeaturePermission(
                origin,
                feature,
                QWebEnginePage.PermissionPolicy.PermissionGrantedByUser,
            )
        else:
            self.setFeaturePermission(
                origin,
                feature,
                QWebEnginePage.PermissionPolicy.PermissionDeniedByUser,
            )

    def createWindow(self, _window_type: QWebEnginePage.WebWindowType) -> Optional[QWebEnginePage]:
        # Capture new-tab URLs (YouTube, Gmail, Calendar links) and open cleanly in default browser
        proxy_page = QWebEnginePage(self.profile(), self)

        def _open_external(url: QUrl) -> None:
            href = url.toString()
            if href and href != "about:blank":
                open_url_in_browser(href, preferred_browser=_consume_pending_browser_hint())
            try:
                proxy_page.urlChanged.disconnect(_open_external)
            except (RuntimeError, TypeError):
                pass
            try:
                proxy_page.deleteLater()
            except RuntimeError:
                pass

        proxy_page.urlChanged.connect(_open_external)
        return proxy_page


class MiniChatWindow(QWidget):
    """Translucent floating mini chat panel hosting the live Ultron web app."""

    visibility_changed = pyqtSignal(bool)
    bridge_ready_changed = pyqtSignal(bool)
    bridge_completed = pyqtSignal(str, dict)  # (request_id, result_dict)
    bridge_speech_finished = pyqtSignal(str, str, str)  # (request_id, tts_provider, tts_error)

    def __init__(self, web_url: str, app_parent: Optional[QObject] = None) -> None:
        super().__init__(
            None,
            Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.Tool
            | Qt.WindowType.WindowStaysOnTopHint,
        )
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.resize(410, 580)
        self._web_url = web_url
        self._always_on_top = True
        self._dragging = False
        self._drag_offset = QPoint()
        self._load_started = False
        self._page_loaded = False
        self._bridge_ready = False
        self._low_gfx_applied = False
        self._active_req_id: Optional[str] = None
        self._active_req_started = 0.0
        self._pending_query: Optional[tuple[str, str]] = None
        self._speech_req_id: Optional[str] = None
        self._speech_wait_started = 0.0
        self._speech_seen_speaking = False

        # Persistent disk profile so localStorage (keys, OAuth token, Memory history) survives restarts
        PROFILE_DIR.mkdir(parents=True, exist_ok=True)
        cache_dir = PROFILE_DIR / "cache"
        cache_dir.mkdir(parents=True, exist_ok=True)

        self._profile = QWebEngineProfile("ultron_orb_profile", app_parent or self)
        self._profile.setPersistentStoragePath(str(PROFILE_DIR))
        self._profile.setCachePath(str(cache_dir))
        self._profile.setPersistentCookiesPolicy(
            QWebEngineProfile.PersistentCookiesPolicy.ForcePersistentCookies
        )
        base_ua = self._profile.httpUserAgent()
        if "UltronOrb" not in base_ua:
            self._profile.setHttpUserAgent(f"{base_ua} UltronOrb/1.0")

        # Hard-disable Chromium's SpeechRecognition API before ANY page script runs:
        # QtWebEngine lacks the media.mojom.SpeechRecognizer Mojo binder, so calling it
        # terminates the renderer process (IPC bad message reason 123).
        orb_guard_script = QWebEngineScript()
        orb_guard_script.setName("ultron_orb_disable_web_speech")
        orb_guard_script.setWorldId(QWebEngineScript.ScriptWorldId.MainWorld)
        orb_guard_script.setInjectionPoint(QWebEngineScript.InjectionPoint.DocumentCreation)
        orb_guard_script.setRunsOnSubFrames(True)
        orb_guard_script.setSourceCode(
            """
            (() => {
              try {
                Object.defineProperty(window, '__ULTRON_DESKTOP_ORB__', {
                  value: true,
                  writable: false,
                  configurable: false,
                });
              } catch (_) {
                window.__ULTRON_DESKTOP_ORB__ = true;
              }
              for (const prop of ['SpeechRecognition', 'webkitSpeechRecognition']) {
                try {
                  Object.defineProperty(window, prop, {
                    value: undefined,
                    writable: false,
                    configurable: false,
                  });
                } catch (_) {
                  try { window[prop] = undefined; } catch (__) {}
                }
              }
            })();
            """
        )
        self._profile.scripts().insert(orb_guard_script)
        self._crash_times: list[float] = []

        self._page = UltronWebPage(self._profile, self)
        self._page.setAudioMuted(False)
        self._page.renderProcessTerminated.connect(self._on_render_process_terminated)
        self._view = QWebEngineView(self)
        self._view.setPage(self._page)
        self._view.setStyleSheet(
            "background-color: #050101; border-bottom-left-radius: 14px; border-bottom-right-radius: 14px;"
        )

        settings = self._view.settings()
        settings.setAttribute(QWebEngineSettings.WebAttribute.LocalStorageEnabled, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptEnabled, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptCanOpenWindows, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.Accelerated2dCanvasEnabled, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.WebGLEnabled, True)
        # Allow web Ultron's ElevenLabs audio to autoplay automatically when triggered by the orb
        settings.setAttribute(QWebEngineSettings.WebAttribute.PlaybackRequiresUserGesture, False)

        self._build_ui()

        self._page.loadFinished.connect(self._on_load_finished)
        self._poll_timer = QTimer(self)
        self._poll_timer.setInterval(BRIDGE_POLL_INTERVAL_MS)
        self._poll_timer.timeout.connect(self._poll_active_request)

        self._speech_poll_timer = QTimer(self)
        self._speech_poll_timer.setInterval(240)
        self._speech_poll_timer.timeout.connect(self._poll_speech_state)

        self._ready_timer = QTimer(self)
        self._ready_timer.setInterval(350)
        self._ready_timer.timeout.connect(self._check_bridge_ready)

        logger.info("Mini Chat initialized (UltronOrb/1.0, Web Speech disabled, PlaybackRequiresUserGesture=False).")

    def _ensure_loaded(self) -> None:
        if self._load_started:
            return
        self._load_started = True
        logger.info("Lazy-loading embedded Ultron web app: %s", self._web_url)
        self._view.load(QUrl(self._web_url))

    def _build_ui(self) -> None:
        self._card = QWidget(self)
        self._card.setObjectName("miniChatCard")
        # Avoid QGraphicsDropShadowEffect over a live QWebEngineView — on Windows 11 it forces
        # per-frame GPU->CPU readback and software blur, causing heavy lag.
        self._card.setStyleSheet(
            """
            #miniChatCard {
                background-color: rgba(8, 2, 3, 250);
                border: 1px solid rgba(255, 42, 68, 165);
                border-radius: 16px;
            }
            """
        )

        # Compact draggable header bar
        header = QWidget(self._card)
        header.setFixedHeight(36)
        header.setStyleSheet(
            """
            background-color: rgba(18, 4, 7, 245);
            border-top-left-radius: 15px;
            border-top-right-radius: 15px;
            border-bottom: 1px solid rgba(255, 255, 255, 24);
            """
        )

        self._status_dot = QLabel("●", header)
        self._status_dot.setStyleSheet("color: #f59e0b; background: transparent; font-size: 9pt; border: none;")

        title = QLabel("ULTRON · LIVE SYNC", header)
        title.setFont(QFont("Segoe UI", 8, QFont.Weight.DemiBold))
        title.setStyleSheet("color: rgba(248, 240, 242, 235); background: transparent; letter-spacing: 1px; border: none;")

        btn_style = """
            QPushButton {
                background: rgba(255, 255, 255, 10);
                color: rgba(255, 255, 255, 200);
                border: 1px solid rgba(255, 255, 255, 24);
                border-radius: 6px;
                padding: 2px 7px;
                font-size: 8pt;
            }
            QPushButton:hover {
                background: rgba(255, 26, 53, 85);
                border-color: rgba(255, 68, 92, 180);
                color: #ffffff;
            }
        """

        reload_btn = QPushButton("↻", header)
        reload_btn.setToolTip("Reload web Ultron")
        reload_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        reload_btn.setStyleSheet(btn_style)
        reload_btn.clicked.connect(self.reload_app)

        popout_btn = QPushButton("↗", header)
        popout_btn.setToolTip("Open full web app in browser")
        popout_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        popout_btn.setStyleSheet(btn_style)
        popout_btn.clicked.connect(lambda: open_url_in_browser(self._web_url))

        close_btn = QPushButton("×", header)
        close_btn.setToolTip("Hide Mini Chat")
        close_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        close_btn.setStyleSheet(btn_style)
        close_btn.clicked.connect(self.hide)

        hdr_layout = QHBoxLayout(header)
        hdr_layout.setContentsMargins(12, 0, 8, 0)
        hdr_layout.setSpacing(6)
        hdr_layout.addWidget(self._status_dot)
        hdr_layout.addWidget(title)
        hdr_layout.addStretch(1)
        hdr_layout.addWidget(reload_btn)
        hdr_layout.addWidget(popout_btn)
        hdr_layout.addWidget(close_btn)

        card_layout = QVBoxLayout(self._card)
        card_layout.setContentsMargins(1, 1, 1, 1)
        card_layout.setSpacing(0)
        card_layout.addWidget(header)
        card_layout.addWidget(self._view, 1)

        outer = QVBoxLayout(self)
        outer.setContentsMargins(4, 4, 4, 4)
        outer.addWidget(self._card)

    def _set_page_animations_paused(self, paused: bool) -> None:
        if not self._page_loaded:
            return
        js = (
            "(() => {"
            "  let s = document.getElementById('ultron-orb-pause-css');"
            "  if (!s) {"
            "    s = document.createElement('style');"
            "    s.id = 'ultron-orb-pause-css';"
            "    document.head && document.head.appendChild(s);"
            "  }"
            "  s.textContent = "
            + json.dumps(
                "*, *::before, *::after { animation-play-state: paused !important; transition: none !important; }"
                if paused
                else ""
            )
            + ";"
            "})()"
        )
        self._page.runJavaScript(js)

    def _apply_low_gfx_fallback(self, reason: str) -> None:
        if self._low_gfx_applied:
            return
        self._low_gfx_applied = True
        logger.info("Applying no-blur CSS fallback inside Mini Chat (%s).", reason)
        css = (
            "*, *::before, *::after {"
            "  backdrop-filter: none !important;"
            "  -webkit-backdrop-filter: none !important;"
            "}"
            ".ultron-grid-plane { filter: none !important; }"
            ".glass-obsidian { background: rgba(12, 3, 5, 0.97) !important; }"
        )
        js = (
            "(() => {"
            "  let s = document.getElementById('ultron-orb-lowgfx-css');"
            "  if (!s) {"
            "    s = document.createElement('style');"
            "    s.id = 'ultron-orb-lowgfx-css';"
            "    document.head && document.head.appendChild(s);"
            "  }"
            f"  s.textContent = {json.dumps(css)};"
            "})()"
        )
        self._page.runJavaScript(js)

    def _detect_gpu_and_tune_css(self) -> None:
        if FORCE_NO_BLUR:
            self._apply_low_gfx_fallback("ULTRON_ORB_NO_BLUR=1")
            return
        probe_js = (
            "(() => {"
            "  try {"
            "    const c = document.createElement('canvas');"
            "    const gl = c.getContext('webgl') || c.getContext('experimental-webgl');"
            "    if (!gl) return 'no-webgl';"
            "    const ext = gl.getExtension('WEBGL_debug_renderer_info');"
            "    const r = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';"
            "    return r || 'webgl-ok';"
            "  } catch (e) { return 'probe-error'; }"
            "})()"
        )

        def _on_probe(renderer) -> None:
            text = str(renderer or "").lower()
            is_software = (
                not text
                or "no-webgl" in text
                or "swiftshader" in text
                or "llvmpipe" in text
                or "software" in text
                or "basic render driver" in text
            )
            logger.info("Mini Chat WebGL renderer: %s (software=%s)", renderer, is_software)
            if is_software:
                self._apply_low_gfx_fallback(f"software renderer: {renderer}")

        self._page.runJavaScript(probe_js, _on_probe)

    def reload_app(self) -> None:
        self._bridge_ready = False
        self._low_gfx_applied = False
        self._status_dot.setStyleSheet("color: #f59e0b; background: transparent; font-size: 9pt; border: none;")
        if not self._load_started:
            self._ensure_loaded()
        else:
            self._view.reload()

    def set_always_on_top(self, enabled: bool) -> None:
        self._always_on_top = enabled
        was_visible = self.isVisible()
        self.setWindowFlag(Qt.WindowType.WindowStaysOnTopHint, enabled)
        if was_visible:
            self.show()

    def showEvent(self, event) -> None:
        super().showEvent(event)
        self._ensure_loaded()
        self._set_page_animations_paused(False)
        self.visibility_changed.emit(True)

    def hideEvent(self, event) -> None:
        super().hideEvent(event)
        self._set_page_animations_paused(True)
        self.visibility_changed.emit(False)

    def position_near_orb(self, orb_widget: QWidget) -> None:
        screen = orb_widget.screen() or QGuiApplication.primaryScreen()
        if screen is None:
            return
        avail = screen.availableGeometry()
        orb_geo = orb_widget.frameGeometry()
        x = orb_geo.right() - self.width() + 12
        y = orb_geo.top() - self.height() - 6
        x = max(avail.left() + 8, min(x, avail.right() - self.width() - 8))
        y = max(avail.top() + 8, min(y, avail.bottom() - self.height() - 8))
        self.move(x, y)

    def mousePressEvent(self, event: QMouseEvent) -> None:
        if event.button() == Qt.MouseButton.LeftButton and event.position().y() <= 46:
            self._dragging = True
            self._drag_offset = event.globalPosition().toPoint() - self.frameGeometry().topLeft()
            event.accept()
            return
        super().mousePressEvent(event)

    def mouseMoveEvent(self, event: QMouseEvent) -> None:
        if self._dragging:
            self.move(event.globalPosition().toPoint() - self._drag_offset)
            event.accept()
            return
        super().mouseMoveEvent(event)

    def mouseReleaseEvent(self, event: QMouseEvent) -> None:
        self._dragging = False
        super().mouseReleaseEvent(event)

    def _on_render_process_terminated(
        self,
        status: QWebEnginePage.RenderProcessTerminationStatus,
        exit_code: int,
    ) -> None:
        logger.error(
            "QWebEngine render process terminated (status=%s, exit_code=%s). Resetting orb state.",
            status,
            exit_code,
        )
        self._bridge_ready = False
        self._page_loaded = False
        self._ready_timer.stop()
        self._status_dot.setStyleSheet("color: #ff2c48; background: transparent; font-size: 9pt; border: none;")

        # Unblock any waiting request/speech immediately so the orb never freezes on Thinking...
        if self._pending_query:
            pending_id, _ = self._pending_query
            self._pending_query = None
            self._finish_request(
                pending_id,
                {
                    "status": "error",
                    "reply": "Web engine restart ho raha hai boss. Ek second baad dobara bolo.",
                    "hasGeminiKey": True,
                },
            )
        elif self._active_req_id:
            self._finish_request(
                self._active_req_id,
                {
                    "status": "error",
                    "reply": "Web engine restart ho raha hai boss. Ek second baad dobara bolo.",
                    "hasGeminiKey": True,
                },
            )
        if self._speech_req_id:
            self._finish_speech(self._speech_req_id)

        # Auto-reload safely (capped at 3 attempts per 60s to avoid crash loops)
        now = time.monotonic()
        self._crash_times = [t for t in self._crash_times if (now - t) < 60.0]
        if len(self._crash_times) < 3:
            self._crash_times.append(now)
            QTimer.singleShot(900, self.reload_app)
        else:
            logger.error("Too many renderer crashes in 60s; skipping automatic reload.")

    def _on_load_finished(self, ok: bool) -> None:
        self._page_loaded = ok
        if not ok:
            self._bridge_ready = False
            self._status_dot.setStyleSheet("color: #ff2c48; background: transparent; font-size: 9pt; border: none;")
            logger.warning("Failed to load %s inside QWebEngineView.", self._web_url)
            if self._pending_query:
                req_id, _ = self._pending_query
                self._pending_query = None
                self._finish_request(
                    req_id,
                    {
                        "status": "error",
                        "reply": "Web Ultron load nahi ho paya. Internet check karke reload karo.",
                        "hasGeminiKey": False,
                    },
                )
            return

        self._detect_gpu_and_tune_css()
        if not self.isVisible():
            self._set_page_animations_paused(True)
        self._check_bridge_ready()
        if not self._bridge_ready:
            self._ready_timer.start()

    def _check_bridge_ready(self) -> None:
        def _cb(ready) -> None:
            if ready:
                self._bridge_ready = True
                self._ready_timer.stop()
                self._status_dot.setStyleSheet(
                    "color: #34d399; background: transparent; font-size: 9pt; border: none;"
                )
                self.bridge_ready_changed.emit(True)
                logger.info("Connected to window.__ultronBridge on %s", self._web_url)
                if self._pending_query:
                    req_id, query = self._pending_query
                    self._pending_query = None
                    self._dispatch_to_js(req_id, query)

        self._page.runJavaScript(
            "Boolean(window.__ultronBridge && window.__ultronBridge.ready)",
            _cb,
        )

    def submit_query(self, req_id: str, text: str) -> None:
        """Called on the Qt main thread to forward an orb voice query into the live web app."""
        self.cancel_active_request()
        self._ensure_loaded()
        if not self._bridge_ready:
            self._pending_query = (req_id, text)
            self._active_req_id = req_id
            self._active_req_started = time.monotonic()
            if self._page_loaded:
                self._ready_timer.start()
                self._check_bridge_ready()
            self._poll_timer.start()
            return
        self._dispatch_to_js(req_id, text)

    def _dispatch_to_js(self, req_id: str, text: str) -> None:
        self._active_req_id = req_id
        self._active_req_started = time.monotonic()
        set_pending_browser_hint(detect_browser_override(text))
        js = (
            f"(() => {{"
            f"  if (!window.__ultronBridge) return false;"
            f"  return window.__ultronBridge.submitCommand({json.dumps(req_id)}, {json.dumps(text)}, {{ skipTts: false, externalUrlOpen: true }});"
            f"}})()"
        )

        def _after_submit(accepted) -> None:
            if self._active_req_id != req_id:
                return
            if not accepted:
                self._finish_request(
                    req_id,
                    {
                        "status": "error",
                        "reply": "Web Ultron bridge ready nahi hai. Show Mini Chat open karke refresh karo.",
                        "hasGeminiKey": False,
                    },
                )
                return
            self._poll_timer.start()

        self._page.runJavaScript(js, _after_submit)

    def _poll_active_request(self) -> None:
        req_id = self._active_req_id
        if not req_id:
            self._poll_timer.stop()
            return

        elapsed = time.monotonic() - self._active_req_started
        if elapsed > BRIDGE_TIMEOUT_SEC:
            logger.warning("Bridge request %s timed out after %.1fs.", req_id, elapsed)
            self._finish_request(
                req_id,
                {
                    "status": "error",
                    "reply": "Response timeout ho gaya boss. Mini Chat open karke status check karo.",
                    "hasGeminiKey": True,
                },
            )
            return

        # Still waiting for page load / React hydration
        if self._pending_query and self._pending_query[0] == req_id:
            if elapsed * 1000 > BRIDGE_READY_WAIT_MS:
                self._pending_query = None
                self._finish_request(
                    req_id,
                    {
                        "status": "error",
                        "reply": "Web Ultron abhi connect ho raha hai. Ek second baad dobara bolo.",
                        "hasGeminiKey": False,
                    },
                )
            return

        js = f"window.__ultronBridge ? window.__ultronBridge.pollResult({json.dumps(req_id)}) : null"

        def _on_poll(res) -> None:
            if self._active_req_id != req_id:
                return
            if isinstance(res, dict) and res.get("status") in ("done", "error"):
                self._finish_request(req_id, res)

        self._page.runJavaScript(js, _on_poll)

    def _finish_request(self, req_id: str, payload: dict) -> None:
        self._poll_timer.stop()
        if self._active_req_id == req_id:
            self._active_req_id = None
        enriched = dict(payload)
        enriched["_webBridgeLoaded"] = self._bridge_ready
        # Track web app's own ElevenLabs TTS playback so orb animates SPEAKING -> IDLE accurately
        if enriched.get("status") == "done" and self._bridge_ready and (enriched.get("speechText") or enriched.get("reply")):
            self._speech_req_id = req_id
            self._speech_wait_started = time.monotonic()
            self._speech_seen_speaking = False
            self._speech_poll_timer.start()
        self.bridge_completed.emit(req_id, enriched)

    def _poll_speech_state(self) -> None:
        req_id = self._speech_req_id
        if not req_id:
            self._speech_poll_timer.stop()
            return

        elapsed = time.monotonic() - self._speech_wait_started
        if elapsed > 45.0:
            self._finish_speech(req_id, "", "web speech wait timed out")
            return

        js = "window.__ultronBridge ? window.__ultronBridge.getState() : null"

        def _on_state(state_obj) -> None:
            if self._speech_req_id != req_id:
                return
            if not isinstance(state_obj, dict):
                self._finish_speech(req_id, "none", "web bridge state unavailable")
                return
            st = state_obj.get("assistantState")
            tts_provider = str(state_obj.get("lastTtsProvider") or "")
            tts_error = str(state_obj.get("lastTtsError") or "")
            if st == "SPEAKING":
                self._speech_seen_speaking = True
                return
            # Allow a short grace window for React to enter SPEAKING before concluding playback ended
            if self._speech_seen_speaking or elapsed >= 1.2:
                self._finish_speech(req_id, tts_provider, tts_error)

        self._page.runJavaScript(js, _on_state)

    def _finish_speech(self, req_id: str, tts_provider: str = "", tts_error: str = "") -> None:
        self._speech_poll_timer.stop()
        if self._speech_req_id == req_id:
            self._speech_req_id = None
            self.bridge_speech_finished.emit(req_id, tts_provider, tts_error)

    def cancel_active_request(self) -> None:
        self._poll_timer.stop()
        self._speech_poll_timer.stop()
        self._pending_query = None
        self._active_req_id = None
        self._speech_req_id = None
        if self._bridge_ready:
            self._page.runJavaScript(
                "if (window.__ultronBridge) window.__ultronBridge.stop();"
            )


# ---------------------------------------------------------------------------
# Background Voice Worker Controller (talks ONLY to the web Ultron bridge)
# ---------------------------------------------------------------------------

class VoiceController(QObject):
    state_changed = pyqtSignal(str)
    subtitle_changed = pyqtSignal(str, str, int)  # (header, body, auto_hide_ms)
    hide_subtitle = pyqtSignal()
    bridge_submit_requested = pyqtSignal(str, str)  # (req_id, text)
    bridge_cancel_requested = pyqtSignal()

    def __init__(self) -> None:
        super().__init__()
        self._speaker = UltronSpeaker(ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID)
        self._quit_event = threading.Event()
        self._manual_trigger = threading.Event()
        self._cancel_event = threading.Event()
        self._response_event = threading.Event()
        self._speech_done_event = threading.Event()
        self._response_lock = threading.Lock()
        self._expected_req_id: Optional[str] = None
        self._expected_speech_req_id: Optional[str] = None
        self._last_bridge_tts_provider = ""
        self._last_bridge_tts_error = ""
        self._response_payload: Optional[dict] = None
        self._busy_lock = threading.Lock()
        self._current_state = STATE_IDLE
        self._thread = threading.Thread(target=self._run_loop, name="ultron-wake-loop", daemon=True)

    @property
    def current_state(self) -> str:
        return self._current_state

    def start(self) -> None:
        self._thread.start()

    def shutdown(self) -> None:
        self._quit_event.set()
        self._cancel_event.set()
        self._response_event.set()
        self._speech_done_event.set()
        self._speaker.shutdown()

    def on_bridge_completed(self, req_id: str, payload: dict) -> None:
        with self._response_lock:
            if req_id == self._expected_req_id:
                self._response_payload = payload
                self._response_event.set()

    def on_bridge_speech_finished(
        self,
        req_id: str,
        tts_provider: str = "",
        tts_error: str = "",
    ) -> None:
        with self._response_lock:
            if req_id == self._expected_speech_req_id:
                self._last_bridge_tts_provider = tts_provider
                self._last_bridge_tts_error = tts_error
                self._expected_speech_req_id = None
                self._speech_done_event.set()

    def toggle_listen_or_interrupt(self) -> None:
        """Click handler: start listening, cancel listening/thinking, or interrupt speaking."""
        if self._current_state in (STATE_SPEAKING, STATE_THINKING, STATE_LISTENING):
            self._cancel_event.set()
            self._response_event.set()
            self._speech_done_event.set()
            self._speaker.stop()
            self.bridge_cancel_requested.emit()
            self._set_state(STATE_IDLE)
            self.hide_subtitle.emit()
            return

        self._cancel_event.clear()
        self._manual_trigger.set()

    def _set_state(self, state: str) -> None:
        self._current_state = state
        self.state_changed.emit(state)

    def _ask_web_ultron(self, query: str) -> tuple[str, dict]:
        req_id = f"orb-{uuid.uuid4().hex[:10]}"
        with self._response_lock:
            self._expected_req_id = req_id
            self._expected_speech_req_id = req_id
            self._response_payload = None
            self._response_event.clear()
            self._speech_done_event.clear()

        self.bridge_submit_requested.emit(req_id, query)

        finished = self._response_event.wait(timeout=BRIDGE_TIMEOUT_SEC + 2.0)
        with self._response_lock:
            payload = self._response_payload
            self._expected_req_id = None
            self._response_payload = None

        if not finished or payload is None:
            with self._response_lock:
                self._expected_speech_req_id = None
            return req_id, {
                "status": "error",
                "reply": "Web Ultron se timely response nahi mila boss. Dobara try karo.",
                "hasGeminiKey": True,
                "_webBridgeLoaded": False,
            }
        return req_id, payload

    def _handle_query(
        self,
        recognizer,
        pre_captured_query: str = "",
        persistent_source=None,
    ) -> None:
        if not self._busy_lock.acquire(blocking=False):
            return
        import speech_recognition as sr

        try:
            self._cancel_event.clear()
            query = strip_surrounding_quotes(pre_captured_query)
            follow_up_mode = False

            while not self._quit_event.is_set() and not self._cancel_event.is_set():
                if not query:
                    if follow_up_mode:
                        # Clamp threshold right before follow-up so TTS speaker bleed never deafens the mic
                        recognizer.energy_threshold = min(max(recognizer.energy_threshold, 90), 320)
                        # Brief echo guard after TTS finishes so Ultron never hears its own tail
                        if self._cancel_event.wait(timeout=FOLLOW_UP_ECHO_GUARD_SEC) or self._quit_event.is_set():
                            return
                        self._set_state(STATE_LISTENING)
                        self.subtitle_changed.emit(
                            "FOLLOW-UP",
                            f"Listening for follow-up ({int(FOLLOW_UP_WINDOW_SEC)}s)...",
                            0,
                        )
                        listen_timeout = FOLLOW_UP_WINDOW_SEC
                        logger.info(
                            "FOLLOW-UP ACTIVE — listening %.0fs without wake word...",
                            FOLLOW_UP_WINDOW_SEC,
                        )
                    else:
                        self._set_state(STATE_LISTENING)
                        self.subtitle_changed.emit("LISTENING", "Speak now...", 0)
                        listen_timeout = 5.0

                    recognizer.pause_threshold = CMD_PAUSE_THRESHOLD
                    recognizer.non_speaking_duration = CMD_NON_SPEAKING_DURATION
                    try:
                        audio = capture_utterance(
                            recognizer,
                            timeout=listen_timeout,
                            phrase_time_limit=8.5,
                            stop_event=self._cancel_event,
                            silence_stop_sec=CMD_PAUSE_THRESHOLD,
                            persistent_source=persistent_source,
                        )
                    except sr.WaitTimeoutError:
                        if follow_up_mode:
                            logger.info("Follow-up window timed out after silence — returning to WAKE ARMED.")
                        self._set_state(STATE_IDLE)
                        self.hide_subtitle.emit()
                        return

                    if self._quit_event.is_set() or self._cancel_event.is_set():
                        return
                    if audio is None:
                        if follow_up_mode:
                            logger.info("Follow-up window ended with silence — returning to WAKE ARMED.")
                        self._set_state(STATE_IDLE)
                        self.hide_subtitle.emit()
                        return
                    query = strip_surrounding_quotes(
                        transcribe_audio(recognizer, audio, language="en-IN")
                    )

                if self._quit_event.is_set() or self._cancel_event.is_set():
                    return
                if not query:
                    if follow_up_mode:
                        logger.info("No speech recognized during follow-up — returning to WAKE ARMED.")
                        self.hide_subtitle.emit()
                    else:
                        self.subtitle_changed.emit("ULTRON", "Samajh nahi aaya, dobara bolo.", 2600)
                    return

                if STOP_PATTERN.match(query):
                    logger.info("Stop/exit phrase '%s' received — returning to WAKE ARMED.", query)
                    self._speaker.stop()
                    self.bridge_cancel_requested.emit()
                    if follow_up_mode:
                        self.subtitle_changed.emit("WAKE ARMED", "Say “Jaago” anytime.", 1800)
                    else:
                        self.hide_subtitle.emit()
                    return

                agent_role = classify_with_optional_groq(query, GROQ_API_KEY)
                _console_log(f"[AGENT: {agent_role}] {query}")

                self._set_state(STATE_THINKING)
                self.subtitle_changed.emit(f"AGENT · {agent_role}", f"“{query}”", 0)

                _req_id, res = self._ask_web_ultron(query)
                if self._quit_event.is_set() or self._cancel_event.is_set():
                    return

                bridge_role = str(res.get("agentRole") or "").strip().upper()
                if bridge_role in VALID_ROLES and bridge_role != agent_role:
                    agent_role = bridge_role
                    _console_log(f"[AGENT: {agent_role}] (routed by web orchestrator)")

                guardian_pending = bool(res.get("guardianPending"))
                if guardian_pending:
                    _console_log(f'[GUARDIAN: CONFIRM REQUIRED] "{query}"')
                pill_header = "GUARDIAN · CONFIRM" if guardian_pending else f"ULTRON · {agent_role}"

                # Open URL actions in Google Chrome by default (or explicitly requested browser)
                # using a detached subprocess so closing the browser never exits the orb.
                # Defense-in-depth: never open YouTube on CREATOR prompts without explicit open/play intent.
                action_url = (res.get("actionUrl") or "").strip()
                if action_url:
                    is_youtube_url = bool(
                        re.search(r"^https?://(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\b", action_url, re.IGNORECASE)
                    )
                    suppress_youtube = (
                        is_youtube_url
                        and is_creator_content_prompt(query)
                        and not has_explicit_open_youtube_intent(query)
                    )
                    if suppress_youtube:
                        _console_log(f"[ORCHESTRATOR] Suppressed false YouTube open for CREATOR query: {query}")
                    else:
                        open_url_in_browser(
                            action_url,
                            preferred_browser=res.get("targetBrowser"),
                            query_hint=query,
                        )

                reply = (res.get("speechText") or res.get("reply") or "").strip()
                web_loaded = bool(res.get("_webBridgeLoaded"))
                if not reply:
                    self.subtitle_changed.emit(pill_header, "Done.", 2400)
                    return

                if res.get("status") == "error" and not res.get("hasGeminiKey", True):
                    hint = "Right-click orb → Show Mini Chat → Settings to add your Gemini key."
                    self.subtitle_changed.emit("SETUP NEEDED", hint, 6000)
                    return

                display_reply = (res.get("reply") or reply).strip()
                turn_succeeded = res.get("status") == "done"

                if web_loaded and turn_succeeded:
                    with self._response_lock:
                        self._last_bridge_tts_provider = ""
                        self._last_bridge_tts_error = ""
                    self._set_state(STATE_SPEAKING)
                    self.subtitle_changed.emit(pill_header, display_reply, 0)
                    finished_speech = self._speech_done_event.wait(timeout=46.0)
                    with self._response_lock:
                        tts_provider = self._last_bridge_tts_provider
                        tts_error = self._last_bridge_tts_error
                    if not self._quit_event.is_set() and not self._cancel_event.is_set():
                        if not finished_speech or tts_provider == "none":
                            logger.warning(
                                "Web Ultron TTS silent/failed (provider=%r, error=%r) — using local pyttsx3 fallback.",
                                tts_provider,
                                tts_error,
                            )
                            self._speaker.enqueue(reply)
                            self._speaker.wait_until_idle(
                                timeout=45.0,
                                cancel_event=self._cancel_event,
                            )
                else:
                    self._set_state(STATE_SPEAKING)
                    self.subtitle_changed.emit(pill_header, display_reply, 4500)
                    if not self._quit_event.is_set() and not self._cancel_event.is_set():
                        self._speaker.enqueue(reply)
                        self._speaker.wait_until_idle(
                            timeout=45.0,
                            cancel_event=self._cancel_event,
                        )

                if self._quit_event.is_set() or self._cancel_event.is_set():
                    return

                if not turn_succeeded:
                    self.subtitle_changed.emit(pill_header, display_reply, 3800)
                    return

                # Chain smoothly into the next 7-second follow-up window (no wake word needed)
                query = ""
                follow_up_mode = True
        except Exception as exc:
            logger.exception("Error handling voice query: %s", exc)
            self.subtitle_changed.emit("ERROR", str(exc)[:110], 4200)
        finally:
            recognizer.pause_threshold = WAKE_PAUSE_THRESHOLD
            recognizer.non_speaking_duration = WAKE_NON_SPEAKING_DURATION
            # Prevent dynamic_energy_threshold from drifting high after TTS playback (fixes deaf orb after ~2 turns)
            recognizer.energy_threshold = min(max(recognizer.energy_threshold, 90), 320)
            with self._response_lock:
                self._expected_speech_req_id = None
            self._set_state(STATE_IDLE)
            logger.info("WAKE ARMED — listening for Jaago...")
            self._busy_lock.release()

    def _run_loop_with_source(
        self,
        sr,
        recognizer,
        source=None,
        active_device_index: Optional[int] = None,
        active_device_name: str = "System Default",
    ) -> None:
        consecutive_errors = 0
        last_device_check = time.monotonic()

        def _maybe_switch_default_mic() -> bool:
            nonlocal last_device_check
            now = time.monotonic()
            if (now - last_device_check) < MIC_DEVICE_CHECK_INTERVAL_SEC:
                return False
            last_device_check = now
            new_idx, new_name, _backend = get_default_input_device(
                prefer_pyaudio=(source is not None),
            )
            if new_name == "System Default" and new_idx is None:
                return False
            if (new_idx, new_name) != (active_device_index, active_device_name):
                _console_log(
                    f"[MIC] Default input changed: [{active_device_index}] {active_device_name} "
                    f"-> [{new_idx}] {new_name} — restarting mic stream..."
                )
                global _ambient_calibrated
                _ambient_calibrated = False
                return True
            return False

        while not self._quit_event.is_set():
            try:
                if self._manual_trigger.is_set():
                    self._manual_trigger.clear()
                    self._handle_query(recognizer, persistent_source=source)
                    consecutive_errors = 0
                    continue

                if self._current_state != STATE_IDLE:
                    time.sleep(0.05)
                    continue

                if _maybe_switch_default_mic():
                    return

                # Check if persistent PyAudio stream dropped internally
                if source is not None:
                    stream = getattr(source, "stream", None)
                    if stream is None:
                        _console_log("[MIC] Persistent mic stream closed; reopening cleanly.")
                        return

                audio = capture_utterance(
                    recognizer,
                    timeout=WAKE_LISTEN_TIMEOUT_SEC,
                    phrase_time_limit=WAKE_PHRASE_TIME_LIMIT_SEC,
                    stop_event=self._manual_trigger,
                    silence_stop_sec=WAKE_PAUSE_THRESHOLD,
                    persistent_source=source,
                    device_index=active_device_index,
                )
                consecutive_errors = 0
                if self._quit_event.is_set():
                    break
                if self._manual_trigger.is_set():
                    self._manual_trigger.clear()
                    self._handle_query(recognizer, persistent_source=source)
                    continue
                if audio is None:
                    continue

                heard = transcribe_audio(recognizer, audio, language="en-IN")
                if not heard:
                    _console_log('[WAKE HEAR]: "" (unrecognized speech)')
                    continue

                _console_log(f'[WAKE HEAR]: "{heard}"')

                matched, trailing = match_wake_word(heard)
                if matched:
                    _console_log(f'[WAKE MATCH]: "{heard}" -> trailing="{trailing}"')
                    # Instant visual feedback before opening/listening for follow-up command
                    if not trailing:
                        self._set_state(STATE_LISTENING)
                        self.subtitle_changed.emit("LISTENING", "Speak now...", 0)
                    self._handle_query(
                        recognizer,
                        pre_captured_query=trailing,
                        persistent_source=source,
                    )
            except sr.WaitTimeoutError:
                consecutive_errors = 0
                if _maybe_switch_default_mic():
                    return
                continue
            except (AttributeError, OSError, ValueError, RuntimeError) as exc:
                consecutive_errors += 1
                if source is not None:
                    logger.warning(
                        "Persistent mic stream glitch (%s) — closing and reopening stream.",
                        exc,
                    )
                    return
                logger.warning(
                    "Wake loop recovered from audio error (#%d): %s",
                    consecutive_errors,
                    exc,
                )
                time.sleep(min(2.0, 0.25 * consecutive_errors))
            except Exception as exc:
                consecutive_errors += 1
                logger.warning(
                    "Wake loop recovered from unexpected error (#%d): %s",
                    consecutive_errors,
                    exc,
                )
                if source is not None and consecutive_errors >= 2:
                    logger.warning("Reopening persistent mic stream after repeated errors.")
                    return
                time.sleep(min(2.0, 0.3 * consecutive_errors))

    def _run_loop(self) -> None:
        global _pyaudio_available, _ambient_calibrated
        import speech_recognition as sr

        recognizer = sr.Recognizer()
        recognizer.energy_threshold = WAKE_ENERGY_THRESHOLD
        recognizer.dynamic_energy_threshold = True
        recognizer.dynamic_energy_adjustment_damping = 0.15
        recognizer.dynamic_energy_ratio = 1.35
        recognizer.pause_threshold = WAKE_PAUSE_THRESHOLD
        recognizer.non_speaking_duration = WAKE_NON_SPEAKING_DURATION
        recognizer.phrase_threshold = WAKE_PHRASE_THRESHOLD

        _console_log(
            f"[WAKE INIT] ULTRON voice worker started — WAKE ARMED "
            f"(pause={WAKE_PAUSE_THRESHOLD:.2f}s, chunk={WAKE_PHRASE_TIME_LIMIT_SEC:.2f}s, "
            f"variants={len(WAKE_WORD_VARIANTS)})"
        )

        pyaudio_missing = False
        pyaudio_fail_streak = 0
        next_pyaudio_retry = 0.0

        while not self._quit_event.is_set():
            try:
                now = time.monotonic()
                use_pyaudio = (
                    not pyaudio_missing
                    and (pyaudio_fail_streak < 3 or now >= next_pyaudio_retry)
                )
                if use_pyaudio:
                    dev_idx, dev_name, dev_backend = get_default_input_device(prefer_pyaudio=True)
                    _console_log(
                        f"[MIC] Selected input device: [{dev_idx}] {dev_name} (backend: {dev_backend})"
                    )
                    try:
                        try:
                            mic_ctx = sr.Microphone(device_index=dev_idx)
                        except OSError:
                            _console_log(
                                f"[MIC] Failed to open device [{dev_idx}] ({dev_name}); retrying system default."
                            )
                            dev_idx = None
                            mic_ctx = sr.Microphone()

                        with mic_ctx as source:
                            if not _ambient_calibrated:
                                recognizer.adjust_for_ambient_noise(source, duration=0.15)
                                recognizer.energy_threshold = min(
                                    max(recognizer.energy_threshold, 90),
                                    280,
                                )
                                _ambient_calibrated = True
                            _pyaudio_available = True
                            pyaudio_fail_streak = 0
                            self._set_state(STATE_IDLE)
                            _console_log(
                                f"[WAKE ARMED] PyAudio listening on [{dev_idx}] {dev_name}"
                            )
                            self._run_loop_with_source(
                                sr,
                                recognizer,
                                source=source,
                                active_device_index=dev_idx,
                                active_device_name=dev_name,
                            )
                        # Stream exited cleanly for reopen/device change; brief pause lets Windows release audio handle
                        if not self._quit_event.is_set():
                            time.sleep(0.35)
                        continue
                    except (ModuleNotFoundError, ImportError, AttributeError) as exc:
                        pyaudio_missing = True
                        _pyaudio_available = False
                        logger.info(
                            "PyAudio unavailable (%s); using fast-VAD sounddevice fallback.",
                            exc,
                        )
                    except OSError as exc:
                        pyaudio_fail_streak += 1
                        next_pyaudio_retry = time.monotonic() + 20.0
                        logger.warning(
                            "PyAudio stream error (#%d): %s — will reopen%s.",
                            pyaudio_fail_streak,
                            exc,
                            " (temporarily using sounddevice)" if pyaudio_fail_streak >= 3 else "",
                        )
                        if pyaudio_fail_streak < 3:
                            time.sleep(min(2.0, 0.4 * pyaudio_fail_streak))
                            continue

                # Temporary or permanent fallback to sounddevice fast-VAD listener
                sd_idx, sd_name, sd_backend = get_default_input_device(prefer_pyaudio=False)
                _console_log(
                    f"[MIC] Selected input device: [{sd_idx}] {sd_name} (backend: {sd_backend})"
                )
                _console_log(f"[WAKE ARMED] sounddevice listening on [{sd_idx}] {sd_name}")
                self._set_state(STATE_IDLE)
                self._run_loop_with_source(
                    sr,
                    recognizer,
                    source=None,
                    active_device_index=sd_idx,
                    active_device_name=sd_name,
                )
            except Exception as exc:
                logger.exception(
                    "Voice worker outer loop recovered from error — resetting to WAKE ARMED: %s",
                    exc,
                )
                try:
                    self._set_state(STATE_IDLE)
                except Exception:
                    pass
                time.sleep(0.6)


# ---------------------------------------------------------------------------
# Floating Subtitle Pill
# ---------------------------------------------------------------------------

class SubtitlePill(QWidget):
    """Sleek floating pill anchored just above the orb showing transcript and reply."""

    def __init__(self) -> None:
        super().__init__(
            None,
            Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.Tool
            | Qt.WindowType.WindowStaysOnTopHint
            | Qt.WindowType.WindowDoesNotAcceptFocus,
        )
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.setAttribute(Qt.WidgetAttribute.WA_ShowWithoutActivating, True)

        self._container = QWidget(self)
        self._container.setObjectName("pillCard")
        self._container.setStyleSheet(
            """
            #pillCard {
                background-color: rgba(12, 3, 5, 228);
                border: 1px solid rgba(255, 34, 62, 130);
                border-radius: 14px;
            }
            """
        )

        self._header = QLabel("", self._container)
        self._header.setFont(QFont("Segoe UI", 8, QFont.Weight.DemiBold))
        self._header.setStyleSheet("color: rgba(255, 132, 146, 225); background: transparent;")
        self._header.setWordWrap(True)

        self._body = QLabel("", self._container)
        self._body.setFont(QFont("Segoe UI", 9))
        self._body.setStyleSheet("color: rgba(248, 240, 242, 245); background: transparent;")
        self._body.setWordWrap(True)

        inner = QVBoxLayout(self._container)
        inner.setContentsMargins(12, 8, 12, 9)
        inner.setSpacing(2)
        inner.addWidget(self._header)
        inner.addWidget(self._body)

        outer = QVBoxLayout(self)
        outer.setContentsMargins(8, 8, 8, 8)
        outer.addWidget(self._container)

        shadow = QGraphicsDropShadowEffect(self._container)
        shadow.setBlurRadius(20)
        shadow.setOffset(0, 4)
        shadow.setColor(QColor(255, 20, 50, 95))
        self._container.setGraphicsEffect(shadow)

        self.setMaximumWidth(320)
        self._hide_timer = QTimer(self)
        self._hide_timer.setSingleShot(True)
        self._hide_timer.timeout.connect(self.hide)

    def set_always_on_top(self, enabled: bool) -> None:
        was_visible = self.isVisible()
        self.setWindowFlag(Qt.WindowType.WindowStaysOnTopHint, enabled)
        if was_visible:
            self.show()

    def show_message(self, header: str, body: str, orb_widget: QWidget, auto_hide_ms: int = 0) -> None:
        self._hide_timer.stop()
        self._header.setText(header[:90])
        self._body.setText(body[:260])
        self._header.setVisible(bool(header.strip()))
        self._body.setVisible(bool(body.strip()))
        self.adjustSize()
        self.reposition_above(orb_widget)
        if not self.isVisible():
            self.show()
        if auto_hide_ms > 0:
            self._hide_timer.start(auto_hide_ms)

    def reposition_above(self, orb_widget: QWidget) -> None:
        screen = orb_widget.screen() or QGuiApplication.primaryScreen()
        if screen is None:
            return
        avail = screen.availableGeometry()
        orb_geo = orb_widget.frameGeometry()
        x = orb_geo.center().x() - self.width() // 2
        y = orb_geo.top() - self.height() - 4
        x = max(avail.left() + 8, min(x, avail.right() - self.width() - 8))
        y = max(avail.top() + 8, y)
        self.move(x, y)


# ---------------------------------------------------------------------------
# Floating Animated Red/Obsidian Circular Orb Window
# ---------------------------------------------------------------------------

class UltronOrbOverlay(QWidget):
    ORB_SIZE = 92

    def __init__(self, controller: VoiceController, mini_chat: MiniChatWindow) -> None:
        super().__init__(
            None,
            Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.Tool
            | Qt.WindowType.WindowStaysOnTopHint,
        )
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.setAttribute(Qt.WidgetAttribute.WA_NoSystemBackground, True)
        self.setFixedSize(self.ORB_SIZE, self.ORB_SIZE)
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setToolTip("ULTRON — Click to talk · Say “Jaago” · Right-click for menu")

        self._controller = controller
        self._mini_chat = mini_chat
        self._state = STATE_IDLE
        self._always_on_top = True
        self._phase = 0.0
        self._dragging = False
        self._drag_moved = False
        self._press_global = QPoint()
        self._drag_offset = QPoint()

        self._pill = SubtitlePill()

        # Wire voice controller <-> Qt UI & embedded web bridge (thread-safe via signals)
        self._controller.state_changed.connect(self._on_state_changed)
        self._controller.subtitle_changed.connect(self._on_subtitle_changed)
        self._controller.hide_subtitle.connect(self._pill.hide)
        self._controller.bridge_submit_requested.connect(self._mini_chat.submit_query)
        self._controller.bridge_cancel_requested.connect(self._mini_chat.cancel_active_request)
        self._mini_chat.bridge_completed.connect(self._controller.on_bridge_completed)
        self._mini_chat.bridge_speech_finished.connect(self._controller.on_bridge_speech_finished)
        self._mini_chat.visibility_changed.connect(lambda _visible: self._sync_anim_timer())

        self._last_tick = time.monotonic()
        self._anim_timer = QTimer(self)
        self._anim_timer.timeout.connect(self._tick_animation)
        self._sync_anim_timer()

        self._anchor_bottom_right()

    def _anchor_bottom_right(self) -> None:
        screen = QGuiApplication.primaryScreen()
        if screen is None:
            return
        avail = screen.availableGeometry()
        self.move(avail.right() - self.width() - 22, avail.bottom() - self.height() - 20)

    def _sync_anim_timer(self) -> None:
        """Throttle orb repaints while Mini Chat is open or orb is IDLE so UI stays snappy."""
        mini_open = self._mini_chat.isVisible()
        if mini_open:
            interval = 100 if self._state == STATE_IDLE else 66
        else:
            interval = 33 if self._state == STATE_IDLE else 16

        if not self._anim_timer.isActive() or self._anim_timer.interval() != interval:
            self._anim_timer.start(interval)

    def _tick_animation(self) -> None:
        now = time.monotonic()
        dt = min(max(now - self._last_tick, 0.008), 0.12)
        self._last_tick = now
        scale = dt / 0.016

        if self._state == STATE_THINKING:
            self._phase += 0.095 * scale
        elif self._state == STATE_SPEAKING:
            self._phase += 0.14 * scale
        elif self._state == STATE_LISTENING:
            self._phase += 0.075 * scale
        else:
            self._phase += 0.025 * scale
        self.update()

    def _on_state_changed(self, state: str) -> None:
        self._state = state
        self._sync_anim_timer()
        self.update()

    def _on_subtitle_changed(self, header: str, body: str, auto_hide_ms: int) -> None:
        # Keep mini chat visible without stacking subtitle directly over it
        if self._mini_chat.isVisible():
            return
        self._pill.show_message(header, body, self, auto_hide_ms)

    def _toggle_mini_chat(self) -> None:
        if self._mini_chat.isVisible():
            self._mini_chat.hide()
        else:
            self._pill.hide()
            self._mini_chat.position_near_orb(self)
            self._mini_chat.show()
            self._mini_chat.raise_()
            self._mini_chat.activateWindow()
        self._sync_anim_timer()

    def _toggle_always_on_top(self) -> None:
        self._always_on_top = not self._always_on_top
        self.setWindowFlag(Qt.WindowType.WindowStaysOnTopHint, self._always_on_top)
        self.show()
        self._pill.set_always_on_top(self._always_on_top)
        self._mini_chat.set_always_on_top(self._always_on_top)

    def _open_context_menu(self, global_pos: QPoint) -> None:
        menu = QMenu(self)
        menu.setStyleSheet(
            """
            QMenu {
                background-color: rgba(14, 4, 6, 245);
                color: #f6eaec;
                border: 1px solid rgba(255, 34, 62, 110);
                border-radius: 10px;
                padding: 5px;
                font-family: 'Segoe UI';
                font-size: 9pt;
            }
            QMenu::item {
                padding: 6px 14px;
                border-radius: 6px;
            }
            QMenu::item:selected {
                background-color: rgba(255, 26, 53, 80);
                color: #ffffff;
            }
            QMenu::separator {
                height: 1px;
                background: rgba(255, 255, 255, 26);
                margin: 4px 8px;
            }
            """
        )

        listen_label = (
            "Stop Listening"
            if self._state in (STATE_LISTENING, STATE_THINKING, STATE_SPEAKING)
            else "Start Listening"
        )
        listen_action = QAction(listen_label, menu)
        listen_action.triggered.connect(self._controller.toggle_listen_or_interrupt)
        menu.addAction(listen_action)

        mini_chat_label = "Hide Mini Chat" if self._mini_chat.isVisible() else "Show Mini Chat"
        mini_chat_action = QAction(mini_chat_label, menu)
        mini_chat_action.triggered.connect(self._toggle_mini_chat)
        menu.addAction(mini_chat_action)

        web_action = QAction("Open Full Web Ultron", menu)
        web_action.triggered.connect(lambda: open_url_in_browser(ULTRON_WEB_URL))
        menu.addAction(web_action)

        pin_action = QAction("Toggle Always on Top", menu)
        pin_action.setCheckable(True)
        pin_action.setChecked(self._always_on_top)
        pin_action.triggered.connect(self._toggle_always_on_top)
        menu.addAction(pin_action)

        menu.addSeparator()

        quit_action = QAction("Quit", menu)
        quit_action.triggered.connect(self._quit_app)
        menu.addAction(quit_action)

        menu.exec(global_pos)

    def _quit_app(self) -> None:
        self._controller.shutdown()
        self._pill.hide()
        self._mini_chat.close()
        self.close()
        QApplication.quit()

    def mousePressEvent(self, event: QMouseEvent) -> None:
        if event.button() == Qt.MouseButton.RightButton:
            self._open_context_menu(event.globalPosition().toPoint())
            event.accept()
            return
        if event.button() == Qt.MouseButton.LeftButton:
            self._dragging = True
            self._drag_moved = False
            self._press_global = event.globalPosition().toPoint()
            self._drag_offset = self._press_global - self.frameGeometry().topLeft()
            event.accept()

    def mouseMoveEvent(self, event: QMouseEvent) -> None:
        if not self._dragging:
            return
        current = event.globalPosition().toPoint()
        if (current - self._press_global).manhattanLength() >= 6:
            self._drag_moved = True
        if self._drag_moved:
            self.move(current - self._drag_offset)
            if self._pill.isVisible():
                self._pill.reposition_above(self)
        event.accept()

    def mouseReleaseEvent(self, event: QMouseEvent) -> None:
        if event.button() == Qt.MouseButton.LeftButton and self._dragging:
            was_click = not self._drag_moved
            self._dragging = False
            if was_click:
                self._controller.toggle_listen_or_interrupt()
            event.accept()

    def paintEvent(self, _event) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)

        cx = self.width() / 2.0
        cy = self.height() / 2.0
        center = QPointF(cx, cy)
        t = self._phase

        if self._state == STATE_IDLE:
            pulse = 0.5 + 0.5 * math.sin(t)
            outer_r = 39.0 + pulse * 2.5
            core_r = 22.0 + pulse * 1.4
            glow_alpha = int(92 + pulse * 48)
            ring_alpha = int(145 + pulse * 60)
        elif self._state == STATE_LISTENING:
            pulse = 0.5 + 0.5 * math.sin(t * 1.7)
            outer_r = 41.5 + pulse * 3.5
            core_r = 24.5 + pulse * 2.5
            glow_alpha = int(165 + pulse * 75)
            ring_alpha = 250
        elif self._state == STATE_THINKING:
            pulse = 0.5 + 0.5 * math.sin(t * 1.4)
            outer_r = 41.0 + pulse * 2.2
            core_r = 23.0 + pulse * 1.8
            glow_alpha = int(150 + pulse * 65)
            ring_alpha = 235
        else:  # SPEAKING
            energy = (
                0.5
                + 0.28 * math.sin(t * 1.9)
                + 0.16 * math.sin(t * 3.3 + 0.8)
                + 0.06 * math.cos(t * 5.1)
            )
            outer_r = 40.5 + energy * 4.5
            core_r = 23.5 + energy * 5.2
            glow_alpha = int(175 + energy * 75)
            ring_alpha = 255

        # 1. Soft crimson outer atmospheric bloom
        bloom = QRadialGradient(center, outer_r)
        bloom.setColorAt(0.0, QColor(255, 26, 53, glow_alpha))
        bloom.setColorAt(0.55, QColor(195, 10, 32, int(glow_alpha * 0.52)))
        bloom.setColorAt(1.0, QColor(255, 18, 42, 0))
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(bloom)
        painter.drawEllipse(center, outer_r, outer_r)

        # 2. Obsidian circular chassis
        chassis_r = 29.0
        chassis_grad = QRadialGradient(QPointF(cx - 6, cy - 8), chassis_r * 1.25)
        chassis_grad.setColorAt(0.0, QColor(34, 6, 10, 248))
        chassis_grad.setColorAt(0.62, QColor(10, 2, 3, 250))
        chassis_grad.setColorAt(1.0, QColor(4, 1, 1, 252))
        painter.setBrush(chassis_grad)
        painter.setPen(QPen(QColor(255, 38, 66, ring_alpha), 1.8))
        painter.drawEllipse(center, chassis_r, chassis_r)

        # 3. State-specific rings / rotating arcs
        if self._state == STATE_THINKING:
            arc_rect = QRectF(cx - 32.5, cy - 32.5, 65.0, 65.0)
            arc_grad = QConicalGradient(center, -math.degrees(t * 1.8))
            arc_grad.setColorAt(0.0, QColor(255, 92, 110, 245))
            arc_grad.setColorAt(0.28, QColor(255, 26, 53, 180))
            arc_grad.setColorAt(0.55, QColor(255, 26, 53, 0))
            arc_grad.setColorAt(1.0, QColor(255, 92, 110, 245))
            painter.setBrush(Qt.BrushStyle.NoBrush)
            painter.setPen(
                QPen(QBrush(arc_grad), 2.6, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap)
            )
            painter.drawArc(arc_rect, int(-math.degrees(t * 1.8) * 16), 135 * 16)
            painter.drawArc(arc_rect, int((-math.degrees(t * 1.8) + 180) * 16), 95 * 16)

            inner_arc = QRectF(cx - 19.0, cy - 19.0, 38.0, 38.0)
            painter.setPen(
                QPen(QColor(255, 130, 145, 190), 1.6, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap)
            )
            painter.drawArc(inner_arc, int(math.degrees(t * 2.6) * 16), 110 * 16)
        elif self._state == STATE_LISTENING:
            ripple = (t * 0.65) % 1.0
            ripple_r = 26.0 + ripple * 16.0
            ripple_a = int((1.0 - ripple) * 200)
            painter.setBrush(Qt.BrushStyle.NoBrush)
            painter.setPen(QPen(QColor(255, 58, 82, ripple_a), 2.0))
            painter.drawEllipse(center, ripple_r, ripple_r)
        elif self._state == STATE_SPEAKING:
            wave1 = 29.5 + 3.2 * math.sin(t * 2.8)
            wave2 = 34.0 + 3.8 * math.cos(t * 3.4)
            painter.setBrush(Qt.BrushStyle.NoBrush)
            painter.setPen(QPen(QColor(255, 70, 92, 215), 2.1))
            painter.drawEllipse(center, wave1, wave1)
            painter.setPen(QPen(QColor(255, 28, 56, 125), 1.5))
            painter.drawEllipse(center, wave2, wave2)

        # 4. Glowing crimson inner core
        core_draw_r = min(core_r * 0.66, 20.5)
        core_grad = QRadialGradient(center, core_draw_r)
        if self._state in (STATE_LISTENING, STATE_SPEAKING):
            core_grad.setColorAt(0.0, QColor(255, 215, 220, 255))
            core_grad.setColorAt(0.32, QColor(255, 62, 86, 245))
            core_grad.setColorAt(0.75, QColor(220, 12, 38, 215))
            core_grad.setColorAt(1.0, QColor(120, 4, 18, 0))
        elif self._state == STATE_THINKING:
            core_grad.setColorAt(0.0, QColor(255, 195, 165, 245))
            core_grad.setColorAt(0.4, QColor(255, 54, 72, 235))
            core_grad.setColorAt(1.0, QColor(135, 6, 22, 0))
        else:
            core_grad.setColorAt(0.0, QColor(255, 120, 134, 215))
            core_grad.setColorAt(0.45, QColor(215, 16, 40, 185))
            core_grad.setColorAt(1.0, QColor(90, 4, 14, 0))

        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(core_grad)
        painter.drawEllipse(center, core_draw_r, core_draw_r)

        # 5. Subtle concentric reticle ring inside core
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.setPen(QPen(QColor(255, 165, 175, 140), 1.0))
        painter.drawEllipse(center, 11.5, 11.5)

        # 6. Glossy top highlight arc
        path = QPainterPath()
        path.arcMoveTo(QRectF(cx - 24, cy - 24, 48, 48), 52)
        path.arcTo(QRectF(cx - 24, cy - 24, 48, 48), 52, 76)
        painter.setPen(
            QPen(QColor(255, 215, 220, 68), 1.3, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap)
        )
        painter.drawPath(path)

        painter.end()


def main() -> int:
    app = QApplication(sys.argv)
    app.setQuitOnLastWindowClosed(False)

    mini_chat = MiniChatWindow(ULTRON_WEB_URL, app)
    controller = VoiceController()
    orb = UltronOrbOverlay(controller, mini_chat)
    orb.show()
    controller.start()

    app.aboutToQuit.connect(controller.shutdown)
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
