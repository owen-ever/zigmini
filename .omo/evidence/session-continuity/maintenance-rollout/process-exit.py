"""Observe exact macOS process incarnations without signaling them."""

from __future__ import annotations

import os
import select
import subprocess
import sys
import time
from contextlib import closing
from typing import Final, NamedTuple

# Darwin SDK sys/event.h; Python 3.9 does not export this kqueue flag.
NOTE_EXITSTATUS: Final = 0x04000000


class ExitWatchError(RuntimeError):
    """Reject an unproved identity or an incomplete exit observation."""


class Target(NamedTuple):
    role: str
    pid: int
    identity: str


def identity(pid: int) -> str:
    """Use the controller's exact PID, parent, start-time and command format."""
    result = subprocess.run(
        ["/bin/ps", "-ww", "-p", str(pid), "-o", "pid=,ppid=,lstart=,command="],
        capture_output=True,
        text=True,
        timeout=5,
        check=False,
    )
    if result.returncode != 0 or not result.stdout.strip():
        raise ExitWatchError(f"process_missing:{pid}")
    return result.stdout.strip()


def main() -> None:
    """Subscribe before acknowledging readiness; never infer exit from a file."""
    if len(sys.argv) != 5:
        raise ExitWatchError("usage:native_pid native_identity bridge_pid bridge_identity")
    targets = (
        Target("native", int(sys.argv[1]), sys.argv[2]),
        Target("bridge", int(sys.argv[3]), sys.argv[4]),
    )
    if any(target.pid <= 1 for target in targets) or targets[0].pid == targets[1].pid:
        raise ExitWatchError("invalid_process_pair")
    deadline = time.monotonic() + 240
    with closing(select.kqueue()) as queue:
        for target in targets:
            if identity(target.pid) != target.identity:
                raise ExitWatchError(f"process_identity_changed:{target.role}")
            queue.control(
                [select.kevent(
                    target.pid,
                    filter=select.KQ_FILTER_PROC,
                    flags=select.KQ_EV_ADD | select.KQ_EV_ENABLE | select.KQ_EV_ONESHOT,
                    fflags=select.KQ_NOTE_EXIT | NOTE_EXITSTATUS,
                )],
                0,
                0,
            )
        for target in targets:
            if identity(target.pid) != target.identity:
                raise ExitWatchError(f"process_identity_changed:{target.role}")
        pending = {target.pid: target.role for target in targets}
        print("ready", flush=True)
        while pending:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise ExitWatchError("process_exit_timeout")
            events = queue.control(None, len(pending), remaining)
            for event in events:
                if event.flags & select.KQ_EV_ERROR or not event.fflags & select.KQ_NOTE_EXIT:
                    raise ExitWatchError("unexpected_process_event")
                role = pending.pop(event.ident)
                if not os.WIFEXITED(event.data) or os.WEXITSTATUS(event.data) != 0:
                    raise ExitWatchError(f"process_abnormal_exit:{role}:{event.data}")
                print(f"{role}-exited", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (ExitWatchError, OSError, ValueError, subprocess.TimeoutExpired) as error:
        print(str(error), file=sys.stderr, flush=True)
        sys.exit(2)
