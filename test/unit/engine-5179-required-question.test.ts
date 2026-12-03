import { expect, test } from "bun:test";
import { join } from "node:path";
import { omoUnderTest } from "../fixtures/contract-engine.ts";

const dist = process.env.ZGW_QUESTION_GUARD_DIST ??
	join(omoUnderTest(), "../../@code-yeongyu/senpi/dist");
const { AgentDeadlineTracker } = await import(join(dist, "core/turn-deadline.js"));
const { registerPendingQuestion } = await import(join(dist, "core/extensions/builtin/ask-user/registry.js"));
const { selectDrainVerdicts } = await import(join(dist, "modes/rpc/session-drain.js"));

function question(sessionId: string, requestId: string, waitForAnswer = true) {
	return registerPendingQuestion(sessionId, { request: { requestId, waitForAnswer }, pending: { state: "pending" } });
}

function deadline() {
	const sessionId = crypto.randomUUID();
	const stops: string[] = [];
	let aborts = 0;
	const tracker = new AgentDeadlineTracker({
		sessionId, isIdle: false,
		_recordDeadlineStop: ({ kind }: { kind: string }) => stops.push(kind),
		abortTurnForDeadline: async () => { aborts++; },
		_warnDeadline: (reason: string) => { throw new Error(reason); },
	}, () => ({ inactivityMs: 60_000, maxRuntimeMs: 21_600_000 }), () => 123);
	tracker.arm();
	return { tracker, sessionId, stops, abortCount: () => aborts };
}

test("a required wait survives inactivity; the last settlement starts a fresh full lease", async () => {
	const { tracker, sessionId, stops, abortCount } = deadline();
	const clearFirst = question(sessionId, "one");
	const clearLast = question(sessionId, "two");
	try {
		await tracker.expire("inactivity");
		expect(stops).toEqual([]);
		expect(abortCount()).toBe(0);
		expect(tracker.inactivityTimer).toBeUndefined();
		clearFirst();
		expect(tracker.inactivityTimer).toBeUndefined();
		clearLast();
		expect(tracker.inactivityTimer).toBeDefined();
		await tracker.expire("inactivity");
		expect(stops).toEqual(["inactivity"]);
		expect(abortCount()).toBe(1);
		expect(tracker.current.limitMs).toBe(60_000);
	} finally {
		clearFirst();
		clearLast();
		tracker.disarm();
	}
});

test("an optional or foreign-session question does not alter inactivity", async () => {
	const { tracker, sessionId, stops, abortCount } = deadline();
	const before = tracker.inactivityTimer;
	const clearOptional = question(sessionId, "optional", false);
	const clearForeign = question(crypto.randomUUID(), "foreign");
	try {
		expect(tracker.inactivityTimer).toBe(before);
		clearOptional();
		expect(tracker.inactivityTimer).toBe(before);
		await tracker.expire("inactivity");
		expect(stops).toEqual(["inactivity"]);
		expect(abortCount()).toBe(1);
	} finally {
		clearOptional();
		clearForeign();
		tracker.disarm();
	}
});

test("the absolute max runtime aborts even during a required wait", async () => {
	const { tracker, sessionId, stops, abortCount } = deadline();
	const before = tracker.maxRuntimeTimer;
	const clear = question(sessionId, "question");
	try {
		expect(tracker.maxRuntimeTimer).toBe(before);
		await tracker.expire("max_runtime");
		expect(stops).toEqual(["max_runtime"]);
		expect(abortCount()).toBe(1);
	} finally {
		clear();
		tracker.disarm();
	}
});

test("drain parks a question-only session but retains it with another busy cause", () => {
	const sessionId = crypto.randomUUID();
	const clear = question(sessionId, "question");
	const snapshot = { isStreaming: true, isBashRunning: false, isCompacting: false, hasSessionWork: false };
	let queued = false;
	const session = {
		sessionId, activitySnapshot: snapshot,
		agent: { state: { pendingToolCalls: new Set(["question"]) }, hasQueuedMessages: () => queued },
	};
	const entry = { runtime: { session }, worker: { handoffBusy: false } };
	const registry = { list: () => [{ sessionId, status: "open", sessionPath: "/tmp/question.jsonl" }], peek: () => entry };
	const park = (inFlight = false) => selectDrainVerdicts(registry, () => inFlight, () => {
		throw new Error("unexpected unreadable session");
	}).park;
	try {
		expect(park(true)).toEqual([]);
		for (const key of ["isBashRunning", "isCompacting", "hasSessionWork"] as const) {
			snapshot[key] = true;
			expect(park()).toEqual([]);
			snapshot[key] = false;
		}
		entry.worker.handoffBusy = true;
		expect(park()).toEqual([]);
		entry.worker.handoffBusy = false;
		queued = true;
		expect(park()).toEqual([]);
		queued = false;
		session.agent.state.pendingToolCalls.add("other-tool");
		expect(park()).toEqual([]);
		session.agent.state.pendingToolCalls.delete("other-tool");
		expect(park()).toEqual([sessionId]);
		clear();
		expect(park()).toEqual([]);
	} finally {
		clear();
	}
});
