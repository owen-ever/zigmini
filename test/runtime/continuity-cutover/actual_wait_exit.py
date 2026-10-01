# /// script
# requires-python = ">=3.14"
# dependencies = []
# ///

# ─── How to run ───
# This helper is launched only by actual_runtime.ts.
# It registers EVFILT_PROC/NOTE_EXIT before writing its ready receipt.
# ──────────────────

from __future__ import annotations

import json
import os
import select
import subprocess
import sys
from pathlib import Path


class WatchError(RuntimeError):
    """The requested PID incarnation could not be watched safely."""


NOTE_EXITSTATUS = 0x04000000


def fingerprint(pid: int) -> str | None:
    result = subprocess.run(
        ["ps", "-ww", "-p", str(pid), "-o", "pid=,ppid=,state=,lstart=,command="],
        capture_output=True,
        text=True,
        timeout=5,
        check=False,
    )
    if result.returncode != 0 or not result.stdout.strip():
        return None
    parts = " ".join(result.stdout.split()).split(maxsplit=8)
    if len(parts) != 9:
        raise WatchError(f"unexpected ps shape for PID {pid}")
    return " ".join((parts[0], parts[1], *parts[3:]))


def write(path: Path, value: dict[str, str | int | bool]) -> None:
    _ = path.write_text(f"{json.dumps(value, sort_keys=True)}\n")


def owned_cwd(pid: int, marker: str) -> bool:
    """Node overwrites argv with its title; the isolated cwd still proves ownership."""
    result = subprocess.run(
        ["lsof", "-a", "-p", str(pid), "-d", "cwd", "-Fn"],
        capture_output=True, text=True, timeout=5, check=False,
    )
    root = Path(marker).resolve()
    return result.returncode == 0 and any(
        Path(line[1:]).resolve().is_relative_to(root)
        for line in result.stdout.splitlines() if line.startswith("n")
    )


def main() -> int:
    if len(sys.argv) != 8:
        raise WatchError(
            "usage: actual_wait_exit.py PID FINGERPRINT MARKER READY RESULT TIMEOUT_SECONDS MODE"
        )
    pid = int(sys.argv[1])
    expected = sys.argv[2]
    marker = sys.argv[3]
    ready = Path(sys.argv[4])
    result = Path(sys.argv[5])
    timeout = float(sys.argv[6])
    mode = sys.argv[7]
    if mode not in {"zero", "any"}:
        raise WatchError("invalid_exit_mode")
    current = fingerprint(pid)
    if current is None:
        write(ready, {"ready": True, "pid": pid, "alreadyExited": True})
        write(result, {"exited": True, "pid": pid, "alreadyExited": True})
        return 0
    if current != expected or (marker not in current and not owned_cwd(pid, marker)):
        raise WatchError(f"PID incarnation mismatch before watch: {pid}")
    queue = select.kqueue()
    try:
        _ = queue.control(
            [
                select.kevent(
                    pid,
                    filter=select.KQ_FILTER_PROC,
                    flags=select.KQ_EV_ADD | select.KQ_EV_ENABLE | select.KQ_EV_CLEAR,
                    fflags=select.KQ_NOTE_EXIT | NOTE_EXITSTATUS,
                )
            ],
            0,
            0,
        )
        write(ready, {"ready": True, "pid": pid, "alreadyExited": False})
        events = queue.control(None, 8, timeout)
        if not any(
            event.filter == select.KQ_FILTER_PROC
            and int(event.ident) == pid
            and event.fflags & select.KQ_NOTE_EXIT
            for event in events
        ):
            raise TimeoutError(f"PID {pid} did not exit within {timeout}s")
        event = next(event for event in events if int(event.ident) == pid)
        match event:
            case select.kevent(data=int() as status):
                pass
            case _:
                raise WatchError("invalid_process_exit_status")
        if mode == "zero" and (
            not os.WIFEXITED(status) or os.WEXITSTATUS(status) != 0
        ):
            raise WatchError(f"process_abnormal_exit:{pid}:{status}")
        write(
            result,
            {
                "exited": True,
                "pid": pid,
                "alreadyExited": False,
                "status": status,
            },
        )
        return 0
    finally:
        queue.close()


if __name__ == "__main__":
    raise SystemExit(main())
