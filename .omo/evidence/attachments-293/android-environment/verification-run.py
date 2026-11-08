"""Independent receipt audit and one relocated frozen producer boot recipe."""
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

EVIDENCE = Path(__file__).resolve().parent
HOST = Path.home()
PRODUCER = HOST / "Developer/zigmini-gateway-wt/attachments293-android-runtime-441e6fd3-env14"
OWN = HOST / "Developer/zigmini-gateway-wt/attachments293-android-verifier-441e6fd3-v1"
TRASH = HOST / ".Trash/attachments293-android-verifier-441e6fd3-v1"
ARCHIVES = HOST / ".Trash/attachments293-env14-downloads-20261106T060300Z"


def emit(label, value):
    print(label, json.dumps(value, ensure_ascii=True).replace(str(HOST), "~"), flush=True)


def digest(path, algorithm="sha256"):
    h = hashlib.new(algorithm)
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def inventory(root):
    result = {}
    for path in sorted(root.rglob("*")):
        st = path.lstat()
        result[str(path.relative_to(root))] = [st.st_mode, st.st_size, st.st_mtime_ns, st.st_ino]
    return result


def audit():
    assert os.environ.get("ZGW_HEAVY_SLOT") == "android"
    assert "ZIGMINI_HOME" not in os.environ and "ZGW_HOME" not in os.environ
    assert OWN.is_dir() and not OWN.is_symlink() and not TRASH.exists()
    freeze = json.loads((EVIDENCE / "freeze.json").read_text())
    for name, expected in freeze["sha256"].items():
        assert digest(EVIDENCE / name) == expected, name
    emit("FROZEN_RECEIPT_PASS", freeze["sha256"])
    artifacts = json.loads((EVIDENCE / "artifact-hashes.json").read_text())
    for name, expected in artifacts["authored"].items():
        assert digest(EVIDENCE / name) == expected, name
    for name, expected in artifacts["sdkRelative"].items():
        path = PRODUCER / "sdk" / name
        assert digest(path) == expected, name
        emit("SDK_IDENTITY", {"path": name, "bytes": path.stat().st_size, "sha256": expected})
    packages = json.loads((EVIDENCE / "packages.json").read_text())
    install = json.loads((EVIDENCE / "install-proof.json").read_text())
    for key in ["repositoryManifest", "systemImageManifest"]:
        with urllib.request.urlopen(packages[key]["url"], timeout=30) as response:
            body = response.read(8 * 1024 * 1024)
        actual = hashlib.sha256(body).hexdigest()
        assert actual == packages[key]["sha256"], (key, "manifest changed")
        manifest = ET.fromstring(body)
        for package in packages["packages"]:
            if package["path"].startswith("system-images;") != (key == "systemImageManifest"):
                continue
            remote = next(p for p in manifest.iter("remotePackage")
                          if p.attrib["path"] == package["path"]
                          and p.find("channelRef").attrib["ref"] == "channel-0")
            revision = remote.find("revision")
            actual_version = ".".join(revision.findtext(part) for part in ["major", "minor", "micro"]
                                      if revision.findtext(part) is not None)
            assert actual_version == package["version"]
            candidates = []
            for archive in remote.findall("./archives/archive"):
                complete = archive.find("complete")
                if complete is not None:
                    candidates.append((complete.findtext("url"), int(complete.findtext("size")), complete.findtext("checksum")))
            assert (package["url"].rsplit("/", 1)[1], package["bytes"], package["sha1"]) in candidates
        emit("OFFICIAL_MANIFEST_PASS", {"url": packages[key]["url"], "sha256": actual})
    for package, proof in zip(packages["packages"], install["packages"]):
        path = ARCHIVES / proof["archive"]
        assert path.stat().st_size == proof["archiveBytes"] == package["bytes"]
        assert digest(path, "sha1") == proof["sha1"] == package["sha1"]
        assert digest(path) == proof["sha256"]
        with zipfile.ZipFile(path) as archive:
            entries = archive.infolist()
            assert len(entries) == proof["entries"]
            assert sum(i.file_size for i in entries) == proof["uncompressedBytes"]
        emit("ARCHIVE_IDENTITY_PASS", proof)
    assert sum(p["archiveBytes"] for p in install["packages"]) == install["archiveBytesTotal"]
    assert sum(p["uncompressedBytes"] for p in install["packages"]) == install["uncompressedBytesTotal"]
    for path in [PRODUCER / "sdk/platform-tools/source.properties",
                 PRODUCER / "sdk/emulator/source.properties",
                 PRODUCER / "sdk/system-images/android-36/default/arm64-v8a/source.properties"]:
        emit("INSTALLED_PACKAGE_PROPERTIES", {"path": str(path), "properties": path.read_text()})
    emit("ARTIFACT_SIZES", subprocess.check_output(
        ["du", "-sk", str(PRODUCER), str(PRODUCER / "sdk"), str(EVIDENCE / "user"), str(OWN)],
        text=True).strip())
    subprocess.run(["/usr/bin/file", str(PRODUCER / "sdk/emulator/emulator"),
                    str(PRODUCER / "sdk/platform-tools/adb")], check=True)


def verify():
    sys.path.insert(0, str(EVIDENCE))
    import prepare
    prepare.snapshot("verifier-before-audit")
    audit()
    before = {"sdk": inventory(PRODUCER / "sdk"), "producerUser": inventory(EVIDENCE / "user")}
    for child in ["home", "cache", "tmp"]:
        (OWN / child).mkdir()
    source = (EVIDENCE / "boot.py").read_text()
    old = 'sdk = ROOT / "sdk"'
    assert source.count(old) == 1
    relocated = source.replace(old, 'sdk = PRODUCER_SDK')
    namespace = {"__name__": "independent_frozen_boot", "__file__": str(EVIDENCE / "boot.py")}
    exec(compile(relocated, str(EVIDENCE / "boot.py"), "exec"), namespace)
    namespace.update(ROOT=OWN, EVIDENCE=OWN, PRODUCER_SDK=PRODUCER / "sdk")
    emit("BOOT_RECIPE_RELOCATION", {
        "source": "boot.py", "sha256": digest(EVIDENCE / "boot.py"),
        "onlySourceSubstitution": [old, "sdk = PRODUCER_SDK"],
        "globals": {"ROOT": str(OWN), "EVIDENCE": str(OWN), "PRODUCER_SDK": str(PRODUCER / "sdk")},
        "ownConfig": str(OWN / "user/avd/attachments293-api36-arm64.avd/config.ini"),
        "ownConfigSha256": digest(OWN / "user/avd/attachments293-api36-arm64.avd/config.ini"),
        "producerAvdUsed": False, "sdkCopiedOrDownloaded": False,
    })
    original_popen = subprocess.Popen
    owned = []

    def observed_popen(command, *args, **kwargs):
        is_runtime = str(command[0]) in [
            str(PRODUCER / "sdk/platform-tools/adb"), str(PRODUCER / "sdk/emulator/emulator")]
        if is_runtime:
            environment = kwargs["env"]
            for key in ["HOME", "TMPDIR", "ANDROID_TMP", "XDG_CACHE_HOME",
                        "ANDROID_USER_HOME", "ANDROID_EMULATOR_HOME", "ANDROID_AVD_HOME"]:
                assert Path(environment[key]).is_relative_to(OWN), (key, environment[key])
            assert environment["ANDROID_HOME"] == environment["ANDROID_SDK_ROOT"] == str(PRODUCER / "sdk")
            assert environment["ADB_USB"] == environment["ADB_MDNS"] == environment["ADB_EMU"] == "0"
            assert environment["ADB_SERVER_SOCKET"] == "tcp:127.0.0.1:15037"
            assert environment["ANDROID_ADB_SERVER_PORT"] == "15037"
            assert environment["ANDROID_ADB_SERVER_ADDRESS"] == "127.0.0.1"
            emit("COMMAND_LOCAL_ISOLATION", {"argv": command, "env": environment})
        child = original_popen(command, *args, **kwargs)
        if kwargs.get("start_new_session"):
            owned.append(child)
            emit("OWNED_PROCESS_CREATED", {"pid": child.pid, "argv": command})
        return child

    subprocess.Popen = observed_popen
    try:
        namespace["main"]()
    finally:
        subprocess.Popen = original_popen
        after = {"sdk": inventory(PRODUCER / "sdk"), "producerUser": inventory(EVIDENCE / "user")}
        emit("PRODUCER_READ_ONLY", {key: {"entries": len(before[key]), "unchanged": before[key] == after[key]} for key in before})
        assert before == after, "Producer SDK/user metadata changed"
        for child in owned:
            assert child.poll() is not None
            try:
                os.killpg(child.pid, 0)
            except ProcessLookupError:
                pass
            else:
                raise AssertionError(("Owned process group remains", child.pid))
        processes = subprocess.check_output(["ps", "-axo", "pid,ppid,command"], text=True)
        matches = [line for line in processes.splitlines() if str(OWN) in line]
        emit("OWNED_PROCESS_PATH_MATCHES", matches)
        assert not matches
        for port in [15037, 5680, 5681]:
            with socket.socket() as probe:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                probe.bind(("127.0.0.1", port))
        emit("VERIFIER_RUNTIME_EXIT", [{"pid": c.pid, "exit": c.returncode} for c in owned])
        prepare.snapshot("verifier-after-stop")
        emit("DISPOSABLE_OWNERSHIP_CONFIRMED", {"root": str(OWN), "destination": str(TRASH),
                                               "symlink": OWN.is_symlink(),
                                               "allocatedKiB": subprocess.check_output(["du", "-sk", str(OWN)], text=True).split()[0]})
        assert OWN.parent == HOST / "Developer/zigmini-gateway-wt" and not OWN.is_symlink()
        OWN.rename(TRASH)
        assert not OWN.exists() and TRASH.is_dir()
        emit("VERIFIER_TRASH_COMPLETE", {"source": str(OWN), "destination": str(TRASH),
                                         "permanentDeletion": False})
    emit("VERIFICATION_RUNTIME_PASS", True)


if __name__ == "__main__":
    verify()
