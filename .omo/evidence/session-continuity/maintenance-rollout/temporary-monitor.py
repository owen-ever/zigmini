"""Observe one cutover journal without controlling any production resource."""
from __future__ import annotations

import argparse
import contextlib
import json
import os
import select
import time
from pathlib import Path


def observe(base: Path, run: str, ready: Path, result: Path, seconds: int, prefix: str) -> int:
    directory = base / f"{prefix}-{run}"
    descriptors: dict[Path, int] = {}
    deadline = time.monotonic() + seconds
    with contextlib.closing(select.kqueue()) as queue:
        def subscribe(path: Path) -> None:
            if path in descriptors or not path.exists():
                return
            descriptor = os.open(path, os.O_RDONLY)
            descriptors[path] = descriptor
            queue.control([select.kevent(
                descriptor, filter=select.KQ_FILTER_VNODE,
                flags=select.KQ_EV_ADD | select.KQ_EV_ENABLE | select.KQ_EV_CLEAR,
                fflags=select.KQ_NOTE_WRITE | select.KQ_NOTE_RENAME | select.KQ_NOTE_DELETE,
            )], 0, 0)

        try:
            subscribe(base)
            with ready.open("x") as stream:
                json.dump({"pid": os.getpid(), "run": run, "readOnly": True}, stream)
            previous = ""
            while True:
                subscribe(directory)
                journal = directory / "journal.jsonl"
                subscribe(journal)
                stage = ""
                if journal.exists():
                    for line in reversed(journal.read_text().splitlines()):
                        try:
                            value = json.loads(line)
                        except json.JSONDecodeError:
                            continue  # A writer can be between append fragments.
                        if isinstance(value, dict) and isinstance(value.get("stage"), str):
                            stage = value["stage"]
                            break
                if stage and stage != previous:
                    print(json.dumps({"run": run, "stage": stage}), flush=True)
                    previous = stage
                hold = directory / "HOLD.json"
                if hold.exists() or stage == "complete":
                    status = "HOLD" if hold.exists() else "COMPLETE"
                    with result.open("x") as stream:
                        json.dump({
                            "run": run, "status": status, "lastStage": stage,
                            "journal": str(journal), "hold": str(hold) if hold.exists() else None,
                            "readOnly": True,
                        }, stream, indent=2)
                    print(status, flush=True)
                    return 0 if status == "COMPLETE" else 2
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    with result.open("x") as stream:
                        json.dump({"run": run, "status": "TIMEOUT", "lastStage": stage, "readOnly": True}, stream)
                    return 3
                queue.control([], max(1, len(descriptors)), remaining)
        finally:
            for descriptor in descriptors.values():
                os.close(descriptor)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("base", type=Path)
    parser.add_argument("run")
    parser.add_argument("ready", type=Path)
    parser.add_argument("result", type=Path)
    parser.add_argument("--seconds", type=int, default=1800)
    parser.add_argument("--prefix", choices=("cutover-run", "finalize-run"), default="cutover-run")
    args = parser.parse_args()
    return observe(args.base, args.run, args.ready, args.result, args.seconds, args.prefix)


if __name__ == "__main__":
    raise SystemExit(main())
