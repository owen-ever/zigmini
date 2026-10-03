#!/usr/bin/env python3
"""Archive the existing 97e8b4b Android render/test outputs without running tests."""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
from pathlib import Path


EXPECTED_COMMIT = "97e8b4bc5a9f2fa99091944b373ce67de6c5c3df"
EXPECTED_TREE = "1a1dabab759abe66821cfc68a40d4408d8f59032"
EXPECTED_PNG_COUNT = 51
EXPECTED_XML_COUNT = 5
ROOT = Path(__file__).resolve().parents[4]
EVIDENCE = Path(__file__).resolve().parent
ATTEMPT = EVIDENCE / "attempt-1"
SCREEN_SOURCE = ROOT / "android/app/build/screenshots"
XML_SOURCE = ROOT / "android/app/build/test-results/testDebugUnitTest"
INPUTS = (
    "android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt",
    "android/app/src/test/kotlin/dev/zigmini/app/ScreensTest.kt",
    "android/app/src/main/kotlin/dev/zigmini/app/MainActivity.kt",
    "android/app/src/test/kotlin/dev/zigmini/app/MainActivityTest.kt",
    "android/app/build.gradle.kts",
    "android/build.sh",
)


def git(*args: str) -> str:
    return subprocess.run(
        ("git", *args),
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def copy_and_describe(source: Path, destination: Path) -> dict[str, object]:
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)
    return {
        "path": str(destination.relative_to(ROOT)),
        "bytes": destination.stat().st_size,
        "sha256": digest(destination),
    }


head = git("rev-parse", "HEAD")
tree = git("rev-parse", "HEAD^{tree}")
if (head, tree) != (EXPECTED_COMMIT, EXPECTED_TREE):
    raise SystemExit(f"source mismatch: {(head, tree)}")

pngs = sorted(SCREEN_SOURCE.glob("*.png"))
xmls = sorted(XML_SOURCE.glob("TEST-*.xml"))
if len(pngs) != EXPECTED_PNG_COUNT:
    raise SystemExit(f"expected {EXPECTED_PNG_COUNT} PNGs, found {len(pngs)}")
if len(xmls) != EXPECTED_XML_COUNT:
    raise SystemExit(f"expected {EXPECTED_XML_COUNT} XML files, found {len(xmls)}")

archived_pngs = [
    copy_and_describe(path, ATTEMPT / "screenshots" / path.name)
    for path in pngs
]
archived_xmls = [
    copy_and_describe(path, ATTEMPT / "test-results" / path.name)
    for path in xmls
]
raw_paths = [
    path
    for path in (
        ATTEMPT / "raw-command.stdout.log",
        ATTEMPT / "raw-command.stderr.log",
        ATTEMPT / "raw-command.exit.json",
        ATTEMPT / "done-claim.json",
    )
    if path.exists()
]

inventory = {
    "schemaVersion": 1,
    "collector": str(Path(__file__).relative_to(ROOT)),
    "commandExecutedByCollector": False,
    "historicalRunnerUsed": False,
    "source": {
        "commit": head,
        "tree": tree,
        "inputs": {
            path: {
                "bytes": (ROOT / path).stat().st_size,
                "sha256": digest(ROOT / path),
            }
            for path in INPUTS
        },
    },
    "artifacts": {
        "pngCount": len(archived_pngs),
        "pngs": archived_pngs,
        "xmlCount": len(archived_xmls),
        "xml": archived_xmls,
        "other": [
            {
                "path": str(path.relative_to(ROOT)),
                "bytes": path.stat().st_size,
                "sha256": digest(path),
            }
            for path in raw_paths
        ],
    },
}
(ATTEMPT / "inventory.json").write_text(
    json.dumps(inventory, ensure_ascii=False, indent=2) + "\n",
    encoding="utf-8",
)
print(
    json.dumps(
        {
            "commit": head,
            "tree": tree,
            "pngCount": len(archived_pngs),
            "xmlCount": len(archived_xmls),
            "otherCount": len(raw_paths),
            "inventory": str((ATTEMPT / "inventory.json").relative_to(ROOT)),
        },
        ensure_ascii=False,
    )
)
