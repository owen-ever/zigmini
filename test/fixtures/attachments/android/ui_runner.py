"""Q02, Q03, revoke, interruption, switch, reconnect and held approval on the real app, using the fixture selector build."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).parent))
import q15_runner as q

DUPLICATE = os.environ.get("UI_AFFECTED") == "2"
AFFECTED = DUPLICATE or os.environ.get("UI_AFFECTED") == "1"
MATCH = os.environ.get("UI_AFFECTED") == "3"
REVOKE = os.environ.get("UI_AFFECTED") == "4"
q.OUT = q.TREE / ".omo/evidence/attachments-293/takeover" / ("f-fix-android" if REVOKE else "t8-ui-match" if MATCH else "t8-android-ui/r4" if DUPLICATE else "t8-android-ui/r3" if AFFECTED else "t8-android-ui/r2")
result = q.result
result["scenario"] = "Q02,Q03,failures,Q15-held,Q15-older-gateway"
result["selectorBuild"] = "HOST_SELECTOR_TESTING fixture build in an owned ZGW_DOCUMENT_READER_DIR"
SENTINELS = {"q02-note.html": "Q02 HTML AMBER 311", "q02-note.md": "Q02 MD CORAL 422", "q02-note.txt": "Q02 TXT INDIGO 533",
             "q03-text.pdf": "NATIVE ORCHID 742", "q03-scan.pdf": "BLUE ORCHID SEVEN"}
HEADING = ("Files on this gateway Mac", "현재 게이트웨이 Mac 파일")
MARK = "T11_SCRIPT%s{}"
STRINGS = (q.TREE / "android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt").read_text()


def label(key: str):
    found = re.search(r'"%s" to \("([^"]+)" to "([^"]+)"\)' % re.escape(key), STRINGS)
    return found.group(1), found.group(2)


def poll(name: str, fetch, seconds: int = 90):
    deadline = time.monotonic() + seconds
    value = None
    while time.monotonic() < deadline:
        value = fetch()
        if value:
            return value
    raise AssertionError(f"Wait failed: {name}: {q.scrub(json.dumps(value, ensure_ascii=False)[:400])}")


def edit_fields(nodes):
    return [n for n in nodes if n.get("class") == "android.widget.EditText"]


def type_text(text: str) -> None:
    q.shell("input", "text", "'" + text + "'")


def launch() -> None:
    q.shell("am", "start", "-W", "-n", f"{q.PACKAGE}/.MainActivity")


def enroll(payload: str, secret: str) -> None:
    q.secret["token"] = secret
    field = q.wait_for("enrollment token field", lambda a: edit_fields(a)[1] if len(edit_fields(a)) >= 2 else None)
    q.tap(field)
    type_text(payload)
    q.shell("input", "keyevent", "4")
    q.tap(q.wait_for("enroll button", lambda a: q.button(a, ["Enroll", "등록"])))
    q.wait_for("composer after enrollment", lambda a: q.button(a, q.SUPPORTED), 90)
    result["enrolled"] = True


def enabled(nodes, labels):
    node = q.button(nodes, labels)
    return node is not None and node.get("enabled") == "true"


def open_sheet() -> None:
    if not q.by_text(q.nodes(), HEADING):
        q.tap(q.wait_for("Mac files enabled", lambda a: q.button(a, q.SUPPORTED) if enabled(a, q.SUPPORTED) else None))
    q.wait_for("host sheet", lambda a: q.by_text(a, HEADING))


def filter_to(name: str):
    query = q.wait_for("sheet search", lambda a: edit_fields(a)[0] if edit_fields(a) else None)
    q.tap(query)
    q.shell("input", "keyevent", "KEYCODE_MOVE_END")
    q.shell("input", "keyevent", *["KEYCODE_DEL"] * 24)
    type_text(name)
    return q.wait_for("entry " + name, lambda a: entry_row(a, name))


def entry_row(nodes, name: str):
    parents = {child: parent for parent in nodes for child in parent}
    for node in nodes:
        if node.get("text") == name and node.get("class") != "android.widget.EditText":
            current = node
            while current is not None and current.get("clickable") != "true":
                current = parents.get(current)
            if current is not None:
                return current
    return None


def close_sheet() -> None:
    nodes = q.nodes()
    if q.by_text(nodes, HEADING):
        q.tap(q.button(nodes, ["Close", "닫기"]))
        q.wait_for("sheet closed", lambda a: not q.by_text(a, HEADING))


def latest(gw, name: str):
    rows = [r for r in gw.ask("status", "status")["status"] if r["name"] == name]
    return rows[-1] if rows else None


def select(gw, name: str) -> dict:
    before = len(gw.ask("status", "status")["status"])
    open_sheet()
    q.tap(filter_to(name))
    poll("selection receipt " + name, lambda: len(gw.ask("status", "status")["status"]) > before)
    close_sheet()
    row = poll("ready " + name, lambda: (r := latest(gw, name)) and r["state"] in ("ready", "error", "unavailable") and r)
    assert row["state"] == "ready", row
    return row


def send(text: str) -> None:
    q.tap(q.wait_for("composer", lambda a: edit_fields(a)[-1] if edit_fields(a) else None))
    type_text(text)
    q.shell("input", "keyevent", "4")
    q.tap(q.wait_for("send enabled", lambda a: q.button(a, ["Send", "전송"]) if enabled(a, ["Send", "전송"]) else None))


def sentinel_seen(gw, value: str) -> bool:
    return any(value in text for text in gw.ask("payload", "payload")["payload"])


def save(gw, name: str, command: str, key: str) -> None:
    (q.OUT / name).write_text(q.scrub(re.sub(r"/(?:private/)?var/folders/[^\s\"\\]*", "<tmp>", json.dumps(gw.ask(command, key, 120), ensure_ascii=False, indent=1))))


def settle_or_relaunch(step_name: str) -> None:
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if enabled(q.nodes(), q.SUPPORTED):
            result.setdefault("draftSettled", {})[step_name] = True
            return
    result.setdefault("draftSettled", {})[step_name] = False
    assert not AFFECTED, "draft still locked after an accepted document send"
    defect = "After the server accepts a document message the draft stays locked: Send and Mac files remain disabled and the chips stay."
    if defect not in result.setdefault("productDefects", []):
        result["productDefects"].append(defect)
    q.shot("stuck-after-" + step_name)
    q.shell("am", "force-stop", q.PACKAGE)
    launch()
    q.wait_for("composer after relaunch", lambda a: enabled(a, q.SUPPORTED), 60)


def interrupted_selection(gw) -> None:
    open_sheet()
    q.tap(filter_to("q02-note.txt"))
    assert gw.ask("barrier", "barrier", 90)["barrier"] is True
    q.shot("10-selection-in-progress")
    q.shell("am", "force-stop", q.PACKAGE)
    launch()
    q.wait_for("composer after interrupted selection", lambda a: q.button(a, q.SUPPORTED), 60)
    assert gw.ask("release", "released")["released"] is True
    orphan = poll("interrupted row settled", lambda: (r := latest(gw, "q02-note.txt")) and r["state"] != "snapshotting" and r, 60)
    nodes = q.nodes()
    assert not q.by_text(nodes, ["q02-note.txt"]), "interrupted selection appeared as a chip"
    q.shot("11-after-interrupted-selection")
    q.step("interrupted_selection", gatewayState=orphan["state"], chipInApp=False, appSurvivedRelaunch=True)


def reconnect(gw) -> None:
    row = select(gw, "q02-note.txt")
    first_html = (latest(gw, "q02-note.html") or {}).get("id")
    gw.ask("drop", "dropped")
    ready = ("Ready", "준비 완료")
    q.wait_for("draft chip after reconnect", lambda a: q.by_text(a, ready) and enabled(a, q.SUPPORTED), 90)
    q.shot("14-draft-after-reconnect")
    q.step("reconnect_keeps_draft", document=row["name"], chipVisible=True, macFilesEnabled=True)
    open_sheet()
    query = q.wait_for("sheet search after reconnect", lambda a: edit_fields(a)[0] if edit_fields(a) else None)
    q.tap(query)
    q.shell("input", "keyevent", "KEYCODE_MOVE_END")
    q.shell("input", "keyevent", *["KEYCODE_DEL"] * 24)
    type_text("q02-note.html")
    seen = q.wait_for("listing or error after reconnect", lambda a: entry_row(a, "q02-note.html") or q.by_text(a, ["invalid_token"]) or None, 60)
    q.shot("14b-sheet-after-reconnect")
    stale = bool(q.by_text(q.nodes(), ["invalid_token"]))
    assert not (AFFECTED and stale), "sheet still shows invalid_token after reconnect"
    if AFFECTED:
        q.tap(seen)
        reopened = poll("selection from the reopened sheet", lambda: (r := latest(gw, "q02-note.html")) and r["id"] != first_html and r["state"] == "ready" and r, 90)
        q.shot("14c-selected-after-reconnect")
        q.step("reconnect_select_after_reopen", document=reopened["name"], state=reopened["state"])
    if stale:
        result.setdefault("productDefects", []).append("After a socket reconnect the host sheet shows invalid_token and lists nothing (14b-sheet-after-reconnect.png, trace.json).")
    q.step("reconnect_reopen_sheet", staleTokenError=stale, listed=not stale)
    close_sheet()


def q02(gw) -> None:
    rows = [select(gw, name) for name in ("q02-note.html", "q02-note.md", "q02-note.txt")]
    q.shot("12-q02-three-chips")
    q.step("q02_selected", states=[r["state"] for r in rows])
    send(MARK)
    poll("q02 model read sentinels", lambda: all(sentinel_seen(gw, SENTINELS[r["name"]]) for r in rows), 120)
    q.wait_for("q02 turn end", lambda a: q.by_text(a, ["T11_TURN_END"]), 60)
    q.shot("15-q02-sent")
    settle_or_relaunch("q02")
    digests = [d for d in gw.ask("digests", "digests")["digests"] if d["state"] != "error" and d["name"] in (r["name"] for r in rows)]
    wanted = {r["name"]: r["id"] for r in rows}
    result["q02Digests"] = digests
    final = [d for d in digests if d["downloadSha256"] is not None]
    assert {d["name"] for d in final} == set(wanted), digests
    assert all(d["downloadSha256"] == d["fixtureSha256"] == d["statusSha256"] for d in final), digests
    q.step("q02_digest_match", files=len(final), sentinelsInToolResults=3)


def q03(gw) -> None:
    rows = [select(gw, name) for name in ("q03-text.pdf", "q03-scan.pdf")]
    q.shot("16-q03-chips")
    q.step("q03_selected", readModes=[r["readMode"] for r in rows])
    send(MARK)
    poll("q03 text and OCR content in tool results", lambda: all(sentinel_seen(gw, SENTINELS[r["name"]]) for r in rows), 150)
    q.shot("17-q03-sent")
    settle_or_relaunch("q03")
    result["q03Sentinels"] = [SENTINELS[r["name"]] for r in rows]
    q.step("q03_payload", route="ocr, model input text only", realModelCalls=0, sentinelsInToolResults=2)


def held_approval(gw) -> None:
    row = select(gw, "q02-note.md")
    send("q15%sheld%s" + ".".join(["10", "39", "0", "47"]))
    approve = ("Send and remember", "보내고 기억하기")
    node = q.wait_for("held approval control", lambda a: q.button(a, approve), 40)
    q.shot("18-held-message")
    q.tap(node)
    q.wait_for("approved message delivered", lambda a: not q.button(a, approve) and q.by_text(a, [".".join(["10", "39", "0", "47"])]), 60)
    q.shot("19-held-approved")
    settle_or_relaunch("held")
    trace = gw.ask("trace", "trace")["trace"]
    delivered = [t for t in trace if t.get("dir") == "down" and t.get("type") == "message.user" and ".".join(["10", "39", "0", "47"]) in str(t.get("text"))]
    assert delivered, "held message was not delivered"
    q.step("q15_held_approval", document=row["name"], deliveredFrames=len(delivered), attachments=delivered[-1].get("attachments") is not None)


def duplicate_retry(gw) -> None:
    select(gw, "q02-note.txt")
    assert gw.ask("lose", "lose")["lose"] is True
    send(MARK)
    retry_labels = ["Retry this exact submission", "같은 전송 다시 시도"]
    q.wait_for("turn ended with the receipt lost", lambda a: q.by_text(a, ["T11_TURN_END"]), 90)
    retry = q.wait_for("exact retry control", lambda a: q.button(a, retry_labels) if enabled(a, retry_labels) else None, 30)
    nodes = q.nodes()
    assert not enabled(nodes, q.SUPPORTED), "draft unlocked without a receipt"
    q.shot("30-locked-after-lost-receipt")
    requests = gw.ask("payload", "payload")["requests"]
    q.tap(retry)
    q.wait_for("draft unlocked by the original receipt", lambda a: enabled(a, q.SUPPORTED) and not q.by_text(a, ["Ready", "준비 완료"]) and not q.button(a, retry_labels), 60)
    q.shot("31-unlocked-after-receipt")
    assert gw.ask("payload", "payload")["requests"] == requests, "retry caused a new model request"
    frames = gw.ask("trace", "trace")["trace"]
    inputs = [t for t in frames if t.get("type") == "input.text" and t.get("dir") == "up"]
    received = [t for t in frames if t.get("type") == "message.user" and t.get("dir") == "down"]
    assert len(inputs) == 2 and inputs[0]["submissionId"] == inputs[1]["submissionId"], inputs
    assert len(received) == 2 and received[0].get("dropped") and received[0]["seq"] == received[1]["seq"], received
    assert received[1]["submissionId"] == inputs[0]["submissionId"], received
    q.step("duplicate_retry", inputs=len(inputs), receipts=1, droppedFirstFrame=True, sameSeq=True, newModelRequests=0)
    select(gw, "q02-note.md")
    send(MARK)
    q.shot("32-second-send")
    settle_or_relaunch("after_retry")
    q.shot("33-unlocked-after-second-send")
    q.step("send_unlock_after_retry", settled=result["draftSettled"]["after_retry"])


def row_height(node) -> int:
    top, bottom = [int(v) for i, v in enumerate(re.findall(r"\d+", node.get("bounds"))) if i in (1, 3)]
    return bottom - top


def check_list_scrolls() -> None:
    names = list(SENTINELS)
    first = q.wait_for("first file row", lambda a: entry_row(a, "q02-note.html"), 60)
    nodes = q.nodes()
    px_per_dp = int(q.shell("wm", "density").split()[-1]) / 160
    visible = [name for name in names if (row := entry_row(nodes, name)) is not None and row_height(row) >= 48 * px_per_dp]
    x = q.center(first)[0]
    top = int(re.findall(r"\d+", first.get("bounds"))[1])
    span = int(96 * px_per_dp)
    for _ in range(4):
        q.shell("input", "swipe", x, str(top + span), x, str(top + 8), "400")
        if entry_row(q.nodes(), "q03-text.pdf") is not None:
            break
    assert entry_row(q.nodes(), "q03-text.pdf") is not None, "list did not scroll to a later file"
    q.shot("file-scrolled")
    q.step("list_scrolls", fullyVisibleRows=len(visible), rows=visible, totalFiles=len(names), reachedByScroll="q03-text.pdf")
    close_sheet()
    open_sheet()
    q.wait_for("list reopened", lambda a: entry_row(a, "q02-note.html"), 60)


def revoke_flow(gw) -> None:
    row = select(gw, "q02-note.txt")
    send(MARK)
    q.wait_for("turn ended", lambda a: q.by_text(a, ["T11_TURN_END"]), 90)
    revoke_label = ["Revoke", "회수"]
    q.tap(q.wait_for("revoke action", lambda a: q.button(a, revoke_label) if enabled(a, revoke_label) else None, 30))
    caveat = ["Revoking stops new reads", "회수하면 이 파일을"]
    keep = q.wait_for("confirmation with caveat", lambda a: q.by_text(a, caveat) and q.button(a, ["Keep", "유지"]), 30)
    q.shot("41-confirm-with-caveat")
    q.tap(keep)
    q.wait_for("confirmation closed", lambda a: not q.by_text(a, caveat) and q.button(a, revoke_label) is not None, 30)
    assert not [t for t in gw.ask("trace", "trace")["trace"] if str(t.get("path", "")).endswith("/revoke")], "Keep sent a revoke"
    q.shot("40-active-sent-block")
    q.tap(q.wait_for("revoke action again", lambda a: q.button(a, revoke_label), 30))
    q.tap(q.wait_for("confirm control", lambda a: q.button(a, ["Revoke access", "읽기 권한 회수"]), 30))
    q.wait_for("revoked state with caveat", lambda a: q.by_text(a, ["Revoked", "회수됨"]) and q.by_text(a, caveat), 60)
    nodes = q.nodes()
    save = q.button(nodes, ["Save original", "원본 저장"])
    assert save is not None and save.get("enabled") == "false", "download still offered after revoke"
    assert q.button(nodes, revoke_label) is None, "revoke still offered"
    q.shot("42-revoked")
    posts = [t for t in gw.ask("trace", "trace")["trace"] if str(t.get("path", "")).endswith("/revoke")]
    assert len(posts) == 1 and posts[0]["status"] == 200 and posts[0]["method"] == "POST", posts
    served = [d for d in gw.ask("digests", "digests")["digests"] if d["name"] == row["name"]]
    assert served and served[-1]["state"] == "revoked" and served[-1]["downloadSha256"] is None and served[-1]["status"] == 410, served
    status_reads = lambda: len([t for t in gw.ask("trace", "trace")["trace"] if t.get("method") == "GET" and re.fullmatch(r"/api/attachments/[0-9a-f-]{36}", str(t.get("path", "")))])
    reads_before = status_reads()
    q.shell("am", "force-stop", q.PACKAGE)
    launch()
    q.wait_for("grant shown unavailable after restart", lambda a: q.by_text(a, ["Unavailable", "사용 불가"]) and q.by_text(a, caveat) and q.button(a, revoke_label) is None, 90)
    q.shot("44-grant-unavailable-after-restart")
    assert status_reads() == reads_before, "state came from a status read, not the grant field"
    q.step("revoke_flow", revokePosts=len(posts), status=posts[0]["status"], attachmentState=served[-1]["state"], downloadStatusAfter=served[-1]["status"], persistedAfterRestart=True)


def hidden_checkbox(nodes):
    labels = q.by_text(nodes, ["Show hidden files", "숨김 파일 표시"])
    if not labels:
        return None
    y = int(q.center(labels[0])[1])
    near = [n for n in nodes if n.get("checkable") == "true" and abs(int(q.center(n)[1]) - y) < 40]
    return near[0] if near else None


def picker_match(gw) -> None:
    for theme, night in (("dark", "yes"), ("light", "no")):
        q.shell("cmd", "uimode", "night", night)
        launch()
        q.wait_for("Mac files enabled", lambda a: enabled(a, q.SUPPORTED), 60)
        q.tap(q.wait_for("composer", lambda a: edit_fields(a)[-1] if edit_fields(a) else None))
        type_text("/")
        q.wait_for("skill rows", lambda a: [n for n in a if (n.get("text") or "").startswith("/") and n.get("class") != "android.widget.EditText"], 60)
        q.shot(f"skill-{theme}")
        q.shell("input", "keyevent", "KEYCODE_DEL")
        open_sheet()
        q.wait_for("file rows", lambda a: entry_row(a, "q02-note.html"), 60)
        q.shot(f"file-{theme}")
        close_sheet()
        q.step("captured", theme=theme)
    open_sheet()
    check_list_scrolls()
    q.tap(q.wait_for("Home root", lambda a: q.button(a, ["Home", "홈"])))
    q.tap(q.wait_for("Downloads folder row", lambda a: entry_row(a, "Downloads"), 60))
    q.wait_for("folder navigation by a real tap", lambda a: entry_row(a, "q02-note.md"), 60)
    q.shot("file-folder-navigated")
    hidden = q.wait_for("hidden files control", lambda a: hidden_checkbox(a))
    q.tap(hidden)
    q.wait_for("list after hidden toggle", lambda a: entry_row(a, "q02-note.md") and not q.by_text(a, ["invalid_token"]), 60)
    q.tap(hidden)
    row = filter_to("q02-note.txt")
    q.shot("file-search")
    before = len(gw.ask("status", "status")["status"])
    q.tap(row)
    poll("selection by a real tap on a floating row", lambda: len(gw.ask("status", "status")["status"]) > before)
    close_sheet()
    selected = poll("selected file ready", lambda: (r := latest(gw, "q02-note.txt")) and r["state"] == "ready" and r)
    q.wait_for("status text on the chip", lambda a: q.by_text(a, ["Ready", "준비 완료"]), 60)
    q.shot("file-chip-after-select")
    q.step("behaviors_after_match", navigated=True, search=True, hiddenToggle=True, selected=selected["name"], state=selected["state"])


def open_connection_screen() -> None:
    q.tap(q.wait_for("connection status", lambda a: q.button(a, ["Engine connected", "엔진 연결됨"])))


def gateway_switch_and_older_gateway(gw) -> None:
    leftover = select(gw, "q02-note.txt")
    answer = gw.ask("old", "old", 240)
    assert answer.get("old"), answer.get("commandError")
    open_connection_screen()
    q.wait_for("second gateway form", lambda a: len(edit_fields(a)) >= 2, 30)
    first_secret = q.secret["token"]
    enroll(answer["old"]["payload"], answer["old"]["secret"])
    q.secret["token"] = first_secret
    q.wait_for("older gateway unsupported state", lambda a: q.by_text(a, q.UNSUPPORTED), 90)
    nodes = q.nodes()
    assert q.button(nodes, q.SUPPORTED).get("enabled") == "false", "Mac files enabled on an older gateway"
    assert not q.by_text(nodes, [leftover["name"]]), "draft from another gateway leaked"
    q.shot("20-older-gateway-unsupported")
    q.step("older_gateway_unsupported", baseCommit="81416c5b95443ec17cdfd0f981e6b9312c04757b", macFilesEnabled=False, draftLeaked=False)
    q.attach_image_and_send("q15%solder%sgateway%simage", "21")
    q.step("older_gateway_image_sent")
    save(gw, "older-gateway-trace.json", "trace old", "trace")
    open_connection_screen()
    pick = label("screens.pair.select")
    q.tap(q.wait_for("select first gateway", lambda a: q.button(a, list(pick))))
    q.wait_for("capable gateway after switch", lambda a: enabled(a, q.SUPPORTED) and not q.by_text(a, q.UNSUPPORTED), 90)
    q.shot("22-switched-back")
    q.step("gateway_switch", draftVisibleAfterReturn=bool(q.by_text(q.nodes(), [leftover["name"]])), phoneHasConversationSwitcher=False)


def revoke(gw) -> None:
    answer = gw.ask("revoke", "revoke", 60)["revoke"]
    assert answer["removed"] and all(s in (200, 204) for s in answer["removed"]), answer
    assert answer["pickerStatusAfter"] in (401, 403), answer
    assert "rootEntries" not in answer["pickerBodyAfter"] and "pickerId" not in answer["pickerBodyAfter"], answer
    gw.ask("drop", "dropped")
    q.wait_for("app no longer offers host files", lambda a: not enabled(a, q.SUPPORTED), 90)
    q.shot("23-after-device-revoke")
    q.step("device_revoke", **answer)


def guarded(name: str, gw, action) -> None:
    try:
        action(gw)
    except (AssertionError, subprocess.SubprocessError, OSError, KeyError, TypeError, AttributeError) as error:
        result.setdefault("scenarioFailures", {})[name] = q.scrub(f"{type(error).__name__}: {error}")
        print("SCENARIO_FAILED", name, result["scenarioFailures"][name], flush=True)
        try:
            q.shot("failed-" + name)
        except (subprocess.SubprocessError, OSError) as shot_error:
            result["shotError"] = q.scrub(str(shot_error))


def scenario(gw) -> None:
    ready = gw.read("ready", 300)
    q.step("gateway_ready", selectorBuild=ready["selectorBuild"])
    probes = gw.ask("probe", "probes")["probes"]
    q.step("q02_refusals", probes=probes)
    assert all(p["status"] in (401, 403) and "rootEntries" not in p["body"] for p in probes), probes
    assert q.adb("-s", q.SERIAL, "install", "-r", str(q.APK), timeout=120).endswith("Success")
    q.shell("pm", "clear", q.PACKAGE)
    q.shell("pm", "grant", q.PACKAGE, "android.permission.POST_NOTIFICATIONS")
    q.shell("dumpsys", "deviceidle", "whitelist", "+" + q.PACKAGE)
    image = q.OUT / "fixture-image.png"
    q.png(image)
    q.adb("-s", q.SERIAL, "push", str(image), "/sdcard/Pictures/q15-fixture.png")
    q.shell("content", "call", "--uri", "content://media", "--method", "scan_volume", "--arg", "external_primary", timeout=60)
    launch()
    token = gw.ask("token", "token", 60)["token"]
    enroll(token["payload"], token["secret"])
    q.wait_for("real capability enables Mac files", lambda a: enabled(a, q.SUPPORTED) and not q.by_text(a, q.UNSUPPORTED), 60)
    q.shot("09-real-capability-enabled")
    trace = gw.ask("trace", "trace")["trace"]
    snapshots = [t for t in trace if t.get("type") == "state.snapshot"]
    hello = [t for t in trace if t.get("type") == "hello" and t.get("dir") == "up"]
    assert snapshots and snapshots[-1].get("capabilities") == {"hostFileAttachments": 1}, snapshots[-1:]
    q.step("real_capability", snapshotCapabilities=snapshots[-1]["capabilities"], helloFrames=len(hello), relayAltersFrames=False)
    if AFFECTED or MATCH or REVOKE:
        assert gw.ask("release", "released")["released"] is True
    plan = [("revoke_flow", revoke_flow)] if REVOKE else [("picker_match", picker_match)] if MATCH else [("duplicate_retry", duplicate_retry)] if DUPLICATE else [("q02", q02), ("reconnect", reconnect)] if AFFECTED else [
        ("interrupted", interrupted_selection), ("q02", q02), ("q03", q03), ("held", held_approval),
        ("switch_and_older", gateway_switch_and_older_gateway), ("reconnect", reconnect), ("revoke", revoke)]
    for name, action in plan:
        guarded(name, gw, action)
    if AFFECTED:
        frames = gw.ask("trace", "trace")["trace"]
        sent = [t["submissionId"] for t in frames if t.get("type") == "input.text" and t.get("dir") == "up"]
        echoed = [t.get("submissionId") for t in frames if t.get("type") == "message.user" and t.get("dir") == "down"]
        q.step("submission_echo", sent=len(sent), echoed=len(echoed), match=sent == echoed)
        assert sent and sent == echoed, (sent, echoed)
    save(gw, "trace.json", "trace", "trace")
    save(gw, "model-log.json", "modellog", "modellog")
    failures = result.get("scenarioFailures")
    assert not failures, failures


if __name__ == "__main__":
    sys.exit(q.run(scenario, "ui-world.ts", 1560))
