# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
# Run: python3 test/fixtures/owned-processes.py <fixture-root> [--stop]
"""Find fixture-owned processes by cwd, including detached daemons with renamed titles.

Only an exact fixture root and its descendants are eligible. Exit watches are
registered before signals: kqueue on macOS, pidfd on Linux. No sleep/poll loop.
This is test infrastructure, not a production runtime dependency.
"""

import contextlib
import errno
import json
import os
import select
import selectors
import signal
import subprocess
import sys
from pathlib import Path


def owned_pids(root: str) -> set[int]:
    """Include cwd owners and their children; never match arbitrary command text."""
    output = subprocess.run(
        ["lsof", "-a", "-u", str(os.getuid()), "-d", "cwd", "-Fpn"],
        capture_output=True, text=True, check=True,
    ).stdout
    owned: set[int] = set()
    pid = 0
    for line in output.splitlines():
        if line.startswith("p"):
            pid = int(line[1:])
        if line.startswith("n") and (line[1:] == root or line[1:].startswith(root + "/")):
            owned.add(pid)
    rows = subprocess.run(
        ["ps", "-axo", "pid=,ppid="], capture_output=True, text=True, check=True,
    ).stdout.splitlines()
    pairs = [tuple(map(int, row.split())) for row in rows]
    while True:
        children = {pid for pid, parent in pairs if parent in owned} - owned
        if not children:
            break
        owned.update(children)
    owned.discard(os.getpid())
    owned.discard(os.getppid())
    return owned


def stop_macos(pids: set[int]) -> None:
    """Wait for NOTE_EXIT on each registered process, escalating only on timeout."""
    with contextlib.closing(select.kqueue()) as queue:
        pending: set[int] = set()
        for pid in pids:
            try:
                queue.control([select.kevent(
                    pid, filter=select.KQ_FILTER_PROC,
                    flags=select.KQ_EV_ADD | select.KQ_EV_ONESHOT,
                    fflags=select.KQ_NOTE_EXIT,
                )], 0, 0)
                pending.add(pid)
            except ProcessLookupError:
                continue
        for sig in (signal.SIGTERM, signal.SIGKILL):
            for pid in tuple(pending):
                try:
                    os.kill(pid, sig)
                except ProcessLookupError:
                    pending.discard(pid)
            while pending:
                events = queue.control(None, len(pending), 10)
                if not events:
                    break
                pending.difference_update(event.ident for event in events)
        if pending:
            raise TimeoutError(f"owned processes did not exit: {sorted(pending)}")


def stop_linux(pids: set[int]) -> None:
    """Use pidfds so exit and signals remain bound to the same process identity."""
    with contextlib.ExitStack() as stack, selectors.DefaultSelector() as watcher:
        for pid in pids:
            try:
                fd = os.pidfd_open(pid)
            except ProcessLookupError:
                continue
            stack.callback(os.close, fd)
            watcher.register(fd, selectors.EVENT_READ, pid)
        for sig in (signal.SIGTERM, signal.SIGKILL):
            for key in list(watcher.get_map().values()):
                try:
                    signal.pidfd_send_signal(key.fd, sig)
                except ProcessLookupError:
                    watcher.unregister(key.fd)
            while watcher.get_map():
                events = watcher.select(10)
                if not events:
                    break
                for key, _ in events:
                    watcher.unregister(key.fd)
        if watcher.get_map():
            raise TimeoutError("owned processes did not exit")


def main() -> None:
    """List or stop only processes belonging to the caller's existing fixture."""
    root = str(Path(sys.argv[1]).resolve(strict="--stop" in sys.argv[2:]))
    if not Path(root).name.startswith(("zgw-contract-", "zgw-inbox-server-")):
        raise PermissionError(errno.EPERM, "not a fixture root", root)
    pids = owned_pids(root)
    stopped: set[int] = set()
    if "--stop" in sys.argv[2:]:
        stop = {"darwin": stop_macos, "linux": stop_linux}[sys.platform]
        while pids:
            stop(pids)
            stopped.update(pids)
            # Rescan after actual exit events, not a timing delay, for late descendants.
            pids = owned_pids(root)
    print(json.dumps({"root": root, "remaining": sorted(pids), "stopped": sorted(stopped)}))


if __name__ == "__main__":
    main()
