# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
# Run: python3 test/fixtures/owned-processes.py <fixture-root> [--stop | --kill | --wait [<seconds>]]
"""Find fixture-owned processes by cwd, including detached daemons with renamed titles.

Only an exact fixture root and its descendants are eligible. Exit watches are
registered before signals: kqueue on macOS, pidfd on Linux. No sleep/poll loop.
This is test infrastructure, not a production runtime dependency.

--stop asks with SIGTERM and sends SIGKILL to what is left after the seconds (10). --kill
(improvement 517) sends SIGKILL at once: the fixture root is deleted right after,
so its engine has nothing left to save. --wait sends no signal and fails when a
process does not end by itself within the time.

SIGKILL cannot be taken back, so nothing is signalled when the selection could hold
more than fixture processes: a root outside the system temp folders, a running
com.zigmini launchd job (the installed gateway and its bridge), or an ancestor of
this process (the engine whose session runs the tests).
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

TEMP_FOLDERS = ("/tmp", "/var/tmp", "/var/folders")


def output_of(*command: str) -> str:
    return subprocess.run(command, capture_output=True, text=True, check=True).stdout


def parents() -> dict[int, int]:
    """Every process id with the id of its parent."""
    rows = output_of("ps", "-axo", "pid=,ppid=").splitlines()
    return {int(pid): int(parent) for pid, parent in map(str.split, rows)}


def owned_pids(root: str) -> set[int]:
    """Include cwd owners and their children; never match arbitrary command text."""
    owned: set[int] = set()
    pid = 0
    for line in output_of("lsof", "-a", "-u", str(os.getuid()), "-d", "cwd", "-Fpn").splitlines():
        if line.startswith("p"):
            pid = int(line[1:])
        if line.startswith("n") and (line[1:] == root or line[1:].startswith(root + "/")):
            owned.add(pid)
    parent_of = parents()
    while True:
        children = {pid for pid, parent in parent_of.items() if parent in owned} - owned
        if not children:
            break
        owned.update(children)
    owned.discard(os.getpid())
    owned.discard(os.getppid())
    return owned


def installed_services() -> set[int]:
    """The running launchd jobs of an installed gateway (src/cli/launchd.ts)."""
    if sys.platform != "darwin":
        return set()
    rows = [line.split("\t") for line in output_of("launchctl", "list").splitlines()]
    return {int(row[0]) for row in rows if row[-1].startswith("com.zigmini.") and row[0].isdigit()}


def ancestors() -> set[int]:
    """What started the caller of this script, up to launchd; the caller itself is never selected."""
    parent_of = parents()
    found: set[int] = set()
    pid = parent_of.get(os.getppid(), 0)
    while pid > 1:
        found.add(pid)
        pid = parent_of.get(pid, 0)
    return found


def refuse_foreign(pids: set[int]) -> None:
    """Fail before the first signal when the selection holds a process that is not the fixture's."""
    foreign = pids & (installed_services() | ancestors())
    if foreign:
        raise PermissionError(errno.EPERM, f"not only fixture processes: {sorted(foreign)}")


class KqueueWatch:
    """Exit events of processes on macOS."""

    def __init__(self) -> None:
        self.queue = select.kqueue()

    def add(self, pid: int) -> None:
        self.queue.control([select.kevent(
            pid, filter=select.KQ_FILTER_PROC,
            flags=select.KQ_EV_ADD | select.KQ_EV_ONESHOT,
            fflags=select.KQ_NOTE_EXIT,
        )], 0, 0)

    def send(self, pid: int, sig: signal.Signals) -> None:
        os.kill(pid, sig)

    def exited(self, seconds: float) -> set[int]:
        return {event.ident for event in self.queue.control(None, 1024, seconds)}

    def close(self) -> None:
        self.queue.close()


class PidfdWatch:
    """Exit events of processes on Linux; a pidfd keeps signals bound to the same process identity."""

    def __init__(self) -> None:
        self.selector = selectors.DefaultSelector()
        self.fds: dict[int, int] = {}

    def add(self, pid: int) -> None:
        self.fds[pid] = os.pidfd_open(pid)
        self.selector.register(self.fds[pid], selectors.EVENT_READ, pid)

    def send(self, pid: int, sig: signal.Signals) -> None:
        signal.pidfd_send_signal(self.fds[pid], sig)

    def exited(self, seconds: float) -> set[int]:
        events = self.selector.select(seconds)
        for key, _ in events:
            self.selector.unregister(key.fd)
        return {key.data for key, _ in events}

    def close(self) -> None:
        self.selector.close()
        for fd in self.fds.values():
            os.close(fd)


def end(root: str, pids: set[int], steps: tuple) -> tuple[set[int], list[str]]:
    """Take the steps (a signal or None, then how long to wait) until every process has ended; returns them and the signals sent."""
    with contextlib.closing({"darwin": KqueueWatch, "linux": PidfdWatch}[sys.platform]()) as watch:
        watched: set[int] = set()
        for pid in pids:
            with contextlib.suppress(ProcessLookupError):
                watch.add(pid)
                watched.add(pid)
        # An id can go to another process before its watch is set. Only what the root still owns now is signalled.
        chosen = watched & owned_pids(root)
        refuse_foreign(chosen)
        pending = set(chosen)
        sent: list[str] = []
        for sig, seconds in steps:
            pending -= watch.exited(0)
            if sig is not None and pending:
                sent.append(sig.name)
                for pid in pending:
                    with contextlib.suppress(ProcessLookupError):
                        watch.send(pid, sig)
            while pending:
                gone = watch.exited(seconds)
                if not gone:
                    break
                pending -= gone
        if pending:
            raise TimeoutError(f"owned processes did not exit: {sorted(pending)}")
        return chosen, sent


def main() -> None:
    """List or end only processes belonging to the caller's existing fixture."""
    mode = sys.argv[2] if len(sys.argv) > 2 else None
    path = Path(sys.argv[1]).resolve(strict=mode is not None)
    root = str(path)
    if not path.name.startswith(("zgw-contract-", "zgw-inbox-server-")):
        raise PermissionError(errno.EPERM, "not a fixture root", root)
    pids = owned_pids(root)
    stopped: set[int] = set()
    signals: list[str] = []
    if mode is not None:
        if not any(path.is_relative_to(Path(folder).resolve()) for folder in TEMP_FOLDERS):
            raise PermissionError(errno.EPERM, "not in a temp folder", root)
        seconds = float(sys.argv[3]) if len(sys.argv) > 3 else 10
        steps = {
            "--stop": ((signal.SIGTERM, seconds), (signal.SIGKILL, 10)),
            "--kill": ((signal.SIGKILL, seconds),),
            "--wait": ((None, seconds),),
        }[mode]
        while pids:
            ended, sent = end(root, pids, steps)
            stopped |= ended
            signals += [name for name in sent if name not in signals]
            # Rescan after actual exit events, not a timing delay, for late descendants.
            pids = owned_pids(root)
    print(json.dumps({"root": root, "remaining": sorted(pids), "stopped": sorted(stopped), "signals": signals}))


if __name__ == "__main__":
    main()
