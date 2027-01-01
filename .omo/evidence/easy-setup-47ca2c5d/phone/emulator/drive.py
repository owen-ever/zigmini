"""Work 47ca2c5d: drives the emulator's screen the way a person does and records each window.

python3 -I drive.py look <name>             saves a screenshot and a uiautomator dump, prints the texts and buttons
python3 -I drive.py tap <text or x,y>       presses the one thing with exactly this text or description, or a point
python3 -I drive.py press <seconds> <text>. waits for one of these exact texts and presses it (the lowest one when it is there twice)
python3 -I drive.py find <text>...          the same in a list, moving down the list until the row is there
python3 -I drive.py wait <seconds> <text>.. returns when one of these texts is on the screen and prints how long it took
python3 -I drive.py type <ASCII text>       types into the focused field
python3 -I drive.py key <name>              presses a key, for example BACK, HOME or ENTER
python3 -I drive.py swipe <x1,y1> <x2,y2>   moves a finger
Every action goes to raw/log.jsonl in the temporary folder with its time.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = Path("/private/tmp/zgw-phone-47ca2c5d/raw")


def adb(*args: str) -> bytes:
    return subprocess.run([str(HERE / "emulator.sh"), "adb", *args], check=True, capture_output=True, timeout=60).stdout


def log(**entry: object) -> None:
    with (RAW / "log.jsonl").open("a") as out:
        out.write(json.dumps({"at": round(time.time(), 1), **entry}, ensure_ascii=False) + "\n")


def dump() -> tuple[bytes, list[dict]]:
    # uiautomator gives no file while the window never rests, for example with a blinking cursor or a progress ring.
    for _ in range(4):
        xml = adb("exec-out", "rm -f /sdcard/window.xml; uiautomator dump /sdcard/window.xml >/dev/null 2>&1; cat /sdcard/window.xml 2>/dev/null; true")
        if xml.startswith(b"<?xml"):
            break
    else:
        raise SystemExit("NO_DUMP: the window did not rest")
    nodes = []
    for node in ET.fromstring(xml).iter("node"):
        label = node.get("text") or node.get("content-desc") or ""
        if label or node.get("checkable") == "true":
            nodes.append({"label": label, "class": node.get("class", "").rsplit(".", 1)[-1], "app": node.get("package"),
                          "box": [int(n) for n in re.findall(r"-?\d+", node.get("bounds", ""))],
                          "press": node.get("clickable") == "true", "on": node.get("checked") == "true", "enabled": node.get("enabled") == "true"})
    return xml, nodes


def main() -> None:
    action, rest = sys.argv[1], sys.argv[2:]
    if action == "look":
        # The picture after the dump shows the same window as the texts; the one before keeps a window that goes away meanwhile.
        (RAW / f"{rest[0]}.before.png").write_bytes(adb("exec-out", "screencap", "-p"))
        try:
            xml, nodes = dump()
        finally:
            (RAW / f"{rest[0]}.png").write_bytes(adb("exec-out", "screencap", "-p"))
        (RAW / f"{rest[0]}.xml").write_bytes(xml)
        log(look=rest[0])
        for node in nodes:
            marks = [name for name in ("press", "on") if node[name]] + ([] if node["enabled"] else ["disabled"])
            print(node["app"], node["class"], node["box"], " ".join(marks), "|", node["label"])
    elif action == "tap":
        if re.fullmatch(r"\d+,\d+", rest[0]):
            x, y = map(int, rest[0].split(","))
        else:
            found = [node for node in dump()[1] if node["label"] == rest[0]]
            if len(found) != 1:
                raise SystemExit(f"FOUND {len(found)} of {rest[0]}: {[node['box'] for node in found]}")
            left, top, right, bottom = found[0]["box"]
            x, y = (left + right) // 2, (top + bottom) // 2
        adb("shell", "input", "tap", str(x), str(y))
        log(tap=rest[0], x=x, y=y)
        print("TAPPED", rest[0], x, y)
    elif action in ("press", "find"):
        texts = rest[1:] if action == "press" else rest
        end = time.monotonic() + (float(rest[0]) if action == "press" else 60)
        while time.monotonic() < end:
            try:
                found = [node for node in dump()[1] if node["label"] in texts and node["enabled"]]
            except SystemExit:
                continue
            if found:
                left, top, right, bottom = max(found, key=lambda node: node["box"][1])["box"]
                x, y = (left + right) // 2, (top + bottom) // 2
                adb("shell", "input", "tap", str(x), str(y))
                log(tap=found[-1]["label"], x=x, y=y)
                print("TAPPED", found[-1]["label"], x, y)
                return
            if action == "find":
                adb("shell", "input", "swipe", "540", "1800", "540", "900", "400")
        raise SystemExit(f"NOT_FOUND {texts}")
    elif action == "wait":
        start = time.monotonic()
        while time.monotonic() - start < float(rest[0]):
            try:
                labels = {node["label"] for node in dump()[1]}
            except SystemExit:
                continue
            seen = [text for text in rest[1:] if any(text in label for label in labels)]
            if seen:
                seconds = round(time.monotonic() - start, 1)
                log(seen=seen, seconds=seconds)
                print("SEEN", seen, seconds)
                return
        log(missing=rest[1:], seconds=float(rest[0]))
        raise SystemExit(f"NOT_SEEN {rest[1:]}")
    elif action == "type":
        adb("shell", "input", "text", rest[0])
        log(type=rest[0])
    elif action == "key":
        adb("shell", "input", "keyevent", f"KEYCODE_{rest[0]}")
        log(key=rest[0])
    elif action == "swipe":
        adb("shell", "input", "swipe", *rest[0].split(","), *rest[1].split(","), "400")
        log(swipe=rest)
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()
