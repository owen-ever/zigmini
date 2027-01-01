"""Work 47ca2c5d: a task-owned Android SDK with one Google Play emulator, outside the repository.

python3 -I prepare.py    downloads from Google's repository, checks size and SHA-1 against its manifest, unpacks, writes the AVD.
Taken from .omo/evidence/send-glass-270511de/emulator/prepare.py; the image is google_apis_playstore instead of default.
The installed SDK, the user's ~/.android folder and the phone's adb server are not used.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = Path("/private/tmp/zgw-phone-47ca2c5d")
REPOSITORY = "https://dl.google.com/android/repository/"
TAG = "google_apis_playstore"
IMAGES = f"{REPOSITORY}sys-img/{TAG}/"
API = "37.2"
NEEDED = 40 * 1024**3


def fetch(url: str, target: Path) -> None:
    subprocess.run(["curl", "--fail", "--silent", "--show-error", "--location", "--retry", "3", "--output", str(target), url], check=True)


def archive_of(manifest: Path, path: str, base: str, host: str | None) -> dict:
    """The newest stable package of this path that the manifest lists for this host."""
    found = []
    for package in ET.parse(manifest).getroot().iter("remotePackage"):
        channel = package.find("channelRef")
        if package.get("path") != path or (channel is not None and channel.get("ref") != "channel-0"):
            continue
        revision = package.find("revision")
        version = [int(revision.findtext(part) or 0) for part in ("major", "minor", "micro")]
        for archive in package.iter("archive"):
            if host and archive.findtext("host-os") != host:
                continue
            if host and archive.findtext("host-arch") not in (None, "aarch64"):
                continue
            complete = archive.find("complete")
            found.append((version, {"path": path, "version": ".".join(map(str, version)), "url": base + complete.findtext("url"),
                                    "bytes": int(complete.findtext("size")), "sha1": complete.findtext("checksum")}))
    if not found:
        raise SystemExit(f"NOT_IN_MANIFEST {path}")
    return max(found, key=lambda item: item[0])[1]


def main() -> None:
    if ROOT.exists():
        raise SystemExit("OWNED_ROOT_EXISTS")
    if shutil.disk_usage(ROOT.parent).free < NEEDED:
        raise SystemExit("DISK_TOO_SMALL")
    for child in ("sdk", "downloads", "home/.android/avd", "tmp", "raw"):
        (ROOT / child).mkdir(parents=True)
    tools, images = ROOT / "downloads/repository.xml", ROOT / "downloads/images.xml"
    fetch(REPOSITORY + "repository2-3.xml", tools)
    fetch(IMAGES + "sys-img2-3.xml", images)
    packages = [archive_of(tools, "platform-tools", REPOSITORY, "macosx"), archive_of(tools, "emulator", REPOSITORY, "macosx"),
                archive_of(images, f"system-images;android-{API};{TAG};arm64-v8a", IMAGES, None)]
    (HERE / "packages.json").write_text(json.dumps(packages, indent=2) + "\n")
    for package in packages:
        archive = ROOT / "downloads" / package["url"].rsplit("/", 1)[1]
        fetch(package["url"], archive)
        digest = hashlib.sha1()
        with archive.open("rb") as source:
            for block in iter(lambda: source.read(1 << 20), b""):
                digest.update(block)
        if archive.stat().st_size != package["bytes"] or digest.hexdigest() != package["sha1"]:
            raise SystemExit(f"CHECKSUM_MISMATCH {package['path']}")
        with zipfile.ZipFile(archive) as zipped:
            if any(Path(entry.filename).is_absolute() or ".." in Path(entry.filename).parts for entry in zipped.infolist()):
                raise SystemExit(f"UNSAFE_ARCHIVE {package['path']}")
        target = ROOT / "sdk"
        if package["path"].startswith("system-images;"):
            target = target / f"system-images/android-{API}/{TAG}"
            target.mkdir(parents=True)
        subprocess.run(["/usr/bin/unzip", "-q", str(archive), "-d", str(target)], check=True)
        archive.unlink()
        print("UNPACKED", package["path"], package["version"], flush=True)
    avd = ROOT / "home/.android/avd"
    folder = avd / "play.avd"
    folder.mkdir()
    (avd / "play.ini").write_text(f"avd.ini.encoding=UTF-8\npath={folder}\npath.rel=avd/play.avd\ntarget=android-{API}\n")
    (folder / "config.ini").write_text("\n".join([
        "AvdId=play", "avd.ini.displayname=play", "avd.ini.encoding=UTF-8", "PlayStore.enabled=true", "abi.type=arm64-v8a",
        "disk.dataPartition.size=8G", "fastboot.forceColdBoot=yes", "hw.accelerometer=no", "hw.audioInput=no", "hw.audioOutput=no",
        "hw.camera.back=emulated", "hw.camera.front=none", "hw.cpu.arch=arm64", "hw.cpu.ncore=4", "hw.gpu.enabled=yes", "hw.gpu.mode=host",
        "hw.keyboard=yes", "hw.lcd.density=420", "hw.lcd.height=2340", "hw.lcd.width=1080", "hw.ramSize=2048",
        f"image.sysdir.1=system-images/android-{API}/{TAG}/arm64-v8a/", "tag.display=Google Play", f"tag.id={TAG}", ""]))
    print("PREPARE_COMPLETE", flush=True)


if __name__ == "__main__":
    main()
