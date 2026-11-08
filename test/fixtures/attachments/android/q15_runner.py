"""Q15 on the real app in the owned emulator. Follows the frozen boot.py VM, adb and stop procedure.

The "Mac files" control is observed but never tapped: the shipping selector lists the real account's folders.
"""
import json
import os
from pathlib import Path
import re
import select
import selectors
import shutil
import signal
import socket
import struct
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
import zlib

HOME = Path.home()
WT = HOME / "Developer/zigmini-gateway-wt"
ROOT = WT / "attachments293-android-runtime-441e6fd3-env14"
ENV_EVIDENCE = WT / "attachments293-clients-441e6fd3/.omo/evidence/attachments-293/android-environment"
TREE = Path(__file__).resolve().parents[4]
OUT = TREE / ".omo/evidence/attachments-293/takeover/t8-android-ui"
APK = TREE / "android/dist/zigmini-debug.apk"
SDK = ROOT / "sdk"
ADB, EMULATOR = str(SDK / "platform-tools/adb"), str(SDK / "emulator/emulator")
SERIAL = "-".join(["emulator", "5680"])
PACKAGE = "dev.zigmini.app"
ENV = {
    "HOME": str(ROOT / "home"), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "LANG": "en_US.UTF-8",
    "TMPDIR": str(ROOT / "tmp"), "ANDROID_TMP": str(ROOT / "tmp"), "XDG_CACHE_HOME": str(ROOT / "cache"),
    "ANDROID_HOME": str(SDK), "ANDROID_SDK_ROOT": str(SDK), "ANDROID_USER_HOME": str(ENV_EVIDENCE / "user"),
    "ANDROID_EMULATOR_HOME": str(ENV_EVIDENCE / "user"), "ANDROID_AVD_HOME": str(ENV_EVIDENCE / "user/avd"),
    "ANDROID_ADB_SERVER_PORT": "15037", "ANDROID_ADB_SERVER_ADDRESS": "127.0.0.1", "ADB_SERVER_SOCKET": "tcp:127.0.0.1:15037",
    "ADB_LOCAL_TRANSPORT_MAX_PORT": "0", "ADB_MDNS_AUTO_CONNECT": "none", "ADB_MDNS": "0", "ADB_USB": "0", "ADB_EMU": "0",
    "ADB_LIBUSB": "0", "ANDROID_SERIAL": SERIAL, "QT_QPA_PLATFORM": "offscreen",
}
PORTS = [15037, 5680, 5681]
SUPPORTED = ("Mac files", "Mac 파일")
UNSUPPORTED = ("Mac documents are not supported", "Mac 문서 첨부를 지원하지 않습니다")
result = {"scenario": "Q15", "steps": [], "pickerOpened": False}
secret = {"token": None}


def scrub(text: str) -> str:
    if secret["token"]:
        text = text.replace(secret["token"], "<enroll-token>")
    return text.replace(str(HOME), "~")


def step(name: str, **detail) -> None:
    result["steps"].append({"name": name, **detail})
    print("STEP", name, scrub(json.dumps(detail, ensure_ascii=False)), flush=True)


def adb(*args: str, timeout: int = 30, binary: bool = False):
    done = subprocess.run([ADB, "-H", "127.0.0.1", "-P", "15037", *args], env=ENV, capture_output=True, timeout=timeout, check=True)
    return done.stdout if binary else done.stdout.decode("utf-8", "replace").strip()


def shell(*args: str, timeout: int = 30) -> str:
    return adb("-s", SERIAL, "shell", *args, timeout=timeout)


def shot(name: str) -> None:
    (OUT / f"{name}.png").write_bytes(adb("-s", SERIAL, "exec-out", "screencap", "-p", binary=True))


def nodes():
    shell("uiautomator", "dump", "/sdcard/q15.xml", timeout=30)
    return list(ET.fromstring(shell("cat", "/sdcard/q15.xml")).iter("node"))


def center(node):
    a, b, c, d = map(int, re.findall(r"\d+", node.get("bounds")))
    return str((a + c) // 2), str((b + d) // 2)


def tap(node) -> None:
    shell("input", "tap", *center(node))


def by_text(all_nodes, labels):
    return [n for n in all_nodes if any(l in (n.get("text") or "") or l in (n.get("content-desc") or "") for l in labels)]


def button(all_nodes, labels):
    """Compose puts the role on the clickable parent of a label, or merges both into one node."""
    parents = {child: parent for parent in all_nodes for child in parent}
    exact = [n for n in all_nodes if any((n.get("text") or "") == l or (n.get("text") or "").startswith(l + " (") for l in labels)]
    for node in exact:
        current = node
        while current is not None and current.get("clickable") != "true":
            current = parents.get(current)
        return current if current is not None else node
    return None


def wait_for(label: str, predicate, seconds: int = 60):
    """A device UI has no subscribable event over adb, so this re-reads the hierarchy until the bounded deadline."""
    deadline = time.monotonic() + seconds
    last = None
    while time.monotonic() < deadline:
        last = nodes()
        found = predicate(last)
        if found is not None and found is not False and not (isinstance(found, list) and not found):
            return found if found is not True else last
    (OUT / "failure-hierarchy.xml").write_text(scrub("\n".join(ET.tostring(n, encoding="unicode")[:300] for n in last or [])))
    raise AssertionError("UI wait failed: " + label)


def png(path: Path) -> None:
    raw = b"".join(b"\0" + bytes([200, 40, 90]) * 64 for _ in range(64))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 64, 64, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


class Gateway:
    def __init__(self, script="q15-gateway.ts"):
        self.proc = subprocess.Popen(["bun", str(Path(__file__).with_name(script))], cwd=TREE, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=open(OUT / "gateway-stderr.log", "w"), text=True, start_new_session=True)

    def read(self, key: str, seconds: int = 180):
        deadline = time.monotonic() + seconds
        while True:
            left = deadline - time.monotonic()
            assert left > 0 and select.select([self.proc.stdout], [], [], left)[0], "Gateway fixture reply missing: " + key
            line = self.proc.stdout.readline()
            assert line, "Gateway fixture exited before: " + key
            if line.startswith("{") and key in (parsed := json.loads(line)):
                return parsed

    def ask(self, command: str, key: str, seconds: int = 60):
        self.proc.stdin.write(command + "\n")
        self.proc.stdin.flush()
        return self.read(key, seconds)


def attach_image_and_send(text: str, index: str) -> None:
    tap(wait_for("attach control", lambda a: button(a, ["📎"])))
    thumb = wait_for("photo picker thumbnail", lambda a: next((n for n in a if (n.get("content-desc") or "").startswith(("Photo", "사진"))), None), 60)
    tap(thumb)
    tap(wait_for("photo picker add", lambda a: button(a, ["Add", "추가"])))
    wait_for("back in app with an image draft", lambda a: any(n.get("package") == PACKAGE for n in a) and button(a, ["Send", "전송"]) is not None)
    shot(f"{index}-image-draft")
    field = wait_for("composer", lambda a: next((n for n in a if n.get("class") == "android.widget.EditText"), None))
    tap(field)
    shell("input", "text", text)
    shell("input", "keyevent", "4")
    tap(wait_for("send", lambda a: button(a, ["Send", "전송"])))
    wait_for("sent text visible", lambda a: by_text(a, [text.replace("%s", " ")]) and not any(n.get("class") == "android.widget.EditText" and text in (n.get("text") or "") for n in a))
    shot(f"{index}-image-sent")


def scenario(gw: Gateway) -> None:
    gw.read("ready")
    step("gateway_ready")
    probes = gw.ask("probe", "probes")["probes"]
    step("q02_refusals_partial", probes=probes)
    assert all(p["status"] in (401, 403) and "pickerId" not in p["body"] and "rootEntries" not in p["body"] for p in probes), probes
    assert adb("-s", SERIAL, "install", "-r", str(APK), timeout=120).endswith("Success")
    shell("pm", "clear", PACKAGE)
    shell("pm", "grant", PACKAGE, "android.permission.POST_NOTIFICATIONS")
    shell("dumpsys", "deviceidle", "whitelist", "+" + PACKAGE)
    image = OUT / "q15-fixture.png"
    png(image)
    adb("-s", SERIAL, "push", str(image), "/sdcard/Pictures/q15-fixture.png")
    shell("content", "call", "--uri", "content://media", "--method", "scan_volume", "--arg", "external_primary", timeout=60)
    shell("am", "start", "-W", "-n", f"{PACKAGE}/.MainActivity")
    fields = wait_for("pairing fields", lambda a: [n for n in a if n.get("class") == "android.widget.EditText"][:2] if len([n for n in a if n.get("class") == "android.widget.EditText"]) >= 2 else None)
    shot("01-pairing")
    url = gw.ask("token", "token")
    assert url["status"] == 200 or url["status"] == 201, url["status"]
    payload = url["token"]
    pairing = payload["payload"] if "payload" in payload else payload["url"]
    secret["token"] = payload["token"]
    tap(fields[1])
    shell("input", "text", "'" + pairing + "'")
    shell("input", "keyevent", "4")
    tap(wait_for("enroll", lambda a: button(a, ["Enroll", "등록"])))
    wait_for("enrolled composer", lambda a: button(a, SUPPORTED), 90)
    result["enrolled"] = True
    wait_for("unsupported state from the unmodified snapshot", lambda a: by_text(a, UNSUPPORTED), 60)
    all_nodes = nodes()
    old = button(all_nodes, SUPPORTED)
    assert old is not None and old.get("enabled") == "false", "host action not disabled without the capability"
    assert button(all_nodes, ["📎"]).get("enabled") == "true"
    shot("02-unmodified-gateway-unsupported")
    step("unmodified_snapshot_unsupported", macFilesEnabled=False, unsupportedNotice=True, phoneImageEnabled=True)
    attach_image_and_send("q15%sphone%simage%sunsupported", "03")
    step("image_sent_unsupported")
    assert gw.ask("strip off", "strip")["strip"] is False
    wait_for("injected capability after reconnect", lambda a: (b := button(a, SUPPORTED)) is not None and b.get("enabled") == "true" and not by_text(a, UNSUPPORTED), 90)
    shot("05-injected-capability-enabled")
    step("injected_capability_enabled", macFilesEnabled=True, unsupportedNotice=False)
    attach_image_and_send("q15%sphone%simage%sinjected", "06")
    step("image_sent_injected")
    assert gw.ask("strip on", "strip")["strip"] is True
    wait_for("unsupported again after reconnect", lambda a: by_text(a, UNSUPPORTED) and (b := button(a, SUPPORTED)) is not None and b.get("enabled") == "false", 90)
    shot("08-reconnected-unsupported")
    step("reconnect_unsupported", macFilesEnabled=False)
    final = gw.ask("trace", "trace")
    (OUT / "q15-trace.json").write_text(scrub(json.dumps(final, ensure_ascii=False, indent=1)))
    uploads = [t for t in final["trace"] if t.get("dir") == "http" and t.get("path") == "/api/upload" and t.get("method") == "POST"]
    step("trace", uploads=[u["status"] for u in uploads], frames=len(final["trace"]), altered=sum(1 for t in final["trace"] if t.get("altered")))
    assert len(uploads) == 2 and all(u["status"] == 200 for u in uploads), uploads
    assert any(t.get("altered") for t in final["trace"])
    assert not [t for t in final["trace"] if str(t.get("path", "")).startswith("/api/host-file-pickers")], "picker reached"
    snapshots = [t for t in final["trace"] if t.get("type") == "state.snapshot" and not t.get("altered")]
    step("gateway_capability", unalteredSnapshots=len(snapshots), advertising=sum(1 for t in snapshots if t.get("capabilities") is not None))
    assert snapshots and all(t.get("capabilities") is None for t in snapshots)


def run(scenario_fn, script: str, alarm_seconds: int) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    assert shutil.disk_usage(ROOT).free > 12 * 1024**3
    memory = subprocess.check_output(["/usr/bin/memory_pressure"], text=True)
    percent = int(memory.split("System-wide memory free percentage: ")[1].split("%")[0])
    assert percent >= 25, "memory headroom below 25 percent"
    result["memoryFreePercentAtEntry"] = percent
    for port in PORTS:
        with socket.socket() as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(("127.0.0.1", port))
    children, gw, server, vm = [], None, None, None
    read_fd, write_fd = os.pipe()
    selector = selectors.DefaultSelector()

    def terminate(signum, frame):
        raise SystemExit(128 + signum)

    for sig in [signal.SIGTERM, signal.SIGINT, signal.SIGALRM]:
        signal.signal(sig, terminate)
    signal.alarm(alarm_seconds)
    started, status = time.monotonic(), 1
    try:
        server = subprocess.Popen([ADB, "-L", "tcp:15037", "--one-device", "attachments293-no-usb-device", "fork-server", "server", "--reply-fd", str(write_fd)],
                                  env=ENV, pass_fds=(write_fd,), start_new_session=True)
        children.append(server)
        os.close(write_fd)
        write_fd = -1
        ready, _, _ = select.select([read_fd], [], [], 20)
        assert ready and os.read(read_fd, 3) == b"OK\n", "Private adb startup ACK missing."
        vm = subprocess.Popen([EMULATOR, "-avd", "attachments293-api36-arm64", "-ports", "5680,5681", "-no-window", "-no-audio", "-no-boot-anim", "-no-snapshot", "-no-metrics",
                               "-crash-report-mode", "disabled", "-gpu", "swiftshader_indirect", "-camera-back", "none", "-camera-front", "none", "-memory", "2048", "-cores", "2", "-verbose"],
                              env=ENV, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
        children.append(vm)
        selector.register(vm.stdout, selectors.EVENT_READ)
        pending, completed = b"", False
        while not completed:
            remaining = 240 - (time.monotonic() - started)
            assert remaining > 0 and selector.select(remaining), "Boot readiness deadline exceeded."
            data = os.read(vm.stdout.fileno(), 65536)
            assert data, "Emulator exited before boot readiness."
            pending += data
            completed = b"Boot completed in" in pending
            pending = pending[-200:]
        selector.unregister(vm.stdout)
        adb("-s", SERIAL, "wait-for-device", timeout=30)
        assert shell("getprop", "sys.boot_completed") == "1"
        devices = adb("devices", "-l")
        assert len(devices.splitlines()) == 2 and SERIAL in devices
        step("emulator_ready", seconds=round(time.monotonic() - started, 1))
        gw = Gateway(script)
        children.append(gw.proc)
        scenario_fn(gw)
        status = 0
    except (AssertionError, subprocess.SubprocessError, OSError, ET.ParseError, KeyError, SystemExit) as error:
        result["failure"] = scrub(f"{type(error).__name__}: {error}")
        print("FAILURE", result["failure"], flush=True)
        if gw is not None and gw.proc.poll() is None:
            try:
                (OUT / "failure-trace.json").write_text(scrub(json.dumps(gw.ask("trace", "trace"), ensure_ascii=False, indent=1)))
            except (AssertionError, OSError, ValueError) as trace_error:
                result["failureTrace"] = scrub(str(trace_error))
        if vm is not None and vm.poll() is None and (secret["token"] is None or result.get("enrolled")):
            try:
                shot("failure")
            except (subprocess.SubprocessError, OSError) as shot_error:
                result["failureShot"] = scrub(str(shot_error))
    finally:
        signal.signal(signal.SIGALRM, signal.SIG_IGN)
        if gw is not None and gw.proc.poll() is None:
            try:
                result["gatewayStop"] = gw.ask("stop", "stopped", 90)
                gw.proc.wait(timeout=30)
            except (AssertionError, subprocess.SubprocessError, OSError, ValueError) as error:
                result["gatewayStopError"] = scrub(str(error))
        if vm is not None and vm.poll() is None:
            try:
                adb("-s", SERIAL, "emu", "kill")
                drain_deadline = time.monotonic() + 25
                while vm.poll() is None and time.monotonic() < drain_deadline and select.select([vm.stdout], [], [], 1):
                    if not os.read(vm.stdout.fileno(), 65536):
                        break
                vm.wait(timeout=25)
            except (subprocess.SubprocessError, OSError) as error:
                result["vmStopError"] = scrub(str(error))
        if server is not None and server.poll() is None:
            try:
                adb("kill-server")
                server.wait(timeout=15)
            except (subprocess.SubprocessError, OSError) as error:
                result["adbStopError"] = scrub(str(error))
        selector.close()
        if write_fd >= 0:
            os.close(write_fd)
        os.close(read_fd)
        for child in reversed(children):
            if child.poll() is None:
                os.killpg(child.pid, signal.SIGTERM)
                try:
                    child.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    os.killpg(child.pid, signal.SIGKILL)
                    child.wait(timeout=10)
        result["exitCodes"] = {"gateway": gw.proc.returncode if gw else None, "vm": vm.returncode if vm else None, "adb": server.returncode if server else None}
        released = []
        for port in PORTS:
            with socket.socket() as probe:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                probe.bind(("127.0.0.1", port))
                released.append(port)
        result["portsReleased"] = released
        result["status"] = status
        (OUT / "q15-result.json").write_text(scrub(json.dumps(result, ensure_ascii=False, indent=1)))
        print("RUNNER_DONE", status, flush=True)
    return status


if __name__ == "__main__":
    sys.exit(run(scenario, "q15-gateway.ts", 840))
