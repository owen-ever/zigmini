"""Work 47ca2c5d: presses the thinking level in the head of the chat on an emulator, checks what shows and takes pictures.

python3 -I emulator.py --apk <debug APK> [--emulator <folder with emulator.sh>] [--attached]

Without --attached it boots the emulator of the phone lane (emulator.sh session), and shuts it down at the end, also after a
failure. With --attached it uses the emulator that already runs and leaves it running. Run it in the heavy slot.
It needs a debug APK: the head is shown by HeaderFixtureActivity, which has no gateway, no account and no stored settings.
Prints PASS or FAIL for each step; the exit code is 0 only when all passed. Pictures and window dumps go to emulator/ beside this file.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
import threading
import time
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "emulator"
APP = "dev.zigmini.app"
# name, dark theme, text size, density: 420 makes this screen 411dp wide, 480 makes it 360dp.
SCREENS = [("light", False, "1.0", 420), ("dark", True, "1.0", 420), ("light-360-large-text", False, "1.5", 480)]
SAYS = "Thinking level: {}. A change applies from the next request."


class Phone:
    def __init__(self, script: Path) -> None:
        self.script = script

    def adb(self, *args: str, timeout: int = 60) -> bytes:
        done = subprocess.run([str(self.script), "adb", *args], capture_output=True, timeout=timeout)
        if done.returncode:
            raise RuntimeError(f"adb {' '.join(args)}: {(done.stderr or done.stdout).decode(errors='replace').strip()}")
        return done.stdout

    def window(self) -> list[dict]:
        """What is on the screen; empty while the window does not rest."""
        xml = self.adb("exec-out", "rm -f /sdcard/window.xml; uiautomator dump /sdcard/window.xml >/dev/null 2>&1; cat /sdcard/window.xml 2>/dev/null; true")
        if not xml.startswith(b"<?xml"):
            return []
        self.last = xml
        return [{"names": {node.get("text") or "", node.get("content-desc") or ""} - {""},
                 "box": [int(n) for n in re.findall(r"-?\d+", node.get("bounds", ""))]} for node in ET.fromstring(xml).iter("node")]

    def find(self, name: str, seconds: float = 30) -> dict:
        """The first thing with exactly this text or description, or one that starts with it when [name] ends in '...'."""
        end = time.monotonic() + seconds
        while True:
            for node in self.window():
                if any(n.startswith(name[:-3]) if name.endswith("...") else n == name for n in node["names"]):
                    return node
            if time.monotonic() > end:
                raise RuntimeError(f"not on the screen after {seconds:.0f}s: {name}")

    def press(self, name: str) -> None:
        left, top, right, bottom = self.find(name)["box"]
        self.adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))

    def picture(self, name: str) -> None:
        (OUT / f"{name}.png").write_bytes(self.adb("exec-out", "screencap", "-p"))
        (OUT / f"{name}.xml").write_bytes(self.last)


def check_row(phone: Phone, level: str) -> None:
    """The head is one row: the controls stand side by side, inside the screen."""
    width = int(re.findall(r"(\d+)x\d+", phone.adb("shell", "wm", "size").decode())[-1])
    names = ["Very long model...", SAYS.format(level), "New session", "Checking the work state"]
    boxes = [phone.find(name)["box"] for name in names]
    for box, name in zip(boxes, names):
        if box[0] < 0 or box[2] > width or box[2] <= box[0]:
            raise RuntimeError(f"{name} is not inside the screen: {box} of {width}")
    for (a, left), (b, right) in zip(zip(boxes, names), list(zip(boxes, names))[1:]):
        if a[2] > b[0] or a[1] >= b[3] or b[1] >= a[3]:
            raise RuntimeError(f"{left} {a} and {right} {b} do not stand side by side")


def presses(phone: Phone) -> bool:
    good = True

    def step(name: str, action) -> None:
        nonlocal good
        try:
            action()
            print("PASS", name, flush=True)
        except (RuntimeError, subprocess.TimeoutExpired) as error:
            good = False
            print("FAIL", name, error, flush=True)

    for screen, dark, text, density in SCREENS:
        phone.adb("shell", "cmd", "uimode", "night", "yes" if dark else "no")
        phone.adb("shell", "settings", "put", "system", "font_scale", text)
        phone.adb("shell", "wm", "density", str(density))
        phone.adb("shell", "am", "force-stop", APP)
        phone.adb("shell", "am", "start", "-W", "-n", f"{APP}/.HeaderFixtureActivity")

        def head() -> None:
            phone.find(SAYS.format("Very high"))
            phone.picture(f"{screen}-1-head")
            check_row(phone, "Very high")

        def opened() -> None:
            phone.press(SAYS.format("Very high"))
            for option in ("Thinking level", "Low", "Medium", "High", "✓ Very high"):
                phone.find(option)
            phone.picture(f"{screen}-2-list")

        def picked() -> None:
            phone.press("Medium")
            phone.find(SAYS.format("Medium"))
            phone.picture(f"{screen}-3-picked")
            check_row(phone, "Medium")

        def other_model() -> None:
            phone.press("Very long model...")
            phone.press("Other model")
            phone.find("Other model")
            phone.find(SAYS.format("Medium"))
            phone.picture(f"{screen}-4-other-model")

        step(f"{screen}: the head shows the level in one row", head)
        step(f"{screen}: a press opens the levels", opened)
        step(f"{screen}: a picked level shows in the head", picked)
        step(f"{screen}: the level stays beside another model", other_model)
    return good


def run(phone: Phone, apk: Path) -> bool:
    before = phone.adb("shell", "pm", "list", "packages", APP).decode().split()
    there = f"package:{APP}" in before
    phone.adb("install", "-r", str(apk), timeout=300)
    try:
        return presses(phone)
    finally:
        for reset in (("cmd", "uimode", "night", "no"), ("settings", "put", "system", "font_scale", "1.0"), ("wm", "density", "reset"), ("am", "force-stop", APP)):
            phone.adb("shell", *reset)
        # An app that was there before belongs to another check.
        if not there:
            phone.adb("uninstall", APP, timeout=120)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", type=Path, required=True)
    parser.add_argument("--emulator", type=Path, default=HERE.parents[1] / "phone/emulator")
    parser.add_argument("--attached", action="store_true")
    options = parser.parse_args()
    script = options.emulator.resolve() / "emulator.sh"
    for needed in (script, options.apk):
        if not needed.is_file():
            raise SystemExit(f"MISSING {needed.name}")
    OUT.mkdir(exist_ok=True)
    phone = Phone(script)
    if options.attached:
        good = run(phone, options.apk.resolve())
    else:
        session = subprocess.Popen([str(script), "session"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        booted = threading.Event()
        ended = threading.Event()

        def listen() -> None:
            for line in session.stdout:
                print("EMULATOR", line.rstrip(), flush=True)
                if line.startswith("BOOTED"):
                    booted.set()
            ended.set()
            booted.set()

        threading.Thread(target=listen, daemon=True).start()
        try:
            # The session itself gives up when the emulator does not boot; its first use also downloads the image.
            booted.wait()
            if ended.is_set():
                raise SystemExit("NOT_BOOTED")
            good = run(phone, options.apk.resolve())
        finally:
            if session.poll() is None:
                subprocess.run([str(script), "end"], check=False)
                try:
                    session.wait(timeout=90)
                except subprocess.TimeoutExpired:
                    session.terminate()
                    session.wait(timeout=60)
    print("ALL_PASSED" if good else "SOME_FAILED", flush=True)
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(main())
