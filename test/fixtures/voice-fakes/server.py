"""Fake STT/TTS server for the voice host tests: GET /health -> 200 "ok" on 127.0.0.1:$STT_PORT, $TTS_PORT or $PORT.

With FAKE_TERM_LOG set, SIGTERM waits FAKE_TERM_DELAY seconds, appends the port to that file and exits (a graceful stop)."""
import os
import signal
import time
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        ok = self.path == "/health"
        body = b"ok" if ok else b"not found"
        self.send_response(200 if ok else 404)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


port = int(os.environ.get("STT_PORT") or os.environ.get("TTS_PORT") or os.environ["PORT"])


def on_term(*_):
    time.sleep(float(os.environ.get("FAKE_TERM_DELAY", "0")))
    with open(os.environ["FAKE_TERM_LOG"], "a") as log:
        log.write(f"{port}\n")
    os._exit(0)


if os.environ.get("FAKE_TERM_LOG"):
    signal.signal(signal.SIGTERM, on_term)
HTTPServer(("127.0.0.1", port), Handler).serve_forever()
