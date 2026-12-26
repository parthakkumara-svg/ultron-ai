from __future__ import annotations

import io
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import soundfile as sf
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from resemblyzer import VoiceEncoder, preprocess_wav
from scipy.signal import resample_poly

BASE_DIR = Path(__file__).resolve().parent
OWNER_PATH = BASE_DIR / "owner.npy"
TARGET_SR = 16000
MIN_DURATION_SEC = 0.25
DEFAULT_THRESHOLD = 0.75
REQUIRED_ENROLL_SAMPLES = 3

ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://ultron-ai-six-sigma.vercel.app",
]

_encoder_lock = threading.Lock()
_encoder: VoiceEncoder | None = None


def get_encoder() -> VoiceEncoder:
    """Lazy-load and cache the Resemblyzer VoiceEncoder on CPU."""
    global _encoder
    if _encoder is None:
        with _encoder_lock:
            if _encoder is None:
                _encoder = VoiceEncoder(device="cpu")
    return _encoder


def _bytes_to_embedding(raw_bytes: bytes, label: str) -> np.ndarray:
    """Decode WAV audio bytes, resample to 16 kHz mono, and compute normalized embedding."""
    if not raw_bytes or len(raw_bytes) < 64:
        raise HTTPException(status_code=400, detail=f"{label} is empty or corrupted.")

    try:
        wav, sr = sf.read(io.BytesIO(raw_bytes), dtype="float32", always_2d=False)
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Could not decode {label} as WAV audio: {exc}",
        ) from exc

    if wav.ndim > 1:
        wav = np.mean(wav, axis=1)

    wav = np.asarray(wav, dtype=np.float32)
    if wav.size == 0 or not np.isfinite(wav).all():
        raise HTTPException(status_code=400, detail=f"{label} contains invalid audio data.")

    if sr != TARGET_SR:
        gcd = int(np.gcd(int(sr), TARGET_SR))
        up = TARGET_SR // gcd
        down = int(sr) // gcd
        wav = resample_poly(wav, up, down).astype(np.float32)

    if wav.size < int(TARGET_SR * MIN_DURATION_SEC):
        raise HTTPException(
            status_code=400,
            detail=f"{label} is too short. Speak clearly for at least 1–2 seconds.",
        )

    processed = preprocess_wav(wav, source_sr=TARGET_SR)
    if processed.size < int(TARGET_SR * MIN_DURATION_SEC):
        # Fall back to raw normalized waveform if VAD trimmed too aggressively
        peak = float(np.max(np.abs(wav)))
        if peak < 1e-4:
            raise HTTPException(status_code=400, detail=f"{label} appears silent.")
        processed = wav / peak

    encoder = get_encoder()
    emb = encoder.embed_utterance(processed).astype(np.float32)
    norm = float(np.linalg.norm(emb))
    if norm < 1e-8:
        raise HTTPException(status_code=400, detail=f"Could not extract voiceprint from {label}.")
    return emb / norm


def _load_owner_embedding() -> np.ndarray:
    if not OWNER_PATH.exists():
        raise HTTPException(
            status_code=404,
            detail="No owner voiceprint enrolled yet. Enroll 3 samples first.",
        )
    emb = np.load(OWNER_PATH).astype(np.float32).reshape(-1)
    norm = float(np.linalg.norm(emb))
    if norm < 1e-8:
        raise HTTPException(
            status_code=500,
            detail="Saved owner.npy voiceprint is corrupted. Reset and re-enroll.",
        )
    return emb / norm


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Preload model in background thread so /status responds immediately on boot
    loader = threading.Thread(target=get_encoder, daemon=True)
    loader.start()
    yield


app = FastAPI(title="ULTRON Voiceprint Lock", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_private_network_header(request: Request, call_next):
    """Support Chrome Private Network Access when Vercel HTTPS calls localhost."""
    response = await call_next(request)
    if request.headers.get("access-control-request-private-network") == "true":
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


@app.get("/status")
def status():
    return {
        "online": True,
        "enrolled": OWNER_PATH.exists(),
        "threshold": round(DEFAULT_THRESHOLD * 100, 1),
        "model_loaded": _encoder is not None,
    }


@app.post("/enroll")
async def enroll(files: list[UploadFile] = File(...)):
    if len(files) != REQUIRED_ENROLL_SAMPLES:
        raise HTTPException(
            status_code=400,
            detail=f"Expected exactly {REQUIRED_ENROLL_SAMPLES} WAV samples, received {len(files)}.",
        )

    embeddings: list[np.ndarray] = []
    for idx, upload in enumerate(files, start=1):
        raw = await upload.read()
        embeddings.append(_bytes_to_embedding(raw, f"Sample {idx}"))

    mean_emb = np.mean(np.stack(embeddings, axis=0), axis=0).astype(np.float32)
    norm = float(np.linalg.norm(mean_emb))
    if norm < 1e-8:
        raise HTTPException(status_code=500, detail="Failed to normalize owner embedding.")
    owner_emb = mean_emb / norm

    # Atomic write so owner.npy is never left half-written
    tmp_path = OWNER_PATH.with_suffix(".tmp.npy")
    np.save(tmp_path, owner_emb)
    os.replace(tmp_path, OWNER_PATH)

    return {"ok": True, "samples": len(embeddings)}


@app.post("/verify")
async def verify(
    file: UploadFile = File(...),
    threshold: float = Form(DEFAULT_THRESHOLD),
):
    owner_emb = _load_owner_embedding()
    raw = await file.read()
    probe_emb = _bytes_to_embedding(raw, "Voice clip")

    clamped_threshold = float(min(max(threshold, 0.50), 0.98))
    similarity = float(np.dot(owner_emb, probe_emb))
    similarity = max(0.0, min(1.0, similarity))
    score = round(similarity * 100, 1)
    matched = similarity >= clamped_threshold

    return {
        "ok": True,
        "matched": matched,
        "score": score,
        "threshold": round(clamped_threshold * 100, 1),
    }


@app.delete("/reset")
def reset():
    if OWNER_PATH.exists():
        OWNER_PATH.unlink()
    return {"ok": True, "enrolled": False}


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={"ok": False, "detail": f"Internal voice-lock error: {exc}"},
    )
