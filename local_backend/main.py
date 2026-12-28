"""Standalone Local Python Backend for ULTRON (FastAPI + FFmpeg).

Runs locally on http://127.0.0.1:8765 without affecting the Vercel web build.
Provides safe, workspace-scoped FFmpeg media tools for ULTRON.
"""

from __future__ import annotations

import importlib.util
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


_WHISPER_MODELS: dict[str, Any] = {}
ALLOWED_WHISPER_MODELS = {"tiny", "base", "small", "medium", "large-v3", "distil-small.en"}


def _detect_whisper() -> bool:
    return importlib.util.find_spec("faster_whisper") is not None


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    skills = ["ffmpeg"]
    if _detect_whisper():
        skills.append("whisper")
    return HealthResponse(
        status="ok",
        ffmpeg=_detect_ffmpeg(),
        skills=skills,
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


def _probe_media_meta(ffprobe_bin: str, input_path: Path) -> tuple[float, bool]:
    """Return (duration_seconds, has_audio_stream) via ffprobe."""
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
    data = json.loads(proc.stdout or "{}")
    streams = data.get("streams") or []
    fmt = data.get("format") or {}
    has_audio = any(s.get("codec_type") == "audio" for s in streams)
    raw_dur = fmt.get("duration")
    if raw_dur is None:
        raw_dur = next((s.get("duration") for s in streams if s.get("duration") is not None), 0.0)
    try:
        duration = max(0.0, float(raw_dur))
    except (TypeError, ValueError):
        duration = 0.0
    return duration, has_audio


def _parse_silence_intervals(stderr_text: str, total_duration: float) -> list[tuple[float, float]]:
    starts: list[float] = []
    intervals: list[tuple[float, float]] = []
    for line in stderr_text.splitlines():
        m_start = re.search(r"silence_start:\s*([0-9.]+)", line)
        if m_start:
            starts.append(float(m_start.group(1)))
            continue
        m_end = re.search(r"silence_end:\s*([0-9.]+)", line)
        if m_end and starts:
            s = starts.pop(0)
            e = float(m_end.group(1))
            if e > s:
                intervals.append((s, e))
    # Handle trailing silence that runs until EOF
    for s in starts:
        if total_duration > s:
            intervals.append((s, total_duration))
    return sorted(intervals)


def _build_keep_segments(
    silences: list[tuple[float, float]],
    total_duration: float,
    pad: float,
) -> list[tuple[float, float]]:
    if total_duration <= 0 or not silences:
        return [(0.0, total_duration)] if total_duration > 0 else []

    keeps: list[tuple[float, float]] = []
    cursor = 0.0
    for s_start, s_end in silences:
        # Preserve `pad` seconds only at interior speech boundaries (not at t=0 or EOF)
        lead_pad = 0.0 if s_start <= 0.01 else pad
        tail_pad = 0.0 if s_end >= total_duration - 0.01 else pad
        cut_start = min(total_duration, max(0.0, s_start + lead_pad))
        cut_end = min(total_duration, max(0.0, s_end - tail_pad))
        if cut_end <= cut_start:
            continue
        if cut_start > cursor:
            keeps.append((cursor, cut_start))
        cursor = max(cursor, cut_end)
    if cursor < total_duration:
        keeps.append((cursor, total_duration))

    # Merge any touching/overlapping segments and drop tiny slivers (< 40ms)
    merged: list[tuple[float, float]] = []
    for s, e in keeps:
        if e - s < 0.04:
            continue
        if merged and s <= merged[-1][1] + 0.02:
            merged[-1] = (merged[-1][0], max(merged[-1][1], e))
        else:
            merged.append((s, e))
    return merged


@app.post("/tools/ffmpeg/remove-silence")
async def ffmpeg_remove_silence(
    file: Optional[UploadFile] = File(default=None),
    path: Optional[str] = Form(default=None),
    noise: str = Form(default="-35dB"),
    min_silence: float = Form(default=0.5),
    pad: float = Form(default=0.1),
) -> dict[str, Any]:
    clean_noise = noise.strip()
    if not re.match(r"^-?\d+(?:\.\d+)?dB$", clean_noise):
        raise HTTPException(
            status_code=400,
            detail="Invalid noise threshold. Use decibel format like '-35dB'.",
        )
    if min_silence <= 0 or min_silence > 30:
        raise HTTPException(status_code=400, detail="min_silence must be between 0 and 30 seconds.")
    if pad < 0 or pad > 2:
        raise HTTPException(status_code=400, detail="pad must be between 0 and 2 seconds.")

    ffmpeg_bin = _require_binary("ffmpeg")
    ffprobe_bin = _require_binary("ffprobe")
    input_path = await _materialize_input_video(file, path)
    total_duration, has_audio = _probe_media_meta(ffprobe_bin, input_path)

    if not has_audio:
        raise HTTPException(
            status_code=400,
            detail="Input video has no audio stream for silence detection.",
        )

    detect_cmd = [
        ffmpeg_bin,
        "-hide_banner",
        "-i",
        str(input_path),
        "-af",
        f"silencedetect=noise={clean_noise}:d={min_silence:.3f}",
        "-f",
        "null",
        "-",
    ]
    detect_proc = subprocess.run(detect_cmd, capture_output=True, text=True, timeout=180, check=False)
    if detect_proc.returncode != 0:
        raise HTTPException(
            status_code=500,
            detail=f"silencedetect failed: {(detect_proc.stderr or detect_proc.stdout).strip()[-320:]}",
        )

    silences = _parse_silence_intervals(detect_proc.stderr or "", total_duration)
    keeps = _build_keep_segments(silences, total_duration, pad)
    if not keeps:
        raise HTTPException(
            status_code=400,
            detail="No speech detected above the silence threshold. Try a lower noise value (e.g. '-42dB').",
        )

    out_name = f"nosilence_{uuid.uuid4().hex[:8]}_{Path(input_path.name).stem[:40]}.mp4"
    out_path = (OUTPUTS_DIR / out_name).resolve()

    if len(keeps) == 1 and abs(keeps[0][0]) < 0.02 and abs(keeps[0][1] - total_duration) < 0.05:
        shutil.copy2(input_path, out_path)
        output_duration = total_duration
    else:
        expr = "+".join(f"between(t,{s:.3f},{e:.3f})" for s, e in keeps)
        filter_script = (
            f"[0:v]select='{expr}',setpts=N/FRAME_RATE/TB[v];"
            f"[0:a]aselect='{expr}',asetpts=N/SR/TB[a]"
        )
        script_path = UPLOADS_DIR / f"filter_{uuid.uuid4().hex[:10]}.txt"
        script_path.write_text(filter_script, encoding="utf-8")
        try:
            render_cmd = [
                ffmpeg_bin,
                "-y",
                "-i",
                str(input_path),
                "-filter_complex_script",
                str(script_path),
                "-map",
                "[v]",
                "-map",
                "[a]",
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
            render_proc = subprocess.run(
                render_cmd,
                capture_output=True,
                text=True,
                timeout=360,
                check=False,
            )
        finally:
            try:
                script_path.unlink(missing_ok=True)
            except OSError:
                pass

        if render_proc.returncode != 0 or not out_path.exists() or out_path.stat().st_size == 0:
            raise HTTPException(
                status_code=500,
                detail=f"ffmpeg remove-silence failed: {(render_proc.stderr or render_proc.stdout).strip()[-360:]}",
            )
        output_duration = sum(e - s for s, e in keeps)

    return {
        "ok": True,
        "noise": clean_noise,
        "min_silence": min_silence,
        "pad": pad,
        "original_duration": round(total_duration, 3),
        "output_duration": round(output_duration, 3),
        "removed_seconds": round(max(0.0, total_duration - output_duration), 3),
        "silence_regions_found": len(silences),
        "segments_kept": len(keeps),
        "filename": out_name,
        "output_path": str(out_path),
        "download_url": f"/files/{out_name}",
    }


def _get_whisper_model(model_size: str) -> Any:
    if model_size in _WHISPER_MODELS:
        return _WHISPER_MODELS[model_size]
    try:
        from faster_whisper import WhisperModel  # type: ignore[import-not-found]
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail=(
                "faster-whisper is not installed yet. Run `pip install faster-whisper` "
                "inside local_backend/.venv and restart start_bridge.bat."
            ),
        ) from exc

    model = WhisperModel(model_size, compute_type="int8")
    _WHISPER_MODELS[model_size] = model
    return model


@app.post("/tools/whisper/captions")
async def whisper_captions(
    file: Optional[UploadFile] = File(default=None),
    path: Optional[str] = Form(default=None),
    language: Optional[str] = Form(default=None),
    model_size: str = Form(default="small"),
) -> dict[str, Any]:
    clean_model = model_size.strip() or "small"
    if clean_model not in ALLOWED_WHISPER_MODELS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported model_size '{clean_model}'. Choose from: {', '.join(sorted(ALLOWED_WHISPER_MODELS))}",
        )

    if not _detect_whisper():
        raise HTTPException(
            status_code=503,
            detail=(
                "faster-whisper is not installed yet. Run `pip install faster-whisper` "
                "inside local_backend/.venv and restart start_bridge.bat."
            ),
        )

    input_path = await _materialize_input_video(file, path)
    model = _get_whisper_model(clean_model)

    lang_arg = language.strip() if language and language.strip() else None
    try:
        segments, info = model.transcribe(
            str(input_path),
            language=lang_arg,
            vad_filter=True,
        )
        srt_blocks: list[str] = []
        for idx, seg in enumerate(segments, start=1):
            text = (getattr(seg, "text", "") or "").strip()
            if not text:
                continue
            start_ts = _format_srt_timestamp(float(getattr(seg, "start", 0.0)))
            end_ts = _format_srt_timestamp(float(getattr(seg, "end", 0.0)))
            srt_blocks.append(f"{idx}\n{start_ts} --> {end_ts}\n{text}")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Whisper transcription failed: {exc}",
        ) from exc

    srt_text = "\n\n".join(srt_blocks) + ("\n" if srt_blocks else "")
    out_name = f"captions_{uuid.uuid4().hex[:8]}_{Path(input_path.name).stem[:40]}.srt"
    out_path = (OUTPUTS_DIR / out_name).resolve()
    out_path.write_text(srt_text, encoding="utf-8")

    return {
        "ok": True,
        "model": clean_model,
        "language": getattr(info, "language", lang_arg),
        "duration": round(float(getattr(info, "duration", 0.0) or 0.0), 3),
        "cues_count": len(srt_blocks),
        "srt_text": srt_text,
        "filename": out_name,
        "output_path": str(out_path),
        "download_url": f"/files/{out_name}",
    }
