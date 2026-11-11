#!/Library/Developer/CommandLineTools/usr/bin/python3
"""Start a separately sandboxed Q03 SDK child for an owned sandbox host."""

from __future__ import annotations

import array
import fcntl
import importlib.util
import json
import os
import re
import signal
import socket
import stat
import subprocess
import sys
import threading
from pathlib import Path
from types import FrameType

MAX_HEADER = 131_072
ALLOWED_ENV = frozenset({
    "ANTHROPIC_BASE_URL", "CLAUDE_AGENT_SDK_VERSION", "CLAUDE_CODE_DISABLE_AUTO_MEMORY",
    "CLAUDE_CODE_DISABLE_TERMINAL_TITLE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CODE_SDK_READS_SESSION_STATE", "CLAUDE_CODE_TMPDIR", "CLAUDE_TMPDIR",
    "DO_NOT_TRACK", "ENABLE_TOOL_SEARCH", "HOME", "LANG", "LC_ALL", "LOGNAME", "NO_COLOR",
    "PATH", "SHELL", "TERM", "TMPDIR", "TZ", "USER",
})


def under(path: str, root: str) -> bool:
    actual = os.path.realpath(path)
    return actual == root or actual.startswith(root + os.sep)


def valid_fds(fds: list[int]) -> bool:
    if len(fds) != 3:
        return False
    for index, fd in enumerate(fds):
        mode = os.fstat(fd).st_mode
        access = fcntl.fcntl(fd, fcntl.F_GETFL) & os.O_ACCMODE
        if not (stat.S_ISFIFO(mode) or stat.S_ISSOCK(mode)):
            return False
        if access != (os.O_RDONLY if index == 0 else os.O_WRONLY):
            return False
    return True


def valid_launch(value: dict, root: str, binary: str, relay: str, profile: str) -> bool:
    args, cwd, env = value.get("args"), value.get("cwd"), value.get("env")
    if (
        value.get("command") != "/usr/bin/sandbox-exec"
        or value.get("profile") != profile
        or value.get("binary") != binary
        or not isinstance(cwd, str)
        or not under(cwd, root)
        or not isinstance(args, list)
        or len(args) > 256
        or not all(isinstance(arg, str) and len(arg) <= 8192 for arg in args)
        or not isinstance(env, dict)
        or not all(isinstance(key, str) and key in ALLOWED_ENV and isinstance(item, str) for key, item in env.items())
    ):
        return False
    home = env.get("HOME")
    return (
        isinstance(home, str)
        and under(home, root)
        and env.get("ANTHROPIC_BASE_URL") == relay
        and isinstance(env.get("CLAUDE_CODE_OAUTH_TOKEN"), str)
        and bool(env["CLAUDE_CODE_OAUTH_TOKEN"])
        and env.get("ENABLE_TOOL_SEARCH") == "false"
        and env.get("CLAUDE_CODE_DISABLE_TERMINAL_TITLE") == "1"
        and all(env.get(key) == root for key in ("TMPDIR", "CLAUDE_CODE_TMPDIR", "CLAUDE_TMPDIR"))
    )


def receive(conn: socket.socket) -> tuple[dict | None, list[int]]:
    fds: list[int] = []
    transferred = False
    try:
        result = receive_request(conn, fds)
        transferred = True
        return result
    finally:
        if not transferred:
            for fd in fds:
                os.close(fd)


def receive_request(conn: socket.socket, fds: list[int]) -> tuple[dict | None, list[int]]:
    data = bytearray()
    while b"\n" not in data:
        part, ancillary, flags, _ = conn.recvmsg(8192, socket.CMSG_SPACE(3 * array.array("i").itemsize))
        invalid = False
        for level, kind, payload in ancillary:
            if level != socket.SOL_SOCKET or kind != socket.SCM_RIGHTS:
                invalid = True
                continue
            values = array.array("i")
            values.frombytes(payload[: len(payload) - len(payload) % values.itemsize])
            fds.extend(values)
        if not part or flags & socket.MSG_CTRUNC or invalid or len(fds) > 3:
            return None, fds
        data.extend(part)
        if len(data) > MAX_HEADER:
            return None, fds
    if data.split(b"\n", 1)[1]:
        return None, fds
    try:
        value = json.loads(data.split(b"\n", 1)[0])
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None, fds
    return (value if isinstance(value, dict) else None), fds


def reply(conn: socket.socket, code: int) -> None:
    conn.sendall((json.dumps({"code": code}, separators=(",", ":")) + "\n").encode())


def main() -> int:
    if sys.platform != "darwin" or len(sys.argv) != 2:
        return 2
    env = os.environ
    token = env.get("ATTACHMENT_Q03_SDK_TOKEN", "")
    root = env.get("ATTACHMENT_Q03_SDK_ROOT", "")
    binary = env.get("ATTACHMENT_Q03_SDK_BINARY", "")
    relay = env.get("ATTACHMENT_Q03_SDK_RELAY", "")
    profile = env.get("ATTACHMENT_Q03_SDK_PROFILE", "")
    if not re.fullmatch(r"[0-9a-f]{64}", token) or not all((root, binary, relay, profile)):
        return 2
    root, binary = os.path.realpath(root), os.path.realpath(binary)
    if not os.path.isabs(sys.argv[1]) or os.path.dirname(os.path.realpath(sys.argv[1])) != root:
        return 2
    root_stat = os.stat(root)
    if root_stat.st_uid != os.getuid() or stat.S_IMODE(root_stat.st_mode) & 0o077:
        return 2
    spec = importlib.util.spec_from_file_location("q03_ps_boundary", Path(__file__).with_name("q03-ps-broker.py"))
    if spec is None or spec.loader is None:
        return 2
    boundary = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = boundary
    spec.loader.exec_module(boundary)
    runner = os.getppid()
    owner = None
    closing = False
    lock = threading.RLock()
    active: set[subprocess.Popen] = set()
    reaped: dict[subprocess.Popen, int] = {}
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)

    def terminate(target: subprocess.Popen, done: threading.Event | None = None) -> None:
        with lock:
            if target not in active:
                return
            code = target.poll()
            if code is None:
                try:
                    os.killpg(target.pid, signal.SIGKILL)
                except ProcessLookupError:
                    sys.stderr.write("Q03_SDK_CHILD_GONE\n")
                code = target.wait(timeout=10)
            reaped[target] = code
            active.discard(target)
            if done is not None:
                done.set()

    def handle(conn: socket.socket) -> None:
        nonlocal owner
        fds: list[int] = []
        child: subprocess.Popen | None = None
        try:
            conn.settimeout(130)
            peer = int.from_bytes(conn.getsockopt(0, 2, 4), sys.byteorder, signed=True)
            request, fds = receive(conn)
            supplied = request.get("token") if request else None
            peer_info = boundary.process_info(peer)
            if not request or not boundary.authenticated(supplied, token) or peer_info is None or peer_info.uid != os.getuid():
                reply(conn, 2)
                return
            with lock:
                if request.get("op") == "register":
                    bridge = boundary.process_info(peer_info.parent)
                    if fds:
                        reply(conn, 2)
                        return
                    if owner is None:
                        if bridge is None or bridge.uid != os.getuid() or bridge.parent != runner:
                            reply(conn, 2)
                            return
                        owner = peer_info
                    elif not boundary.authorized_registration(peer_info, owner):
                        reply(conn, 2)
                        return
                    reply(conn, 0)
                    return
                if owner is None or not boundary.belongs_to(peer, owner):
                    reply(conn, 2)
                    return
            if request.get("op") != "spawn" or not valid_fds(fds) or not valid_launch(request, root, binary, relay, profile):
                reply(conn, 2)
                return
            child_env = dict(request["env"])
            with lock:
                if closing:
                    reply(conn, 2)
                    return
                child = subprocess.Popen(
                    ["/usr/bin/sandbox-exec", "-p", profile, binary, *request["args"]],
                    cwd=request["cwd"], env=child_env, stdin=fds[0], stdout=fds[1], stderr=fds[2],
                    start_new_session=True,
                )
                active.add(child)
            for fd in fds:
                os.close(fd)
            fds = []

            stopped = threading.Event()

            def exited() -> None:
                code: int | None = None
                while code is None:
                    with lock:
                        code = reaped.pop(child, None)
                        if code is None:
                            code = child.poll()
                            if code is not None:
                                active.discard(child)
                    if code is None:
                        stopped.wait(0.005)
                try:
                    reply(conn, code if -31 <= code <= 255 else 2)
                    conn.shutdown(socket.SHUT_WR)
                except OSError:
                    sys.stderr.write("Q03_SDK_REPLY_FAILED\n")

            waiter = threading.Thread(target=exited, daemon=True)
            waiter.start()
            if conn.recv(1):
                sys.stderr.write("Q03_SDK_CONTROL_INVALID\n")
            terminate(child, stopped)
            waiter.join(timeout=10)
            if waiter.is_alive():
                sys.stderr.write("Q03_SDK_REAP_FAILED\n")
        except (OSError, ValueError, subprocess.SubprocessError):
            sys.stderr.write("Q03_SDK_BROKER_ERROR\n")
            try:
                reply(conn, 2)
            except OSError:
                sys.stderr.write("Q03_SDK_REPLY_FAILED\n")
        finally:
            for fd in fds:
                os.close(fd)
            if child is not None:
                terminate(child, stopped)
                with lock:
                    reaped.pop(child, None)
            conn.close()

    try:
        server.bind(sys.argv[1])
        os.chmod(sys.argv[1], 0o600)
        server.listen(8)
        print("Q03_SDK_BROKER_READY", flush=True)
        while True:
            conn, _ = server.accept()
            threading.Thread(target=handle, args=(conn,), daemon=True).start()
    finally:
        server.close()
        with lock:
            closing = True
            children = list(active)
        for child in children:
            terminate(child)


def stop(_signum: int, _frame: FrameType | None) -> None:
    raise SystemExit(0)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, stop)
    raise SystemExit(main())
