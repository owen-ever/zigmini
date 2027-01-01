import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ApprovalsModule from "../../src/approvals.ts";
import type * as HubModule from "../../src/hub.ts";
import type * as RouterModule from "../../src/omo/generations.ts";
import type * as StoreModule from "../../src/store.ts";
import type { OmoClientHandlers, OmoEvent, OmoStatus } from "../../src/omo/client.ts";
import type { Envelope } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 345 guard tests: during an update handoff the draining generation drops before the router releases its sessions.
// Recovery in that gap must not show "recovery failed" to the user; the session reopens on the active generation after
// the release, real recovery failures stay visible, and a drained generation that keeps reconnecting releases only once.
// They take the modules as parameters so the mutation run (test/mutation/generation-recovery.test.ts) can run them on
// mutated copies.

export interface Modules {
	readonly router: typeof RouterModule;
	readonly hub: typeof HubModule;
	readonly store: typeof StoreModule;
	readonly approvals: typeof ApprovalsModule;
}

/** Lets resolved promises and their continuations run; no wall-clock wait. */
async function flush(): Promise<void> {
	for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve));
}

type Listed = { sessionId: string; sessionPath: string };

/** One generation's OMO link. Like OmoClient, a command while the link is not open fails with omo_not_connected. */
class SlotClient {
	currentStatus: OmoStatus = "disconnected";
	readonly protocolInfo: unknown;
	readonly commands: [string, Record<string, unknown>][] = [];
	sessions: Listed[] = [];
	/** Each command of this type fails once with the error, in order. */
	failures = new Map<string, Error[]>();
	/** Bug 714: the next open_session answers without a session id. */
	noId = false;
	/** A command of this type waits until the test settles it. */
	hold: { type: string; settle?: (error: Error) => void } | null = null;
	private connected = false;
	private next = 1;
	constructor(readonly slot: string, private readonly handlers: OmoClientHandlers) {
		this.protocolInfo = { slot };
	}
	command<T>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		this.commands.push([type, params]);
		if (!this.connected) return Promise.reject(new Error("omo_not_connected"));
		const failure = this.failures.get(type)?.shift();
		if (failure) return Promise.reject(failure);
		if (this.hold?.type === type) {
			const hold = this.hold;
			return new Promise<T>((_resolve, reject) => { hold.settle = reject; });
		}
		return Promise.resolve(this.answer(type, params) as T);
	}
	private answer(type: string, params: Record<string, unknown>): unknown {
		if (type === "list_sessions") return { sessions: [...this.sessions] };
		if (type === "open_session") {
			if (this.noId) { this.noId = false; return { note: "no id" }; }
			const sessionId = `${this.slot}${this.next++}`;
			this.sessions.push({ sessionId, sessionPath: String(params.sessionPath) });
			return { sessionId, state: { sessionId: `native-${sessionId}`, isStreaming: false, pendingQuestions: [] } };
		}
		if (type === "get_entries") return { entries: [], leafId: null };
		if (type === "get_state") return { sessionId: "native", isStreaming: false, pendingQuestions: [], sessionFile: this.sessions.at(-1)?.sessionPath };
		return {};
	}
	opened(): string[] {
		return this.commands.filter(([type]) => type === "open_session").map(([, params]) => String(params.sessionPath));
	}
	send(): void {}
	resumeUi(): Promise<unknown> {
		return Promise.resolve();
	}
	start(): void {}
	stop(): void {}
	status(status: OmoStatus): void {
		this.connected = status === "ready";
		this.currentStatus = status;
		this.handlers.onStatus(status);
	}
	event(event: OmoEvent): void {
		this.handlers.onEvent(event);
	}
}

/** Two generations, slot a active; the liveness answer for a dropped generation is settled by the test. */
function routerHarness(router: typeof RouterModule) {
	const clients = new Map<string, SlotClient>();
	const events: OmoEvent[] = [];
	const released: string[] = [];
	const logs: string[] = [];
	const liveness: { answer: (value: RouterModule.SlotLiveness) => void }[] = [];
	const r = new router.GenerationRouter([{ slot: "a", url: "ws://127.0.0.1:18990" }, { slot: "b", url: "ws://127.0.0.1:18991" }], "a", {
		connect: (endpoint, handlers) => {
			const client = new SlotClient(endpoint.slot, handlers);
			clients.set(endpoint.slot, client);
			return client;
		},
		liveness: () => new Promise<RouterModule.SlotLiveness>((answer) => liveness.push({ answer })),
		log: (line) => logs.push(line),
		now: () => 0,
		wait: () => Promise.reject(new Error("no open retry expected")),
	}, {
		onEvent: (event) => events.push(event),
		onStatus: () => {},
		onReleased: (slot) => released.push(slot),
	});
	return { r, a: () => clients.get("a")!, b: () => clients.get("b")!, events, released, logs, liveness };
}

/** Both slots ready, one session opened on slot a, then slot b promoted: slot a is the draining generation. */
async function draining(router: typeof RouterModule) {
	const h = routerHarness(router);
	h.b().status("ready");
	h.a().status("ready");
	await flush();
	await h.r.command("open_session", { sessionPath: "/s/main.jsonl" });
	await h.r.promote("b");
	return h;
}

function holdNext(client: SlotClient, type: string): { type: string; settle?: (error: Error) => void } {
	const hold = { type };
	client.hold = hold;
	return hold;
}

function unavailable(router: typeof RouterModule, slot: string) {
	return (error: unknown) => error instanceof router.GenerationUnavailableError && error.slot === slot && error.message === "omo_not_connected";
}

const stt = { name: "fake", transcribe: async () => "" };
const src = { channel: "web" as const, adapter: "test" };

/** A real Hub on a real GenerationRouter over two fake generations, wired as src/main.ts wires them. */
async function hubHarness(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-bug345-"));
	const envelopes: Envelope[] = [];
	const h = routerHarness(m.router);
	const hub = new m.hub.Hub(new m.store.Store(dir), new m.approvals.DialogGate(60_000), stt,
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, (e) => envelopes.push(e));
	const clients = new Map<string, SlotClient>();
	let recovery: Promise<number> | undefined;
	const r = new m.router.GenerationRouter([{ slot: "a", url: "ws://127.0.0.1:18990" }, { slot: "b", url: "ws://127.0.0.1:18991" }], "a", {
		connect: (endpoint, handlers) => {
			const client = new SlotClient(endpoint.slot, handlers);
			clients.set(endpoint.slot, client);
			return client;
		},
		liveness: () => new Promise<RouterModule.SlotLiveness>((answer) => h.liveness.push({ answer })),
		log: (line) => h.logs.push(line),
		now: () => 0,
		wait: () => Promise.reject(new Error("no open retry expected")),
	}, {
		onEvent: (event) => { void Promise.resolve(hub.onEvent(event)); },
		onStatus: (status, detail) => { recovery = hub.onOmoStatus(status, detail); },
		onReleased: (slot) => h.released.push(slot),
	});
	hub.attachOmo(r as never);
	const a = () => clients.get("a")!;
	const b = () => clients.get("b")!;
	a().status("ready");
	b().status("ready");
	await flush();
	const errors = () => envelopes.filter((envelope) => envelope.type === "error");
	return { hub, r, a, b, h, envelopes, errors, recovery: () => recovery!, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug345-recovery-in-the-handoff-gap-shows-no-error-and-reopens-main-on-the-active-generation", run: async (m) => {
		const t = await hubHarness(m);
		try {
			await t.hub.sendText("main", "hello", src, "owner");
			const path = t.a().opened()[0];
			ok(path, "main opened on slot a first");
			const mainSession = String(t.a().commands.find(([type]) => type === "prompt")?.[1].sessionId);
			strictEqual(t.r.ownerOf(mainSession), "a");
			await t.r.promote("b");
			// The draining generation drops; its liveness answer (and so the release) is still pending.
			t.a().status("disconnected");
			await flush();
			strictEqual(t.h.liveness.length, 1);
			await t.hub.recover();
			deepStrictEqual(t.errors(), [], "no recovery error in the gap before the release");
			strictEqual(t.hub.finishActivityRecovery(await t.recovery()), true, "waiting for the release is not a failed recovery");
			deepStrictEqual(t.b().opened(), [], "main is not opened on the active generation while the old one owns it");
			t.h.liveness[0]!.answer("exited");
			await flush();
			deepStrictEqual(t.h.released, ["a"]);
			strictEqual(t.r.ownerOf(mainSession), undefined);
			// src/main.ts releaseRecovery runs recover() again on onReleased.
			await t.hub.recover();
			deepStrictEqual(t.b().opened(), [path], "main reopens on the active generation with the same session file");
			const reopened = t.b().sessions.find((session) => session.sessionPath === path)!.sessionId;
			strictEqual(t.r.ownerOf(reopened), "b");
			deepStrictEqual(t.errors(), []);
		} finally {
			t.r.stop();
			t.cleanup();
		}
	} },
	{ name: "bug345-a-failure-on-the-active-generation-still-shows-recovery-failed", run: async (m) => {
		const t = await hubHarness(m);
		try {
			await t.hub.sendText("main", "hello", src, "owner");
			const mainSession = String(t.a().commands.find(([type]) => type === "prompt")?.[1].sessionId);
			strictEqual(t.r.ownerOf(mainSession), "a");
			const failure = new Error("host_memory_pressure");
			for (const type of ["get_state", "get_entries", "extension_request", "prompt"]) t.a().failures.set(type, [failure]);
			await t.hub.recover();
			const messages = t.errors().map((envelope) => String((envelope.data as { message?: unknown }).message));
			strictEqual(messages.length, 1, `one recovery error: ${JSON.stringify(messages)}`);
			ok(messages[0]!.includes("host_memory_pressure"));
			strictEqual(t.hub.finishActivityRecovery(await t.recovery()), false, "the failed recovery keeps activity recovery open");
			strictEqual(t.envelopes.find((envelope) => envelope.type === "error")?.conv, "main");
		} finally {
			t.r.stop();
			t.cleanup();
		}
	} },
	{ name: "bug345-a-command-for-a-dropped-draining-generation-is-refused-without-reaching-it", run: async ({ router }) => {
		const h = await draining(router);
		h.a().status("disconnected");
		const before = h.a().commands.length;
		await rejects(h.r.command("get_state", { sessionId: "a1" }), unavailable(router, "a"));
		await rejects(h.r.command("open_session", { sessionPath: "/s/main.jsonl" }), unavailable(router, "a"));
		strictEqual(h.a().commands.length, before, "nothing is sent to the dropped generation");
		deepStrictEqual(h.b().opened(), [], "the file is not opened on the active generation while slot a owns it");
		strictEqual(h.r.ownerOf("a1"), "a");
		h.a().status("connecting");
		await rejects(h.r.command("prompt", { sessionId: "a1" }), unavailable(router, "a"));
		strictEqual(h.a().commands.length, before);
	} },
	{ name: "bug345-only-the-draining-generation-turns-a-lost-link-into-unavailable", run: async ({ router }) => {
		const h = await draining(router);
		const first = holdNext(h.a(), "get_state");
		const inFlight = h.r.command("get_state", { sessionId: "a1" });
		first.settle!(new Error("omo_disconnected"));
		await rejects(inFlight, unavailable(router, "a"));
		const second = holdNext(h.a(), "prompt");
		const notConnected = h.r.command("prompt", { sessionId: "a1" });
		second.settle!(new Error("omo_not_connected"));
		await rejects(notConnected, unavailable(router, "a"));
		const other = new Error("session_not_found");
		h.a().failures.set("get_state", [other]);
		await rejects(h.r.command("get_state", { sessionId: "a1" }), (error) => error === other);
		// The active generation's errors are never rewritten.
		await h.r.command("open_session", { sessionPath: "/s/work.jsonl" });
		const onActive = holdNext(h.b(), "get_state");
		const active = h.r.command("get_state", { sessionId: "b1" });
		const lost = new Error("omo_disconnected");
		onActive.settle!(lost);
		await rejects(active, (error) => error === lost && !(error instanceof router.GenerationUnavailableError));
		h.b().status("disconnected");
		await rejects(h.r.command("get_state", { sessionId: "b1" }), (error) => error instanceof Error && error.message === "omo_not_connected" &&
			!(error instanceof router.GenerationUnavailableError));
		strictEqual(h.b().commands.at(-1)?.[0], "get_state", "a command for the active generation still reaches its client");
	} },
	{ name: "bug345-a-refused-generation-reports-released-once-when-its-omo-exits-and-not-on-each-reconnect", run: async ({ router }) => {
		const h = await draining(router);
		h.a().status("disconnected");
		await rejects(h.r.command("get_state", { sessionId: "a1" }), unavailable(router, "a"));
		strictEqual(h.r.stepHandoff, false, "this engine cannot hand over a session");
		h.liveness[0]!.answer("exited");
		await flush();
		strictEqual(h.r.stepHandoff, true, "bug 1017: an engine that ended has none to hand over");
		deepStrictEqual(h.events, [{ type: "session_closed", sessionId: "a1", reason: "generation_ended", synthetic: true, cutByUpdate: true }]);
		deepStrictEqual(h.released, ["a"]);
		strictEqual(h.logs.filter((line) => line.includes("slot a OMO has exited")).length, 1);
		// The drained generation's client keeps trying to reconnect; each try ends disconnected and asks liveness again.
		for (let attempt = 0; attempt < 3; attempt++) {
			h.a().status("connecting");
			h.a().status("disconnected");
			await flush();
			h.liveness.at(-1)!.answer("exited");
			await flush();
		}
		deepStrictEqual(h.released, ["a"], "an exited generation that owns nothing is not released again");
		strictEqual(h.events.length, 1);
		strictEqual(h.logs.filter((line) => line.includes("slot a OMO has exited")).length, 1);
		strictEqual((await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/main.jsonl" })).sessionId, "b1");
	} },
	{ name: "bug345-a-refused-generation-that-owns-nothing-still-reports-released-when-its-omo-exits", run: async ({ router }) => {
		const h = await draining(router);
		h.a().status("disconnected");
		await rejects(h.r.command("get_state", { sessionId: "a1" }), unavailable(router, "a"));
		// The session ends on its own before the liveness answer; the refused caller still needs one retry signal.
		h.a().event({ type: "session_closed", sessionId: "a1", reason: "handoff_parked" });
		deepStrictEqual(h.released, ["a"]);
		h.liveness[0]!.answer("exited");
		await flush();
		deepStrictEqual(h.released, ["a", "a"]);
		strictEqual(h.logs.filter((line) => line.includes("slot a OMO has exited")).length, 1);
		const quiet = await draining(router);
		quiet.a().event({ type: "session_closed", sessionId: "a1", reason: "handoff_parked" });
		quiet.a().status("disconnected");
		quiet.liveness[0]!.answer("exited");
		await flush();
		deepStrictEqual(quiet.released, ["a"], "only the park reported a release");
		deepStrictEqual(quiet.logs.filter((line) => line.includes("OMO has exited")), []);
		quiet.r.removeSlot("a");
		deepStrictEqual(quiet.released, ["a"], "removing a generation that owns nothing releases nothing");
		const owning = await draining(router);
		owning.a().status("disconnected");
		owning.liveness[0]!.answer("exited");
		await flush();
		deepStrictEqual(owning.events, [{ type: "session_closed", sessionId: "a1", reason: "generation_ended", synthetic: true, cutByUpdate: true }],
			"an exited generation that still owns a session releases it without any refusal");
		deepStrictEqual(owning.released, ["a"]);
	} },
	{ name: "bug345-a-refused-generation-that-comes-back-reports-released-so-recovery-runs-again", run: async ({ router }) => {
		const h = await draining(router);
		h.a().status("disconnected");
		await rejects(h.r.command("get_state", { sessionId: "a1" }), unavailable(router, "a"));
		h.liveness[0]!.answer("running");
		await flush();
		deepStrictEqual(h.released, []);
		h.a().status("ready");
		await flush();
		deepStrictEqual(h.events, [], "it still lists the session, so nothing is parked");
		deepStrictEqual(h.released, ["a"], "the refused caller is told to try again");
		strictEqual(h.r.ownerOf("a1"), "a");
		deepStrictEqual(await h.r.command("get_state", { sessionId: "a1" }), {
			sessionId: "native", isStreaming: false, pendingQuestions: [], sessionFile: "/s/main.jsonl" });
		h.a().status("disconnected");
		h.liveness[1]!.answer("running");
		await flush();
		h.a().status("ready");
		await flush();
		deepStrictEqual(h.released, ["a"], "a return without a refusal reports nothing");
		h.a().status("disconnected");
		h.liveness[2]!.answer("running");
		await flush();
		h.a().sessions = [];
		h.a().status("ready");
		await flush();
		deepStrictEqual(h.events, [{ type: "session_parked", sessionId: "a1", reason: "handoff_parked", synthetic: true }]);
		deepStrictEqual(h.released, ["a", "a"], "a return that no longer lists its one session releases it");
	} },
	{ name: "bug345-a-late-exit-answer-for-a-replaced-generation-releases-nothing", run: async ({ router }) => {
		const h = await draining(router);
		h.a().status("disconnected");
		h.r.removeSlot("a");
		deepStrictEqual(h.released, ["a"]);
		h.r.addSlot({ slot: "a", url: "ws://127.0.0.1:18990" });
		h.a().status("ready");
		await flush();
		await h.r.promote("a");
		const fresh = await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/new.jsonl" });
		const events = h.events.length;
		h.liveness[0]!.answer("exited");
		await flush();
		strictEqual(h.events.length, events, "the answer belongs only to the removed generation");
		strictEqual(h.r.ownerOf(fresh.sessionId), "a");
		deepStrictEqual(h.released, ["a"]);
	} },
	{ name: "bug345-a-removed-generation-that-refused-a-command-reports-released", run: async ({ router }) => {
		const h = await draining(router);
		h.a().event({ type: "session_closed", sessionId: "a1", reason: "handoff_parked" });
		deepStrictEqual(h.released, ["a"]);
		h.a().status("disconnected");
		await h.r.command("open_session", { sessionPath: "/s/other.jsonl" });
		h.r.removeSlot("a");
		deepStrictEqual(h.released, ["a"]);
		const r = await draining(router);
		r.a().status("disconnected");
		await rejects(r.r.command("get_state", { sessionId: "a1" }), unavailable(router, "a"));
		r.a().event({ type: "session_closed", sessionId: "a1", reason: "handoff_parked" });
		r.r.removeSlot("a");
		deepStrictEqual(r.released, ["a", "a"]);
	} },
	{ name: "bug714-an-open-answer-without-a-session-id-is-passed-on-and-names-no-session", run: async ({ router }) => {
		const h = routerHarness(router);
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		h.a().noId = true;
		deepStrictEqual(await h.r.command("open_session", { sessionPath: "/s/odd.jsonl" }), { note: "no id" });
		deepStrictEqual(h.r.slots().map((view) => view.sessions), [0, 0]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/omo/generations.ts", anchor: "\tprivate forward<T>(" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate refuse(gen: Generation)" },
	{ file: "src/omo/generations.ts", anchor: "function lostLink(" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate release(gen: Generation" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate owns(slot: RuntimeSlot)" },
	{ file: "src/omo/generations.ts", anchor: "const retry = gen.refused;", lines: 3 },
	{ file: "src/omo/generations.ts", anchor: "if (status === \"disconnected\") {", lines: 8 },
	{ file: "src/omo/generations.ts", anchor: "\tcommand<T = unknown>(type: string, params" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate async open(params" },
	{ file: "src/hub.ts", anchor: "if (error instanceof GenerationUnavailableError) {", lines: 4 },
	{ file: "src/hub.ts", anchor: "say(HUB_TEXT.recoveryFailed, {", lines: 1 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	router: await import(join(src, "omo", "generations.ts")) as Modules["router"],
	hub: await import(join(src, "hub.ts")) as Modules["hub"],
	store: await import(join(src, "store.ts")) as Modules["store"],
	approvals: await import(join(src, "approvals.ts")) as Modules["approvals"],
});
