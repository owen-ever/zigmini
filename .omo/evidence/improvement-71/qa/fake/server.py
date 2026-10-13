#!/usr/bin/env python3
# QA fake for improvement 71: /health, OpenAI-compatible STT and TTS. Port from STT_PORT, TTS_PORT or PORT.
import json, os, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
port = int(os.environ.get("STT_PORT") or os.environ.get("TTS_PORT") or os.environ.get("PORT"))
log = os.environ.get("QA_FAKE_LOG")
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def note(self):
        if log:
            with open(log, "a") as f: f.write(f"{port} {self.command} {self.path}\n")
    def do_GET(self):
        self.note()
        body = b"ok"
        self.send_response(200 if self.path == "/health" else 404); self.send_header("content-length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_POST(self):
        self.note()
        n = int(self.headers.get("content-length") or 0); self.rfile.read(n)
        if "transcriptions" in self.path:
            body = json.dumps({"text": "가짜 받아쓰기"}).encode(); ctype = "application/json"
        else:
            body = b"RIFF" + b"\0" * 40; ctype = "audio/wav"
        self.send_response(200); self.send_header("content-type", ctype); self.send_header("content-length", str(len(body))); self.end_headers(); self.wfile.write(body)
ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
