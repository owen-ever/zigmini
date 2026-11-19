import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly compact: typeof import("../../src/compact.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/compact.ts", anchor: "export function compactInstructions(text: string)" },
	{ file: "src/hub.ts", anchor: "const compact = images.length === 0 && references.length === 0", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (compact !== null) return this.manualCompact(", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (compact !== null && this.rt(convId).rotating)", lines: 1 },
	{ file: "src/hub.ts", anchor: "private refuseCompact(convId: string" },
	{ file: "src/hub.ts", anchor: "private async manualCompact(convId: string" },
	{ file: "src/hub.ts", anchor: "if (data.status === \"failed\" && data.reason !== \"manual\"", lines: 1 },
	{ file: "src/hub.ts", anchor: "...(this.options.usageReport ? [USAGE_COMMAND] : []), COMPACT_COMMAND]", lines: 1 },
	{ file: "src/hub.ts", anchor: "this.emit(conv, \"session.compaction\", { status: \"running\", requestId", lines: 1 },
	{ file: "src/hub.ts", anchor: "...(event.reason === \"manual\" ? { reason: \"manual\" } : {}),", lines: 1 },
	{ file: "src/store.ts", anchor: "if (handled) this.appendEvent(conv, \"main.user.dispatched\"", lines: 1 },
];

const SRC = { channel: "web" as const, adapter: "guard" };
type Call = { type: string; params: Record<string, unknown> };

function data(event: Envelope | undefined): Record<string, unknown> {
	if (!event || typeof event.data !== "object" || event.data === null) throw new Error("fixture_event_missing");
	return event.data as Record<string, unknown>;
}

/** Every queued microtask (the RPC promise chain) settles before a macrotask; no wall-clock wait. */
const drain = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Real Hub and Store; only the engine RPC transport is replaced (as in compaction-deadlock.guards.ts). */
export async function withHub(m: Modules, run: (t: ReturnType<typeof rigParts>) => Promise<void>,
	extra: Partial<import("../../src/hub.ts").HubOptions> = {}): Promise<void> {
	const t = rigParts(m, extra);
	try {
		await t.hub.onOmoStatus("ready");
		await run(t);
	} finally {
		await t.hub.onOmoStatus("disconnected");
		t.store.close();
		rmSync(t.dir, { recursive: true, force: true });
	}
}

export function rigParts(m: Modules, extra: Partial<import("../../src/hub.ts").HubOptions> = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-manual-compact-"));
	const store = new m.store.Store(dir);
	const events: Envelope[] = [];
	const listeners = new Set<(event: Envelope) => void>();
	const calls: Call[] = [];
	const state = {
		ids: ["rpc-1", "rpc-2", "rpc-3"], current: "", sessionPath: "",
		busy: {} as Record<string, unknown>,
		stateError: null as Error | null,
		promptGate: null as Promise<void> | null,
		customGate: null as Promise<void> | null,
		compact: null as ((params: Record<string, unknown>) => Promise<unknown>) | null,
		commands: [] as { name: string; source: string }[],
		duringState: null as (() => void) | null,
	};
	const waiters: { type: string; count: number; resolve: () => void }[] = [];
	const rpc = Object.assign(new m.client.OmoClient("ws://127.0.0.1:1", "fixture", { onEvent() {}, onStatus() {} }), {
		async command(type: string, params: Record<string, unknown> = {}) {
			calls.push({ type, params });
			for (const waiter of [...waiters]) {
				if (calls.filter((call) => call.type === waiter.type).length < waiter.count) continue;
				waiters.splice(waiters.indexOf(waiter), 1);
				waiter.resolve();
			}
			if (type === "list_sessions") return { sessions: [] };
			if (type === "open_session") {
				state.sessionPath = String(params.sessionPath);
				state.current = state.ids.shift() ?? "rpc-extra";
				return { sessionId: state.current, state: { sessionId: `native-${state.current}`, isStreaming: false, pendingQuestions: [] } };
			}
			if (type === "get_entries") return { entries: [], leafId: null };
			if (type === "get_commands") return { commands: state.commands };
			if (type === "get_available_models") return { models: [] };
			if (type === "get_state") {
				const during = state.duringState;
				state.duringState = null;
				during?.();
				if (state.stateError) throw state.stateError;
				return { sessionId: `native-${state.current}`, sessionFile: state.sessionPath,
					isStreaming: false, isCompacting: false, isBashRunning: false, pendingMessageCount: 0,
					pendingQuestions: [], retryAttempt: 0, thinkingLevel: "high", autoCompactionEnabled: true, ...state.busy };
			}
			if (type === "extension_request") return { version: 1, status: "ready", reason: null,
				sessionId: `native-${state.current}`, sessionPath: state.sessionPath };
			if (type === "prompt") {
				if (state.promptGate) await state.promptGate;
				return { disposition: "started" };
			}
			if (type === "send_custom_message" && state.customGate) await state.customGate;
			if (type === "compact") return state.compact ? state.compact(params) : { summary: "fixture" };
			return {};
		},
	});
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "ko", ...extra },
		(event) => {
			events.push(event);
			for (const listener of [...listeners]) listener(event);
		});
	hub.attachOmo(rpc);
	const waitCall = (type: string, count: number) => calls.filter((call) => call.type === type).length >= count
		? Promise.resolve()
		: new Promise<void>((resolve) => waiters.push({ type, count, resolve }));
	const typed = (type: string) => events.filter((event) => event.type === type);
	const named = (type: string) => calls.filter((call) => call.type === type);
	const notices = (kind: string) => events.filter((event) => (event.type === "notice" || event.type === "error") && data(event).kind === kind);
	/** Resolves on the first event matching `match` from now on; rejects after 2 s so a missing event fails the guard. */
	const nextEvent = (match: (event: Envelope) => boolean) => new Promise<Envelope>((resolve, reject) => {
		const timer = setTimeout(() => {
			listeners.delete(listener);
			reject(new Error("fixture_event_timeout"));
		}, 2_000);
		const listener = (event: Envelope) => {
			if (!match(event)) return;
			clearTimeout(timer);
			listeners.delete(listener);
			resolve(event);
		};
		listeners.add(listener);
	});
	const compaction = (requestId: string, reason: string, outcome: "failed" | "completed" | "cancelled") => {
		hub.onEvent({ type: "compaction_start", sessionId: state.current, reason, requestId });
		if (outcome === "cancelled") return hub.onEvent({ type: "compaction_end", sessionId: state.current, reason, requestId, aborted: true });
		return hub.onEvent(outcome === "failed"
			? { type: "compaction_end", sessionId: state.current, reason, requestId, accepted: false, aborted: false,
				failure: { kind: "quota", provider: "fixture-provider", model: "fixture-model" },
				errorMessage: "Compaction failed; previous context retained" }
			: { type: "compaction_end", sessionId: state.current, reason, requestId, accepted: true, result: { summary: "fixture" } });
	};
	/** Captures gateway log lines (console.error) while `run` runs; operators read these lines in the gateway log. */
	const logged = async (run: () => Promise<void>) => {
		const lines: string[] = [];
		const original = console.error;
		console.error = (...parts: unknown[]) => { lines.push(parts.map(String).join(" ")); };
		try {
			await run();
		} finally {
			console.error = original;
		}
		return lines;
	};
	const receipt = (messageSeq: number) => store.securityReceipt({ kind: "message", conv: "main", messageSeq });
	const lastUser = () => store.lastSeq("main", "message.user");
	return { dir, store, events, calls, state, hub, waitCall, typed, named, notices, nextEvent, compaction, logged, receipt, lastUser, m };
}

/** The `/compact` messages a guard sent leave nothing for recovery: no unsent intent and no open main turn. */
function closed(t: ReturnType<typeof rigParts>): void {
	strictEqual(t.store.pendingMainUsers("main").length, 0);
	strictEqual(t.store.mainTurn("main"), null);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the parser takes /compact with optional instructions and nothing else", run: (m) => {
		strictEqual(m.compact.compactInstructions("/compact"), "");
		strictEqual(m.compact.compactInstructions("  /COMPACT  "), "");
		strictEqual(m.compact.compactInstructions("/compact  결정 사항 위주로 "), "결정 사항 위주로");
		strictEqual(m.compact.compactInstructions("/compact\n첫 줄\n둘째 줄"), "첫 줄\n둘째 줄");
		strictEqual(m.compact.compactInstructions("/compacts"), null);
		strictEqual(m.compact.compactInstructions("compact"), null);
		strictEqual(m.compact.compactInstructions("please /compact"), null);
	} },
	{ name: "/compact sends the engine compact RPC to the session, never a prompt, and closes its input", run: (m) => withHub(m, async (t) => {
		// Given: an idle main conversation.
		// When: the user sends /compact.
		await t.hub.sendText("main", " /compact ", SRC, "owner");
		// Then: one compact RPC reaches the conversation's session without instructions; the model gets no prompt.
		deepStrictEqual(t.named("compact").map((call) => call.params), [{ sessionId: "rpc-1" }]);
		strictEqual(t.named("prompt").length, 0);
		deepStrictEqual(t.store.recentEvents("main", 100).filter((event) => event.type === "message.user").map((event) => data(event as Envelope).text), ["/compact"]);
		closed(t);
		// A security hold that released this message sees it as sent.
		strictEqual(t.receipt(t.lastUser()), "sent");
		strictEqual(t.notices("compact-refused").length, 0);
		// A reconnect never replays it.
		await t.hub.onOmoStatus("disconnected");
		await t.hub.onOmoStatus("ready");
		strictEqual(t.named("prompt").length, 0);
		strictEqual(t.named("compact").length, 1);
	}) },
	{ name: "text after /compact becomes the summary's custom instructions", run: (m) => withHub(m, async (t) => {
		await t.hub.sendText("main", "/compact   결정 사항 위주로  ", SRC, "owner");
		deepStrictEqual(t.named("compact").map((call) => call.params), [{ sessionId: "rpc-1", customInstructions: "결정 사항 위주로" }]);
		strictEqual(t.named("prompt").length, 0);
	}) },
	{ name: "/compact with a quoted message stays ordinary input", run: (m) => withHub(m, async (t) => {
		const quoted = t.store.appendEvent("main", "message.final", { text: "earlier answer" });
		await t.hub.sendText("main", "/compact", SRC, "owner", [], [quoted.seq]);
		strictEqual(t.named("compact").length, 0);
		strictEqual(t.named("prompt").length, 1);
	}) },
	{ name: "/compact is refused while an answer runs and is never queued", run: (m) => withHub(m, async (t) => {
		// Given: the main agent is answering.
		await t.hub.commands("main");
		t.hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		const stateReads = t.named("get_state").length;
		// When: the user sends /compact.
		await t.hub.sendText("main", "/compact", SRC, "owner");
		// Then: a notice says why and what to do; nothing reaches the engine, now or after the answer ends.
		strictEqual(t.named("get_state").length, stateReads);
		strictEqual(t.receipt(t.lastUser()), null);
		const refused = t.notices("compact-refused");
		strictEqual(refused.length, 1);
		ok(String(data(refused[0]).message).includes("an answer is in progress"));
		strictEqual(data(refused[0]).level, "warning");
		closed(t);
		t.hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		await drain();
		strictEqual(t.named("compact").length, 0);
		strictEqual(t.named("prompt").length, 0);
	}) },
	{ name: "/compact is refused while a prompt is sent, unsent input waits or a work update wakes main", run: async (m) => {
		const answering = (t: ReturnType<typeof rigParts>) => {
			ok(String(data(t.notices("compact-refused").at(-1)).message).includes("an answer is in progress"));
			strictEqual(t.named("compact").length, 0);
		};
		await withHub(m, async (t) => {
			const gate = Promise.withResolvers<void>();
			t.state.promptGate = gate.promise;
			const entered = t.waitCall("prompt", 1);
			const sending = t.hub.sendText("main", "hello", SRC, "owner");
			await entered;
			await t.hub.sendText("main", "/compact", SRC, "owner");
			answering(t);
			gate.resolve();
			await sending;
		});
		await withHub(m, async (t) => {
			await t.hub.commands("main");
			t.store.acceptMainUser("main", { text: "unsent", src: SRC, trust: "owner" });
			await t.hub.sendText("main", "/compact", SRC, "owner");
			answering(t);
		});
		await withHub(m, async (t) => {
			await t.hub.commands("main");
			const gate = Promise.withResolvers<void>();
			t.state.customGate = gate.promise;
			const main = t.store.getConversation("main")?.threadId ?? "";
			const created = t.store.createWork({ ownerConv: "main", title: "work", goal: "goal", cwd: "/work", sessionPath: `${t.dir}/work.jsonl`,
				requestKey: "start-1", sourceSessionPath: main, payload: { instructions: "work" } });
			t.store.recordWorkUpdate(created.work.id, { sourceKey: "update-1", commandSeq: created.command.seq, kind: "progress", summary: "progress", details: null });
			const sending = t.waitCall("send_custom_message", 1);
			const wake = t.hub.notifyWorkUpdates("main");
			await sending;
			await t.hub.sendText("main", "/compact", SRC, "owner");
			answering(t);
			gate.resolve();
			await wake;
		});
	} },
	{ name: "/compact is refused without asking the engine while a session close is unconfirmed", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		t.store.appendEvent("main", "session.close.unknown", {});
		const stateReads = t.named("get_state").length;
		await t.hub.sendText("main", "/compact", SRC, "owner");
		ok(String(data(t.notices("compact-refused").at(-1)).message).includes("the session is being switched"));
		strictEqual(t.named("get_state").length, stateReads);
		strictEqual(t.named("compact").length, 0);
	}) },
	{ name: "/compact is refused when the engine state cannot be read or changes while it is read", run: async (m) => {
		await withHub(m, async (t) => {
			t.state.stateError = new Error("state unavailable");
			await t.hub.sendText("main", "/compact", SRC, "owner");
			ok(String(data(t.notices("compact-refused").at(-1)).message).includes("the engine is not connected"));
			strictEqual(t.named("compact").length, 0);
		});
		await withHub(m, async (t) => {
			await t.hub.commands("main");
			// Two failed summaries while the state is read open a fresh session.
			t.state.duringState = () => {
				t.compaction("auto-1", "threshold", "failed");
				t.compaction("auto-2", "threshold", "failed");
			};
			await t.hub.sendText("main", "/compact", SRC, "owner");
			strictEqual(t.typed("session.rotated").length, 1);
			ok(String(data(t.notices("compact-refused").at(-1)).message).includes("the session is being switched"));
			strictEqual(t.named("compact").length, 0);
		});
		await withHub(m, async (t) => {
			await t.hub.commands("main");
			t.state.duringState = () => {
				void t.hub.onOmoStatus("disconnected");
			};
			await t.hub.sendText("main", "/compact", SRC, "owner");
			ok(String(data(t.notices("compact-refused").at(-1)).message).includes("the engine is not connected"));
			strictEqual(t.named("compact").length, 0);
		});
	} },
	{ name: "/compact is refused while the engine compacts, retries or streams", run: (m) => withHub(m, async (t) => {
		const cases: [Record<string, unknown>, string][] = [
			[{ isCompacting: true }, "already being summarized"],
			[{ retryAttempt: 1 }, "being retried"],
			[{ isStreaming: true }, "an answer is in progress"],
			[{ isBashRunning: true }, "an answer is in progress"],
			[{ pendingMessageCount: 1 }, "an answer is in progress"],
		];
		for (const [busy, reason] of cases) {
			t.state.busy = busy;
			await t.hub.sendText("main", "/compact", SRC, "owner");
			ok(String(data(t.notices("compact-refused").at(-1)).message).includes(reason), JSON.stringify(busy));
		}
		strictEqual(t.notices("compact-refused").length, cases.length);
		strictEqual(t.named("compact").length, 0);
		closed(t);
		// An idle engine with auto compaction off still takes a manual summary.
		t.state.busy = { autoCompactionEnabled: false };
		await t.hub.sendText("main", "/compact", SRC, "owner");
		strictEqual(t.named("compact").length, 1);
	}) },
	{ name: "a second /compact is refused until the first RPC answers", run: (m) => withHub(m, async (t) => {
		const gate = Promise.withResolvers<unknown>();
		t.state.compact = () => gate.promise;
		await t.hub.sendText("main", "/compact", SRC, "owner");
		await t.hub.sendText("main", "/compact", SRC, "owner");
		strictEqual(t.named("compact").length, 1);
		ok(String(data(t.notices("compact-refused").at(-1)).message).includes("already being summarized"));
		gate.resolve({ summary: "fixture" });
		await drain();
		t.state.compact = null;
		await t.hub.sendText("main", "/compact", SRC, "owner");
		strictEqual(t.named("compact").length, 2);
		strictEqual(t.notices("compact-refused").length, 1);
		closed(t);
	}) },
	{ name: "/compact is refused while the session is being replaced", run: (m) => withHub(m, async (t) => {
		// Given: a manual rotation is reading engine state.
		await t.hub.commands("main");
		let sent: Promise<void> | null = null;
		t.state.duringState = () => {
			sent = t.hub.sendText("main", "/compact", SRC, "owner");
		};
		// When: /compact arrives during the rotation.
		await t.hub.rotateSession("main", "manual");
		await sent;
		// Then: it is refused with the session reason, the replacement still completes and no session gets a compact.
		ok(sent !== null);
		ok(String(data(t.notices("compact-refused").at(-1)).message).includes("the session is being switched"));
		deepStrictEqual(t.typed("session.rotated").map((event) => data(event).reason), ["manual"]);
		strictEqual(t.named("compact").length, 0);
		closed(t);
	}) },
	{ name: "/compact is refused while the engine is disconnected", run: (m) => withHub(m, async (t) => {
		await t.hub.onOmoStatus("disconnected");
		await t.hub.sendText("main", "/compact", SRC, "owner");
		ok(String(data(t.notices("compact-refused").at(-1)).message).includes("the engine is not connected"));
		await t.hub.onOmoStatus("ready");
		strictEqual(t.named("compact").length, 0);
		strictEqual(t.named("prompt").length, 0);
		closed(t);
	}) },
	{ name: "failed manual summaries do not count toward the fresh session after two failures", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		t.compaction("auto-cancelled", "threshold", "cancelled");
		t.compaction("manual-1", "manual", "failed");
		t.compaction("manual-2", "manual", "failed");
		t.compaction("auto-1", "threshold", "failed");
		strictEqual(t.typed("session.rotated").length, 0);
		deepStrictEqual(t.typed("session.compaction").map((event) => data(event).reason ?? null),
			[null, null, "manual", "manual", "manual", "manual", null, null]);
		// The manual failures still show the usual failure notice.
		strictEqual(t.notices("compaction-failed").length, 3);
		t.compaction("auto-2", "threshold", "failed");
		deepStrictEqual(t.typed("session.rotated").map((event) => data(event).reason), ["compaction_failed"]);
	}) },
	{ name: "a completed manual summary resets the failure count", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		t.compaction("auto-1", "threshold", "failed");
		t.compaction("manual-1", "manual", "completed");
		t.compaction("auto-2", "threshold", "failed");
		strictEqual(t.typed("session.rotated").length, 0);
		strictEqual(t.notices("compaction-completed").length, 1);
	}) },
	{ name: "an engine refusal that no compaction event reported shows one failure and one log line", run: (m) => withHub(m, async (t) => {
		const lines = await t.logged(async () => {
			for (const message of ["No model selected", ""]) {
				t.state.compact = () => Promise.reject(new Error(message));
				const failed = t.nextEvent((event) => event.type === "error");
				await t.hub.sendText("main", "/compact", SRC, "owner");
				const error = await failed;
				deepStrictEqual({ kind: data(error).kind, action: data(error).action }, { kind: "compaction-failed", action: "retry" });
				strictEqual(data(error).message, "Could not summarize the conversation. The earlier content was kept. Fix the cause, then try again.");
				await drain();
			}
		});
		// Earlier guards' fire-and-forget bug 223 log lines may land in this window; only /compact lines are compared.
		deepStrictEqual(lines.filter((line) => line.startsWith("manual")),
			['manual_compaction_failed {"error":"No model selected"}', 'manual_compaction_failed {"error":"unknown"}']);
		strictEqual(t.typed("error").length, 2);
		closed(t);
	}) },
	{ name: "a summary that started but never ended is reported once when the engine refuses", run: (m) => withHub(m, async (t) => {
		const gate = Promise.withResolvers<unknown>();
		t.state.compact = () => gate.promise;
		await t.hub.sendText("main", "/compact", SRC, "owner");
		t.hub.onEvent({ type: "compaction_start", sessionId: "rpc-1", reason: "manual", requestId: "manual-1" });
		const failed = t.nextEvent((event) => event.type === "error");
		gate.reject(new Error("engine stopped"));
		strictEqual(data(await failed).kind, "compaction-failed");
		await drain();
		strictEqual(t.typed("error").length, 1);
	}) },
	{ name: "a refusal that arrives after the session was replaced is not reported again", run: (m) => withHub(m, async (t) => {
		const gate = Promise.withResolvers<unknown>();
		t.state.compact = () => gate.promise;
		await t.hub.sendText("main", "/compact", SRC, "owner");
		await t.hub.rotateSession("main", "manual");
		strictEqual(t.typed("session.rotated").length, 1);
		gate.reject(new Error("session closed"));
		await drain();
		strictEqual(t.typed("error").length, 0);
	}) },
	{ name: "a started summary that fails is reported once, by its own terminal event", run: (m) => withHub(m, async (t) => {
		const gate = Promise.withResolvers<unknown>();
		t.state.compact = () => gate.promise;
		await t.hub.sendText("main", "/compact", SRC, "owner");
		t.compaction("manual-1", "manual", "failed");
		gate.reject(new Error("Compaction failed; previous context retained"));
		await drain();
		deepStrictEqual(t.typed("error").map((event) => data(event).kind), ["compaction-failed"]);
		ok(String(data(t.typed("error")[0]).message).startsWith("Could not summarize the conversation."));
		strictEqual(t.typed("session.rotated").length, 0);
	}) },
	{ name: "a security-held /compact ends its hold as unsent when refused and as sent when the RPC goes out", run: async (m) => {
		// Given: the security check holds every message; the hold keeps the released send (the MessageGuard boundary).
		const held: ((receipt: (ref: unknown) => void) => Promise<void>)[] = [];
		const guard = {
			existing: () => false,
			check: () => [{ rule: "fixture" }],
			hold: (_conv: string, _kind: string, _found: unknown, send: (receipt: (ref: unknown) => void) => Promise<void>) => { held.push(send); },
		} as unknown as NonNullable<import("../../src/hub.ts").HubOptions["guard"]>;
		const unsent = async (send: Promise<void>) => {
			let code: unknown = null;
			await send.catch((error: unknown) => { code = (error as { code?: unknown }).code; });
			strictEqual(code, "dispatch_failed");
		};
		await withHub(m, async (t) => {
			await t.hub.sendText("main", "/compact", SRC, "owner");
			strictEqual(held.length, 1);
			strictEqual(t.named("compact").length, 0);
			// When: the user sends it while an answer runs. Then: the hold ends as unsent.
			await t.hub.commands("main");
			t.hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
			await unsent(held[0]!(() => {}));
			t.hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
			await drain();
			// When: it is released during a session replacement. Then: the hold ends as unsent too.
			await t.hub.sendText("main", "/compact", SRC, "owner");
			let during: Promise<void> | null = null;
			t.state.duringState = () => { during = held[1]!(() => {}); };
			await t.hub.rotateSession("main", "manual");
			ok(during !== null);
			await unsent(during);
			// When: it is released while idle. Then: the RPC goes out and the send resolves.
			await t.hub.sendText("main", "/compact", SRC, "owner");
			await held[2]!(() => {});
			strictEqual(t.named("compact").length, 1);
			strictEqual(t.receipt(t.lastUser()), "sent");
		}, { guard });
	} },
	{ name: "the slash menu lists /compact once, even when the engine lists it too", run: (m) => withHub(m, async (t) => {
		t.state.commands = [{ name: "compact", source: "extension" }, { name: "status", source: "extension" }];
		const listed = await t.hub.commands("main");
		deepStrictEqual(listed.filter((command) => command.name === "compact"), [m.compact.COMPACT_COMMAND]);
		ok(listed.some((command) => command.name === "status"));
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")), store: await import(join(src, "store.ts")),
	approvals: await import(join(src, "approvals.ts")), client: await import(join(src, "omo/client.ts")),
	compact: await import(join(src, "compact.ts")),
});
