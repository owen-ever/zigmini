#!/Library/Developer/CommandLineTools/usr/bin/python3
"""Pass Q03 SDK pipes to the owned, separately sandboxing broker."""

from __future__ import annotations

import array
import json
import os
import signal
import socket
import sys
import threading

MAX_HEADER = 131_072


def forward(source: int, destination: int, owned: int, failures: list[str], name: str) -> None:
    try:
        while True:
            data = os.read(source, 65_536)
            if not data:
                return
            view = memoryview(data)
            while view:
                written = os.write(destination, view)
                if written == 0:
                    raise OSError("pipe_write_failed")
                view = view[written:]
    except OSError:
        failures.append(name)
        sys.stderr.write("Q03_SDK_PIPE_FAILED\n")
    finally:
        os.close(owned)


def main() -> int:
    path = os.environ.get("ATTACHMENT_Q03_SDK_SOCKET", "")
    token = os.environ.get("ATTACHMENT_Q03_SDK_TOKEN", "")
    if not path or not token:
        return 2
    control = bytearray()
    try:
        while True:
            part = os.read(3, 8192)
            if not part:
                break
            control.extend(part)
            if len(control) > MAX_HEADER:
                return 2
    finally:
        os.close(3)
    try:
        value = json.loads(control)
    except (UnicodeDecodeError, json.JSONDecodeError):
        return 2
    if not isinstance(value, dict):
        return 2
    value.update({"op": "spawn", "token": token})
    header = (json.dumps(value, separators=(",", ":")) + "\n").encode()
    if len(header) > MAX_HEADER:
        return 2
    client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    owned: set[int] = set()
    try:
        client.settimeout(130)
        client.connect(path)
        input_read, input_write = os.pipe()
        owned.update((input_read, input_write))
        output_read, output_write = os.pipe()
        owned.update((output_read, output_write))
        error_read, error_write = os.pipe()
        owned.update((error_read, error_write))
        handles = array.array("i", [input_read, output_write, error_write])
        written = client.sendmsg([header], [(socket.SOL_SOCKET, socket.SCM_RIGHTS, handles)])
        if written < len(header):
            client.sendall(header[written:])
        for fd in (input_read, output_write, error_write):
            os.close(fd)
            owned.remove(fd)
        failures: list[str] = []
        workers = []
        for source, destination, owned_fd, name in (
            (0, input_write, input_write, "input"),
            (output_read, 1, output_read, "output"),
            (error_read, 2, error_read, "error"),
        ):
            worker = threading.Thread(target=forward, args=(source, destination, owned_fd, failures, name), daemon=True)
            worker.start()
            owned.remove(owned_fd)
            workers.append(worker)
        result = bytearray()
        while b"\n" not in result:
            part = client.recv(1024)
            if not part:
                return 2
            result.extend(part)
            if len(result) > 4096:
                return 2
        response = json.loads(result.split(b"\n", 1)[0])
        if not isinstance(response, dict):
            return 2
        code = response.get("code")
        if type(code) is not int or code < -31 or code > 255:
            return 2
        for worker in workers[1:]:
            worker.join(timeout=10)
        if any(worker.is_alive() for worker in workers[1:]) or failures:
            sys.stderr.write("Q03_SDK_PIPE_INCOMPLETE\n")
            return 2
        if code < 0:
            number = -code
            if number not in (signal.SIGKILL, signal.SIGSTOP):
                signal.signal(number, signal.SIG_DFL)
            os.kill(os.getpid(), number)
            return 2
        return code
    except (OSError, ValueError, json.JSONDecodeError):
        sys.stderr.write("Q03_SDK_PROXY_FAILED\n")
        return 2
    finally:
        for fd in owned:
            os.close(fd)
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
