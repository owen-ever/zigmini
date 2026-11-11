#!/Library/Developer/CommandLineTools/usr/bin/python3
"""Forward an owned Q03 process query to the local real-ps broker."""

from __future__ import annotations

import base64
import binascii
import json
import os
import socket
import sys

MAX_REPLY = 360_000


def main() -> int:
    path = os.environ.get("ATTACHMENT_Q03_PS_SOCKET", "")
    token = os.environ.get("ATTACHMENT_Q03_PS_TOKEN", "")
    if not path or not token:
        return 2
    request = {
        "op": "ps",
        "token": token,
        "args": sys.argv[1:],
        "tz": os.environ.get("TZ"),
    }
    client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        client.settimeout(7)
        client.connect(path)
        client.sendall((json.dumps(request, separators=(",", ":")) + "\n").encode())
        data = bytearray()
        while b"\n" not in data:
            part = client.recv(4096)
            if not part:
                return 2
            data.extend(part)
            if len(data) > MAX_REPLY:
                return 2
        value = json.loads(data.split(b"\n", 1)[0])
        if not isinstance(value, dict):
            return 2
        code, stdout, stderr = value.get("code"), value.get("stdout"), value.get("stderr")
        if type(code) is not int or code not in (0, 2) or not isinstance(stdout, str) or not isinstance(stderr, str):
            return 2
        sys.stdout.buffer.write(base64.b64decode(stdout, validate=True))
        sys.stderr.buffer.write(base64.b64decode(stderr, validate=True))
        return code
    except (OSError, ValueError, json.JSONDecodeError, binascii.Error):
        sys.stderr.write("Q03_PS_PROXY_FAILED\n")
        return 2
    finally:
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
