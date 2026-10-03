#!/usr/bin/env python3
"""Archive the final correction-42 run without executing or relabeling a build."""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
from pathlib import Path


BASE_COMMIT = "97e8b4bc5a9f2fa99091944b373ce67de6c5c3df"
BASE_TREE = "1a1dabab759abe66821cfc68a40d4408d8f59032"
EXPECTED_DIFF_SHA256 = "003baac1bed274a5b97bbcbe559cc9a86aa3be0f5fafc9d5c827aa035d069b22"
EXPECTED_INPUTS = {
    "android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt": "9fade9507530d078146c780d386198df9f3b7684ab0df1dce7607ced8948642e",
    "android/app/src/test/kotlin/dev/zigmini/app/ScreensTest.kt": "092ccb08043d47c3c838b8dd15719eec57ae97c3fc7c7aa847de5645da0d769a",
    "android/app/src/main/kotlin/dev/zigmini/app/MainActivity.kt": "1d9bedae942f4bde2d2177fed7d52525e13e66d3b5d4d5f2027ba82c1f589e0c",
    "android/app/src/test/kotlin/dev/zigmini/app/MainActivityTest.kt": "856bb6012eb4e3ef14d71dbfd443f93e223d5e8cb26838783df56b77d337d1bf",
    "android/build.sh": "afbbc57f50587919c4e8487e048e12c2fccaa7987438dc3da04a0b3e89f23e8f",
    "android/app/build.gradle.kts": "d8afb30d207fbc603c7dc7e763937948adfca7591421011d407420221c376890",
}
ROOT = Path(__file__).resolve().parents[4]
EVIDENCE = Path(__file__).resolve().parent
ATTEMPT = EVIDENCE / "attempt-2"
SCREEN_SOURCE = ROOT / "android/app/build/screenshots"
XML_SOURCE = ROOT / "android/app/build/test-results/testDebugUnitTest"
TEST_PATH = "android/app/src/test/kotlin/dev/zigmini/app/ScreensTest.kt"


def run(*args: str, text: bool = True) -> str | bytes:
    return subprocess.run(
        args,
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=text,
    ).stdout


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def archive(source: Path, destination: Path) -> dict[str, object]:
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)
    return {
        "path": str(destination.relative_to(ROOT)),
        "bytes": destination.stat().st_size,
        "sha256": digest(destination),
    }


head = str(run("git", "rev-parse", "HEAD")).strip()
tree = str(run("git", "rev-parse", "HEAD^{tree}")).strip()
if (head, tree) != (BASE_COMMIT, BASE_TREE):
    raise SystemExit(f"base mismatch: {(head, tree)}")

actual_inputs = {path: digest(ROOT / path) for path in EXPECTED_INPUTS}
if actual_inputs != EXPECTED_INPUTS:
    raise SystemExit(f"input mismatch: {actual_inputs}")

diff = bytes(run("git", "diff", "--binary", "--", TEST_PATH, text=False))
diff_sha256 = hashlib.sha256(diff).hexdigest()
if diff_sha256 != EXPECTED_DIFF_SHA256:
    raise SystemExit(f"diff mismatch: {diff_sha256}")

pngs = sorted(SCREEN_SOURCE.glob("*.png"))
xmls = sorted(XML_SOURCE.glob("TEST-*.xml"))
if len(pngs) != 51 or len(xmls) != 5:
    raise SystemExit(f"artifact count mismatch: PNG={len(pngs)} XML={len(xmls)}")

archived_pngs = [archive(path, ATTEMPT / "screenshots" / path.name) for path in pngs]
archived_xmls = [archive(path, ATTEMPT / "test-results" / path.name) for path in xmls]
raw_paths = [
    path
    for path in (
        ATTEMPT / "raw-command.stdout.log",
        ATTEMPT / "raw-command.stderr.log",
        ATTEMPT / "raw-command.exit.json",
    )
    if path.exists()
]
inventory = {
    "schemaVersion": 1,
    "collector": str(Path(__file__).relative_to(ROOT)),
    "commandExecutedByCollector": False,
    "historicalRunnerUsed": False,
    "source": {
        "baseCommit": head,
        "baseTree": tree,
        "dirtyDiffPath": TEST_PATH,
        "dirtyDiffSha256": diff_sha256,
        "inputs": {
            path: {
                "bytes": (ROOT / path).stat().st_size,
                "sha256": value,
            }
            for path, value in actual_inputs.items()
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
            "baseCommit": head,
            "baseTree": tree,
            "dirtyDiffSha256": diff_sha256,
            "pngCount": len(archived_pngs),
            "xmlCount": len(archived_xmls),
            "otherCount": len(raw_paths),
        },
        ensure_ascii=False,
    )
)
