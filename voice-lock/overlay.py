"""ULTRON standalone floating desktop voice assistant orb for Windows 11.

No browser or local FastAPI server required.
Load API keys from voice-lock/.env and launch silently with voice-lock/start-orb.bat.
"""

from __future__ import annotations

import io
import logging
import math
import os
import re
import sys
import tempfile
import threading
import time
import webbrowser
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from PyQt6.QtCore import QPoint, QPointF, QRectF, Qt, QTimer, pyqtSignal, QObject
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
from PyQt6.QtWidgets import (
    QApplication,
    QGraphicsDropShadowEffect,
    QLabel,
    QMenu,
    QVBoxLayout,
    QWidget,
)

BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"
LOG_PATH = BASE_DIR / "overlay.log"

load_dotenv(ENV_PATH)

# Configure safe file logging so pythonw.exe (where stdout/stderr are None) never crashes
logging.basicConfig(
    filename=str(LOG_PATH),
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("ultron-orb")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY", "").strip()
ELEVENLABS_VOICE_ID = os.getenv("ELEVENLABS_VOICE_ID", "").strip()
ULTRON_WEB_URL = os.getenv("ULTRON_WEB_URL", "https://ultron-ai-six-sigma.vercel.app").strip()
PREFERRED_GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"

GEMINI_MODEL_FALLBACKS = [
    m
    for idx, m in enumerate([PREFERRED_GEMINI_MODEL, "gemini-2.5-flash", "gemini-2.0-flash"])
    if m and m not in [PREFERRED_GEMINI_MODEL, "gemini-2.5-flash", "gemini-2.0-flash"][:idx]
]

SYSTEM_PROMPT = (
    "You are Ultron, reply concisely in 1-2 crisp sentences in natural Hinglish "
    "with no markdown or emojis."
)

WAKE_WORD_VARIANTS = ("jaago", "jago", "jagu", "jaagu")
WAKE_PATTERNS = [
    re.compile(
        r"\b(?:hey|hay|hi|hello|ok|okay|yo|oye|are|arre|sun|suno|ultron)?\s*"
        r"(?:jaago|jago|jagu|jaagu)\b[,.!?\s]*",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:^|[\s,.;:!?।])(?:अरे\s+|ओये\s+|सुनो\s+|हे\s+)?(?:जागो)(?=$|[\s,.;:!?।])[,.!?।\s]*",
        re.UNICODE,
    ),
]

STOP_PATTERN = re.compile(
    r"^(?:(?:jaago|jago|jagu|jaagu|जागो)[,.!\s]*)?(?:stop|chup|quiet|ruko|bas|shut\s*up)[.!?।]*$",
    re.IGNORECASE | re.UNICODE,
)

STATE_IDLE = "IDLE"
STATE_LISTENING = "LISTENING"
STATE_THINKING = "THINKING"
STATE_SPEAKING = "SPEAKING"


def sanitize_for_speech(text: str) -> str:
    """Strip markdown, URLs, and emojis so speech output stays clean."""
    cleaned = re.sub(r"```[\s\S]*?```", " ", text)
    cleaned = re.sub(r"`([^`]*)`", r"\1", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\((?:https?://[^)]+)\)", r"\1", cleaned)
    cleaned = re.sub(r"https?://\S+", "", cleaned)
    cleaned = re.sub(r"[*_#~`>|]+", "", cleaned)
    # Remove common emoji / pictograph Unicode blocks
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
# Audio Capture (SpeechRecognition + PyAudio, with sounddevice fallback)
# ---------------------------------------------------------------------------

def _record_audio_with_sounddevice(
    duration_sec: float = 5.5,
    silence_stop_sec: float = 1.2,
    sample_rate: int = 16000,
    stop_event: Optional[threading.Event] = None,
    rms_threshold: float = 0.012,
):
    """Fallback recorder using sounddevice so Windows users don't strictly need PyAudio."""
    import numpy as np
    import sounddevice as sd
    import speech_recognition as sr

    chunk_sec = 0.1
    chunk_samples = int(sample_rate * chunk_sec)
    max_chunks = int(duration_sec / chunk_sec)
    silence_chunks_limit = int(silence_stop_sec / chunk_sec)

    frames = []
    speech_started = False
    silence_chunks = 0

    with sd.InputStream(
        samplerate=sample_rate,
        channels=1,
        dtype="float32",
        blocksize=chunk_samples,
    ) as stream:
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


_pyaudio_available: Optional[bool] = None


def capture_utterance(
    recognizer,
    timeout: float = 5.0,
    phrase_time_limit: float = 8.0,
    stop_event: Optional[threading.Event] = None,
):
    """Capture one utterance using PyAudio if available, else sounddevice."""
    global _pyaudio_available
    import speech_recognition as sr

    if _pyaudio_available is not False:
        try:
            with sr.Microphone() as source:
                if _pyaudio_available is None:
                    recognizer.adjust_for_ambient_noise(source, duration=0.25)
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
        silence_stop_sec=1.2,
        stop_event=stop_event,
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
# Gemini AI Client (google-genai)
# ---------------------------------------------------------------------------

class UltronBrain:
    def __init__(self, api_key: str) -> None:
        self.api_key = api_key
        self._client = None
        self._history: list[tuple[str, str]] = []

    def _get_client(self):
        if self._client is None and self.api_key:
            from google import genai

            self._client = genai.Client(api_key=self.api_key)
        return self._client

    def ask(self, prompt: str) -> str:
        if not self.api_key:
            return "Gemini API key missing hai boss. voice-lock/.env mein GEMINI_API_KEY set karo."

        from google.genai import types

        client = self._get_client()
        contents = []
        for user_msg, model_msg in self._history[-6:]:
            contents.append(types.Content(role="user", parts=[types.Part(text=user_msg)]))
            contents.append(types.Content(role="model", parts=[types.Part(text=model_msg)]))
        contents.append(types.Content(role="user", parts=[types.Part(text=prompt)]))

        config = types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            max_output_tokens=200,
        )

        last_err: Optional[Exception] = None
        for model_name in GEMINI_MODEL_FALLBACKS:
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=config,
                )
                reply = sanitize_for_speech((response.text or "").strip())
                if reply:
                    self._history.append((prompt, reply))
                    self._history = self._history[-6:]
                    logger.info("Gemini (%s) replied: %s", model_name, reply)
                    return reply
            except Exception as exc:
                last_err = exc
                logger.warning("Gemini model %s failed: %s", model_name, exc)

        logger.error("All Gemini models failed: %s", last_err)
        return "Abhi Gemini se connection nahi ho paya boss. Thodi der baad try karo."


# ---------------------------------------------------------------------------
# Speech Synthesis (ElevenLabs via pygame, with pyttsx3 Windows SAPI fallback)
# ---------------------------------------------------------------------------

class UltronSpeaker:
    def __init__(self, api_key: str, voice_id: str) -> None:
        self.api_key = api_key
        self.voice_id = voice_id
        self._stop_event = threading.Event()
        self._lock = threading.Lock()
        self._pygame_ready = False
        self._active_sapi_engine = None

    def stop(self) -> None:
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

    def _ensure_pygame(self) -> bool:
        if self._pygame_ready:
            return True
        try:
            import pygame

            if not pygame.mixer.get_init():
                pygame.mixer.init(frequency=44100, size=-16, channels=2, buffer=1024)
            self._pygame_ready = True
            return True
        except Exception as exc:
            logger.warning("pygame mixer init failed: %s", exc)
            return False

    def _play_mp3_bytes(self, audio_bytes: bytes) -> bool:
        if not self._ensure_pygame():
            return False
        import pygame

        tmp_path: Optional[str] = None
        try:
            # Tiny lead-in silence prevents Bluetooth/speakers clipping the opening syllable
            time.sleep(0.15)
            if self._stop_event.is_set():
                return True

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
                timeout=18,
            )
            if resp.status_code != 200:
                logger.warning(
                    "ElevenLabs HTTP %s (%s) — falling back to pyttsx3.",
                    resp.status_code,
                    resp.text[:140],
                )
                return False
            if not resp.content or len(resp.content) < 64:
                logger.warning("ElevenLabs returned empty audio — falling back to pyttsx3.")
                return False
            return self._play_mp3_bytes(resp.content)
        except Exception as exc:
            logger.warning("ElevenLabs error (%s) — falling back to pyttsx3.", exc)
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

            # Prefer Indian English / Hindi Windows SAPI voice if installed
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

    def speak(self, text: str) -> None:
        clean = sanitize_for_speech(text)
        if not clean:
            return
        with self._lock:
            self._stop_event.clear()
            if self._speak_elevenlabs(clean):
                return
            self._speak_pyttsx3(clean)


# ---------------------------------------------------------------------------
# Background Voice Worker Controller
# ---------------------------------------------------------------------------

class VoiceController(QObject):
    state_changed = pyqtSignal(str)
    subtitle_changed = pyqtSignal(str, str, int)  # (tag_or_user, reply_text, auto_hide_ms)
    hide_subtitle = pyqtSignal()

    def __init__(self) -> None:
        super().__init__()
        self._brain = UltronBrain(GEMINI_API_KEY)
        self._speaker = UltronSpeaker(ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID)
        self._quit_event = threading.Event()
        self._manual_trigger = threading.Event()
        self._cancel_event = threading.Event()
        self._busy_lock = threading.Lock()
        self._current_state = STATE_IDLE
        self._thread = threading.Thread(target=self._run_loop, daemon=True)

    @property
    def current_state(self) -> str:
        return self._current_state

    def start(self) -> None:
        self._thread.start()

    def shutdown(self) -> None:
        self._quit_event.set()
        self._cancel_event.set()
        self._speaker.stop()

    def toggle_listen_or_interrupt(self) -> None:
        """Click handler: start listening, cancel listening, or interrupt speaking."""
        if self._current_state == STATE_SPEAKING:
            self._cancel_event.set()
            self._speaker.stop()
            self._set_state(STATE_IDLE)
            self.hide_subtitle.emit()
            return

        if self._current_state == STATE_LISTENING:
            self._cancel_event.set()
            self._set_state(STATE_IDLE)
            self.hide_subtitle.emit()
            return

        if self._current_state == STATE_THINKING:
            self._cancel_event.set()
            self._speaker.stop()
            self._set_state(STATE_IDLE)
            self.hide_subtitle.emit()
            return

        self._cancel_event.clear()
        self._manual_trigger.set()

    def _set_state(self, state: str) -> None:
        self._current_state = state
        self.state_changed.emit(state)

    def _handle_query(self, recognizer, pre_captured_query: str = "") -> None:
        if not self._busy_lock.acquire(blocking=False):
            return
        try:
            self._cancel_event.clear()
            query = pre_captured_query.strip()

            if not query:
                self._set_state(STATE_LISTENING)
                self.subtitle_changed.emit("LISTENING", "Speak now...", 0)
                audio = capture_utterance(
                    recognizer,
                    timeout=5.5,
                    phrase_time_limit=9.0,
                    stop_event=self._cancel_event,
                )
                if self._quit_event.is_set() or self._cancel_event.is_set():
                    return
                if audio is None:
                    self._set_state(STATE_IDLE)
                    self.hide_subtitle.emit()
                    return
                query = transcribe_audio(recognizer, audio, language="en-IN")

            if self._quit_event.is_set() or self._cancel_event.is_set():
                return
            if not query:
                self.subtitle_changed.emit("ULTRON", "Samajh nahi aaya, dobara bolo.", 2600)
                return

            if STOP_PATTERN.match(query):
                self._speaker.stop()
                self.hide_subtitle.emit()
                return

            self._set_state(STATE_THINKING)
            self.subtitle_changed.emit(f"“{query}”", "Thinking...", 0)

            reply = self._brain.ask(query)
            if self._quit_event.is_set() or self._cancel_event.is_set():
                return

            self._set_state(STATE_SPEAKING)
            self.subtitle_changed.emit(f"“{query}”", reply, 0)
            self._speaker.speak(reply)

            if not self._quit_event.is_set() and not self._cancel_event.is_set():
                self.subtitle_changed.emit(f"“{query}”", reply, 3800)
        except Exception as exc:
            logger.exception("Error handling voice query: %s", exc)
            self.subtitle_changed.emit("ERROR", str(exc)[:110], 4200)
        finally:
            self._set_state(STATE_IDLE)
            self._busy_lock.release()

    def _run_loop(self) -> None:
        import speech_recognition as sr

        recognizer = sr.Recognizer()
        recognizer.energy_threshold = 320
        recognizer.dynamic_energy_threshold = True
        recognizer.pause_threshold = 0.7

        logger.info(
            "ULTRON overlay voice worker started (wake words: %s, web: %s).",
            WAKE_WORD_VARIANTS,
            ULTRON_WEB_URL,
        )

        while not self._quit_event.is_set():
            # Manual orb click takes immediate priority
            if self._manual_trigger.is_set():
                self._manual_trigger.clear()
                self._handle_query(recognizer)
                continue

            if self._current_state != STATE_IDLE:
                time.sleep(0.08)
                continue

            # Continuous lightweight wake-word check for "Jaago"
            try:
                audio = capture_utterance(
                    recognizer,
                    timeout=1.4,
                    phrase_time_limit=3.5,
                    stop_event=self._manual_trigger,
                )
                if self._quit_event.is_set():
                    break
                if self._manual_trigger.is_set():
                    self._manual_trigger.clear()
                    self._handle_query(recognizer)
                    continue
                if audio is None:
                    continue

                heard = transcribe_audio(recognizer, audio, language="en-IN")
                if not heard:
                    continue

                matched, trailing = match_wake_word(heard)
                if matched:
                    logger.info("Wake word detected in '%s' (trailing: '%s')", heard, trailing)
                    self._handle_query(recognizer, pre_captured_query=trailing)
            except sr.WaitTimeoutError:
                continue
            except Exception as exc:
                logger.warning("Wake loop recovered from error: %s", exc)
                time.sleep(0.5)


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

        self.setMaximumWidth(310)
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
        self._body.setText(body[:220])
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
        # Clamp safely within visible desktop area
        x = max(avail.left() + 8, min(x, avail.right() - self.width() - 8))
        y = max(avail.top() + 8, y)
        self.move(x, y)


# ---------------------------------------------------------------------------
# Floating Animated Red/Obsidian Circular Orb Window
# ---------------------------------------------------------------------------

class UltronOrbOverlay(QWidget):
    ORB_SIZE = 92

    def __init__(self, controller: VoiceController) -> None:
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
        self._state = STATE_IDLE
        self._always_on_top = True
        self._phase = 0.0
        self._dragging = False
        self._drag_moved = False
        self._press_global = QPoint()
        self._drag_offset = QPoint()

        self._pill = SubtitlePill()

        self._controller.state_changed.connect(self._on_state_changed)
        self._controller.subtitle_changed.connect(self._on_subtitle_changed)
        self._controller.hide_subtitle.connect(self._pill.hide)

        self._anim_timer = QTimer(self)
        self._anim_timer.timeout.connect(self._tick_animation)
        self._anim_timer.start(16)  # ~60fps

        self._anchor_bottom_right()

    def _anchor_bottom_right(self) -> None:
        screen = QGuiApplication.primaryScreen()
        if screen is None:
            return
        avail = screen.availableGeometry()
        margin_x = 22
        margin_y = 20
        self.move(avail.right() - self.width() - margin_x, avail.bottom() - self.height() - margin_y)

    def _tick_animation(self) -> None:
        if self._state == STATE_THINKING:
            self._phase += 0.095
        elif self._state == STATE_SPEAKING:
            self._phase += 0.14
        elif self._state == STATE_LISTENING:
            self._phase += 0.075
        else:
            self._phase += 0.025
        self.update()

    def _on_state_changed(self, state: str) -> None:
        self._state = state
        self.update()

    def _on_subtitle_changed(self, header: str, body: str, auto_hide_ms: int) -> None:
        self._pill.show_message(header, body, self, auto_hide_ms)

    def _toggle_always_on_top(self) -> None:
        self._always_on_top = not self._always_on_top
        self.setWindowFlag(Qt.WindowType.WindowStaysOnTopHint, self._always_on_top)
        self.show()
        self._pill.set_always_on_top(self._always_on_top)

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

        web_action = QAction("Open Full Web Ultron", menu)
        web_action.triggered.connect(lambda: webbrowser.open(ULTRON_WEB_URL))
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

        # State-driven animation parameters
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

        # 3. Energetic state-specific concentric rings / rotating arcs
        if self._state == STATE_THINKING:
            # Dual counter-rotating arcs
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
            painter.setPen(QPen(QColor(255, 130, 145, 190), 1.6, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap))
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

        # 4. Glowing crimson inner iris / core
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

        # 6. Crisp glossy top highlight arc
        path = QPainterPath()
        path.arcMoveTo(QRectF(cx - 24, cy - 24, 48, 48), 52)
        path.arcTo(QRectF(cx - 24, cy - 24, 48, 48), 52, 76)
        painter.setPen(QPen(QColor(255, 215, 220, 68), 1.3, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap))
        painter.drawPath(path)

        painter.end()


def main() -> int:
    app = QApplication(sys.argv)
    app.setQuitOnLastWindowClosed(False)

    controller = VoiceController()
    orb = UltronOrbOverlay(controller)
    orb.show()
    controller.start()

    app.aboutToQuit.connect(controller.shutdown)
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
