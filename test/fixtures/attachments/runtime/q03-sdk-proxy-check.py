#!/Library/Developer/CommandLineTools/usr/bin/python3
"""Exercise the SDK proxy with owned socketpairs and a synthetic broker."""

from __future__ import annotations

import array
import errno
import importlib.util
import os
import signal
import socket
import subprocess
import sys
import tempfile
from pathlib import Path
from types import FrameType
from typing import Callable


def interrupted(_signum: int, _frame: FrameType | None) -> None:
    raise SystemExit(2)


signal.signal(signal.SIGTERM, interrupted)
control_read, control_write = os.pipe()
saved_three: int | None = None
if control_read != 3:
    try:
        saved_three = os.dup(3)
    except OSError as error:
        if error.errno != errno.EBADF:
            raise
    os.dup2(control_read, 3)
    os.close(control_read)
    control_read = 3

proxy_path, broker_path, *mode = sys.argv[1:]
cancel_case = mode == ["cancel"]
spec = importlib.util.spec_from_file_location("q03_sdk_broker_check", broker_path)
if spec is None or spec.loader is None:
    raise RuntimeError("broker_module_unavailable")
broker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(broker)

root = tempfile.mkdtemp(prefix="qsp-", dir=os.environ["TMPDIR"])
trash = Path(os.environ["HOME"]) / ".Trash"
process: subprocess.Popen | None = None
received: list[int] = []
connection: socket.socket | None = None
peers: list[socket.socket] = []


def read_exact(read: Callable[[int], bytes], size: int) -> bytes:
    data = bytearray()
    while len(data) < size:
        part = read(size - len(data))
        if not part:
            raise AssertionError("unexpected_eof")
        data.extend(part)
    return bytes(data)


try:
    trash.mkdir(exist_ok=True)
    listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    peers.append(listener)
    listener.settimeout(5)
    listener.bind(str(Path(root) / "s"))
    listener.listen(1)
    input_parent, input_child = socket.socketpair()
    peers.extend((input_parent, input_child))
    output_parent, output_child = socket.socketpair()
    peers.extend((output_parent, output_child))
    error_parent, error_child = socket.socketpair()
    peers.extend((error_parent, error_child))
    for peer in (input_parent, output_parent, error_parent):
        peer.settimeout(5)
    process = subprocess.Popen(
        [sys.executable, "-B", proxy_path],
        stdin=input_child,
        stdout=output_child,
        stderr=error_child,
        pass_fds=(control_read,),
        env={
            "HOME": os.environ["HOME"],
            "TMPDIR": os.environ["TMPDIR"],
            "PATH": "/usr/bin:/bin",
            "LANG": "C",
            "ATTACHMENT_Q03_SDK_SOCKET": str(Path(root) / "s"),
            "ATTACHMENT_Q03_SDK_TOKEN": "f" * 64,
        },
    )
    if saved_three is None:
        os.close(control_read)
    else:
        os.dup2(saved_three, 3)
        os.close(saved_three)
        saved_three = None
    control_read = -1
    for peer in (input_child, output_child, error_child):
        peer.close()
    os.write(control_write, b'{"synthetic":true}')
    os.close(control_write)
    control_write = -1
    connection, _ = listener.accept()
    connection.settimeout(5)
    _, ancillary, flags, _ = connection.recvmsg(8192, socket.CMSG_SPACE(3 * array.array("i").itemsize))
    for level, kind, payload in ancillary:
        if level == socket.SOL_SOCKET and kind == socket.SCM_RIGHTS:
            values = array.array("i")
            values.frombytes(payload[: len(payload) - len(payload) % values.itemsize])
            received.extend(values)
    if flags & socket.MSG_CTRUNC or not broker.valid_fds(received):
        connection.sendall(b'{"code":2}\n')
        raise AssertionError("sdk_fds_not_directional")
    if cancel_case:
        print("Q03_PROXY_READY", flush=True)
        connection.recv(1)
        raise AssertionError("cancel_not_received")
    input_parent.sendall(b"synthetic-input")
    input_parent.shutdown(socket.SHUT_WR)
    assert read_exact(lambda count: os.read(received[0], count), len(b"synthetic-input")) == b"synthetic-input"
    assert os.read(received[0], 1) == b""
    os.write(received[1], b"synthetic-output")
    os.write(received[2], b"synthetic-error")
    for fd in received:
        os.close(fd)
    received.clear()
    connection.sendall(b'{"code":0}\n')
    assert process.wait(timeout=5) == 0
    assert read_exact(output_parent.recv, len(b"synthetic-output")) == b"synthetic-output"
    assert read_exact(error_parent.recv, len(b"synthetic-error")) == b"synthetic-error"
    print("Q03_SDK_PROXY_IO_OK")
finally:
    for fd in received:
        os.close(fd)
    if connection is not None:
        connection.close()
    if process is not None and process.poll() is None:
        process.kill()
        process.wait(timeout=5)
    for peer in peers:
        peer.close()
    if control_read >= 0:
        if saved_three is None:
            os.close(control_read)
        else:
            os.dup2(saved_three, 3)
            os.close(saved_three)
    if control_write >= 0:
        os.close(control_write)
    os.rename(root, trash / Path(root).name)
    if cancel_case:
        print("Q03_PROXY_CLEANED", flush=True)
