import { afterEach, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HeavyHolder, HeavyWait } from "../../src/heavy-slots.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { setServerLanguage } from "../../src/server-text.ts";
import { DEFAULT_WATCH, isWatchAlert, judge, newLive, RECONCILE_CONFIRM_SUMMARIES, type WatchConfig, watchConfigFromEnv, WorkWatcher } from "../../src/work-watch.ts";
import { WATCH_GUARDS, load as loadCompactionGuards } from "./compaction-notices.guards.ts";
import { SUMMARY_DAMAGED } from "../../src/engine/original-input.ts";

for (const guard of WATCH_GUARDS) test(`compaction watcher guard: ${guard.name}`, async () =>
	guard.run(await loadCompactionGuards(join(import.meta.dir, "../../src"))));

const dirs: string[] = [];
const cleanups: (() => void)[] = [];
afterEach(() => {
	setSystemTime();
	for (const cleanup of cleanups.splice(0)) cleanup();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const MIN = 60_000;
let seq = 0;

function advance(ms: number): void {
	setSystemTime(new Date(Date.now() + ms));
}

function setup(config: Partial<WatchConfig> = {}) {
	setSystemTime(new Date("2026-10-04T00:00:00.000Z"));
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-watch-"));
	dirs.push(dir);
	const store = new Store(dir);
	store.createConversation("main", "main");
	const calls = { requests: [] as { workId: string; key: string }[], alerts: 0, changed: 0 };
	const watcher = new WorkWatcher(store, {
		// What WorkRouter.requestStatus does: one instruct command on the work's own session, never main.
		requestStatus(workId, requestKey, instructions) {
			calls.requests.push({ workId, key: requestKey });
			const work = store.getWork(workId);
			if (!work) throw new Error("work missing");
			store.addWorkCommand(workId, { kind: "instruct", requestKey, sourceSessionPath: work.sessionPath, payload: { instructions, watcher: "status_request" } });
		},
		alerted() { calls.alerts += 1; },
		changed() { calls.changed += 1; },
	}, { ...DEFAULT_WATCH, ...config });
	watcher.resume();
	cleanups.push(() => { watcher.stop(); store.close(); });
	const start = (title = "work") => {
		seq += 1;
		const created = store.createWork({
			ownerConv: "main", title, goal: "goal", cwd: "/work", sessionPath: `/sessions/w${seq}.jsonl`,
			requestKey: `start-${seq}`, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "do it" },
		});
		store.setWorkCommandDelivery(created.command.id, "accepted");
		return created.work.id;
	};
	const event = (workId: string, type: string, fields: Record<string, unknown> = {}) => watcher.observe(workId, { type, sessionId: "s", ...fields } as OmoEvent);
	const verdict = (workId: string) => {
		const work = store.getWork(workId);
		if (!work) throw new Error("work missing");
		return watcher.verdict(work);
	};
	const latest = (workId: string) => {
		const command = store["listWorkCommands"](workId).at(-1);
		if (!command) throw new Error("command missing");
		return command;
	};
	const report = (workId: string, kind: "progress" | "waiting" | "completed" | "question", commandSeq = latest(workId).seq) => {
		seq += 1;
		// A question waits only through an open inbox decision (bug 24).
		if (kind === "question") store.createDecision({ ownerConv: "main", scope: `work:${workId}`, workId, sourceSessionPath: store.getWork(workId)?.sessionPath ?? null,
			sourceRequestId: `q${seq}`, method: "select", payload: { title: "Which?", options: ["A"] }, bindingState: "live" });
		store.recordWorkUpdate(workId, { sourceKey: `report-${seq}`, kind, commandSeq, summary: `${kind} summary`, details: {} });
	};
	const alerts = (workId: string) => store["listWorkUpdates"](workId).filter(isWatchAlert);
	return { store, watcher, calls, start, event, verdict, latest, report, alerts };
}

test("an answered card waiting for its engine receipt is not input waiting; an unanswered or review card is (bug 427)", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	const work = t.store.getWork(id)!;
	let card = t.store.createDecision({ ownerConv: "main", scope: `work:${id}`, workId: id, sourceSessionPath: work.sessionPath,
		sourceRequestId: "init-deep", method: "select", payload: { title: "Init-deep", options: ["Run now"] }, bindingState: "live" });
	expect(t.verdict(id)).toMatchObject({ state: "waiting_input", reason: "decision_pending" });
	card = t.store.submitDecision(card.id, { expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "answer",
		response: { value: "Run now" }, liveBinding: { sourceSessionPath: work.sessionPath, sourceRequestId: "init-deep" } });
	expect(card.status).toBe("submitted");
	expect(t.verdict(id)).toMatchObject({ state: "running", reason: "active" });
	t.store.transitionDecision(card.id, card.revision, { status: "needs_review", reason: "receipt_unknown" });
	expect(t.verdict(id)).toMatchObject({ state: "waiting_input", reason: "decision_pending" });
});

test("a turn that ends without a report draws exactly one status request, even across restarts", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.event(id, "agent_settled");
	advance(DEFAULT_WATCH.reportRequestMs - MIN);
	t.watcher.evaluate();
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "stopped" });
	expect(t.calls.requests).toHaveLength(0);

	advance(2 * MIN);
	t.watcher.evaluate();
	t.watcher.evaluate();
	expect(t.calls.requests).toEqual([{ workId: id, key: `watch:status:${id}:1` }]);
	const request = t.latest(id);
	expect(request).toMatchObject({ kind: "instruct", seq: 2, delivery: "pending", sourceSessionPath: "/sessions/w1.jsonl".replace("w1", `w${seq}`) });
	expect(request.payload).toMatchObject({ watcher: "status_request" });
	expect(String((request.payload as { instructions: string }).instructions)).toContain("zgw_work_report");

	// Delivered, then the work stays silent: the latest command is the watcher's own request, so no second one.
	t.store.setWorkCommandDelivery(request.id, "accepted");
	advance(DEFAULT_WATCH.reportResponseMs - MIN);
	t.watcher.evaluate();
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "status_requested" });
	t.watcher.pause();
	t.watcher.beginObserving();
	t.watcher.runtime(id, false);
	t.watcher.resume();
	advance(3 * DEFAULT_WATCH.reportRequestMs);
	t.watcher.evaluate();
	expect(t.calls.requests).toHaveLength(1);
	expect(t.store["listWorkCommands"](id)).toHaveLength(2);
});

test("the broken alert summary is made in the Korean UI language and the machine fields stay the same", () => {
	setServerLanguage(() => "ko");
	cleanups.push(() => setServerLanguage(() => "en"));
	const t = setup();
	const id = t.start();
	t.event(id, "agent_settled");
	advance(DEFAULT_WATCH.reportRequestMs + 1000);
	t.watcher.evaluate();
	t.store.setWorkCommandDelivery(t.latest(id).id, "accepted");
	t.event(id, "agent_start");
	t.event(id, "agent_settled");
	advance(DEFAULT_WATCH.reportResponseMs + 1000);
	t.watcher.evaluate();
	const [alert] = t.alerts(id);
	const card = (alert?.details as { decision_id?: unknown } | undefined)?.decision_id;
	expect(typeof card).toBe("string");
	expect(alert?.summary).toBe("작업 감시자 판정: 고장 (상태 보고 요청에 응답이 없습니다). 저장된 작업 상태는 바꾸지 않았고 자동 재시작·취소는 하지 않았습니다. " +
		`게이트웨이가 운영자 확인함에 조치 카드(결정 ${String(card)})를 열었습니다. 운영자에게 따로 묻지 말고, 답이 ZGW_DECISION_COMMAND로 오면 그 답대로 처리하세요.`);
	expect(alert?.details).toMatchObject({ verdict: "broken", reason: "status_request_unanswered" });
});

test("the stall watch calls the slot a work waits for a heavy slot (헤비슬롯) in the card note, the stall note and the alert", () => {
	cleanups.push(() => setServerLanguage(() => "en"));
	const t = setup();
	const id = t.start();
	const work = t.store.getWork(id);
	if (!work) throw new Error("work missing");
	const T0 = Date.now();
	const at = (ms: number) => new Date(ms).toISOString();
	const waiting: HeavyWait = { pid: 13, kind: "test", command: "bun run test:all", startedAt: at(T0), session: "waiter.jsonl", root: null };
	const holder: HeavyHolder = { pid: 12, kind: "android", slots: ["android-1", "total-1"], command: "./android/build.sh test", startedAt: at(T0), claimedAt: at(T0),
		session: "holder.jsonl", root: null, inputChangedAt: null, deadline: at(T0 + 60 * MIN) };
	const judged = (now: number) => judge({
		work, commands: t.store["listWorkCommands"](id), updates: [], openDecisions: 0, ready: true, now,
		live: { ...newLive(T0), streaming: false, stoppedAt: T0 + 1000, runStartedAt: T0, runObserved: true, lifecycle: { quiet: false, at: T0, state: "waiting_background" } },
		stall: { recordAt: T0 + 2000, mine: { holding: [], waiting: [waiting], ended: [] }, holders: [holder] },
	});
	for (const [lang, term] of [["ko", "헤비슬롯"], ["en", "heavy slot"]] as const) {
		setServerLanguage(() => lang);
		const wait = judged(T0 + 40 * MIN);
		const blocked = judged(T0 + 60 * MIN + DEFAULT_WATCH.slotGraceMs);
		expect([wait.reason, blocked.reason]).toEqual(["heavy_waiting", "stall_slot_blocked"]);
		const named = (text: string | undefined) => (text ?? "").toLowerCase().split(term).length - 1;
		// The card note of the wait, the stall note, and in the alert both the reason and the state of the slot.
		expect([named(wait.note), named(blocked.note), named(blocked.alert)], lang).toEqual([1, 1, 2]);
	}
});

test("an unanswered status request is broken, alerts main once without changing the work, and a new run reverts it", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_settled");
	advance(DEFAULT_WATCH.reportRequestMs + 1000);
	t.watcher.evaluate();
	t.store.setWorkCommandDelivery(t.latest(id).id, "accepted");
	t.event(id, "agent_start");
	t.event(id, "agent_settled");
	advance(DEFAULT_WATCH.reportResponseMs + 1000);
	t.watcher.evaluate();
	t.watcher.evaluate();

	expect(t.verdict(id)).toMatchObject({ state: "broken", reason: "status_request_unanswered", note: "The status report request got no response" });
	expect(t.calls.alerts).toBe(1);
	const [alert] = t.alerts(id);
	if (!alert) throw new Error("alert missing");
	expect(t.alerts(id)).toHaveLength(1);
	const card = (alert.details as { decision_id?: unknown }).decision_id;
	expect(typeof card).toBe("string");
	expect(alert.summary).toBe("Work watcher verdict: failed (The status report request got no response). The stored work status was not changed, and no automatic restart or cancel was done. " +
		`The gateway opened an action card in the operator's inbox (decision ${String(card)}). Do not ask the operator yourself; when the answer arrives as a ZGW_DECISION_COMMAND, act on it.`);
	expect(alert).toMatchObject({ kind: "failed", commandSeq: 2, sourceKey: `watch:broken:${id}:2`, details: { source: "watcher", verdict: "broken", reason: "status_request_unanswered" } });
	expect(t.store.unreportedWorkUpdates("main").map((update) => update.id)).toContain(alert.id);
	expect(t.store.getWork(id)?.status).not.toBe("failed");

	t.event(id, "agent_start");
	expect(t.verdict(id).state).toBe("running");
	t.event(id, "agent_settled");
	advance(DEFAULT_WATCH.reportResponseMs + 1000);
	t.watcher.evaluate();
	expect(t.verdict(id).state).toBe("broken");
	expect(t.calls.alerts).toBe(1);
	t.report(id, "completed");
	expect(t.verdict(id).state).toBe("completed");
});

test("a reply to the status request settles the wait: no further request and no broken verdict", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_settled");
	advance(DEFAULT_WATCH.reportRequestMs + 1000);
	t.watcher.evaluate();
	t.store.setWorkCommandDelivery(t.latest(id).id, "accepted");
	t.event(id, "agent_start");
	t.report(id, "waiting");
	t.event(id, "agent_settled");
	advance(10 * DEFAULT_WATCH.reportResponseMs);
	t.watcher.evaluate();
	expect(t.verdict(id)).toMatchObject({ state: "waiting", reason: "reported_waiting", note: "Report: waiting summary" });
	expect(t.calls.requests).toHaveLength(1);
	expect(t.calls.alerts).toBe(0);
});

test("children reports the live active child count of a work, null when no signal was seen", () => {
	const t = setup();
	const id = t.start();
	expect(t.watcher.children(id)).toBeNull();
	const tasks = (...statuses: string[]) => t.event(id, "extension_event", {
		name: "omo.task.updated", data: { parent_session_id: "p", tasks: statuses.map((status, i) => ({ task_id: `st_${i}`, status })) },
	});
	tasks("running", "pending", "completed");
	expect(t.watcher.children(id)).toBe(2);
	tasks("completed");
	expect(t.watcher.children(id)).toBe(0);
	t.watcher.pause();
	expect(t.watcher.children(id)).toBeNull();
});

test("running sub-tasks hold the work as 하위 작업 대기 with no request, and short wakes stay inside the wait", () => {
	const t = setup();
	const id = t.start();
	const tasks = (...statuses: string[]) => t.event(id, "extension_event", {
		name: "omo.task.updated", data: { parent_session_id: "p", tasks: statuses.map((status, i) => ({ task_id: `st_${i}`, status })) },
	});
	t.event(id, "agent_start");
	tasks("running", "pending", "completed");
	t.event(id, "agent_settled");
	// Work 567c0b80: a sub-task wait holds the work up to the outside-slot limit; past it the stall rules wake main once.
	advance(DEFAULT_WATCH.outsideSlotMs - MIN);
	t.watcher.evaluate();
	expect(t.verdict(id)).toMatchObject({ state: "waiting", waitingFor: "children", note: "Running child tasks: 2" });
	expect(t.calls.requests).toHaveLength(0);

	t.event(id, "agent_start");
	expect(t.verdict(id)).toMatchObject({ state: "waiting", waitingFor: "children" });
	advance(DEFAULT_WATCH.childHoldMs + 1000);
	expect(t.verdict(id).state).toBe("running");

	tasks("completed", "completed", "completed");
	t.event(id, "agent_settled");
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "stopped" });
});

test("an open tool call stretches the silence allowed before unresponsive", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.event(id, "tool_execution_start", { toolCallId: "call-1", toolName: "bash" });
	advance(DEFAULT_WATCH.unresponsiveMs + 5 * MIN);
	expect(t.verdict(id).state).toBe("running");
	advance(DEFAULT_WATCH.toolQuietMs);
	expect(t.verdict(id)).toMatchObject({ state: "unresponsive", note: "Using a tool (bash), but no record for 75 min" });
	t.event(id, "tool_execution_end", { toolCallId: "call-1", toolName: "bash" });
	expect(t.verdict(id).state).toBe("running");
});

test("a session stuck with isStreaming=true goes unresponsive, then broken with one alert, and activity reverts it", async () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	advance(DEFAULT_WATCH.unresponsiveMs - 1000);
	expect(t.verdict(id).state).toBe("running");
	advance(2000);
	t.watcher.evaluate();
	expect(t.verdict(id)).toMatchObject({ state: "unresponsive", reason: "no_activity", note: "Running, but no record for 10 min" });
	expect(t.calls.alerts).toBe(0);
	advance(DEFAULT_WATCH.brokenAfterMs);
	t.watcher.evaluate();
	expect(t.verdict(id)).toMatchObject({ state: "broken", reason: "no_activity", note: "No activity for over 30 min" });
	expect(t.calls.alerts).toBe(1);
	expect(t.alerts(id)[0]?.details).toMatchObject({ evidence: { signal: "no_activity", open_tools: [] } });

	const changed = t.calls.changed;
	t.event(id, "message_update");
	await Promise.resolve();
	expect(t.calls.changed).toBe(changed + 1);
	expect(t.verdict(id).state).toBe("running");
	advance(DEFAULT_WATCH.unresponsiveMs + DEFAULT_WATCH.brokenAfterMs + 1000);
	t.watcher.evaluate();
	expect(t.verdict(id).state).toBe("broken");
	expect(t.calls.alerts).toBe(1);
	expect(t.calls.requests).toHaveLength(0);
});

test("a work whose saved summary is damaged says so in plain words", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.event(id, "message_end", { message: { role: "assistant", stopReason: "error", errorMessage: `${SUMMARY_DAMAGED}cp-1)` } });
	t.event(id, "agent_settled");
	t.watcher.evaluate();
	const { note } = t.verdict(id);
	expect(note).toStartWith("Model error: ");
	expect(note).not.toContain(SUMMARY_DAMAGED);
	expect(t.calls.alerts).toBe(1);
});

test("a turn that ends on a model error, or on a second failed compaction in a row, is broken, and a new run reverts it", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.event(id, "message_end", { message: { role: "assistant", stopReason: "error", errorMessage: "websocket closed" } });
	expect(t.verdict(id).state).toBe("running");
	t.event(id, "agent_settled");
	t.watcher.evaluate();
	expect(t.verdict(id)).toMatchObject({ state: "broken", reason: "model_error", note: "Model error: websocket closed" });
	expect(t.calls.alerts).toBe(1);

	t.event(id, "agent_start");
	expect(t.verdict(id).state).toBe("running");
	// Bug 383: one failed compaction is a warning (the engine keeps the previous context); the second in a row is broken.
	t.event(id, "compaction_end", { requestId: "c1", errorMessage: "summary too long" });
	t.event(id, "agent_settled");
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "stopped", warning: { signal: "compaction_failed", failures: 1, kind: "provider" } });
	t.event(id, "agent_start");
	t.event(id, "compaction_end", { requestId: "c2", errorMessage: "summary too long" });
	t.event(id, "agent_settled");
	expect(t.verdict(id)).toMatchObject({ state: "broken", reason: "compaction_failed", evidence: { signal: "compaction_failed", message: "provider", failures: 2 } });
	t.watcher.evaluate();
	expect(t.calls.alerts).toBe(1);

	// A retry that recovered, an applied and an aborted compaction and a cancelled retry are not breakdowns.
	t.event(id, "agent_start");
	t.event(id, "compaction_end", { requestId: "c3", accepted: true, result: {} });
	t.event(id, "message_end", { message: { role: "assistant", stopReason: "error", errorMessage: "overloaded" } });
	t.event(id, "message_end", { message: { role: "assistant", stopReason: "stop" } });
	t.event(id, "compaction_end", { aborted: true });
	t.event(id, "auto_retry_end", { success: false, finalError: "Retry cancelled" });
	t.event(id, "agent_settled");
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "stopped" });
});

test("a report after failed compactions answers them: the card keeps the warning, not the breakdown (bug 383)", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	for (const requestId of ["w1", "w2"]) t.event(id, "compaction_end", { requestId, accepted: false, failure: { kind: "timeout" } });
	advance(1000);
	t.report(id, "progress");
	t.event(id, "agent_settled");
	t.watcher.evaluate();
	expect(t.verdict(id)).toMatchObject({ state: "waiting", reason: "reported_progress", warning: { failures: 2, kind: "timeout" } });
	expect(t.calls.alerts).toBe(0);
});

test("structured extension failures in a row are broken without exposing raw values, and an applied compaction ends them", () => {
	// Given: a running work observed by the normal watcher fixture.
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	// When: an extension cancels because compaction failed, not because the user aborted.
	for (const requestId of ["x1", "x2"]) t.event(id, "compaction_end", { requestId, aborted: true, accepted: false, rejectionCause: "cancelled-by-extension",
		failure: { kind: "auth_missing", provider: "PRIVATE_FIXTURE" }, errorMessage: "PRIVATE_FIXTURE" });
	t.event(id, "agent_settled");
	// Then: the failures are safe, and an applied compaction in the next run ends them.
	expect(t.verdict(id)).toMatchObject({ state: "broken", reason: "compaction_failed" });
	expect(JSON.stringify(t.verdict(id))).not.toContain("PRIVATE_FIXTURE");
	t.event(id, "agent_start");
	expect(t.verdict(id)).toMatchObject({ state: "running", warning: { failures: 2, kind: "auth_missing" } });
	t.event(id, "compaction_end", { requestId: "x3", accepted: true, result: {} });
	t.event(id, "agent_settled");
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "stopped" });
	expect(t.verdict(id).warning).toBeUndefined();
});

test("an aborted reply is not a model error: a following run recovers with no alert, and silence still goes through the status request (bug 23)", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.event(id, "message_end", { message: { role: "assistant", stopReason: "aborted", errorMessage: "The operation was aborted." } });
	t.event(id, "agent_settled");
	t.watcher.evaluate();
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "stopped" });
	expect(t.calls.alerts).toBe(0);
	t.event(id, "agent_start");
	t.event(id, "message_end", { message: { role: "assistant", stopReason: "stop" } });
	expect(t.verdict(id).state).toBe("running");

	// An abort does not hide an earlier real error of the same turn.
	t.event(id, "message_end", { message: { role: "assistant", stopReason: "error", errorMessage: "overloaded" } });
	t.event(id, "message_end", { message: { role: "assistant", stopReason: "aborted", errorMessage: "The operation was aborted." } });
	t.event(id, "agent_settled");
	t.watcher.evaluate();
	expect(t.verdict(id)).toMatchObject({ state: "broken", reason: "model_error", note: "Model error: overloaded" });
	expect(t.calls.alerts).toBe(1);

	// A work that really stops after an abort is still judged by the unanswered status request.
	const u = t.start();
	t.event(u, "agent_start");
	t.event(u, "message_end", { message: { role: "assistant", stopReason: "aborted", errorMessage: "The operation was aborted." } });
	t.event(u, "agent_settled");
	advance(DEFAULT_WATCH.reportRequestMs + 1000);
	t.watcher.evaluate();
	t.store.setWorkCommandDelivery(t.latest(u).id, "accepted");
	advance(DEFAULT_WATCH.reportResponseMs + 1000);
	t.watcher.evaluate();
	expect(t.verdict(u)).toMatchObject({ state: "broken", reason: "status_request_unanswered" });
});

test("after a cancel the stopped runtime is stored as cancelled (bug 72), never a status request", () => {
	const t = setup();
	const id = t.start();
	t.report(id, "progress");
	const cancel = t.store.addWorkCommand(id, { kind: "cancel", requestKey: "cancel-1", sourceSessionPath: "/sessions/main.jsonl", payload: { reason: "stop", mode: "cooperative" } });
	t.store.setWorkCommandDelivery(cancel.id, "accepted");
	t.event(id, "agent_start");
	// Usage leak 14: only a known child count of zero lets a cancel close the work.
	t.event(id, "extension_event", { name: "omo.task.updated", data: { parent_session_id: "p", tasks: [{ task_id: "st_0", status: "completed" }] } });
	t.event(id, "agent_settled");
	// Agent isolation todo 18: a stop alone, however long ago, is not evidence; a quiet lifecycle read after it is.
	advance(6 * 60 * MIN);
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "cancel_unconfirmed" });
	t.event(id, "session_lifecycle", { lifecycle: { state: "waiting_background", waitingOn: { children: 0, background: [{ source: "terminal-sessions", activeCount: 1 }] } } });
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "cancel_owned_running" });
	t.event(id, "session_lifecycle", { lifecycle: { state: "done", waitingOn: { children: 0, background: [], human: [] } } });
	expect(t.verdict(id)).toMatchObject({ state: "cancelled", reason: "cancel_stopped" });
	advance(DEFAULT_WATCH.reportRequestMs + DEFAULT_WATCH.reportResponseMs);
	t.watcher.evaluate();
	expect(t.calls.requests).toHaveLength(0);
	expect(t.calls.alerts).toBe(0);
	expect(t.store.getWork(id)).toMatchObject({ status: "cancelled", statusReason: "cancel_stopped" });
});

test("a cancel never closes the work while its child-task count is unknown (usage leak 14)", () => {
	const t = setup();
	const id = t.start();
	t.report(id, "progress");
	const cancel = t.store.addWorkCommand(id, { kind: "cancel", requestKey: "cancel-unknown", sourceSessionPath: "/sessions/main.jsonl", payload: { reason: "stop", mode: "cooperative" } });
	t.store.setWorkCommandDelivery(cancel.id, "accepted");
	t.event(id, "agent_start");
	t.event(id, "agent_settled");
	advance(6 * 60 * MIN);
	t.watcher.evaluate();
	expect(t.watcher.children(id)).toBeNull();
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "children_unknown" });
	expect(t.store.getWork(id)?.status).not.toBe("cancelled");
	t.event(id, "extension_event", { name: "omo.task.updated", data: { parent_session_id: "p", tasks: [{ task_id: "st_0", status: "running" }] } });
	expect(t.verdict(id)).toMatchObject({ state: "waiting", waitingFor: "children" });
	t.event(id, "extension_event", { name: "omo.task.updated", data: { parent_session_id: "p", tasks: [{ task_id: "st_0", status: "cancelled" }] } });
	t.event(id, "session_lifecycle", { lifecycle: { state: "done", waitingOn: { children: 0, background: [], human: [] } } });
	t.watcher.evaluate();
	expect(t.store.getWork(id)).toMatchObject({ status: "cancelled", statusReason: "cancel_stopped" });
});

test("questions, unconfirmed commands and a disconnected OMO suppress requests; an unconfirmed command ends broken", () => {
	const t = setup();
	const asking = t.start("asking");
	t.report(asking, "question");
	t.event(asking, "agent_settled");
	const lost = t.start("lost");
	t.store.setWorkCommandDelivery(t.store.addWorkCommand(lost, { kind: "instruct", requestKey: "i-1", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "more" } }).id, "sending");
	t.store.setWorkCommandDelivery(t.latest(lost).id, "unknown", { error: "ack_timeout" });
	t.event(lost, "agent_settled");
	advance(DEFAULT_WATCH.reportResponseMs - MIN);
	t.watcher.evaluate();
	expect(t.verdict(lost)).toMatchObject({ state: "unknown", reason: "command_delivery_unknown" });
	advance(DEFAULT_WATCH.reportRequestMs);
	t.watcher.evaluate();
	expect(t.verdict(asking).state).toBe("waiting_input");
	expect(t.calls.requests).toHaveLength(0);
	t.watcher.evaluate();
	expect(t.verdict(lost)).toMatchObject({ state: "broken", reason: "command_undelivered" });
	expect(t.calls.alerts).toBe(1);

	const quiet = t.start("quiet");
	t.event(quiet, "agent_settled");
	t.watcher.pause();
	advance(5 * DEFAULT_WATCH.reportRequestMs);
	t.watcher.evaluate();
	expect(t.calls.requests).toHaveLength(0);
	expect(t.verdict(quiet).reason).toBe("omo_not_ready");
});

test("after a reconnect every clock restarts from the moment observation resumed", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_settled");
	advance(DEFAULT_WATCH.reportRequestMs - MIN);
	t.watcher.pause();
	t.watcher.beginObserving();
	t.watcher.runtime(id, false);
	t.watcher.resume();
	advance(2 * MIN);
	t.watcher.evaluate();
	expect(t.calls.requests).toHaveLength(0);
	advance(DEFAULT_WATCH.reportRequestMs);
	t.watcher.evaluate();
	expect(t.calls.requests).toHaveLength(1);
});

test("the thresholds come from ZGW_WATCH_* with the documented defaults", () => {
	expect(watchConfigFromEnv({})).toEqual(DEFAULT_WATCH);
	expect(watchConfigFromEnv({ ZGW_WATCH_UNRESPONSIVE_MS: "1000", ZGW_WATCH_REPORT_REQUEST_MS: "bad", ZGW_WATCH_REPORT_RESPONSE_MS: "-5" }))
		.toEqual({ ...DEFAULT_WATCH, unresponsiveMs: 1000 });
	expect(DEFAULT_WATCH).toMatchObject({ unresponsiveMs: 10 * MIN, toolQuietMs: 60 * MIN, brokenAfterMs: 20 * MIN, reportRequestMs: 10 * MIN, reportResponseMs: 10 * MIN });
});

test("signals collected while works are reconciled survive into judging; an unobserved run gets the tool allowance and an unknown runtime is never acted on", () => {
	const t = setup();
	const busy = t.start("busy");
	const unseen = t.start("unseen");
	t.watcher.pause();
	t.watcher.beginObserving();
	t.watcher.runtime(busy, true);
	t.watcher.resume();
	advance(DEFAULT_WATCH.unresponsiveMs + DEFAULT_WATCH.brokenAfterMs + MIN);
	t.watcher.evaluate();
	expect(t.verdict(busy)).toMatchObject({ state: "running", reason: "active" });
	expect(t.verdict(unseen)).toMatchObject({ state: "running", reason: "runtime_unknown" });
	advance(DEFAULT_WATCH.toolQuietMs - DEFAULT_WATCH.unresponsiveMs - DEFAULT_WATCH.brokenAfterMs);
	t.watcher.evaluate();
	expect(t.verdict(busy)).toMatchObject({ state: "unresponsive", note: "Running, but no record for 61 min" });
	advance(10 * DEFAULT_WATCH.reportRequestMs);
	t.watcher.evaluate();
	expect(t.verdict(unseen).reason).toBe("runtime_unknown");
	expect(t.calls.requests).toHaveLength(0);
});

test("a new instruction gets its own report window, and a late report on an older command does not answer it", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.event(id, "agent_settled");
	const next = t.store.addWorkCommand(id, { kind: "instruct", requestKey: "i-2", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "more" } });
	advance(3 * DEFAULT_WATCH.reportRequestMs);
	t.store.setWorkCommandDelivery(next.id, "accepted");
	t.report(id, "completed", 1);
	t.watcher.evaluate();
	expect(t.store.getWork(id)?.status).not.toBe("completed");
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "stopped" });
	expect(t.calls.requests).toHaveLength(0);
	advance(DEFAULT_WATCH.reportRequestMs + 1000);
	t.watcher.evaluate();
	expect(t.calls.requests).toEqual([{ workId: id, key: `watch:status:${id}:2` }]);
});

test("after the watcher's status request, a completed report on the original command closes the work", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_settled");
	advance(DEFAULT_WATCH.reportRequestMs + 1000);
	t.watcher.evaluate();
	const request = t.latest(id);
	expect(request).toMatchObject({ seq: 2, payload: { watcher: "status_request" } });
	t.store.setWorkCommandDelivery(request.id, "accepted");
	t.event(id, "agent_start");
	t.report(id, "progress", 2);
	t.report(id, "completed", 1);
	t.event(id, "agent_settled");
	t.watcher.evaluate();
	expect(t.store.getWork(id)?.status).toBe("completed");
	expect(t.verdict(id)).toMatchObject({ state: "completed", reason: "reported" });
	expect(t.calls.requests).toHaveLength(1);
});

test("a main or user command after the status request still keeps an older-command completed from closing the work", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_settled");
	advance(DEFAULT_WATCH.reportRequestMs + 1000);
	t.watcher.evaluate();
	t.store.setWorkCommandDelivery(t.latest(id).id, "accepted");
	const next = t.store.addWorkCommand(id, { kind: "instruct", requestKey: "i-3", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "more" } });
	t.store.setWorkCommandDelivery(next.id, "accepted");
	t.report(id, "completed", 1);
	t.report(id, "completed", 2);
	expect(t.store.getWork(id)?.status).not.toBe("completed");
	t.report(id, "completed", 3);
	expect(t.store.getWork(id)?.status).toBe("completed");
});

// Bug 108: an update restart cuts a work's model call; the work must not wait the full report window to go on.
function reconnect(t: ReturnType<typeof setup>, id: string): void {
	t.store.observeWork(id, "unknown", "omo_disconnected");
	t.watcher.pause();
	t.watcher.beginObserving();
	t.watcher.runtime(id, false);
	t.watcher.resume();
	t.watcher.evaluate();
}

test("a work whose running turn the OMO disconnect cut draws a status request right after reconnection (bug 108)", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.store.observeWork(id, "running", "agent_start");
	reconnect(t, id);
	expect(t.calls.requests).toEqual([{ workId: id, key: `watch:status:${id}:1` }]);
	expect(t.latest(id).payload).toMatchObject({ watcher: "status_request" });
});

test("a work already stopped before the disconnect keeps the full report window (bug 108)", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.event(id, "agent_settled");
	t.store.observeWork(id, "unknown", "runtime_not_running");
	reconnect(t, id);
	expect(t.calls.requests).toEqual([]);
	advance(DEFAULT_WATCH.reportRequestMs);
	t.watcher.evaluate();
	expect(t.calls.requests.length).toBe(1);
});

test("a cut work that already reported on its latest command draws no status request (bug 108)", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.store.observeWork(id, "running", "agent_start");
	t.report(id, "progress");
	reconnect(t, id);
	expect(t.calls.requests).toEqual([]);
});

// Bug 282: a command whose admission failed stays pending with an error and nothing retries it; it is not running.
function admissionFailed(t: ReturnType<typeof setup>, id: string): void {
	const command = t.store.addWorkCommand(id, { kind: "instruct", requestKey: `next-${id}`, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go on" } });
	t.store.setWorkCommandDelivery(command.id, "pending", { error: "session_open_failed" });
}

test("an admission-failed pending command right after a restart (no runtime evidence yet) is stopped, not running (bugs 282, 791)", () => {
	const t = setup();
	const id = t.start();
	admissionFailed(t, id);
	expect(t.verdict(id)).toMatchObject({ state: "unresponsive", stopped: true, reason: "command_admission_failed", next: Infinity });
	expect(t.verdict(id).note).toBeString();
});

test("an admission-failed pending command on a stopped work is stopped, not running (bugs 282, 791)", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.event(id, "agent_settled");
	admissionFailed(t, id);
	expect(t.verdict(id)).toMatchObject({ state: "unresponsive", stopped: true, reason: "command_admission_failed", next: Infinity });
});

test("a pending command without an error still shows as being sent (bug 282)", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.event(id, "agent_settled");
	t.store.addWorkCommand(id, { kind: "instruct", requestKey: `next-${id}`, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go on" } });
	expect(t.verdict(id)).toMatchObject({ state: "running", reason: "command_sending" });
});

test("a work closed by reconcile shows a note for its reason; other terminal reasons show none (bug 282)", () => {
	const t = setup();
	const id = t.start();
	const work = t.store.getWork(id);
	if (!work) throw new Error("work missing");
	const input = (status: "failed" | "cancelled", statusReason: string) => ({
		work: { ...work, status, statusReason }, commands: t.store["listWorkCommands"](id), updates: [], openDecisions: 0, live: newLive(Date.now()), ready: true, now: Date.now(),
	});
	const closed = judge(input("failed", "reconcile_session_closed"));
	const cancelled = judge(input("cancelled", "reconcile_cancel_unreachable"));
	expect(closed).toMatchObject({ state: "failed", next: Infinity });
	expect(cancelled).toMatchObject({ state: "cancelled", next: Infinity });
	expect(closed.note).toBeString();
	expect(cancelled.note).toBeString();
	expect(closed.note).not.toBe(cancelled.note);
	expect(judge(input("failed", "reported")).note).toBeUndefined();
});

test("every reconcile confirm reason has a ko and en alert summary, and the first line of both languages differs (bug 282)", () => {
	expect(Object.keys(RECONCILE_CONFIRM_SUMMARIES).sort()).toEqual(["reconcile_confirm_no_report", "reconcile_confirm_stalled", "reconcile_confirm_undelivered", "reconcile_confirm_unreachable"]);
	const seen = new Set<string>();
	for (const [reason, text] of Object.entries(RECONCILE_CONFIRM_SUMMARIES)) {
		expect(text.en.length).toBeGreaterThan(0);
		expect(text.ko).toMatch(/[\uAC00-\uD7A3]/);
		expect(text.en).not.toMatch(/[\uAC00-\uD7A3]/);
		expect(text.en).not.toBe(reason);
		// Main must be told the cancel-first rule in both languages.
		expect(text.en).toContain("prior_command_unknown");
		expect(text.ko).toContain("prior_command_unknown");
		seen.add(text.en);
	}
	expect(seen.size).toBe(4);
});

test("a reconcile confirm alert is not the work's own report: the stopped work still draws a status request (bug 282)", () => {
	const t = setup();
	const id = t.start();
	t.event(id, "agent_start");
	t.event(id, "agent_settled");
	const latest = t.latest(id);
	const alert = t.store.recordWatchAlert(id, { sourceKey: `reconcile:reconcile_confirm_no_report:${latest.id}`, commandSeq: latest.seq, summary: "confirm",
		details: { source: "watcher", reconcile: true, requiresUserAction: true } });
	if (!alert) throw new Error("alert missing");
	expect(isWatchAlert(alert)).toBe(true);
	advance(DEFAULT_WATCH.reportRequestMs);
	expect(t.verdict(id)).toMatchObject({ state: "unknown", reason: "stopped_without_report", action: "request_status" });
	t.watcher.evaluate();
	expect(t.calls.requests).toEqual([{ workId: id, key: `watch:status:${id}:1` }]);
});
