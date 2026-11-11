"""Owned archive installer. Run only through the existing bounded Android slot."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.request
import zipfile

EVIDENCE = Path(__file__).resolve().parent
ROOT = Path.home() / "Developer/zigmini-gateway-wt/attachments293-android-runtime-441e6fd3-env14"


def snapshot(label: str) -> None:
    print("RESOURCE", label, flush=True)
    for command in [
        ["df", "-k", str(ROOT.parent)],
        ["/usr/bin/memory_pressure"],
        ["/usr/sbin/sysctl", "hw.memsize", "vm.swapusage"],
    ]:
        subprocess.run(command, check=True)
    processes = subprocess.check_output(["ps", "-axo", "pid,ppid,rss,comm"], text=True)
    for line in processes.splitlines()[1:]:
        fields = line.split(None, 3)
        if "fseventsd" in line or (len(fields) == 4 and int(fields[2]) > 200000 and any(x in fields[3] for x in ["bun", "node"])):
            print(line.replace(str(Path.home()), "~"), flush=True)


def main() -> None:
    resume = sys.argv[1:] == ["--resume-owned-download"]
    assert not ROOT.exists() or resume, "Registered generated root already exists; do not overwrite."
    snapshot("before-download")
    packages = json.loads((EVIDENCE / "packages.json").read_text())["packages"]
    assert shutil.disk_usage(ROOT.parent).free > 20 * 1024**3
    ROOT.mkdir(exist_ok=resume)
    for child in ["sdk", "downloads", "home", "cache", "tmp"]:
        (ROOT / child).mkdir(exist_ok=resume)
    os.environ.update({
        "TMPDIR": str(ROOT / "tmp"),
        "XDG_CACHE_HOME": str(ROOT / "cache"),
        "ANDROID_SDK_ROOT": str(ROOT / "sdk"),
        "ANDROID_HOME": str(ROOT / "sdk"),
        "ANDROID_USER_HOME": str(EVIDENCE / "user"),
        "ANDROID_AVD_HOME": str(EVIDENCE / "user/avd"),
    })
    archives = []
    for package in packages:
        snapshot("before-download:" + package["path"])
        archive = ROOT / "downloads" / package["url"].rsplit("/", 1)[1]
        if not archive.exists():
            with urllib.request.urlopen(package["url"], timeout=60) as response:
                length = int(response.headers["Content-Length"])
                assert length == package["bytes"], (length, package["bytes"])
                print("DOWNLOAD_BEFORE", json.dumps({"url": package["url"], "contentLength": length}), flush=True)
                with archive.open("xb") as output:
                    shutil.copyfileobj(response, output, 1024 * 1024)
        assert archive.stat().st_size == package["bytes"]
        hashes = {}
        for algorithm in ["sha1", "sha256"]:
            digest = hashlib.new(algorithm)
            with archive.open("rb") as source:
                for block in iter(lambda: source.read(1024 * 1024), b""):
                    digest.update(block)
            hashes[algorithm] = digest.hexdigest()
        assert hashes["sha1"] == package["sha1"]
        with zipfile.ZipFile(archive) as zipped:
            entries = zipped.infolist()
            assert all(not Path(i.filename).is_absolute() and ".." not in Path(i.filename).parts for i in entries)
            expanded = sum(i.file_size for i in entries)
        print("ARCHIVE_VERIFIED", json.dumps({"name": archive.name, "bytes": archive.stat().st_size, "uncompressedBytes": expanded, "entries": len(entries), **hashes}), flush=True)
        archives.append((package, archive, expanded))
    required = sum(x[2] for x in archives) + 10 * 1024**3
    assert shutil.disk_usage(ROOT).free > required
    for package, archive, expanded in archives:
        snapshot("before-extract:" + package["path"])
        print("EXTRACT_BEFORE", json.dumps({"archive": archive.name, "uncompressedBytes": expanded, "diskFreeBytes": shutil.disk_usage(ROOT).free, "requiredWithVmReserveBytes": required}), flush=True)
        destination = ROOT / "sdk"
        if package["path"].startswith("system-images;"):
            destination = destination / "system-images/android-36/default"
            destination.mkdir(parents=True)
        subprocess.run(["/usr/bin/unzip", "-q", str(archive), "-d", str(destination)], check=True)
    snapshot("after-extract")
    subprocess.run(["du", "-sk", str(ROOT / "sdk"), str(ROOT / "downloads")], check=True)
    print("PREPARE_COMPLETE", flush=True)


if __name__ == "__main__":
    main()
