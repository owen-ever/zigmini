#!/Library/Developer/CommandLineTools/usr/bin/python3
"""Run only owned Q03 process-identity queries through the real system ps."""

from __future__ import annotations

import base64
import ctypes
import hmac
import json
import os
import re
import signal
import socket
import stat
import struct
import subprocess
import sys
from dataclasses import dataclass
from types import FrameType
from typing import Dict, List, Union

MAX_REQUEST = 4096
MAX_OUTPUT = 262_144
FORMATS = frozenset({"stat=,lstart=", "stat=", "lstart=", "lstart=,command="})
TZ_PATTERN = re.compile(r"^[A-Za-z0-9_+-]+(?:/[A-Za-z0-9_+-]+)*$")
JsonValue = Union[str, int, float, bool, None, List["JsonValue"], Dict[str, "JsonValue"]]


@dataclass(frozen=True)
class Process:
    pid: int
    parent: int
    uid: int
    start_seconds: int
    start_microseconds: int


def process_info(pid: int) -> Process | None:
    if pid < 1:
        return None
    lib = ctypes.CDLL("/usr/lib/libproc.dylib", use_errno=True)
    call = lib.proc_pidinfo
    call.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_uint64, ctypes.c_void_p, ctypes.c_int]
    call.restype = ctypes.c_int
    info = ctypes.create_string_buffer(136)
    if call(pid, 3, 0, info, len(info)) != len(info):
        return None
    found, parent, uid = struct.unpack_from("=III", info, 12)
    seconds, microseconds = struct.unpack_from("=QQ", info, 120)
    if found != pid:
        return None
    return Process(found, parent, uid, seconds, microseconds)


def owned_process(pid: int, owner: Process) -> Process | None:
    seen: set[int] = set()
    current = pid
    target: Process | None = None
    for _ in range(64):
        if current == os.getppid():
            return None
        if current in seen:
            return None
        seen.add(current)
        info = process_info(current)
        if info is None or info.uid != owner.uid:
            return None
        if target is None:
            target = info
        if current == owner.pid:
            return target if info == owner else None
        current = info.parent
        if current < 2:
            return None
    return None


def belongs_to(pid: int, owner: Process) -> bool:
    return owned_process(pid, owner) is not None


def authenticated(value: JsonValue, token: str) -> bool:
    return isinstance(value, str) and hmac.compare_digest(value, token)


def authorized_registration(peer: Process, owner: Process) -> bool:
    return peer == owner or belongs_to(peer.pid, owner)


def valid_args(value: JsonValue) -> tuple[str, int] | None:
    if not isinstance(value, list) or len(value) != 4 or value[0] != "-o" or value[2] != "-p":
        return None
    form, raw_pid = value[1], value[3]
    if not isinstance(form, str) or form not in FORMATS or not isinstance(raw_pid, str):
        return None
    if not re.fullmatch(r"[1-9][0-9]{0,9}", raw_pid):
        return None
    pid = int(raw_pid)
    return (form, pid) if pid <= 2_147_483_647 else None


def receive(conn: socket.socket) -> dict[str, JsonValue] | None:
    data = bytearray()
    while b"\n" not in data:
        part = conn.recv(1024)
        if not part:
            return None
        data.extend(part)
        if len(data) > MAX_REQUEST:
            return None
    try:
        value = json.loads(data.split(b"\n", 1)[0])
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return value if isinstance(value, dict) else None


def reply(conn: socket.socket, code: int, stdout: bytes = b"", stderr: bytes = b"", reason: str = "") -> None:
    value = {
        "code": code,
        "stdout": base64.b64encode(stdout).decode("ascii"),
        "stderr": base64.b64encode(stderr).decode("ascii"),
    }
    if reason:
        value["reason"] = reason
    conn.sendall((json.dumps(value, separators=(",", ":")) + "\n").encode())


def main() -> int:
    if sys.platform != "darwin" or len(sys.argv) != 2:
        return 2
    token = os.environ.get("ATTACHMENT_Q03_PS_TOKEN", "")
    if not re.fullmatch(r"[0-9a-f]{64}", token):
        return 2
    root = os.environ.get("ATTACHMENT_Q03_PS_ROOT", "")
    if not os.path.isabs(root) or not os.path.isabs(sys.argv[1]):
        return 2
    root = os.path.realpath(root)
    root_stat = os.stat(root)
    if (
        os.path.dirname(os.path.realpath(sys.argv[1])) != root
        or root_stat.st_uid != os.getuid()
        or stat.S_IMODE(root_stat.st_mode) & 0o077
    ):
        return 2
    runner = os.getppid()
    owner: Process | None = None
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        server.bind(sys.argv[1])
        os.chmod(sys.argv[1], 0o600)
        server.listen(8)
        print("Q03_PS_BROKER_READY", flush=True)
        while True:
            conn, _ = server.accept()
            with conn:
                conn.settimeout(6)
                try:
                    peer = struct.unpack("=i", conn.getsockopt(0, 2, 4))[0]
                    request = receive(conn)
                    supplied = request.get("token") if request is not None else None
                    if request is None or not authenticated(supplied, token):
                        reply(conn, 2, reason="auth")
                        continue
                    peer_info = process_info(peer)
                    if peer_info is None or peer_info.uid != os.getuid():
                        reply(conn, 2, reason="peer")
                        continue
                    if request.get("op") == "register":
                        bridge = process_info(peer_info.parent)
                        if owner is not None:
                            if authorized_registration(peer_info, owner):
                                reply(conn, 0)
                                continue
                            reason = (
                                "same" if peer_info == owner else
                                "child" if belongs_to(peer, owner) else
                                "parent" if belongs_to(owner.pid, peer_info) else
                                "sibling" if peer_info.parent == owner.parent else
                                "other"
                            )
                            reply(conn, 2, reason=reason)
                            continue
                        if bridge is None or bridge.uid != os.getuid():
                            reply(conn, 2, reason="bridge")
                            continue
                        if bridge.parent != runner:
                            reply(conn, 2, reason="parent")
                            continue
                        owner = peer_info
                        reply(conn, 0)
                        continue
                    args = valid_args(request.get("args"))
                    zone = request.get("tz")
                    before = owned_process(args[1], owner) if owner is not None and args is not None else None
                    if (
                        request.get("op") != "ps"
                        or owner is None
                        or args is None
                        or before is None
                        or not belongs_to(peer, owner)
                        or (zone is not None and (not isinstance(zone, str) or len(zone) > 80 or not TZ_PATTERN.fullmatch(zone)))
                    ):
                        reply(conn, 2)
                        continue
                    child_env = {"PATH": "/usr/bin:/bin", "LC_ALL": "C", "LANG": "C"}
                    if isinstance(zone, str):
                        child_env["TZ"] = zone
                    result = subprocess.run(
                        ["/bin/ps", "-o", args[0], "-p", str(args[1])],
                        check=False, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=5, env=child_env,
                    )
                    if (
                        process_info(args[1]) != before
                        or process_info(owner.pid) != owner
                        or len(result.stdout) > MAX_OUTPUT
                        or len(result.stderr) > MAX_OUTPUT
                        or result.returncode != 0
                    ):
                        reply(conn, 2)
                        continue
                    reply(conn, result.returncode, result.stdout, result.stderr)
                except (OSError, ValueError, subprocess.SubprocessError):
                    sys.stderr.write("Q03_PS_QUERY_ERROR\n")
                    try:
                        reply(conn, 2)
                    except OSError:
                        sys.stderr.write("Q03_PS_REPLY_FAILED\n")
    finally:
        server.close()


def stop(_signum: int, _frame: FrameType | None) -> None:
    raise SystemExit(0)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, stop)
    raise SystemExit(main())
