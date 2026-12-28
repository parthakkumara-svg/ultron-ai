"""Standalone Local Python Backend for ULTRON (FastAPI + FFmpeg).

Runs locally on http://127.0.0.1:8765 without affecting the Vercel web build.
Provides safe, workspace-scoped FFmpeg media tools for ULTRON.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

BASE_DIR = Path(__file__).resolve().parent
WORKSPACE_DIR = (BASE_DIR / "workspace").resolve()
UPLOADS_DIR = (WORKSPACE_DIR / "uploads").resolve()
OUTPUTS_DIR = (WORKSPACE_DIR / "outputs").resolve()

for _dir in (WORKSPACE_DIR, UPLOADS_DIR, OUTPUTS_DIR):
    _dir.mkdir(parents=True, exist_ok=True)

ALLOWED_VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}
DEFAULT_ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "https://ultron-ai-six-sigma.vercel.app",
]


def _load_allowed_origins() -> list[str]:
    env_val = os.getenv("ALLOWED_ORIGINS", "").strip()
    if not env_val:
        return DEFAULT_ALLOWED_ORIGINS
    origins = [item.strip().rstrip("/") for item in env_val.split(",") if item.strip()]
    return origins or DEFAULT_ALLOWED_ORIGINS


app = FastAPI(
    title="ULTRON Local Backend",
    version="0.1.0",
    description="Standalone local FastAPI + FFmpeg bridge for ULTRON.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_load_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


class FfmpegHealth(BaseModel):
    installed: bool
    version: Optional[str] = None


class HealthResponse(BaseModel):
    status: str
    ffmpeg: FfmpegHealth
    skills: list[str]


def _detect_ffmpeg() -> FfmpegHealth:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return FfmpegHealth(installed=False, version=None)
    try:
        proc = subprocess.run(
            [ffmpeg_bin, "-version"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        first_line = (proc.stdout or proc.stderr or "").splitlines()
        version = first_line[0].strip() if first_line else "installed"
        return FfmpegHealth(installed=True, version=version[:160])
    except Exception:
        return FfmpegHealth(installed=True, version=None)


def _require_binary(name: str) -> str:
    binary = shutil.which(name)
    if not binary:
        raise HTTPException(
            status_code=503,
            detail=f"{name} is not installed or not on PATH. Install with: winget install Gyan.FFmpeg",
        )
    return binary


def _sanitize_filename(name: str, fallback_ext: str = ".mp4") -> str:
    raw = Path(name or f"media{fallback_ext}").name
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(raw).stem).strip("._") or "media"
    ext = Path(raw).suffix.lower() or fallback_ext
    if ext not in ALLOWED_VIDEO_EXTS and fallback_ext in ALLOWED_VIDEO_EXTS:
        ext = fallback_ext
    return f"{stem[:60]}{ext}"


def _resolve_workspace_path(raw_path: str) -> Path:
    candidate = Path(raw_path.strip())
    if not candidate.is_absolute():
        candidate = WORKSPACE_DIR / candidate
    resolved = candidate.resolve()
    try:
        resolved.relative_to(WORKSPACE_DIR)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail="Path must stay inside local_backend/workspace/.",
        ) from exc
    if not resolved.exists() or not resolved.is_file():
        raise HTTPException(status_code=404, detail=f"File not found in workspace: {raw_path}")
    return resolved


async def _materialize_input_video(
    file: Optional[UploadFile],
    path: Optional[str],
) -> Path:
    if file is not None and file.filename:
        safe_name = _sanitize_filename(file.filename, ".mp4")
        dest = UPLOADS_DIR / f"{uuid.uuid4().hex[:10]}_{safe_name}"
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Uploaded video file is empty.")
        dest.write_bytes(content)
        return dest

    if path and path.strip():
        resolved = _resolve_workspace_path(path)
        if resolved.suffix.lower() not in ALLOWED_VIDEO_EXTS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported video extension: {resolved.suffix}",
            )
        return resolved

    raise HTTPException(
        status_code=400,
        detail="Provide either an uploaded video `file` or a `path` inside workspace/.",
    )


def _parse_fps(raw_rate: Optional[str]) -> Optional[float]:
    if not raw_rate or raw_rate in ("0/0", "N/A"):
        return None
    if "/" in raw_rate:
        num_s, den_s = raw_rate.split("/", 1)
        try:
            num, den = float(num_s), float(den_s)
            if den != 0:
                return round(num / den, 3)
        except ValueError:
            return None
    try:
        return round(float(raw_rate), 3)
    except ValueError:
        return None


def _format_srt_timestamp(value: Any) -> str:
    if isinstance(value, str):
        cleaned = value.strip().replace(".", ",")
        if re.match(r"^\d{2}:\d{2}:\d{2},\d{3}$", cleaned):
            return cleaned
        try:
            secs = float(value.strip())
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid caption timestamp: {value!r}",
            ) from exc
    elif isinstance(value, (int, float)):
        secs = float(value)
    else:
        raise HTTPException(status_code=400, detail=f"Invalid caption timestamp: {value!r}")

    secs = max(0.0, secs)
    total_ms = int(round(secs * 1000))
    hours, rem = divmod(total_ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds, millis = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{millis:03d}"


def _build_srt_from_captions_json(captions_json: str) -> tuple[str, int]:
    try:
        raw_items = json.loads(captions_json)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid captions_json: {exc.msg}") from exc

    if not isinstance(raw_items, list) or len(raw_items) == 0:
        raise HTTPException(status_code=400, detail="captions_json must be a non-empty JSON array.")

    blocks: list[str] = []
    for idx, item in enumerate(raw_items, start=1):
        if not isinstance(item, dict):
            continue
        text = str(item.get("text", "")).strip()
        if not text:
            continue
        start_ts = _format_srt_timestamp(item.get("start", 0))
        end_ts = _format_srt_timestamp(item.get("end", 3))
        blocks.append(f"{idx}\n{start_ts} --> {end_ts}\n{text}")

    if not blocks:
        raise HTTPException(status_code=400, detail="No valid caption entries found in captions_json.")
    return "\n\n".join(blocks) + "\n", len(blocks)


def _escape_ffmpeg_filter_path(path: Path) -> str:
    """Escape a filesystem path for FFmpeg's `subtitles=` filter on Windows & POSIX."""
    posix = path.resolve().as_posix()
    posix = posix.replace("\\", "\\\\")
    posix = posix.replace(":", "\\:")
    posix = posix.replace("'", "\\'")
    return posix


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        ffmpeg=_detect_ffmpeg(),
        skills=["ffmpeg"],
    )


@app.get("/files/{filename}")
def download_file(filename: str) -> FileResponse:
    safe_name = Path(filename).name
    if safe_name != filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename.")
    target = (OUTPUTS_DIR / safe_name).resolve()
    try:
        target.relative_to(OUTPUTS_DIR)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Access denied.") from exc
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Output file not found.")
    return FileResponse(path=target, filename=target.name)


@app.post("/tools/ffmpeg/info")
async def ffmpeg_info(
    file: Optional[UploadFile] = File(default=None),
    path: Optional[str] = Form(default=None),
) -> dict[str, Any]:
    ffprobe_bin = _require_binary("ffprobe")
    input_path = await _materialize_input_video(file, path)

    proc = subprocess.run(
        [
            ffprobe_bin,
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(input_path),
        ],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    if proc.returncode != 0:
        raise HTTPException(
            status_code=400,
            detail=f"ffprobe failed: {(proc.stderr or proc.stdout).strip()[:300]}",
        )

    probe = json.loads(proc.stdout or "{}")
    streams = probe.get("streams") or []
    fmt = probe.get("format") or {}
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), {})
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), {})

    width = video_stream.get("width")
    height = video_stream.get("height")
    duration_raw = fmt.get("duration") or video_stream.get("duration")
    try:
        duration = round(float(duration_raw), 3) if duration_raw is not None else None
    except (TypeError, ValueError):
        duration = None

    return {
        "ok": True,
        "filename": input_path.name,
        "path": str(input_path),
        "duration": duration,
        "width": width,
        "height": height,
        "resolution": f"{width}x{height}" if width and height else None,
        "fps": _parse_fps(video_stream.get("avg_frame_rate") or video_stream.get("r_frame_rate")),
        "codec": video_stream.get("codec_name"),
        "audio_codec": audio_stream.get("codec_name"),
        "size_bytes": input_path.stat().st_size,
    }


@app.post("/tools/ffmpeg/trim")
async def ffmpeg_trim(
    start: float = Form(...),
    end: float = Form(...),
    file: Optional[UploadFile] = File(default=None),
    path: Optional[str] = Form(default=None),
) -> dict[str, Any]:
    if start < 0 or end <= start:
        raise HTTPException(
            status_code=400,
            detail="Invalid trim range: require start >= 0 and end > start.",
        )

    ffmpeg_bin = _require_binary("ffmpeg")
    input_path = await _materialize_input_video(file, path)
    duration = end - start

    out_name = f"trim_{uuid.uuid4().hex[:8]}_{Path(input_path.name).stem[:40]}.mp4"
    out_path = (OUTPUTS_DIR / out_name).resolve()

    copy_cmd = [
        ffmpeg_bin,
        "-y",
        "-ss",
        f"{start:.3f}",
        "-i",
        str(input_path),
        "-t",
        f"{duration:.3f}",
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        str(out_path),
    ]
    proc = subprocess.run(copy_cmd, capture_output=True, text=True, timeout=180, check=False)
    method = "copy"

    if proc.returncode != 0 or not out_path.exists() or out_path.stat().st_size == 0:
        reencode_cmd = [
            ffmpeg_bin,
            "-y",
            "-ss",
            f"{start:.3f}",
            "-i",
            str(input_path),
            "-t",
            f"{duration:.3f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "22",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
            str(out_path),
        ]
        proc = subprocess.run(
            reencode_cmd,
            capture_output=True,
            text=True,
            timeout=300,
            check=False,
        )
        method = "reencode"

    if proc.returncode != 0 or not out_path.exists() or out_path.stat().st_size == 0:
        raise HTTPException(
            status_code=500,
            detail=f"ffmpeg trim failed: {(proc.stderr or proc.stdout).strip()[-360:]}",
        )

    return {
        "ok": True,
        "method": method,
        "start": start,
        "end": end,
        "duration": round(duration, 3),
        "filename": out_name,
        "output_path": str(out_path),
        "download_url": f"/files/{out_name}",
    }


@app.post("/tools/ffmpeg/captions")
async def ffmpeg_captions(
    file: Optional[UploadFile] = File(default=None),
    path: Optional[str] = Form(default=None),
    srt_file: Optional[UploadFile] = File(default=None),
    srt_text: Optional[str] = Form(default=None),
    captions_json: Optional[str] = Form(default=None),
) -> dict[str, Any]:
    ffmpeg_bin = _require_binary("ffmpeg")
    input_path = await _materialize_input_video(file, path)

    srt_path = UPLOADS_DIR / f"subs_{uuid.uuid4().hex[:10]}.srt"
    cues_count: Optional[int] = None

    if srt_file is not None and srt_file.filename:
        raw_bytes = await srt_file.read()
        if not raw_bytes:
            raise HTTPException(status_code=400, detail="Uploaded SRT file is empty.")
        srt_path.write_bytes(raw_bytes)
        decoded = raw_bytes.decode("utf-8", errors="ignore")
        cues_count = decoded.count("-->")
    elif srt_text and srt_text.strip():
        clean_srt = srt_text.strip() + "\n"
        srt_path.write_text(clean_srt, encoding="utf-8")
        cues_count = clean_srt.count("-->")
    elif captions_json and captions_json.strip():
        generated_srt, cues_count = _build_srt_from_captions_json(captions_json)
        srt_path.write_text(generated_srt, encoding="utf-8")
    else:
        raise HTTPException(
            status_code=400,
            detail="Provide `srt_file`, `srt_text`, or `captions_json` to burn captions.",
        )

    out_name = f"captioned_{uuid.uuid4().hex[:8]}_{Path(input_path.name).stem[:40]}.mp4"
    out_path = (OUTPUTS_DIR / out_name).resolve()
    escaped_srt = _escape_ffmpeg_filter_path(srt_path)

    cmd = [
        ffmpeg_bin,
        "-y",
        "-i",
        str(input_path),
        "-vf",
        f"subtitles='{escaped_srt}'",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-c:a",
        "copy",
        "-movflags",
        "+faststart",
        str(out_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=360, check=False)

    if proc.returncode != 0 or not out_path.exists() or out_path.stat().st_size == 0:
        raise HTTPException(
            status_code=500,
            detail=f"ffmpeg captions failed: {(proc.stderr or proc.stdout).strip()[-360:]}",
        )

    return {
        "ok": True,
        "cues_count": cues_count,
        "filename": out_name,
        "output_path": str(out_path),
        "download_url": f"/files/{out_name}",
    }
