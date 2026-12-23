import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { DecisionService } from "../../src/decisions.ts";
import type { SttProvider } from "../../src/adapters/voice/stt.ts";
import type { CollaborationLifecycle } from "../../src/agent/collaboration-session.ts";
import { Hub } from "../../src/hub.ts";
import { type OmoClient, OmoCommandError } from "../../src/omo/client.ts";
import { PAGE_BYTES } from "../../src/omo/session-entries.ts";
import type { Envelope } from "../../src/protocol.ts";
import { type LedgerEntryInput, Store } from "../../src/store.ts";

const PATH = "/sessions/zgw-main.jsonl";
const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

function newStore(): Store {
	const dir = mkdtempSync(join(tmpdir(), "zgw-ledger-"));
	const store = new Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", PATH);
	cleanups.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
	return store;
}

function entry(entryId: string, parentId: string | null, patch: Partial<LedgerEntryInput> = {}): LedgerEntryInput {
	return {
		entryId, parentId, type: "message", ts: null, role: "assistant", stopReason: null, customType: null,
		clientInputId: null, notificationId: null, text: null, data: null, ...patch,
	};
}

test("a since read appends in order, a re-sent entry keeps its first order, and an empty read still moves the leaf", () => {
	const store = newStore();
	store.rebuildLedger("main", PATH, "d1", [entry("a", null), entry("b", "a")], "b");
	expect(store.appendLedger("main", { sessionPath: PATH, durableId: "d1", lastEntryId: "b" }, [entry("b", "a"), entry("c", "b")], "c")).toBe(true);
	expect(["a", "b", "c"].map((id) => store.ledgerEntry(PATH, id)?.ord)).toEqual([1, 2, 3]);
	expect(store.getLedger("main")).toMatchObject({ lastEntryId: "c", lastOrd: 3, leafId: "c" });
	// Navigating the tree moves the leaf without appending anything.
	expect(store.appendLedger("main", { sessionPath: PATH, durableId: "d1", lastEntryId: "c" }, [], "a")).toBe(true);
	expect(store.getLedger("main")).toMatchObject({ lastEntryId: "c", lastOrd: 3, leafId: "a" });
});

test("a read issued against an older cursor or another session file writes nothing", () => {
	const store = newStore();
	store.rebuildLedger("main", PATH, "d1", [entry("a", null), entry("b", "a")], "b");
	expect(store.appendLedger("main", { sessionPath: PATH, durableId: "d1", lastEntryId: "a" }, [entry("c", "b")], "c")).toBe(false);
	expect(store.appendLedger("main", { sessionPath: PATH, durableId: "d2", lastEntryId: "b" }, [entry("c", "b")], "c")).toBe(false);
	expect(store.ledgerEntry(PATH, "c")).toBeNull();
	expect(store.getLedger("main")).toMatchObject({ lastEntryId: "b", leafId: "b" });
});

test("a rebuild keeps exactly the full read, and applied marks survive only for the same session identity", () => {
	const store = newStore();
	const report = (id: string, parentId: string | null) => entry(id, parentId, { type: "custom", role: null, customType: "zgw.work_report", data: "{}" });
	store.rebuildLedger("main", PATH, "d1", [entry("a", null), report("b", "a")], "b");
	store.markLedgerApplied(PATH, "b");
	store.rebuildLedger("main", PATH, "d1", [report("b", null), entry("x", "b")], "x");
	expect(store.ledgerEntry(PATH, "a")).toBeNull();
	expect(store.ledgerEntry(PATH, "b")).toMatchObject({ ord: 1 });
	expect(store.ledgerEntry(PATH, "b")?.appliedAt).not.toBeNull();
	expect(store.ledgerEntry(PATH, "x")).toMatchObject({ ord: 2 });
	store.rebuildLedger("main", PATH, "d2", [report("b", null)], "b");
	expect(store.ledgerEntry(PATH, "b")?.appliedAt).toBeNull();
	expect(store.ledgerEntry(PATH, "x")).toBeNull();
});

test("an entry is recorded as applied only together with a transition that commits", () => {
	const store = newStore();
	store.rebuildLedger("main", PATH, "d1", [entry("b", null, { type: "custom", role: null, customType: "zgw.work_report", data: "{}" })], "b");
	expect(() => store.applyLedgerEntry(PATH, "b", () => {
		store.appendEvent("main", "probe", {});
		throw new Error("invalid_decision");
	})).toThrow("invalid_decision");
	expect(store.lastSeq("main", "probe")).toBe(0);
	expect(store.unappliedLedgerCustom(PATH, ["zgw.work_report"])).toHaveLength(1);
	store.applyLedgerEntry(PATH, "b", () => store.appendEvent("main", "probe", {}));
	expect(store.lastSeq("main", "probe")).toBeGreaterThan(0);
	expect(store.unappliedLedgerCustom(PATH, ["zgw.work_report"])).toHaveLength(0);
});

test("the active path is unknown on a missing parent or a cycle, and an abandoned branch leaves its entries off the path", () => {
	const store = newStore();
	store.rebuildLedger("main", PATH, "d1", [
		entry("a", null), entry("b", "a"), entry("c", "b", { role: "user" }), entry("d", "c", { stopReason: "stop" }),
		entry("e", "b", { text: "other branch" }),
	], "e");
	const anchor = store.ledgerEntry(PATH, "c");
	const path = store.ledgerPath(PATH, "e", (candidate) => candidate.ord <= (anchor?.ord ?? 0));
	expect(path?.entries.map((candidate) => candidate.entryId)).toEqual(["b", "e"]);
	store.rebuildLedger("main", PATH, "d1", [entry("a", null), entry("c", "missing")], "c");
	expect(store.ledgerPath(PATH, "c", () => false)).toBeNull();
	store.rebuildLedger("main", PATH, "d1", [entry("a", "b"), entry("b", "a")], "b");
	expect(store.ledgerPath(PATH, "b", () => false)).toBeNull();
});

/** Real omo links each appended entry to the previous one and answers `since` strictly after that id. */
class LedgerOmo {
	readonly calls: { type: string; params: Record<string, unknown> }[] = [];
	entries: Record<string, unknown>[] = [];
	gate: Promise<void> | null = null;
	durableId = "native-1";
	promptDisposition = "started";
	private opened = 0;
	/** The engine reports that it keeps the gateway's input id on the user entry (the collaboration bind runs only then). */
	identity = false;
	/** The most bytes one answer carries (the engine's bound is 48 MiB). */
	budget = Number.POSITIVE_INFINITY;
	/** Runs once an answer is built, before it returns (for example to append an entry while pages are read). */
	afterRead: (() => void) | null = null;
	private readonly sizes = new Map<unknown, number>();
	private size(item: Record<string, unknown>): number {
		let bytes = this.sizes.get(item.id);
		if (bytes === undefined) { bytes = Buffer.byteLength(JSON.stringify(item)) + 1; this.sizes.set(item.id, bytes); }
		return bytes;
	}
	private readonly reads: (() => void)[] = [];
	nextRead(): Promise<void> {
		return new Promise((resolve) => this.reads.push(resolve));
	}
	historyReads(): { type: string; params: Record<string, unknown> }[] {
		return this.calls.filter((call) => call.type === "get_entries");
	}
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		this.calls.push({ type, params });
		if (type === "open_session") {
			// As an engine host: each open of a session gets the next number.
			return { sessionId: `rpc-${++this.opened}`, state: { isStreaming: false, autoCompactionEnabled: true, pendingQuestions: [], sessionId: this.durableId,
				...(this.identity ? { clientInputIdentity: true } : {}) } };
		}
		if (type === "get_entries") {
			for (const resolve of this.reads.splice(0)) resolve();
			if (this.gate) await this.gate;
			const linked: Record<string, unknown>[] = this.entries.map((item, index) => ({ parentId: index === 0 ? null : this.entries[index - 1]?.id ?? null, ...item }));
			const leafId = (linked.at(-1)?.id as string | undefined) ?? null;
			const at = params.since === undefined ? -1 : linked.findIndex((item) => item.id === params.since);
			if (params.since !== undefined && at < 0) throw new OmoCommandError("get_entries", `Entry not found: ${String(params.since)}`);
			// Bug 714: as engine 5.1.79 answers (get-entries-command.js): a page of at most maxBytes, and no unpaged answer over the bound.
			const rest = linked.slice(at + 1);
			const paged = params.maxBytes !== undefined;
			const cap = Math.min(paged ? Number(params.maxBytes) : this.budget, this.budget);
			const page: Record<string, unknown>[] = [];
			let bytes = 0;
			for (const item of rest) {
				const size = this.size(item);
				if (page.length > 0 && bytes + size > cap) break;
				page.push(item);
				bytes += size;
			}
			const hasMore = page.length < rest.length;
			if (!paged && hasMore) throw new OmoCommandError("get_entries", `The session history is larger than one answer can carry (${this.budget} bytes). Read it in pages: pass limit or maxBytes, then since: nextSince until hasMore is false.`);
			this.afterRead?.();
			return { entries: page, leafId, ...(paged ? { hasMore } : {}), ...(hasMore ? { nextSince: page.at(-1)?.id } : {}) };
		}
		if (type === "prompt") {
			this.entries.push({ type: "message", id: `user-${this.calls.length}`, message: { role: "user", content: params.message } });
			return { disposition: this.promptDisposition };
		}
		if (type === "get_state") return { isStreaming: false, ordered: [] };
		if (type === "list_sessions") return { sessions: [] };
		return {};
	}
	send(): void {}
}

const stt: SttProvider = { name: "fake", transcribe: async () => "" };
const message = (id: string, role: string, text: string, stopReason?: string, extra: Record<string, unknown> = {}) =>
	({ type: "message", id, ...extra, message: { role, content: [{ type: "text", text }], ...(stopReason ? { stopReason } : {}) } });

async function hubWith(omo: LedgerOmo, options: { workNotificationAckMs?: number; decisions?: boolean; seed?: (store: Store) => void } = {}) {
	const { workNotificationAckMs } = options;
	const store = newStore();
	options.seed?.(store);
	const events: Envelope[] = [];
	const listeners = new Set<(event: Envelope) => void>();
	const hub = new Hub(store, new DialogGate(60_000), stt,
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", workNotificationAckMs },
		(event) => { events.push(event); for (const listener of listeners) listener(event); });
	if (options.decisions) {
		const decisions = new DecisionService(store, {
			liveBinding: () => undefined, sendLive: () => false,
			dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {},
		}, () => {});
		hub.attachDecisions(decisions);
		cleanups.unshift(() => decisions.stop());
	}
	hub.attachOmo(omo as unknown as OmoClient);
	await hub.onOmoStatus("ready");
	const emitted = (predicate: (event: Envelope) => boolean) => new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => { listeners.delete(listener); reject(new Error("missing event")); }, 2000);
		const listener = (event: Envelope) => {
			if (!predicate(event)) return;
			clearTimeout(timer);
			listeners.delete(listener);
			resolve();
		};
		listeners.add(listener);
	});
	return { hub, store, events, emitted, listeners };
}

test("reconciliations at one boundary share one history read; the first read is full and later ones incremental", async () => {
	const omo = new LedgerOmo();
	omo.entries = [message("e1", "user", "hi"), message("e2", "assistant", "hello", "stop")];
	const { hub, store } = await hubWith(omo);
	const release = Promise.withResolvers<void>();
	omo.gate = release.promise;
	const reading = omo.nextRead();
	const both = Promise.all([hub.reconcileDecisionMain("main"), hub.reconcileDecisionMain("main")]);
	await reading;
	release.resolve();
	await both;
	omo.gate = null;
	expect(omo.historyReads().map((call) => call.params)).toEqual([{ sessionId: "rpc-1", maxBytes: PAGE_BYTES }]);
	expect(store.getLedger("main")).toMatchObject({ lastEntryId: "e2", leafId: "e2", durableId: "native-1" });
	await hub.reconcileDecisionMain("main");
	expect(omo.historyReads().map((call) => call.params.since)).toEqual([undefined, "e2"]);
});

test("a lost cursor rebuilds the evidence from one full read instead of keeping entries the session no longer has", async () => {
	const omo = new LedgerOmo();
	omo.entries = [message("e1", "user", "hi"), message("e2", "assistant", "hello", "stop")];
	const { hub, store } = await hubWith(omo);
	await hub.reconcileDecisionMain("main");
	omo.entries = [message("x1", "user", "rewritten"), message("x2", "assistant", "again", "stop")];
	await hub.reconcileDecisionMain("main");
	expect(omo.historyReads().map((call) => call.params.since)).toEqual([undefined, "e2", undefined]);
	expect(store.ledgerEntry(PATH, "e1")).toBeNull();
	expect(store.ledgerEntry(PATH, "x1")).toMatchObject({ ord: 1, text: "rewritten" });
	expect(store.getLedger("main")).toMatchObject({ lastEntryId: "x2", lastOrd: 2 });
});

const MIB = 1024 * 1024;
const FILL = "x".repeat(MIB - 256);
/** `count` one-MiB entries that hold no ledger text, with ids `${prefix}-0` …. */
const filler = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => ({ type: "custom", id: `${prefix}-${i}`, customType: "public-fixture", data: FILL }));

test("bug 714: a lost cursor on a history over the engine's one-answer bound rebuilds in pages", async () => {
	const omo = new LedgerOmo();
	omo.budget = 48 * MIB;
	omo.entries = [message("e1", "user", "hi"), message("e2", "assistant", "hello", "stop")];
	const { hub, store } = await hubWith(omo);
	await hub.reconcileDecisionMain("main");
	omo.entries = [...filler("big", 50), message("x1", "user", "rewritten"), message("x2", "assistant", "again", "stop")];
	await hub.reconcileDecisionMain("main");
	const reads = omo.historyReads().slice(1);
	expect(reads[0]?.params.since).toBe("e2");
	expect(reads.length).toBeGreaterThan(12);
	expect(reads.every((call) => call.params.maxBytes === PAGE_BYTES)).toBe(true);
	expect(store.ledgerEntry(PATH, "e1")).toBeNull();
	expect(store.ledgerEntry(PATH, "x1")).toMatchObject({ ord: 51, text: "rewritten" });
	expect(store.getLedger("main")).toMatchObject({ lastEntryId: "x2", lastOrd: 52, leafId: "x2" });
});

test("bug 714: an entry appended while the pages of a rebuild are read is stored once, after the others", async () => {
	const omo = new LedgerOmo();
	omo.budget = 48 * MIB;
	omo.entries = [...filler("big", 50), message("x1", "user", "hi"), message("x2", "assistant", "hello", "stop")];
	const { hub, store } = await hubWith(omo);
	omo.afterRead = () => {
		omo.afterRead = null;
		omo.entries.push(message("late", "assistant", "late", "stop"));
	};
	await hub.reconcileDecisionMain("main");
	expect(omo.historyReads().length).toBeGreaterThan(12);
	expect(store.ledgerEntry(PATH, "x2")).toMatchObject({ ord: 52 });
	expect(store.ledgerEntry(PATH, "late")).toMatchObject({ ord: 53, text: "late" });
	expect(store.getLedger("main")).toMatchObject({ lastEntryId: "late", lastOrd: 53, leafId: "late" });
});

test("bug 714: a since read whose new entries are over the bound reads in pages and does not rebuild", async () => {
	const omo = new LedgerOmo();
	omo.budget = 48 * MIB;
	omo.entries = [message("e1", "user", "hi"), message("e2", "assistant", "hello", "stop")];
	const { hub, store } = await hubWith(omo);
	await hub.reconcileDecisionMain("main");
	omo.entries.push(...filler("big", 50), message("e3", "assistant", "more", "stop"));
	await hub.reconcileDecisionMain("main");
	const reads = omo.historyReads().slice(1);
	expect(reads.length).toBeGreaterThan(12);
	expect(reads.every((call) => typeof call.params.since === "string" && call.params.maxBytes === PAGE_BYTES)).toBe(true);
	expect(store.ledgerEntry(PATH, "e1")).toMatchObject({ ord: 1 });
	expect(store.getLedger("main")).toMatchObject({ lastEntryId: "e3", lastOrd: 53, leafId: "e3" });
});

test("bug 714: a message whose session ends while its send waits is not sent to the old number; recovery sends it once", async () => {
	const omo = new LedgerOmo();
	omo.identity = true;
	const { hub } = await hubWith(omo);
	const waiting = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	let binds = 0;
	hub.attachCollaboration({ bind: async () => { if (++binds === 1) { waiting.resolve(); await release.promise; } }, retire: () => {} } as unknown as CollaborationLifecycle);
	const prompts = () => omo.calls.filter((call) => call.type === "prompt").map((call) => call.params.sessionId);
	const sending = hub.sendText("main", "hello", { channel: "web", adapter: "test" }, "owner");
	await waiting.promise;
	// An update closes the old engine's main while the send waits on the collaboration bind: rpc-1 is not main's number any more.
	await hub.onEvent({ type: "session_closed", sessionId: "rpc-1", reason: "host_shutdown" });
	release.resolve();
	await sending;
	expect(prompts()).toEqual([]);
	await hub.recover();
	expect(prompts()).toEqual(["rpc-2"]);
	await hub.recover();
	expect(prompts()).toEqual(["rpc-2"]);
});

test("a read that returns after the connection changed is discarded, not stored", async () => {
	const omo = new LedgerOmo();
	omo.entries = [message("e1", "user", "hi")];
	const { hub, store } = await hubWith(omo);
	const release = Promise.withResolvers<void>();
	omo.gate = release.promise;
	const reading = omo.nextRead();
	const reconciling = hub.reconcileDecisionMain("main");
	await reading;
	await hub.onOmoStatus("disconnected");
	release.resolve();
	await reconciling;
	expect(store.getLedger("main")).toBeNull();
});

test("a read that loses its timeout stores evidence, but only a later boundary consumes the input", async () => {
	const omo = new LedgerOmo();
	omo.promptDisposition = "queued";
	const { hub, store, emitted } = await hubWith(omo, { workNotificationAckMs: 20 });
	const release = Promise.withResolvers<void>();
	omo.gate = release.promise;
	const unknown = emitted((event) => event.type === "notice" && (event.data as { kind?: string }).kind === "user-input-consumption-unknown");
	await hub.sendText("main", "hello", { channel: "web", adapter: "test" }, "owner");
	await unknown;
	const input = store.mainTurn("main")?.inputs[0];
	expect(input).toBeDefined();
	release.resolve();
	omo.gate = null;
	// The decision reconciliation joins or follows the late read; it never consumes main input.
	await hub.reconcileDecisionMain("main");
	expect(store.getLedger("main")?.lastEntryId).toMatch(/^user-/);
	expect(input && store.mainInputConsumed(input)).toBe(false);
	await hub.recover();
	expect(input && store.mainInputConsumed(input)).toBe(true);
});

const WIRE = "ZGW_MAIN_INPUT {\"input_id\":\"in-1\"}\ndo it";
const seedUserInput = (store: Store) => {
	const user = store.appendEvent("main", "message.user", { text: "do it" });
	store.appendEvent("main", "main.input", {
		origin: "user", input_ref: { message_seq: user.seq }, session_path: PATH, handoff: null,
		input_id: "in-1", wire_message: WIRE, native_identity: false,
	});
};
const finals = (events: Envelope[]) => events.filter((event) => event.type === "message.final").map((event) => (event.data as { text: string }).text);
const completed = (events: Envelope[]) => events.some((event) => event.type === "turn.completed");

test("recovery consumes an input that reached omo but completes its turn only when the answer is on the active path", async () => {
	const history = [message("e1", "user", "older"), message("e2", "assistant", "older answer", "stop"),
		message("e3", "user", WIRE), message("e4", "assistant", "done", "stop")];
	const onPath = new LedgerOmo();
	onPath.entries = [...history];
	const linear = await hubWith(onPath, { seed: seedUserInput });
	expect(completed(linear.events)).toBe(true);
	expect(finals(linear.events)).toEqual(["done"]);

	const branched = new LedgerOmo();
	branched.entries = [...history, message("e5", "assistant", "edited", "stop", { parentId: "e2" })];
	const abandoned = await hubWith(branched, { seed: seedUserInput });
	const input = abandoned.store.mainTurn("main")?.inputs[0];
	expect(input && abandoned.store.mainInputConsumed(input)).toBe(true);
	expect(completed(abandoned.events)).toBe(false);
	expect(finals(abandoned.events)).toEqual([]);
});

test("recovery leaves the turn open when the answer's parent chain is incomplete", async () => {
	const omo = new LedgerOmo();
	omo.entries = [message("e1", "user", "older"), message("e3", "user", WIRE), message("e4", "assistant", "done", "stop", { parentId: "ghost" })];
	const { events, store } = await hubWith(omo, { seed: seedUserInput });
	const input = store.mainTurn("main")?.inputs[0];
	expect(input && store.mainInputConsumed(input)).toBe(true);
	expect(completed(events)).toBe(false);
});

for (const branch of [false, true]) {
	test(`a queued input's reconciliation ${branch ? "does not complete from an abandoned branch" : "completes from the active path"}`, async () => {
		const omo = new LedgerOmo();
		omo.promptDisposition = "queued";
		omo.entries = [message("e1", "user", "older"), message("e2", "assistant", "older answer", "stop")];
		const { hub, events, emitted } = await hubWith(omo, { workNotificationAckMs: 2000 });
		const release = Promise.withResolvers<void>();
		omo.gate = release.promise;
		const consumed = emitted((event) => event.type === "main.input.consumed");
		await hub.sendText("main", "hello", { channel: "web", adapter: "test" }, "owner");
		const userId = String(omo.entries.at(-1)?.id);
		omo.entries.push(message("done", "assistant", "done", "stop", { parentId: userId }));
		if (branch) omo.entries.push(message("alt", "assistant", "edited", "stop", { parentId: "e2" }));
		release.resolve();
		await consumed;
		expect(completed(events)).toBe(!branch);
	});
}

test("a legacy turn recovers every answer written after its instruction, including one before a mid-turn user message", async () => {
	const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
	const omo = new LedgerOmo();
	omo.entries = [
		message("e1", "user", "old", undefined, { timestamp: at(-3_600_000) }),
		message("e2", "assistant", "old answer", "stop", { timestamp: at(-3_600_000) }),
		message("e3", "user", "new task", undefined, { timestamp: at(1) }),
		message("e4", "assistant", "first part", "toolUse", { timestamp: at(2) }),
		message("e5", "user", "steer", undefined, { timestamp: at(3) }),
		message("e6", "assistant", "final", "stop", { timestamp: at(4) }),
	];
	const { events } = await hubWith(omo, { seed: (store) => {
		store.appendEvent("main", "message.user", { text: "new task" });
		store.appendEvent("main", "turn.started", {});
	} });
	expect(finals(events)).toEqual(["first part", "final"]);
	expect(completed(events)).toBe(true);
});

test("an entry without an id rolls back the whole read", async () => {
	const omo = new LedgerOmo();
	omo.entries = [message("e1", "user", "hi")];
	const { hub, store } = await hubWith(omo);
	await hub.reconcileDecisionMain("main");
	omo.entries.push(message("e2", "assistant", "ok", "stop"), { type: "message", message: { role: "assistant", content: [] } });
	await expect(hub.reconcileDecisionMain("main")).rejects.toThrow("session_history_entry_without_id");
	expect(store.ledgerEntry(PATH, "e2")).toBeNull();
	expect(store.getLedger("main")).toMatchObject({ lastEntryId: "e1", lastOrd: 1 });
});

test("a main work report applies with its decision change, is retried after invalid_decision, and publishes only after commit", async () => {
	const omo = new LedgerOmo();
	const { hub, store, events, listeners } = await hubWith(omo, { decisions: true });
	const old = store.createDecision({
		ownerConv: "main", scope: "conv:main", sourceSessionPath: PATH, sourceRequestId: "main-old",
		method: "select", payload: { title: "Old", options: ["A"] }, bindingState: "unknown",
	});
	const submissionId = crypto.randomUUID();
	const claim = store.claimDecision(old.id, { expectedRevision: old.revision, submissionId, mode: "recheck" });
	const instruction = (store.getEvent(claim.operation?.data.mainInputSeq ?? 0)?.data as { text: string }).text;
	const data = {
		report_id: JSON.stringify([PATH, "main-report"]), owner_conv: "main", work_id: null, command_id: submissionId,
		command_seq: null, kind: "question", summary: "Current question", details: {
			replaces_decision_id: old.id, submission_id: submissionId,
			replacement: { method: "select", required: true, payload: { title: "Current", options: ["C"] } },
		},
	};
	omo.entries = [{ type: "custom", id: "main-report", customType: "zgw.work_report", data }];
	await hub.reconcileDecisionMain("main");
	expect(store.ledgerEntry(PATH, "main-report")?.appliedAt).toBeNull();
	expect(store.getDecision(old.id)?.supersededBy ?? null).toBeNull();
	expect(events.filter((event) => event.type === "action.request")).toHaveLength(0);

	const appliedWhenPublished: boolean[] = [];
	listeners.add((event) => {
		if (event.type === "action.request") appliedWhenPublished.push(store.ledgerEntry(PATH, "main-report")?.appliedAt != null);
	});
	omo.entries.push(message("main-input", "user", instruction));
	await hub.reconcileDecisionMain("main");
	const replacement = store.getDecision(old.id)?.supersededBy;
	expect(replacement).toBeString();
	expect(store.ledgerEntry(PATH, "main-report")?.appliedAt).not.toBeNull();
	expect(appliedWhenPublished.length).toBeGreaterThan(0);
	expect(appliedWhenPublished.every(Boolean)).toBe(true);
	const cards = () => events.filter((event) => event.type === "action.request" && (event.data as { decisionId?: string }).decisionId === replacement);
	expect(cards()).toHaveLength(1);
	await hub.reconcileDecisionMain("main");
	expect(cards()).toHaveLength(1);
});

test("each completed history read logs its conversation, kind and entry count without content", async () => {
	const omo = new LedgerOmo();
	omo.entries = [message("e1", "user", "secret text"), message("e2", "assistant", "reply", "stop")];
	const { hub } = await hubWith(omo);
	const log = spyOn(console, "log");
	try {
		await hub.reconcileDecisionMain("main");
		omo.entries.push(message("e3", "user", "more"));
		await hub.reconcileDecisionMain("main");
		const reads = log.mock.calls.filter((call) => call[0] === "omo history read").map((call) => JSON.parse(String(call[1])) as unknown);
		expect(reads).toEqual([{ conv: "main", kind: "full", entries: 2 }, { conv: "main", kind: "since", entries: 1 }]);
		expect(log.mock.calls.some((call) => call.some((part) => String(part).includes("secret text")))).toBe(false);
	} finally {
		log.mockRestore();
	}
});
