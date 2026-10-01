# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "mlx-whisper>=0.4",
#   "fastapi>=0.115",
#   "uvicorn>=0.30",
#   "python-multipart>=0.0.9",
# ]
# ///

import os
import tempfile
import threading
from pathlib import Path

import mlx.core as mx
import mlx_whisper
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


def _transcribe(path: str, language: str | None, prompt: str | None) -> dict:
    # MLX inference is not safe to run concurrently in one process.
    with _lock:
        try:
            return mlx_whisper.transcribe(path, path_or_hf_repo=MODEL, language=language or None, initial_prompt=prompt or None)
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
