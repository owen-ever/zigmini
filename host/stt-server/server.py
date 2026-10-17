# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "mlx-whisper>=0.4",
#   "fastapi>=0.115",
#   "uvicorn>=0.30",
#   "python-multipart>=0.0.9",
#   "av>=14",
#   "numpy>=1.26",
# ]
# ///

import os
import tempfile
import threading
from pathlib import Path

import av
import mlx.core as mx
import mlx_whisper
import numpy as np
import uvicorn
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import JSONResponse, PlainTextResponse
from starlette.concurrency import run_in_threadpool

MODEL = os.environ.get("STT_MODEL", "mlx-community/whisper-large-v3-turbo")
DEFAULT_LANGUAGE = os.environ.get("STT_LANGUAGE", "ko")
TOKEN = os.environ.get("STT_TOKEN", "")
MAX_BYTES = int(os.environ.get("STT_MAX_BYTES", str(25 * 1024 * 1024)))

app = FastAPI(title="zigmini host STT")
_lock = threading.Lock()
SAMPLE_RATE = 16000


def _decode(path: str) -> np.ndarray:
    # mlx_whisper.load_audio() runs the external ffmpeg command, which a Bun-only Mac does not have. PyAV ships its own
    # decoders, so the server decodes (webm/opus, wav, m4a) to the 16 kHz mono float32 array whisper expects itself.
    resampler = av.AudioResampler(format="flt", layout="mono", rate=SAMPLE_RATE)
    chunks: list[np.ndarray] = []
    with av.open(path) as container:
        for frame in container.decode(audio=0):
            chunks.extend(out.to_ndarray().reshape(-1) for out in resampler.resample(frame))
    chunks.extend(out.to_ndarray().reshape(-1) for out in resampler.resample(None))
    return np.concatenate(chunks).astype(np.float32) if chunks else np.zeros(0, dtype=np.float32)


def _transcribe(path: str, language: str | None, prompt: str | None) -> dict:
    audio = _decode(path)
    # MLX inference is not safe to run concurrently in one process.
    with _lock:
        try:
            return mlx_whisper.transcribe(audio, path_or_hf_repo=MODEL, language=language or None, initial_prompt=prompt or None)
        finally:
            # MLX keeps freed GPU buffers cached for reuse; while idle that held several GB. Weights stay loaded.
            mx.clear_cache()


def _check_auth(authorization: str | None) -> None:
    if TOKEN and authorization != f"Bearer {TOKEN}":
        raise HTTPException(status_code=401, detail="unauthorized")


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "model": MODEL, "language": DEFAULT_LANGUAGE}


@app.post("/v1/audio/transcriptions")
async def transcriptions(
    file: UploadFile = File(...),
    model: str = Form(default=""),
    language: str = Form(default=""),
    response_format: str = Form(default="json"),
    prompt: str = Form(default=""),
    authorization: str | None = Header(default=None),
):
    _check_auth(authorization)
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="file too large")
    suffix = Path(file.filename or "audio.webm").suffix or ".webm"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(data)
        path = tmp.name
    try:
        result = await run_in_threadpool(_transcribe, path, language or DEFAULT_LANGUAGE, prompt)
    finally:
        os.unlink(path)
    text = (result.get("text") or "").strip()
    if response_format == "text":
        return PlainTextResponse(text)
    return JSONResponse({"text": text, "language": result.get("language"), "model": model or MODEL})


if __name__ == "__main__":
    uvicorn.run(
        app,
        host=os.environ.get("STT_HOST", "127.0.0.1"),
        port=int(os.environ.get("STT_PORT", "8787")),
    )
