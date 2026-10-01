# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///

from __future__ import annotations

import re
import select
import sys
import time
from contextlib import ExitStack, closing
from pathlib import Path


class LogWatchError(RuntimeError):
    """A bounded vnode log observation failed."""


def matched(paths: tuple[Path, ...], pattern: re.Pattern[str]) -> bool:
    return pattern.search("\n".join(path.read_text(errors="replace") for path in paths)) is not None


def main() -> None:
    if len(sys.argv) < 4:
        raise LogWatchError("usage:pattern timeout_seconds path...")
    pattern = re.compile(sys.argv[1])
    timeout = float(sys.argv[2])
    paths = tuple(Path(value) for value in sys.argv[3:])
    if any(not path.is_file() for path in paths):
        raise LogWatchError("log_path_missing")
    deadline = time.monotonic() + timeout
    with ExitStack() as stack:
        queue = stack.enter_context(closing(select.kqueue()))
        files = [stack.enter_context(path.open("rb")) for path in paths]
        _ = queue.control(
            [
                select.kevent(
                    file.fileno(),
                    filter=select.KQ_FILTER_VNODE,
                    flags=select.KQ_EV_ADD | select.KQ_EV_ENABLE | select.KQ_EV_CLEAR,
                    fflags=(
                        select.KQ_NOTE_WRITE
                        | select.KQ_NOTE_EXTEND
                        | select.KQ_NOTE_ATTRIB
                        | select.KQ_NOTE_RENAME
                        | select.KQ_NOTE_DELETE
                    ),
                )
                for file in files
            ],
            0,
            0,
        )
        print("ready", flush=True)
        if matched(paths, pattern):
            print("matched", flush=True)
            return
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise LogWatchError("log_watch_timeout")
            events = queue.control(None, len(files), remaining)
            if any(event.flags & select.KQ_EV_ERROR for event in events):
                raise LogWatchError("unexpected_log_event")
            if matched(paths, pattern):
                print("matched", flush=True)
                return


if __name__ == "__main__":
    try:
        main()
    except (LogWatchError, OSError, ValueError, re.error) as error:
        print(str(error), file=sys.stderr, flush=True)
        sys.exit(2)
