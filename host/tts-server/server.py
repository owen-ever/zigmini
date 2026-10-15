# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "mlx==0.32.2",
#   "mlx-audio==0.5.6",
#   "transformers==5.17.0",
#   "fastapi>=0.115",
#   "uvicorn>=0.30",
# ]
# ///
"""zigmini host TTS: Qwen3-TTS CustomVoice with a fixed preset speaker, OpenAI-compatible /v1/audio/speech.

mlx-serve ignores the speaker for CustomVoice models, and the Base model picks a new voice per sentence,
so the gateway talks to this server instead (voice test 2026-09-28, option D = sohee).
"""

import io
import os
import threading
import wave
from pathlib import Path

import numpy as np
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from mlx_audio.tts.utils import load_model
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

MODEL_NAME = "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit"
# An npm install keeps its models in <home>/voice/models (ZGW_TTS_MODEL_DIR); this Mac keeps using ~/.mlx-serve/models.
MODEL = os.environ.get(
    "TTS_MODEL", str(Path(os.environ.get("ZGW_TTS_MODEL_DIR") or Path.home() / ".mlx-serve/models") / MODEL_NAME)
)
DEFAULT_SPEAKER = os.environ.get("TTS_SPEAKER", "sohee")
DEFAULT_LANGUAGE = os.environ.get("TTS_LANGUAGE", "korean")
MAX_CHARS = int(os.environ.get("TTS_MAX_CHARS", "600"))

app = FastAPI(title="zigmini host TTS")
_lock = threading.Lock()
_model = load_model(MODEL)
SPEAKERS = {s.lower() for s in _model.get_supported_speakers()}


class SpeechRequest(BaseModel):
    input: str
    model: str | None = None
    voice: str | None = None
    language: str | None = None
    response_format: str | None = "wav"


def _wav(audio: np.ndarray, sample_rate: int) -> bytes:
    pcm = (np.clip(audio, -1, 1) * 32767).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


def _synthesize(text: str, speaker: str, language: str) -> bytes:
    # Low temperatures loop until max_tokens ("감사합니다" x N), so keep the model default and cap tokens by length.
    with _lock:  # MLX inference is not safe to run concurrently in one process.
        results = list(
            _model.generate_custom_voice(text=text, speaker=speaker, language=language, max_tokens=len(text) * 3 + 60)
        )
    if not results:
        raise RuntimeError("no_audio")
    return _wav(np.concatenate([np.array(r.audio) for r in results]), results[0].sample_rate)


@app.get("/health")
def health() -> dict:
    return {"ok": True, "model": Path(MODEL).name, "speaker": DEFAULT_SPEAKER}


@app.post("/v1/audio/speech")
async def speech(req: SpeechRequest) -> Response:
    text = req.input.strip()
    if not text:
        raise HTTPException(status_code=400, detail="empty_input")
    if len(text) > MAX_CHARS:
        raise HTTPException(status_code=413, detail=f"input_over_{MAX_CHARS}_chars")
    if req.response_format not in (None, "wav"):
        raise HTTPException(status_code=400, detail="only_wav_supported")
    speaker = (req.voice or DEFAULT_SPEAKER).lower()
    if speaker not in SPEAKERS:
        raise HTTPException(status_code=400, detail=f"unknown_voice:{speaker}")
    audio = await run_in_threadpool(_synthesize, text, speaker, req.language or DEFAULT_LANGUAGE)
    return Response(content=audio, media_type="audio/wav")


if __name__ == "__main__":
    uvicorn.run(app, host=os.environ.get("TTS_HOST", "127.0.0.1"), port=int(os.environ.get("TTS_PORT", "23245")))
