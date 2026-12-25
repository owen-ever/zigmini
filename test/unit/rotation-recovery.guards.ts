import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { Modules } from "./rotation-ownership.guards.ts";
import type { MessageGuard } from "../../src/security-check.ts";
export { load } from "./rotation-ownership.guards.ts";

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "private closeUncertain(conv: string)" },
	{ file: "src/hub.ts", anchor: "private targetSessionPresent(" },
	{ file: "src/hub.ts", anchor: "if (recovery.attempts >=", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (current?.threadId === data.sessionPath && !present)", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (present && data.closeAcknowledged && current?.threadId", lines: 1 },
	{ file: "src/hub.ts", anchor: "this.bindScopedUiOwner({ conv: convId, scope:", lines: 1 },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: 'if ([...wakes.entries()]' , lines: 1 },
];

class Native {
	path = "";
	list: unknown = { sessions: [] };
	closeFailure = false;
	readonly commands: string[] = [];
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		this.commands.push(type);
		if (type === "close_session" && this.closeFailure) throw new Error("close rejected before detachment");
		if (type === "open_session") {
			this.path = String(params.sessionPath);
			return { sessionId: "rpc-old", state: { sessionId: "native-old", isStreaming: false, pendingQuestions: [] } };
		}
		if (type === "extension_request") return { version: 1, status: "ready", sessionId: "native-old", sessionPath: this.path };
		if (type === "get_state") return { sessionId: "native-old", sessionFile: this.path, isStreaming: false,
			isCompacting: false, isBashRunning: false, pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [] };
		if (type === "list_sessions") {
			if (this.list instanceof Error) throw this.list;
			return this.list;
		}
		if (type === "get_commands") return { commands: [] };
		if (type === "get_entries") return { entries: [], leafId: null };
		return {};
	}
	send(): void {}
}

export async function rig(m: Modules, run: (t: {
	hub: InstanceType<Modules["hub"]["Hub"]>;
	store: InstanceType<Modules["store"]["Store"]>;
	native: Native;
	path: string;
	events: { type: string; data: unknown }[];
	timers: Map<ReturnType<typeof setTimeout>, { callback: () => void; ms: number }>;
	tick(): Promise<void>;
}) => Promise<void>, security?: (store: InstanceType<Modules["store"]["Store"]>) => MessageGuard) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-rotation-recovery-"));
	const store = new m.store.Store(dir);
	const guard = security?.(store);
	const native = new Native();
	const events: { type: string; data: unknown }[] = [];
	const timers = new Map<ReturnType<typeof setTimeout>, { callback: () => void; ms: number }>();
	const options = {
		cwd: dir, sessionDir: dir, permissionPreset: "read-only", sttLanguage: "ko", now: () => 1_800_000_000_000, guard,
		closeRecovery: {
			intervalMs: 25, timeoutMs: 100,
			setTimeout(callback: () => void, ms: number) {
				const timer = setTimeout(() => {}, 60_000);
				clearTimeout(timer);
				timers.set(timer, { callback, ms });
				return timer;
			},
			clearTimeout(timer: ReturnType<typeof setTimeout>) { timers.delete(timer); },
		},
	};
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" }, options,
		(event) => events.push(event));
	hub.attachOmo(native as never);
	await hub.onOmoStatus("ready");
	const path = join(dir, "old.jsonl");
	store.setThread("main", path);
	await hub.commands("main");
	try {
		await run({ hub, store, native, path, events, timers, async tick() {
			const timer = [...timers].find(([, value]) => value.ms === 25);
			ok(timer, "uncertain close schedules a retry");
			timers.delete(timer[0]);
			await timer[1].callback();
		} });
	} finally {
		await hub.onOmoStatus("disconnected");
		guard?.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
		strictEqual(timers.size, 0, "disconnect cancels recovery timers");
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "absent-old-session-finishes-rotation-and-replays-queued-user", run: (m) => rig(m, async (t) => {
		t.native.list = new Error("verification unavailable");
		await rejects(t.hub.rotateSession("main", "manual"), /verification unavailable/);
		await t.hub.sendText("main", "queued during recovery", { channel: "web", adapter: "test" }, "owner");
		strictEqual(t.native.commands.filter((c) => c === "prompt").length, 0);
		t.native.list = { sessions: [] };
		await t.tick();
		ok(t.store.getConversation("main")?.threadId !== t.path);
		strictEqual(t.events.filter((e) => e.type === "session.rotated").length, 1);
		strictEqual(t.native.commands.filter((c) => c === "prompt").length, 1);
		ok(!t.hub.rotationStatus().main?.blockers.some((blocker) => blocker.kind === "session_close_unknown"));
	}) },
	{ name: "present-old-session-resolves-uncertainty-without-rotation", run: (m) => rig(m, async (t) => {
		t.native.list = new Error("verification unavailable");
		await rejects(t.hub.rotateSession("main", "manual"));
		t.native.list = { sessions: [{ sessionId: "rpc-old" }] };
		await t.tick();
		strictEqual(t.store.getConversation("main")?.threadId, t.path);
		strictEqual(t.store.lastSeq("main", "session.rotated"), 0);
		ok(t.store.lastSeq("main", "session.close.resolved") > t.store.lastSeq("main", "session.close.unknown"));
		await t.hub.sendText("main", "use old session", { channel: "web", adapter: "test" }, "owner");
		strictEqual(t.native.commands.filter((c) => c === "prompt").length, 1);
		strictEqual(t.native.commands.filter((c) => c === "open_session").length, 2, "acknowledged close detached the gateway, so the retained source must be reattached");
	}) },
	{ name: "rejected-close-retains-the-existing-attachment-without-duplicating-it", run: (m) => rig(m, async (t) => {
		t.native.closeFailure = true;
		await rejects(t.hub.rotateSession("main", "manual"), /close rejected/);
		t.native.list = { sessions: [{ sessionId: "rpc-old", sessionPath: t.path }] };
		await t.tick();
		await t.hub.sendText("main", "keep attached", { channel: "web", adapter: "test" }, "owner");
		strictEqual(t.native.commands.filter((c) => c === "open_session").length, 1);
		strictEqual(t.native.commands.filter((c) => c === "prompt").length, 1);
		await t.hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-old", id: "rollback-dialog", method: "input", title: "Rollback input" });
		const action = t.events.find((event) => event.type === "action.request");
		ok(action, "a rejected close must restore the still-attached source's scoped UI authority");
		const actionId = (action.data as { actionId: string }).actionId;
		ok(t.hub.answerAction({ actionId, value: "continue" }, "main"));
	}) },
	{ name: "startup-reconciles-persisted-legacy-unknown-close", run: (m) => rig(m, async (t) => {
		await t.hub.onOmoStatus("disconnected");
		t.store.appendEvent("main", "session.close.unknown", { sessionId: "rpc-old", sessionPath: t.path, message: "legacy failure" });
		await t.hub.onOmoStatus("ready");
		ok(t.store.getConversation("main")?.threadId !== t.path, "startup completes the interrupted rotation without a pending turn");
		strictEqual(t.events.filter((e) => e.type === "session.rotated").length, 1);
	}) },
	{ name: "unavailable-list-exhausts-bounded-retries-and-reports-visible-error", run: (m) => rig(m, async (t) => {
		t.native.list = new Error("verification unavailable");
		await rejects(t.hub.rotateSession("main", "manual"));
		for (let attempt = 0; attempt < 3; attempt++) await t.tick();
		strictEqual(t.native.commands.filter((c) => c === "list_sessions").length, 4, "initial check plus three retries");
		strictEqual(t.timers.size, 0);
		ok(t.events.some((e) => e.type === "error" && JSON.stringify(e.data).includes("session_close_recovery_exhausted")));
		strictEqual(t.hub.rotationStatus().main?.blocked, true);
		await rejects(t.hub.sendText("main", "cannot silently wait", { channel: "web", adapter: "test" }, "owner"), /session_close_recovery_exhausted/);
	}) },
	{ name: "unrelated-malformed-list-entries-do-not-prevent-retirement", run: (m) => rig(m, async (t) => {
		t.native.list = { sessions: [null, 4, {}, { sessionId: "other" }, { sessionPath: "/different.jsonl" }] };
		await t.hub.rotateSession("main", "manual");
		ok(t.store.getConversation("main")?.threadId !== t.path);
		strictEqual(t.store.lastSeq("main", "session.close.unknown"), 0);
	}) },
	{ name: "target-path-alone-prevents-retirement-and-keeps-old-session", run: (m) => rig(m, async (t) => {
		t.native.list = { sessions: [{ sessionPath: t.path }] };
		await rejects(t.hub.rotateSession("main", "manual"), /session_retirement_unconfirmed/);
		await t.tick();
		strictEqual(t.store.getConversation("main")?.threadId, t.path);
		strictEqual(t.hub.rotationStatus().main?.blocked, false);
	}) },
	{ name: "hung-inventory-times-out-before-the-next-bounded-attempt", run: (m) => rig(m, async (t) => {
		t.native.list = new Error("verification unavailable");
		await rejects(t.hub.rotateSession("main", "manual"));
		t.native.list = new Promise(() => {});
		const retry = [...t.timers].find(([, value]) => value.ms === 25);
		ok(retry);
		t.timers.delete(retry[0]);
		const finished = retry[1].callback();
		const deadline = [...t.timers].find(([, value]) => value.ms === 100);
		ok(deadline, "each inventory request has a deadline");
		t.timers.delete(deadline[0]);
		deadline[1].callback();
		await finished;
		strictEqual(t.store.getConversation("main")?.threadId, t.path);
		t.native.list = { sessions: [] };
		await t.tick();
		ok(t.store.getConversation("main")?.threadId !== t.path);
	}) },
	{ name: "invalid-inventory-does-not-prove-absence", run: async (m) => {
		for (const inventory of [null, 3, {}, { sessions: null }]) await rig(m, async (t) => {
			t.native.list = inventory;
			await rejects(t.hub.rotateSession("main", "manual"), /session_list_invalid/);
			await t.tick();
			strictEqual(t.store.getConversation("main")?.threadId, t.path);
			strictEqual(t.hub.rotationStatus().main?.closeRecovery?.attempts, 1);
		});
	} },
	{ name: "monitors-do-not-block-but-other-wake-owners-still-block", run: async (m) => {
		let start: ((event: unknown, ctx: import("../../host/omo-bridge/continuity-control.ts").ContinuityContext) => void) | undefined;
		let wake: ((data: unknown) => void) | undefined;
		const rpc = new Map<string, () => unknown>();
		m.continuity.default({
			sessionKind: "interactive", sessionContext: { zgw_conv: "main", zgw_role: "main" },
			on(_name, handler) { start = handler; },
			events: { on(_name, handler) { wake = handler; return () => {}; } },
			rpc: { handle(name, handler) { rpc.set(name, handler); } },
		});
		ok(start); ok(wake);
		start({}, { goalStoreFile: "/nonexistent/rotation-goal.json", isIdle: () => true, hasPendingMessages: () => false,
			isCompacting: () => false, sessionManager: { getSessionId: () => "old", getSessionFile: () => "/old.jsonl", getEntries: () => [], getBranch: () => [] } });
		wake({ source: "senpi-task", activeCount: 0 });
		wake({ source: "terminal-monitors", activeCount: 2 });
		for (const name of ["zgw.continuity_readiness", "zgw.continuity_readiness_forced"]) {
			const ready = rpc.get(name); ok(ready);
			// Work 0d5f1d7d: the durable readiness awaits its session reads.
			deepStrictEqual(await ready(), { version: 1, status: "ready", reason: null, sessionId: "old", sessionPath: "/old.jsonl" });
			for (const source of ["senpi-task", "senpi-codemode", "terminal-background-sessions", "ask-user", "future-owner"]) {
				wake({ source, activeCount: 1 });
				strictEqual((await ready() as { reason: string }).reason, "native_wake_ownership");
				wake({ source, activeCount: 0 });
			}
		}
	} },
];
