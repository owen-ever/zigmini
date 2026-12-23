"""Work 270511de: a task-owned Android SDK with emulators for Android 13, 12 and 8 (the lowest version the app supports), outside the repository.

python3 -I prepare.py    downloads from Google's repository, checks size and SHA-1 against its manifest, unpacks, writes the AVDs.
python3 -I prepare.py 26 adds one more emulator to the folder that the first form made.
The installed SDK, the user's ~/.android folder and the phone's adb server are not used.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = Path.home() / "Developer/zigmini-gateway-wt/send-glass-android-270511de"
REPOSITORY = "https://dl.google.com/android/repository/"
IMAGES = REPOSITORY + "sys-img/android/"
APIS = [33, 31, 26]
NEEDED = 30 * 1024**3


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
    added = [int(api) for api in sys.argv[1:]]
    if ROOT.exists() != bool(added):
        raise SystemExit("OWNED_ROOT_EXISTS" if ROOT.exists() else "OWNED_ROOT_MISSING")
    if shutil.disk_usage(ROOT.parent).free < NEEDED:
        raise SystemExit("DISK_TOO_SMALL")
    for child in ("sdk", "downloads", "home", "user/avd", "tmp"):
        (ROOT / child).mkdir(parents=True, exist_ok=bool(added))
    tools, images = ROOT / "downloads/repository.xml", ROOT / "downloads/images.xml"
    fetch(REPOSITORY + "repository2-3.xml", tools)
    fetch(IMAGES + "sys-img2-3.xml", images)
    packages = [] if added else [archive_of(tools, "platform-tools", REPOSITORY, "macosx"), archive_of(tools, "emulator", REPOSITORY, "macosx")]
    packages += [archive_of(images, f"system-images;android-{api};default;arm64-v8a", IMAGES, None) for api in added or APIS]
    listed = json.loads((HERE / "packages.json").read_text()) if added else []
    (HERE / "packages.json").write_text(json.dumps(listed + packages, indent=2) + "\n")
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
            target = target / "system-images" / package["path"].split(";")[1] / "default"
            target.mkdir(parents=True)
        subprocess.run(["/usr/bin/unzip", "-q", str(archive), "-d", str(target)], check=True)
        archive.unlink()
        print("UNPACKED", package["path"], package["version"], flush=True)
    for api in added or APIS:
        name = f"api{api}"
        folder = ROOT / f"user/avd/{name}.avd"
        folder.mkdir()
        (ROOT / f"user/avd/{name}.ini").write_text(f"avd.ini.encoding=UTF-8\npath={folder}\npath.rel=avd/{name}.avd\ntarget=android-{api}\n")
        (folder / "config.ini").write_text("\n".join([
            f"AvdId={name}", f"avd.ini.displayname={name}", "avd.ini.encoding=UTF-8", "PlayStore.enabled=false", "abi.type=arm64-v8a",
            "disk.dataPartition.size=4G", "fastboot.forceColdBoot=yes", "hw.accelerometer=no", "hw.audioInput=no", "hw.audioOutput=no",
            "hw.camera.back=none", "hw.camera.front=none", "hw.cpu.arch=arm64", "hw.cpu.ncore=4", "hw.gpu.enabled=yes", "hw.gpu.mode=host",
            "hw.keyboard=yes", "hw.lcd.density=420", "hw.lcd.height=2340", "hw.lcd.width=1080", "hw.ramSize=3072",
            f"image.sysdir.1=system-images/android-{api}/default/arm64-v8a/", "tag.display=Default Android System Image", "tag.id=default", ""]))
    print("PREPARE_COMPLETE", flush=True)


if __name__ == "__main__":
    main()
