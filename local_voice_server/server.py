"""
JARVIS Local Voice Server (Coqui XTTSv2 + faster-whisper)
---------------------------------------------------------
100% local, zero cloud API keys required.

Quick start:
  cd local_voice_server
  python -m venv .venv
  source .venv/bin/activate   # Windows: .venv\\Scripts\\activate
  pip install -r requirements.txt
  uvicorn server:app --host 127.0.0.1 --port 8000

Optional environment variables:
  JARVIS_VOICES_DIR        Directory for reference voice clips (default: ./voices)
  WHISPER_MODEL            faster-whisper model size (default: base)
  WHISPER_DEVICE           cpu or cuda (default: auto-detect)
  JARVIS_ALLOWED_ORIGINS   Comma-separated extra CORS origins for local dev
"""

from __future__ import annotations

import json
import os
import re
import tempfile
import uuid
from pathlib import Path
from typing import Dict, List, Optional

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
VOICES_DIR = Path(os.environ.get("JARVIS_VOICES_DIR", str(BASE_DIR / "voices"))).resolve()
TMP_DIR = (BASE_DIR / "tmp").resolve()
REGISTRY_PATH = VOICES_DIR / "registry.json"

VOICES_DIR.mkdir(parents=True, exist_ok=True)
TMP_DIR.mkdir(parents=True, exist_ok=True)

MAX_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB safety limit
ALLOWED_AUDIO_EXTENSIONS = {".wav", ".mp3", ".m4a", ".webm", ".ogg"}
VOICE_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{4,64}$")
ALLOWED_LANGUAGES = {"en", "hi", "es", "fr", "de", "it", "pt", "pl", "tr", "ru", "nl", "cs", "ar", "zh-cn", "ja", "ko", "hu"}

DEFAULT_ALLOWED_ORIGINS: List[str] = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://localhost",
    "capacitor://localhost",
    "http://localhost",
]

extra_origins = [
    item.strip()
    for item in os.environ.get("JARVIS_ALLOWED_ORIGINS", "").split(",")
    if item.strip()
]
ALLOWED_ORIGINS = list(dict.fromkeys(DEFAULT_ALLOWED_ORIGINS + extra_origins))

app = FastAPI(
    title="JARVIS Local Voice Server",
    version="1.0.0",
    description="Local open-source neural voice cloning (Coqui XTTSv2) and Whisper STT backend.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)

_xtts_model = None
_xtts_error: Optional[str] = None
_whisper_model = None
_whisper_error: Optional[str] = None


def _is_within_dir(target: Path, parent: Path) -> bool:
    resolved_target = str(target.resolve())
    resolved_parent = str(parent.resolve())
    if not resolved_parent.endswith(os.sep):
        resolved_parent += os.sep
    return resolved_target.startswith(resolved_parent)


def _load_registry() -> Dict[str, dict]:
    if not REGISTRY_PATH.exists():
        return {}
    try:
        data = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_registry(data: Dict[str, dict]) -> None:
    REGISTRY_PATH.write_text(json.dumps(data, indent=2), encoding="utf-8")


def _check_xtts_installed() -> bool:
    try:
        import TTS  # noqa: F401
        return True
    except Exception:
        return False


def _check_whisper_installed() -> bool:
    try:
        import faster_whisper  # noqa: F401
        return True
    except Exception:
        return False


def _get_xtts_model():
    global _xtts_model, _xtts_error
    if _xtts_model is not None:
        return _xtts_model
    try:
        from TTS.api import TTS

        device = os.environ.get("XTTS_DEVICE", "cpu")
        if device == "auto":
            try:
                import torch
                device = "cuda" if torch.cuda.is_available() else "cpu"
            except Exception:
                device = "cpu"
        _xtts_model = TTS("tts_models/multilingual/multi-dataset/xtts_v2").to(device)
        _xtts_error = None
        return _xtts_model
    except Exception as exc:
        _xtts_error = str(exc)
        raise HTTPException(
            status_code=503,
            detail=f"Coqui XTTSv2 is unavailable on this server: {exc}",
        ) from exc


def _get_whisper_model():
    global _whisper_model, _whisper_error
    if _whisper_model is not None:
        return _whisper_model
    try:
        from faster_whisper import WhisperModel

        model_size = os.environ.get("WHISPER_MODEL", "base")
        device = os.environ.get("WHISPER_DEVICE", "cpu")
        compute_type = "float16" if device == "cuda" else "int8"
        _whisper_model = WhisperModel(model_size, device=device, compute_type=compute_type)
        _whisper_error = None
        return _whisper_model
    except Exception as exc:
        _whisper_error = str(exc)
        raise HTTPException(
            status_code=503,
            detail=f"faster-whisper is unavailable on this server: {exc}",
        ) from exc


def _validate_extension(filename: Optional[str], default: str = ".wav") -> str:
    ext = Path(filename or "").suffix.lower()
    if not ext:
        ext = default
    if ext not in ALLOWED_AUDIO_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported audio format '{ext}'. Allowed: {', '.join(sorted(ALLOWED_AUDIO_EXTENSIONS))}",
        )
    return ext


async def _read_upload_limited(upload: UploadFile) -> bytes:
    chunks: List[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(65536)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Audio file exceeds the 25 MB safety limit.",
            )
        chunks.append(chunk)
    payload = b"".join(chunks)
    if not payload:
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty.")
    return payload


def _remove_file_quietly(path_str: str) -> None:
    try:
        Path(path_str).unlink(missing_ok=True)
    except Exception:
        pass


class SpeakRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)
    voice_id: str = Field(..., min_length=4, max_length=64)
    language: str = Field(default="en", max_length=8)
    speed: float = Field(default=1.0, ge=0.5, le=1.6)
    temperature: float = Field(default=0.7, ge=0.1, le=1.2)


@app.get("/health")
def health() -> dict:
    registry = _load_registry()
    return {
        "status": "ok",
        "xtts": _check_xtts_installed(),
        "xtts_loaded": _xtts_model is not None,
        "xtts_error": _xtts_error,
        "whisper": _check_whisper_installed(),
        "whisper_loaded": _whisper_model is not None,
        "whisper_error": _whisper_error,
        "voices_dir": str(VOICES_DIR),
        "voices_count": len(registry),
    }


@app.get("/voice/list")
def list_voices() -> dict:
    registry = _load_registry()
    items = []
    for voice_id, meta in registry.items():
        if not VOICE_ID_PATTERN.match(voice_id):
            continue
        items.append(
            {
                "voice_id": voice_id,
                "display_name": meta.get("display_name", voice_id),
                "engine": "xtts_v2",
                "filename": meta.get("filename", ""),
            }
        )
    return {"voices": items}


@app.post("/voice/clone")
async def clone_voice(
    audio: UploadFile = File(...),
    display_name: str = Form(default="Cloned Voice"),
) -> dict:
    ext = _validate_extension(audio.filename, default=".wav")
    payload = await _read_upload_limited(audio)

    clean_name = re.sub(r"\s+", " ", display_name.strip())[:64] or "Cloned Voice"
    voice_id = f"v_{uuid.uuid4().hex[:16]}"
    safe_filename = f"{voice_id}{ext}"
    dest = (VOICES_DIR / safe_filename).resolve()

    if not _is_within_dir(dest, VOICES_DIR):
        raise HTTPException(status_code=400, detail="Invalid destination path.")

    dest.write_bytes(payload)

    registry = _load_registry()
    registry[voice_id] = {
        "voice_id": voice_id,
        "display_name": clean_name,
        "filename": safe_filename,
        "engine": "xtts_v2",
    }
    _save_registry(registry)

    return {
        "voice_id": voice_id,
        "display_name": clean_name,
        "engine": "xtts_v2",
        "filename": safe_filename,
        "bytes": len(payload),
    }


@app.post("/voice/speak")
def speak_voice(req: SpeakRequest, background_tasks: BackgroundTasks):
    if not VOICE_ID_PATTERN.match(req.voice_id):
        raise HTTPException(status_code=400, detail="Invalid voice_id format.")

    registry = _load_registry()
    meta = registry.get(req.voice_id)
    if not meta:
        raise HTTPException(status_code=404, detail=f"Voice '{req.voice_id}' not found.")

    ref_name = os.path.basename(str(meta.get("filename", "")))
    speaker_path = (VOICES_DIR / ref_name).resolve()
    if not _is_within_dir(speaker_path, VOICES_DIR) or not speaker_path.exists():
        raise HTTPException(status_code=404, detail="Reference audio file is missing on server.")

    raw_lang = req.language.strip().lower()
    lang_code = raw_lang if raw_lang in ALLOWED_LANGUAGES else raw_lang.split("-")[0]
    if lang_code not in ALLOWED_LANGUAGES:
        lang_code = "en"

    tts = _get_xtts_model()

    fd, tmp_wav_path = tempfile.mkstemp(prefix="xtts_", suffix=".wav", dir=str(TMP_DIR))
    os.close(fd)
    try:
        tts.tts_to_file(
            text=req.text.strip(),
            speaker_wav=str(speaker_path),
            language=lang_code,
            file_path=tmp_wav_path,
            speed=req.speed,
            temperature=req.temperature,
        )
    except Exception as exc:
        _remove_file_quietly(tmp_wav_path)
        raise HTTPException(status_code=500, detail=f"XTTSv2 synthesis failed: {exc}") from exc

    background_tasks.add_task(_remove_file_quietly, tmp_wav_path)
    return FileResponse(
        path=tmp_wav_path,
        media_type="audio/wav",
        filename=f"{req.voice_id}.wav",
    )


@app.post("/voice/transcribe")
async def transcribe_audio(
    audio: UploadFile = File(...),
    language: Optional[str] = Form(default=None),
) -> dict:
    ext = _validate_extension(audio.filename, default=".webm")
    payload = await _read_upload_limited(audio)

    fd, tmp_in_path = tempfile.mkstemp(prefix="whisper_", suffix=ext, dir=str(TMP_DIR))
    os.close(fd)
    try:
        Path(tmp_in_path).write_bytes(payload)
        model = _get_whisper_model()
        lang_arg = language.strip().split("-")[0].lower() if language and language.strip() else None
        if lang_arg and lang_arg not in ALLOWED_LANGUAGES:
            lang_arg = None
        segments, info = model.transcribe(
            tmp_in_path,
            language=lang_arg,
            beam_size=1,
            vad_filter=True,
        )
        text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
        return {
            "text": text,
            "language": getattr(info, "language", lang_arg or "unknown"),
            "duration_sec": round(float(getattr(info, "duration", 0.0)), 2),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Whisper transcription failed: {exc}") from exc
    finally:
        _remove_file_quietly(tmp_in_path)
