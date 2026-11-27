# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
# Run: python3 -I test/fixtures/agent-exec-host.py serve <socket-dir> <profile> <roots-parent> <real-home>
#      python3 -I test/fixtures/agent-exec-host.py relay <socket-dir> sandbox-exec|trash <args...>
"""The execution host of an agent tool engine fixture (agent isolation todo 7).

The fixture's test process runs in the kernel home guard (test/fixtures/agent-tool-engine.ts), and a
sandboxed process cannot apply another profile, so the restricted executor's launch cannot apply its
profile there. The fixture starts `serve` before the guard; the executor's launch and trash then run the
`relay` (host/omo-bridge/agent-execution.ts executionHost), which hands its argv and its standard streams
to this process. The host runs only:

- the executor's exact bash launch: /usr/bin/sandbox-exec -f <the repo's agent-execution.sb> with
  WORK_ROOT a zgw-agent-exec-* folder directly under the roots' parent (never under the real home),
  INTERPRETER /bin/bash, then /bin/bash -c <command>, with only the launch's four constant variables,
  on the relay's own streams; it reports the exit status, and kills the launch's process group when the
  relay goes away (the executor's release stops whatever else the launch started);
- the test trash of such a root: the fixture's ZGW_TRASH_BIN (test/fixtures/test-trash.sh, testTrashEnv in
  test/fixtures/owned-temp.ts) moves it into ZGW_TEST_TRASH_DIR, a folder inside the fixture's own temp root, which
  the fixture removes at its release (bug 450: a test never moves anything into the operator's Trash). The host
  refuses to start without both variables or with a trash folder outside the roots' parent.

Anything else is refused. When the fixture closes stdin the host kills what it still runs and ends.
This is test infrastructure, not a production runtime dependency.
"""

import json
import os
import signal
import socket
import subprocess
import sys
import threading

SOCKET = "s"
PREFIX = "zgw-agent-exec-"


def valid_root(root: str, parent: str, home: str) -> bool:
    return (os.path.isabs(root) and os.path.realpath(root) == root and os.path.dirname(root) == parent
            and os.path.basename(root).startswith(PREFIX) and os.path.isdir(root)
            and root != home and not root.startswith(home + "/"))


def launch_root(args: list, profile: bytes, parent: str, home: str):
    """The root of the executor's exact bash launch, or None for any other argv."""
    if len(args) != 11:
        return None
    flag, given, d1, work, d2, interpreter, d3, folder, shell, dash_c, _command = args
    if [flag, d1, d2, d3, interpreter, folder, shell, dash_c] != \
            ["-f", "-D", "-D", "-D", "INTERPRETER=/bin/bash", "INTERPRETER_DIR=/bin", "/bin/bash", "-c"]:
        return None
    try:
        with open(given, "rb") as handle:
            if handle.read() != profile:
                return None
    except OSError:
        return None
    if not work.startswith("WORK_ROOT="):
        return None
    root = work[len("WORK_ROOT="):]
    return root if valid_root(root, parent, home) else None


def receive(conn: socket.socket):
    """One request: a length line, then that many bytes of JSON; the relay's streams ride on the first bytes."""
    data, fds, _flags, _addr = socket.recv_fds(conn, 65536, 3)
    header, _, body = data.partition(b"\n")
    size = int(header)
    while len(body) < size:
        chunk = conn.recv(65536)
        if not chunk:
            break
        body += chunk
    return json.loads(body[:size]), fds


def test_trash(parent: str, home: str):
    """The fixture's test trash command and folder; the folder must sit under the roots' parent, never under the real home."""
    command, folder = os.environ.get("ZGW_TRASH_BIN", ""), os.environ.get("ZGW_TEST_TRASH_DIR", "")
    if not command or not os.path.isabs(folder) or not folder.startswith(parent + "/") or folder.startswith(home + "/") \
            or ".." in folder.split("/"):
        raise SystemExit("agent_exec_host_test_trash_missing")
    return command, folder


class Host:
    def __init__(self, profile_path: str, parent: str, home: str):
        self.profile_path = profile_path
        with open(profile_path, "rb") as handle:
            self.profile = handle.read()
        self.parent = parent
        self.home = home
        self.trash, self.trash_dir = test_trash(parent, home)
        self.children = set()
        self.lock = threading.Lock()

    def answer(self, conn: socket.socket, result: dict) -> None:
        try:
            conn.sendall(json.dumps(result).encode())
        except OSError:
            pass

    def launch(self, conn: socket.socket, root: str, args: list, fds: list) -> None:
        env = {"HOME": root, "TMPDIR": root, "PATH": "/usr/bin:/bin", "LANG": "en_US.UTF-8"}
        argv = ["/usr/bin/sandbox-exec", "-f", self.profile_path, *args[2:]]
        try:
            child = subprocess.Popen(argv, stdin=fds[0], stdout=fds[1], stderr=fds[2], cwd=root, env=env,
                                     start_new_session=True, close_fds=True)
        finally:
            for fd in fds:
                os.close(fd)
        with self.lock:
            self.children.add(child)

        def relay_gone() -> None:
            # Returns at the relay's end (killed, or done after the answer below).
            try:
                conn.recv(1)
            except OSError:
                pass
            self.kill(child)

        threading.Thread(target=relay_gone, daemon=True).start()
        code = child.wait()
        with self.lock:
            self.children.discard(child)
        self.answer(conn, {"exit": code})

    def kill(self, child: subprocess.Popen) -> None:
        if child.poll() is None:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass

    def serve_one(self, conn: socket.socket) -> None:
        with conn:
            try:
                request, fds = receive(conn)
            except (OSError, ValueError):
                return
            mode, args = request.get("mode"), request.get("args")
            if mode == "sandbox-exec" and isinstance(args, list) and all(isinstance(a, str) for a in args):
                root = launch_root(args, self.profile, self.parent, self.home)
                if root is not None and len(fds) == 3:
                    self.launch(conn, root, args, fds)
                    return
            for fd in fds:
                os.close(fd)
            if mode == "trash" and isinstance(args, list) and len(args) == 1 and isinstance(args[0], str) \
                    and valid_root(args[0], self.parent, self.home):
                done = subprocess.run([self.trash, args[0]], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                      stderr=subprocess.DEVNULL,
                                      env={"PATH": "/usr/bin:/bin", "ZGW_TEST_TRASH_DIR": self.trash_dir})
                self.answer(conn, {"exit": done.returncode})
                return
            self.answer(conn, {"error": "agent_exec_host_refused"})

    def stop(self) -> int:
        with self.lock:
            left = list(self.children)
        for child in left:
            self.kill(child)
        return len(left)


def serve(socket_dir: str, profile: str, parent: str, home: str) -> None:
    host = Host(profile, parent, home)
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    # A relative socket path: the absolute one under the temp folder is longer than the 104 bytes macOS allows.
    os.chdir(socket_dir)
    server.bind(SOCKET)
    os.chdir("/")
    server.listen(16)

    def accept() -> None:
        while True:
            try:
                conn, _ = server.accept()
            except OSError:
                return
            threading.Thread(target=host.serve_one, args=(conn,), daemon=True).start()

    threading.Thread(target=accept, daemon=True).start()
    print("AGENT_EXEC_HOST_READY", flush=True)
    sys.stdin.read()
    killed = host.stop()
    server.close()
    print("AGENT_EXEC_HOST_STOPPED", json.dumps({"killed": killed}), flush=True)


def relay(socket_dir: str, mode: str, args: list) -> None:
    conn = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    os.chdir(socket_dir)
    conn.connect(SOCKET)
    body = json.dumps({"mode": mode, "args": args}).encode()
    socket.send_fds(conn, [str(len(body)).encode() + b"\n" + body], [0, 1, 2])
    answer = b""
    while True:
        chunk = conn.recv(65536)
        if not chunk:
            break
        answer += chunk
    if not answer:
        sys.exit(70)
    result = json.loads(answer)
    if "error" in result:
        os.write(2, (result["error"] + "\n").encode())
        sys.exit(126)
    code = int(result["exit"])
    if code < 0:
        signal.signal(-code, signal.SIG_DFL)
        os.kill(os.getpid(), -code)
    sys.exit(code)


def main() -> None:
    if sys.argv[1] == "serve":
        serve(*sys.argv[2:6])
    elif sys.argv[1] == "relay":
        relay(sys.argv[2], sys.argv[3], sys.argv[4:])
    else:
        raise SystemExit(f"unknown mode: {sys.argv[1]}")


if __name__ == "__main__":
    main()
