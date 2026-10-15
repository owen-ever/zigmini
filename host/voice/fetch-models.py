# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "huggingface_hub>=0.25",
# ]
# ///
"""Downloads the voice models of an npm install into <models dir>/<repo> (plan Todo 26).

Usage: uv run --script fetch-models.py <models dir> <repo> [<repo> ...]
Prints one JSON line per model state ({"model": repo, "state": "start" | "done"}) so the installer can report progress.
"""

import json
import sys
from pathlib import Path

from huggingface_hub import snapshot_download


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: fetch-models.py <models dir> <repo> [<repo> ...]", file=sys.stderr)
        return 2
    root = Path(sys.argv[1])
    for repo in sys.argv[2:]:
        print(json.dumps({"model": repo, "state": "start"}), flush=True)
        snapshot_download(repo_id=repo, local_dir=str(root / repo))
        print(json.dumps({"model": repo, "state": "done"}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
