import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate, scopedActionId } from "../../src/approvals.ts";
import { DecisionService } from "../../src/decisions.ts";
import type { SttProvider } from "../../src/adapters/voice/stt.ts";
import { Hub, type HubOptions } from "../../src/hub.ts";
import { OmoClient, OmoCommandError } from "../../src/omo/client.ts";
import { PAGE_BYTES } from "../../src/omo/session-entries.ts";
import { saveProfile } from "../../src/profile.ts";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { setServerLanguage } from "../../src/server-text.ts";
import { MessageGuard, SecurityChecker } from "../../src/security-check.ts";
import { ALLOW, RULES, SAMPLES } from "./security-check.guards.ts";
import { TranscriptLog } from "../../src/transcript.ts";
import { TURN_STARTED_EVENT, TURN_STATS_EVENT } from "../../src/turn-stats.ts";
import { ReplyNotifications } from "../../src/reply-notifications.ts";
import { HUB_GUARDS, load as loadCompactionGuards } from "./compaction-notices.guards.ts";
import { HUB_GUARDS as AGENT_HUB_GUARDS, load as loadAgentGuards } from "./agent-store-columns.guards.ts";

for (const guard of AGENT_HUB_GUARDS) test(`agent snapshot guard: ${guard.name}`, async () =>
	guard.run(await loadAgentGuards(join(import.meta.dir, "../../src"))));

for (const guard of HUB_GUARDS) test(`compaction notice guard: ${guard.name}`, async () =>
	guard.run(await loadCompactionGuards(join(import.meta.dir, "../../src"))));

/** Real omo links each appended entry to the previous one and answers `since` strictly after that id. */
function nativeEntries(entries: Record<string, unknown>[], since: unknown): { entries: Record<string, unknown>[]; leafId: string | null } {
	const linked: Record<string, unknown>[] = entries.map((entry, index) => ({ parentId: index === 0 ? null : entries[index - 1]?.id ?? null, ...entry }));
	const leafId = (linked.at(-1)?.id as string | undefined) ?? null;
	if (since === undefined) return { entries: linked, leafId };
	const at = linked.findIndex((entry) => entry.id === since);
	if (at < 0) throw new OmoCommandError("get_entries", `Entry not found: ${String(since)}`);
	return { entries: linked.slice(at + 1), leafId };
}

class FakeOmo {
	readonly commands: { type: string; params: Record<string, unknown> }[] = [];
	readonly sent: Record<string, unknown>[] = [];
	streaming = false;
	attached: boolean | undefined = undefined;
	deferSwitch = false;
	pendingModelSwitch: { provider: string; id: string } | null = null;
	persisted = false;
	autoCompactionEnabled = true;
	continuity: "ready" | "busy" | "unknown" = "ready";
	sessionPath = "";
	clientInputIdentity = false;
	entries: Record<string, unknown>[] = [];
	pendingQuestions: Record<string, unknown>[] = [];
	models = [
		{ provider: "anthropic-subscription", id: "claude-opus-5-5", name: "Claude Opus 5.5" },
		{ provider: "anthropic-subscription", id: "claude-haiku-4-5", name: "Claude Haiku 4.5" },
		{ provider: "anthropic-subscription", id: "claude-haiku-4-5-20251001", name: "Claude Haiku 4.5 (2025-10-01)" },
		{ provider: "chatgpt-subscription", id: "gpt-6", name: "GPT-6" },
	];
	model: { provider: string; id: string; name: string } = { provider: "anthropic-subscription", id: "claude-opus-5-5", name: "Claude Opus 5.5" };
	/** Error messages the next prompts are rejected with, in order. */
	failPrompts: string[] = [];
	entriesError: Error | null = null;
	private readonly waiters: { type: string; count: number; resolve: () => void }[] = [];
	/** Resolves once `count` commands of `type` have been received. */
	waitFor(type: string, count: number): Promise<void> {
		if (this.commands.filter((c) => c.type === type).length >= count) return Promise.resolve();
		return new Promise((resolve) => this.waiters.push({ type, count, resolve }));
	}
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		this.commands.push({ type, params });
		// Bug 426: a person's dialog answer is a command (its reply is the receipt); it is on the wire like a sent frame.
		if (type === "extension_ui_response") this.sent.push({ type, ...params });
		for (const w of [...this.waiters]) {
			if (this.commands.filter((c) => c.type === w.type).length >= w.count) {
				this.waiters.splice(this.waiters.indexOf(w), 1);
				w.resolve();
			}
		}
		if (type === "prompt" && this.failPrompts.length > 0) throw new Error(this.failPrompts.shift());
		if (type === "open_session") {
			this.sessionPath = String(params.sessionPath);
			if (this.attached !== true && !this.persisted && params.provider && params.modelId) {
				const found = this.models.find((model) => model.provider === params.provider && model.id === params.modelId);
				if (!found) throw new Error("model_not_found");
				this.model = found;
			}
			return {
				sessionId: "rpc-1",
				attached: this.attached,
				state: {
					sessionId: "native-1",
					isStreaming: this.streaming,
					clientInputIdentity: this.clientInputIdentity,
					autoCompactionEnabled: this.autoCompactionEnabled,
					pendingQuestions: this.pendingQuestions,
				},
			};
		}
		if (type === "extension_request" && params.name === "zgw.continuity_readiness") {
			return {
				version: 1,
				status: this.continuity,
				reason: this.continuity === "ready" ? null : "unfinished_goal",
				sessionId: "native-1",
				sessionPath: this.sessionPath,
			};
		}
		if (type === "list_sessions") return { sessions: [] };
		if (type === "set_auto_compaction") {
			this.autoCompactionEnabled = params.enabled === true;
			return {};
		}
		if (type === "get_entries") {
			if (this.entriesError) throw this.entriesError;
			return nativeEntries(this.entries, params.since);
		}
		if (type === "get_available_models") return { models: this.models };
		if (type === "get_commands") return { commands: [
			{ name: "status", source: "extension" }, { name: "skill:identity-probe", source: "skill" }, { name: "identity-template", source: "prompt" },
		] };
		if (type === "get_state") {
			return {
				model: this.model,
				thinkingLevel: "medium",
				sessionId: "native-1",
				sessionFile: this.sessionPath,
				isStreaming: this.streaming,
				isCompacting: false,
				isBashRunning: false,
				pendingMessageCount: 0,
				retryAttempt: 0,
				pendingQuestions: this.pendingQuestions,
				pendingModelSwitch: this.pendingModelSwitch,
			};
		}
		if (type === "extension_request" && params.name === "zgw.set_model") {
			const data = params.data;
			if (typeof data !== "object" || data === null || !("provider" in data) || !("modelId" in data)) throw new Error("invalid_model_request");
			const found = this.models.find((m) => m.provider === data.provider && m.id === data.modelId);
			if (!found) throw new Error("model_not_found");
			// senpi holds a switch the target cannot fit until one compaction (#1873) and reports it only in get_state.
			if (this.deferSwitch) this.pendingModelSwitch = { provider: found.provider, id: found.id };
			else this.model = found;
		}
		return {};
	}
	send(record: Record<string, unknown>): void {
		this.sent.push(record);
	}
}

const QUESTION = { id: "db", header: "DB", question: "Which databases?", multiSelect: true, options: [{ label: "SQLite" }, { label: "Postgres" }] };
const stt: SttProvider = { name: "fake", transcribe: async () => "음성으로 한 말" };
const dirs: string[] = [];
const src = { channel: "web" as const, adapter: "test" };

function promptBody(message: unknown): string {
	const wire = String(message);
	return wire.startsWith("ZGW_MAIN_INPUT ") ? wire.slice(wire.indexOf("\n") + 1) : wire;
}

function consumePrompt(hub: Hub, omo: FakeOmo): void {
	const prompt = omo.commands.filter((command) => command.type === "prompt").at(-1);
	if (!prompt) throw new Error("no_prompt_to_consume");
	hub.onEvent({ type: "message_end", sessionId: String(prompt.params.sessionId), message: { role: "user", content: prompt.params.message } });
}

function setup(questionGraceMs?: number, extra: Partial<HubOptions> = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-hub-"));
	dirs.push(dir);
	const events: Envelope[] = [];
	const listeners = new Set<(e: Envelope) => void>();
	const omo = new FakeOmo();
	const store = new Store(dir);
	const hub = new Hub(
		store,
		new DialogGate(60_000),
		stt,
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", questionGraceMs, ...extra },
		(e) => {
			events.push(e);
			for (const l of listeners) l(e);
		},
	);
	hub.attachOmo(omo as unknown as OmoClient);
	hub.onOmoStatus("ready");
	const next = (type: string) =>
		new Promise<Envelope>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`no ${type} event`)), 2000);
			const l = (e: Envelope) => {
				if (e.type !== type) return;
				clearTimeout(timer);
				listeners.delete(l);
				resolve(e);
			};
			listeners.add(l);
		});
	return { hub, omo, store, events, next };
}

afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("native completed-turn statistics", () => {
	const stats = { tokensPerSecond: 24.5, modelDurationMs: 1800, cacheHitPercent: 75 };
	const start = { type: "extension_event", sessionId: "rpc-1", name: TURN_STARTED_EVENT, data: { version: 1, turnId: "turn-one" } };
	const measured = { type: "extension_event", sessionId: "rpc-1", name: TURN_STATS_EVENT,
		data: { version: 1, turnId: "turn-one", finalMessageTimestamp: 1234, finalMessageIndex: 1, stats } };
	const answer = { type: "message_end", sessionId: "rpc-1",
		message: { role: "assistant", timestamp: 1234, stopReason: "stop", content: [{ type: "text", text: "answer only" }] } };

	test("native stats persist once on the matching final and stay out of answer text", async () => {
		const t = setup();
		await t.hub.sendText("main", "input", src, "owner");
		consumePrompt(t.hub, t.omo);
		t.hub.onEvent(start);
		t.hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		t.hub.onEvent(answer);
		const final = t.events.find((event) => event.type === "message.final");
		t.hub.onEvent(measured);
		t.hub.onEvent(measured);
		const rows = t.events.filter((event) => event.type === "message.stats");
		expect(rows).toHaveLength(1);
		expect(rows[0]?.data).toEqual({ itemId: (final?.data as { itemId: string }).itemId, messageSeq: final?.seq, turnId: "turn-one", stats });
		expect((final?.data as { text: string }).text).toBe("answer only");
		expect(t.hub.history("main").events.filter((event) => event.type === "message.stats")).toHaveLength(1);
		expect(t.events.some((event) => event.type === "notice" || event.type === "progress.update")).toBe(false);
	});

	test("bug 457: an engine tps still sending zgw.turn_* neither replaces the gateway turn nor adds a row", async () => {
		const t = setup();
		await t.hub.sendText("main", "input", src, "owner");
		consumePrompt(t.hub, t.omo);
		const engine = { started: "zgw.turn_started", stats: "zgw.turn_stats" };
		t.hub.onEvent(start);
		t.hub.onEvent({ ...start, name: engine.started, data: { version: 1, turnId: "engine-turn" } });
		t.hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		t.hub.onEvent(answer);
		t.hub.onEvent({ ...measured, name: engine.stats, data: { ...measured.data, turnId: "engine-turn" } });
		t.hub.onEvent({ ...measured, name: engine.stats });
		t.hub.onEvent(measured);
		const rows = t.events.filter((event) => event.type === "message.stats");
		expect(rows.map((row) => (row.data as { turnId: string }).turnId)).toEqual(["turn-one"]);
	});

	test("foreign sessions and timestamps cannot bind statistics to a registered answer", async () => {
		const t = setup();
		await t.hub.sendText("main", "input", src, "owner");
		t.hub.onEvent(start);
		t.hub.onEvent(answer);
		t.hub.onEvent({ ...measured, sessionId: "foreign-session" });
		t.hub.onEvent({ ...measured, data: { ...measured.data, finalMessageTimestamp: 1235 } });
		t.hub.onEvent({ ...measured, data: { ...measured.data, turnId: "another-turn" } });
		expect(t.events.filter((event) => event.type === "message.stats")).toHaveLength(0);
	});

	test("aborted and failed final answers cannot receive successful statistics", async () => {
		for (const stopReason of ["aborted", "error"]) {
			const t = setup();
			await t.hub.sendText("main", "input", src, "owner");
			t.hub.onEvent(start);
			t.hub.onEvent({ ...answer, message: { ...answer.message, stopReason } });
			t.hub.onEvent(measured);
			expect(t.events.filter((event) => event.type === "message.stats")).toHaveLength(0);
		}
	});

	test("a gateway publication cannot inherit the preceding native answer's statistics", async () => {
		const t = setup();
		await t.hub.sendText("main", "input", src, "owner");
		t.hub.onEvent(start);
		t.hub.onEvent(answer);
		const native = t.events.find((event) => event.type === "message.final");
		t.hub.publishStored(t.store.appendEvent("main", "message.final", { text: "published report", work_update_ids: ["work-update"] }));
		t.hub.onEvent(measured);
		const row = t.events.find((event) => event.type === "message.stats");
		if (!native) throw new Error("missing_native_answer");
		expect(row?.data).toMatchObject({ messageSeq: native.seq });
	});

	test("a textless final sharing a timestamp with an earlier tool reply cannot receive that reply's statistics", async () => {
		const t = setup();
		await t.hub.sendText("main", "input", src, "owner");
		t.hub.onEvent(start);
		t.hub.onEvent({ ...answer, message: { ...answer.message, stopReason: "toolUse", content: [{ type: "text", text: "intermediate" }] } });
		t.hub.onEvent({ ...answer, message: { ...answer.message, content: [] } });
		t.hub.onEvent({ ...measured, data: { ...measured.data, finalMessageIndex: 2 } });
		expect(t.events.filter((event) => event.type === "message.stats")).toHaveLength(0);
	});

	test("same-millisecond tool and final replies attach statistics to the final position only", async () => {
		const t = setup();
		await t.hub.sendText("main", "input", src, "owner");
		t.hub.onEvent(start);
		t.hub.onEvent({ ...answer, message: { ...answer.message, stopReason: "toolUse" } });
		t.hub.onEvent(answer);
		t.hub.onEvent({ ...measured, data: { ...measured.data, finalMessageIndex: 2 } });
		const finals = t.events.filter((event) => event.type === "message.final");
		const rows = t.events.filter((event) => event.type === "message.stats");
		expect(finals).toHaveLength(2);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.data).toMatchObject({ messageSeq: finals[1]?.seq });
	});
});

describe("native main reply notifications", () => {
	function notificationRig() {
		let replies: ReplyNotifications<object> | undefined;
		const sessionDir = mkdtempSync(join(tmpdir(), "zgw-main-notification-"));
		dirs.push(sessionDir);
		const t = setup(undefined, { sessionDir, replies: {
			settings: () => replies?.settings() ?? { mode: "inbox-only" },
			revision: () => replies?.revision() ?? "0",
			observe: (...args) => replies?.observe(...args),
		} });
		const sent: import("../../src/protocol.ts").ReplyNotification[] = [];
		replies = new ReplyNotifications(t.store, (_connection, notification) => sent.push(notification));
		replies.connectDevice({}, "phone");
		return { ...t, replies, sent, persist() {
			writeFileSync(t.omo.sessionPath, [{ type: "session", id: "native-1" }, ...t.omo.entries]
				.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
		} };
	}
	const assistant = (id: string, text: string, stopReason = "stop", errorMessage?: string) => ({
		id, type: "message", message: { role: "assistant", stopReason, content: [{ type: "text", text }], ...(errorMessage ? { errorMessage } : {}) },
	});

	test("live completion reconciles every native message including identical tool-use replies", async () => {
		// Given: an enabled owned main session.
		const t = notificationRig();
		await t.hub.sendText("main", "input", src, "owner");
		consumePrompt(t.hub, t.omo);
		await t.hub.notificationBaseline();
		t.replies.setMode("all-replies");
		// When: several completed messages occur in one turn, without a turn-end event.
		for (const entry of [assistant("a", "same", "toolUse"), assistant("b", "same", "toolUse"), assistant("c", "final")]) {
			t.omo.entries.push(entry);
			t.hub.onEvent({ type: "message_start", sessionId: "rpc-1", message: { role: "assistant" } });
			await t.hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: entry.message });
		}
		await t.hub.onEvent({ type: "entry_appended", sessionId: "rpc-1" });
		// Then: each native occurrence alerts once, and ordinary chat remains unchanged.
		expect(t.sent.map((n) => n.text)).toEqual(["same", "same", "final"]);
		expect(new Set(t.sent.map((n) => n.id)).size).toBe(3);
		expect(t.events.filter((e) => e.type === "message.final")).toHaveLength(3);
	});

	test("post-persistence entry hook closes message_end identity gap and ignores foreign sessions", async () => {
		// Given: a main message_end emitted before native persists the entry, as the native runtime does.
		const t = notificationRig();
		await t.hub.sendText("main", "input", src, "owner");
		t.replies.setMode("all-replies");
		const entry = assistant("after-persist", "native text");
		await t.hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: entry.message });
		expect(t.sent).toHaveLength(0);
		// When: native persistence completes and publishes the durable entry boundary.
		t.omo.entries.push(entry);
		await t.hub.onEvent({ type: "entry_appended", sessionId: "speech-summary-worker", entry });
		expect(t.sent).toHaveLength(0);
		await t.hub.onEvent({ type: "entry_appended", sessionId: "rpc-1", entry });
		// Then: identity comes from acknowledged history, never frame text or arrival order.
		expect(t.sent.map((n) => n.text)).toEqual(["native text"]);
	});

	test("recovery includes enabled downtime entries once and excludes native failures", async () => {
		// Given: an unfinished owned turn and one already collected assistant message.
		const t = notificationRig();
		await t.hub.sendText("main", "input", src, "owner");
		consumePrompt(t.hub, t.omo);
		t.omo.entries.push({ id: "user", type: "message", message: { role: "user", content: "input" } });
		await t.hub.notificationBaseline();
		t.replies.setMode("all-replies");
		const live = assistant("live", "same", "toolUse");
		t.omo.entries.push(live);
		await t.hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: live.message });
		await t.hub.onOmoStatus("disconnected");
		// When: native completes multiple messages during gateway downtime.
		t.omo.entries.push(assistant("down-a", "same", "toolUse"), assistant("abort", "partial", "aborted"),
			assistant("error", "partial", "stop", "native failure"), assistant("down-b", "final"));
		await t.hub.onOmoStatus("ready");
		// Then: live/recovery overlap deduplicates by ID and raw error evidence is retained for selection.
		expect(t.sent.map((n) => n.text)).toEqual(["same", "same", "final"]);
	});

	test("activation snapshots historical main entries even when the ledger was already populated", async () => {
		// Given: an existing main session whose historical ledger predates mode activation.
		const t = notificationRig();
		await t.hub.sendText("main", "input", src, "owner");
		t.omo.entries.push(assistant("old", "old"));
		t.persist();
		// When: activation snapshots the full acknowledged native source before enabling.
		await t.hub.notificationBaseline();
		t.replies.setMode("all-replies");
		t.omo.entries.push(assistant("new", "new"));
		await t.hub.onEvent({ type: "entry_appended", sessionId: "rpc-1" });
		// Then: only the new occurrence is eligible.
		expect(t.sent.map((n) => n.text)).toEqual(["new"]);
	});

	test("synthetic work publication and failed chat finals do not create reply notifications", async () => {
		// Given: an enabled main session.
		const t = notificationRig();
		await t.hub.sendText("main", "input", src, "owner");
		t.replies.setMode("all-replies");
		// When: a synthetic work summary is published and a native error partial is rendered.
		t.hub.publishStored(t.store.appendEvent("main", "message.final", { itemId: "published", text: "published work summary" }));
		const failed = assistant("failed", "partial", "error");
		t.omo.entries.push(failed);
		await t.hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: failed.message });
		// Then: rendering is preserved but neither surface counts as a completed native reply.
		expect(t.events.filter((e) => e.type === "message.final")).toHaveLength(2);
		expect(t.sent).toHaveLength(0);
	});
});

describe("Hub message references", () => {
	test("resolves canonical text in the current conversation and deduplicates selected identities", async () => {
		const { hub, store, omo } = setup();
		const original = store.appendEvent("main", "message.final", { itemId: "answer", text: "original answer" });

		await hub.sendText("main", "compare this", src, "owner", [], [original.seq, original.seq]);

		const saved = store.getEvent(store.lastSeq("main", "message.user"));
		const references = [{ seq: original.seq, role: "assistant", text: "original answer" }];
		expect(saved?.data).toMatchObject({ text: "compare this", references });
		const prompt = omo.commands.find((command) => command.type === "prompt");
		expect(String(prompt?.params.message)).toContain(JSON.stringify(references));
		expect(String(prompt?.params.message)).toContain("compare this");
	});

	test.each(["missing", "other-conversation", "delta", "notice", "empty"])("rejects a %s source before accepting a message", async (kind) => {
		const { hub, store, omo } = setup();
		const event = store.appendEvent(kind === "other-conversation" ? "elsewhere" : "main",
			kind === "delta" ? "message.delta" : kind === "notice" ? "notice" : "message.final",
			{ text: kind === "empty" ? "" : "source" });
		const seq = kind === "missing" ? event.seq + 1000 : event.seq;

		await expect(hub.sendText("main", "new input", src, "owner", [], [seq])).rejects.toThrow("message_reference_unavailable");

		expect(store.lastSeq("main", "message.user")).toBe(0);
		expect(omo.commands.some((command) => command.type === "prompt")).toBe(false);
	});

	test.each([null, "1", [-1], [1.5], ["1"], [{ seq: 1, text: "forged" }]])("rejects malformed references %j", async (references) => {
		const { hub, store } = setup();

		await expect(hub.sendText("main", "input", src, "owner", [], references)).rejects.toThrow("invalid_message_references");

		expect(store.lastSeq("main", "message.user")).toBe(0);
	});

	test("rejects more than four distinct references", async () => {
		const { hub, store } = setup();
		const ids = Array.from({ length: 5 }, (_, index) => store.appendEvent("main", "message.final", { text: `answer ${index}` }).seq);

		await expect(hub.sendText("main", "input", src, "owner", [], ids)).rejects.toThrow("invalid_message_references");

		expect(store.lastSeq("main", "message.user")).toBe(0);
	});

	test("allows reference-only input without recursively expanding older references", async () => {
		const { hub, store, omo } = setup();
		const original = store.appendEvent("main", "message.user", {
			text: "chosen text", references: [{ seq: 999, role: "assistant", text: "older quotation" }],
		});

		await hub.sendText("main", "", src, "owner", [], [original.seq]);

		expect(store.getEvent(store.lastSeq("main", "message.user"))?.data).toMatchObject({
			text: "", references: [{ seq: original.seq, role: "user", text: "chosen text" }],
		});
		const prompt = String(omo.commands.find((command) => command.type === "prompt")?.params.message);
		expect(prompt).toContain("chosen text");
		expect(prompt).not.toContain("older quotation");
	});

	test("treats slash text with references as user input rather than a gateway command", async () => {
		let versionCalls = 0;
		const { hub, store, omo } = setup(undefined, { versionReport: async () => { versionCalls++; return "version"; } });
		const original = store.appendEvent("main", "message.final", { text: "about version" });

		await hub.sendText("main", "/version", src, "owner", [], [original.seq]);

		expect(versionCalls).toBe(0);
		expect(String(omo.commands.find((command) => command.type === "prompt")?.params.message)).toContain("/version");
	});

	test("recovers definitely-unsent input with the same canonical reference snapshots", async () => {
		const { hub, store, omo } = setup();
		await hub.onOmoStatus("disconnected");
		const original = store.appendEvent("main", "message.final", { text: "retained answer" });
		await hub.sendText("main", "continue", src, "owner", [], [original.seq]);
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(0);

		await hub.onOmoStatus("ready");

		const prompts = omo.commands.filter((command) => command.type === "prompt");
		expect(prompts).toHaveLength(1);
		expect(String(prompts[0]?.params.message)).toContain(JSON.stringify([{ seq: original.seq, role: "assistant", text: "retained answer" }]));
		expect(store.pendingMainUsers("main")).toHaveLength(0);
	});

	test("bug 99: recovery sends every definitely-unsent input once, in order, and never an already dispatched one", async () => {
		const { hub, store, omo } = setup();
		await hub.sendText("main", "already sent", src, "owner");
		await hub.onOmoStatus("disconnected");
		for (const text of ["unsent one", "unsent two", "unsent three"]) await hub.sendText("main", text, src, "owner");
		const bodies = () => omo.commands.filter((command) => command.type === "prompt").map((command) => String(command.params.message));
		expect(bodies().filter((body) => body.includes("unsent"))).toEqual([]);
		expect(store.pendingMainUsers("main").map((event) => (event.data as { text: string }).text)).toEqual(["unsent one", "unsent two", "unsent three"]);

		await hub.onOmoStatus("ready");
		await hub.onOmoStatus("disconnected");
		await hub.onOmoStatus("ready");

		const sent = bodies();
		for (const text of ["already sent", "unsent one", "unsent two", "unsent three"]) expect(sent.filter((body) => body.endsWith(text))).toHaveLength(1);
		const order = ["unsent one", "unsent two", "unsent three"].map((text) => sent.findIndex((body) => body.endsWith(text)));
		expect(order).toEqual([...order].sort((a, b) => a - b));
		expect(store.pendingMainUsers("main")).toEqual([]);
	});

	test("forwards referenced images once while preserving their original message identity", async () => {
		const media = mkdtempSync(join(tmpdir(), "zgw-reference-media-"));
		dirs.push(media);
		const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]);
		writeFileSync(join(media, "original.png"), bytes);
		const { hub, store, omo } = setup(undefined, { media: { dir: media } });
		const original = store.appendEvent("main", "message.user", { text: "", images: ["original.png"] });

		await hub.sendText("main", "this image", src, "owner", ["original.png"], [original.seq]);

		const prompt = omo.commands.find((command) => command.type === "prompt");
		expect(prompt?.params.images).toEqual([{ type: "image", mimeType: "image/png", data: Buffer.from(bytes).toString("base64") }]);
		expect(store.getEvent(store.lastSeq("main", "message.user"))?.data).toMatchObject({
			references: [{ seq: original.seq, role: "user", text: "", images: ["original.png"] }],
		});
	});

	test("rejects a reference whose image is unavailable instead of silently dropping context", async () => {
		const { hub, store, omo } = setup();
		const original = store.appendEvent("main", "message.user", { text: "photo", images: ["missing.png"] });

		await expect(hub.sendText("main", "input", src, "owner", [], [original.seq])).rejects.toThrow("message_reference_images_unavailable");

		expect(store.lastSeq("main", "message.user")).toBe(original.seq);
		expect(omo.commands.some((command) => command.type === "prompt")).toBe(false);
	});

	test("rejects reference images exceeding the existing attachment bound", async () => {
		const media = mkdtempSync(join(tmpdir(), "zgw-reference-media-"));
		dirs.push(media);
		const images = ["one.png", "two.png", "three.png", "four.png", "five.png"];
		for (const image of images) writeFileSync(join(media, image), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]));
		const { hub, store, omo } = setup(undefined, { media: { dir: media } });
		const original = store.appendEvent("main", "message.user", { text: "four images", images: images.slice(0, 4) });

		await expect(hub.sendText("main", "input", src, "owner", ["five.png"], [original.seq])).rejects.toThrow("too_many_reference_images");

		expect(store.lastSeq("main", "message.user")).toBe(original.seq);
		expect(omo.commands.some((command) => command.type === "prompt")).toBe(false);
	});
});

describe("Hub conversation activity", () => {
	test("publishes initial activity after conversation creation", async () => {
		const { hub, store, events } = setup();
		const recovery = await hub.onOmoStatus("ready");
		if (recovery === null) throw new Error("activity_recovery_failed");
		expect(hub.finishActivityRecovery(recovery)).toBe(true);
		events.length = 0;

		const conversation = hub.createConversation("new conversation");

		expect(events.map((event) => event.type)).toEqual(["conversation.created", "activity.updated"]);
		expect(events[0]).toMatchObject({
			type: "conversation.created",
			data: { id: conversation.id },
		});
		const activity = events[1];
		expect(activity).toMatchObject({
			conv: conversation.id,
			data: { main: false, works: 0, state: "idle" },
		});
		expect(hub.snapshot()).toMatchObject({ activity: { [conversation.id]: activity?.data } });
		expect(activity && "seq" in activity).toBe(false);
		expect(store.recentEvents(conversation.id).some((event) => event.type === "activity.updated")).toBe(false);
	});

	test("activity follows main and durable worker state without changing turn authority", async () => {
		const { hub, omo, store, events } = setup();
		const recovery = await hub.onOmoStatus("ready");
		if (recovery === null) throw new Error("activity_recovery_failed");
		expect(hub.finishActivityRecovery(recovery)).toBe(true);
		events.length = 0;

		await hub.sendText("main", "run both", src, "owner");
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		consumePrompt(hub, omo);
		const created = store.createWork({
			ownerConv: "main",
			title: "worker",
			goal: "verify activity",
			cwd: "/work",
			sessionPath: "/sessions/worker.jsonl",
			requestKey: "activity-worker",
			sourceSessionPath: "/sessions/zgw-main.jsonl",
			payload: { instructions: "work" },
		});
		store.observeWork(created.work.id, "running", "agent_start");
		hub.publishActivity("main");
		const both = events.filter((event) => event.type === "activity.updated").at(-1);
		expect(both).toMatchObject({
			conv: "main",
			data: { main: true, works: 1, state: "busy" },
		});
		expect(both && "seq" in both).toBe(false);

		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		const workerOnly = events.filter((event) => event.type === "activity.updated").at(-1);
		expect(workerOnly).toMatchObject({
			conv: "main",
			data: { main: false, works: 1, state: "busy" },
		});
		expect(workerOnly && "seq" in workerOnly).toBe(false);
		expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(1);
		const aborts = omo.commands.filter((command) => command.type === "abort").length;
		await hub.interrupt("main");
		expect(omo.commands.filter((command) => command.type === "abort")).toHaveLength(aborts);

		store.recordWorkUpdate(created.work.id, {
			sourceKey: "activity-complete",
			kind: "completed",
			commandSeq: created.command.seq,
			summary: "done",
			details: {},
		});
		hub.publishActivity("main");
		const activity = events.filter((event) => event.type === "activity.updated");
		expect(activity.at(-1)).toMatchObject({
			conv: "main",
			data: { main: false, works: 0, state: "idle" },
		});
		expect(activity.every((event, index) => index === 0 ||
			(event.data as { rev: number }).rev > (activity[index - 1]?.data as { rev: number }).rev)).toBe(true);
		expect(store.recentEvents("main").some((event) => event.type === "activity.updated")).toBe(false);
	});

	test("activity recovery rejects stale completion and keeps snapshot observation separate from publication", async () => {
		const { hub, store, events } = setup();
		const first = hub.beginActivityRecovery();
		const current = hub.beginActivityRecovery();
		expect(hub.finishActivityRecovery(first)).toBe(false);
		expect(hub.activity("main")).toMatchObject({ main: false, works: 0, state: "unknown" });
		expect(hub.finishActivityRecovery(current)).toBe(true);
		expect(hub.activity("main")).toMatchObject({ main: false, works: 0, state: "idle" });

		const created = store.createWork({
			ownerConv: "main",
			title: "worker",
			goal: "verify ordering",
			cwd: "/work",
			sessionPath: "/sessions/worker-order.jsonl",
			requestKey: "activity-order",
			sourceSessionPath: "/sessions/zgw-main.jsonl",
			payload: { instructions: "work" },
		});
		store.observeWork(created.work.id, "running", "agent_start");
		const beforeSnapshot = events.filter((event) => event.type === "activity.updated").length;
		const snapshot = hub.snapshot().activity as Record<string, { main: boolean; works: number; state: string; rev: number }>;
		expect(snapshot.main).toMatchObject({ main: false, works: 1, state: "busy" });
		expect(events.filter((event) => event.type === "activity.updated")).toHaveLength(beforeSnapshot);

		hub.publishActivity("main");
		const afterPublish = events.filter((event) => event.type === "activity.updated");
		expect(afterPublish).toHaveLength(beforeSnapshot + 1);
		expect(afterPublish.at(-1)?.data).toEqual(snapshot.main);
		hub.publishActivity("main");
		expect(events.filter((event) => event.type === "activity.updated")).toHaveLength(afterPublish.length);

		store.observeWork(created.work.id, "unknown", "disconnected");
		hub.publishActivity("main");
		expect(events.filter((event) => event.type === "activity.updated").at(-1)?.data)
			.toMatchObject({ main: false, works: 0, state: "unknown" });
		const failed = hub.beginActivityRecovery();
		expect(hub.activity("main").state).toBe("unknown");
		expect(failed).toBeGreaterThan(current);
	});
});

describe("Hub (native omo RPC)", () => {
	test("native reload replaces an unanswered question from the same owning tool without losing required intent", async () => {
		const { hub, omo, store, events } = setup();
		const decisions = new DecisionService(store, {
			liveBinding: (decision) => hub.decisionLiveBinding(decision),
			sendLive: (decision) => hub.sendDecisionLive(decision),
			dispatchMain: (input) => hub.dispatchDecisionMain(input),
			dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
			reconcile: (decision) => hub.reconcileDecisionMain(decision.ownerConv),
		}, () => {}, { onHistory: (event) => hub.publishStored(event) });
		hub.attachDecisions(decisions);
		try {
			// Given the old native wait closed without a submitted or native answer. The question has an idle deadline: a
			// main question without one is released at once (main never pauses on it), so only this kind is reissued.
			await hub.commands("main");
			const frame = { type: "extension_ui_request", sessionId: "rpc-1", id: "before-reload",
				method: "question", toolCallId: "same-owning-tool", questions: [QUESTION], deadlineAtMs: Date.now() + 600_000 };
			hub.onEvent(frame);
			const old = store.getDecisionByAlias("conv:main", scopedActionId("conv:main", frame.id));
			if (!old) throw new Error("old_decision_missing");
			hub.onEvent({ type: "question_resolved", sessionId: frame.sessionId, id: frame.id,
				outcome: "cancelled", answers: {}, comment: "", unanswered: [QUESTION.id] });
			expect(store.getDecision(old.id)).toMatchObject({ status: "needs_review", reason: "engine_wait_closed" });
			const history = store.eventsAfter("main", 0, -1);

			// When reload reissues the same native question with a new request UUID.
			hub.onEvent({ ...frame, id: "after-reload" });

			// Then exactly one required decision remains, with an auditable replacement.
			const replacement = store.getDecisionByAlias("conv:main", scopedActionId("conv:main", "after-reload"));
			if (!replacement) throw new Error("replacement_decision_missing");
			expect(decisions.list().counters).toMatchObject({ required: 1, unresolved: 1, pending: 1, needsReview: 0 });
			expect(store.getDecision(old.id)).toMatchObject({
				status: "closed", reason: "replaced", supersededBy: replacement.id, answer: null, submissionId: null,
			});
			expect(replacement).toMatchObject({ status: "pending", required: true, bindingState: "live" });
			expect(store.eventsAfter("main", 0, -1).slice(0, history.length)).toEqual(history);
			expect(store.eventsAfter("main", 0, -1).filter((event) => event.type === "decision.replacement")).toHaveLength(1);
			expect(events.some((event) => event.type === "action.resolved" &&
				(event.data as { decisionId?: string }).decisionId === old.id)).toBe(true);
			expect(omo.sent).toEqual([]);
		} finally {
			decisions.stop();
			hub.onOmoStatus("disconnected");
			store.close();
		}
	});

	test("native identity binds transformed skill/template messages, not started ACK or equal prose", async () => {
		const { hub, omo, events } = setup();
		omo.clientInputIdentity = true;
		for (const text of ["/skill:identity-probe request", "/identity-template request"]) {
			const before = events.filter((event) => event.type === "turn.completed").length;
			await hub.sendText("main", text, src, "owner");
			const prompt = omo.commands.filter((command) => command.type === "prompt").at(-1);
			expect(prompt?.params.message).toBe(text);
			expect(prompt?.params.clientInputId).toBeString();
			hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
			hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "user", content: text, clientInputId: "wrong" } });
			await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
			expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(before);
			hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
			hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: {
				role: "user", content: "transformed native content", clientInputId: prompt?.params.clientInputId,
			} });
			await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
			expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(before + 1);
		}
		await hub.rotateSession("main", "manual");
	});

	// Bug 224 (user request 2026-10-29): a manual rotation retires a residual input on a proven-idle engine; nothing replays it.
	test("manual rotation retires an ambiguous input only on a proven-idle engine and never replays it", async () => {
		const { hub, omo, store, events } = setup();
		await hub.commands("main");
		const oldPath = store.getConversation("main")?.threadId;
		const old = store.appendEvent("main", "message.user", { text: "old ambiguous input" });
		store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: old.seq }, session_path: oldPath, handoff: null });
		await expect(hub.rotateSession("main", "age")).rejects.toThrow("turn_running");
		expect(events.some((event) => event.type === "turn.completed")).toBe(false);
		expect(omo.commands.filter((call) => call.type === "close_session")).toHaveLength(0);
		omo.streaming = true;
		await expect(hub.rotateSession("main", "manual")).rejects.toThrow("session_native_busy");
		expect(omo.commands.filter((call) => call.type === "close_session")).toHaveLength(0);
		expect(store.getConversation("main")?.threadId).toBe(oldPath);
		omo.streaming = false;
		await hub.rotateSession("main", "manual");
		expect(omo.commands.filter((call) => call.type === "close_session")).toHaveLength(1);
		expect(events.filter((event) => event.type === "turn.completed").map((event) => (event.data as { status: string }).status)).toEqual(["interrupted"]);
		expect(omo.commands.some((call) => call.type === "prompt")).toBe(false);
		expect(store.getEvent(old.seq)?.data).toEqual({ text: "old ambiguous input" });
		expect(store.getConversation("main")?.threadId).not.toBe(oldPath);
	});

	test("bootstrap settle cannot complete an acknowledged user input before native consumption", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "same-input", src, "owner");
		const prompt = omo.commands.find((command) => command.type === "prompt");
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(0);

		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "user", content: prompt?.params.message } });
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "assistant", content: [{ type: "text", text: "done" }] } });
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		expect(events.filter((event) => event.type === "main.input.consumed")).toHaveLength(1);
		expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(1);
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
	});

	test("identical user inputs keep separate identities and carry the unconsumed input", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "same-input", src, "owner");
		const first = omo.commands.find((command) => command.type === "prompt");
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "user", content: first?.params.message } });
		await hub.sendText("main", "same-input", src, "owner");
		const second = omo.commands.filter((command) => command.type === "prompt").at(-1);
		expect(second?.params.message).not.toBe(first?.params.message);
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		const inputs = events.filter((event) => event.type === "main.input");
		expect(events.filter((event) => event.type === "turn.completed").at(-1)?.data)
			.toMatchObject({ pending_input_seqs: [inputs[1]?.seq] });

		// A delayed duplicate or a different session's echo cannot consume the second input.
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "user", content: first?.params.message } });
		hub.onEvent({ type: "message_end", sessionId: "foreign", message: { role: "user", content: second?.params.message } });
		expect(events.filter((event) => event.type === "main.input.consumed")).toHaveLength(1);
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "user", content: second?.params.message } });
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		expect(events.filter((event) => event.type === "main.input.consumed")).toHaveLength(2);
		expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(2);
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(2);
	});

	test("reconnect cannot use an unrelated old final to complete an acknowledged input", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "pending-input", src, "owner");
		omo.entries = [
			{ type: "message", id: "old-user", message: { role: "user", content: "pending-input" } },
			{ type: "message", id: "old-final", message: { role: "assistant", content: "old-result", stopReason: "stop" } },
		];
		await hub.onOmoStatus("disconnected");
		await hub.onOmoStatus("ready");
		expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(0);
		expect(events.filter((event) => event.type === "main.input.consumed")).toHaveLength(0);
		expect(events.some((event) => event.type === "notice" &&
			(event.data as { kind?: string }).kind === "user-input-consumption-unknown")).toBe(true);
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
	});

	test("reconnect completes the exact consumed input once without replay", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "pending-input", src, "owner");
		const prompt = omo.commands.find((command) => command.type === "prompt");
		omo.entries = [
			{ type: "message", id: "old-final", message: { role: "assistant", content: "old-result", stopReason: "stop" } },
			{ type: "message", id: "actual-user", message: { role: "user", content: prompt?.params.message } },
			{ type: "message", id: "actual-final", message: { role: "assistant", content: "new-result", stopReason: "stop" } },
		];
		await hub.onOmoStatus("disconnected");
		await hub.onOmoStatus("ready");
		await hub.recover();
		expect(events.filter((event) => event.type === "main.input.consumed")).toHaveLength(1);
		expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(1);
		expect(events.filter((event) => event.type === "message.final").map((event) => (event.data as { text: string }).text)).toEqual(["new-result"]);
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
	});

	test("native commands keep their syntax and handled receipts do not claim model consumption", async () => {
		const { hub, omo, events } = setup();
		const command = omo.command.bind(omo);
		omo.command = async (type, params) => {
			const result = await command(type, params);
			return type === "prompt" ? { disposition: "handled" } : result;
		};
		await hub.sendText("main", "/status", src, "owner");
		expect(omo.commands.find((call) => call.type === "prompt")?.params.message).toBe("/status");
		expect(events.filter((event) => event.type === "main.input.consumed")).toHaveLength(0);
		expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(0);
		await hub.rotateSession("main", "manual");
	});

	test("/version is answered by the gateway as a notice and never reaches omo", async () => {
		const { hub, omo, events, store } = setup(undefined, { versionReport: async () => "Version information\n· Gateway: 1.2.3" });
		await hub.sendText("main", " /version ", src, "owner");
		const notice = events.find((event) => event.type === "notice");
		expect(notice?.data).toEqual({ kind: "version", level: "info", message: "Version information\n· Gateway: 1.2.3" });
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(0);
		expect(events.filter((event) => event.type === "message.user")).toHaveLength(0);
		expect(store.pendingMainUsers("main")).toHaveLength(0);
		expect((await hub.commands("main")).filter((command) => command.name === "version")).toEqual([
			{ name: "version", description: expect.any(String), source: "extension" },
		]);
	});

	test("/usage is answered by the gateway as a notice, never reaches omo, and is listed once in the slash menu", async () => {
		const { hub, omo, events, store } = setup(undefined, { versionReport: async () => "v", usageReport: async () => "Account usage\n· work (xai): 7d remaining 50%" });
		await hub.sendText("main", " /usage ", src, "owner");
		const notice = events.find((event) => event.type === "notice");
		expect(notice?.data).toEqual({ kind: "usage", level: "info", message: "Account usage\n· work (xai): 7d remaining 50%" });
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(0);
		expect(events.filter((event) => event.type === "message.user")).toHaveLength(0);
		expect(store.pendingMainUsers("main")).toHaveLength(0);
		const names = (await hub.commands("main")).map((command) => command.name);
		expect(names.filter((name) => name === "usage" || name === "version")).toEqual(["version", "usage"]);
	});

	test("without a usage reporter /usage stays ordinary input", async () => {
		const { hub, omo } = setup();
		await hub.sendText("main", "/usage", src, "owner");
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
		expect((await hub.commands("main")).some((command) => command.name === "usage")).toBe(false);
	});

	test("without a version reporter /version stays ordinary input", async () => {
		const { hub, omo } = setup();
		await hub.sendText("main", "/version", src, "owner");
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
		expect((await hub.commands("main")).some((command) => command.name === "version")).toBe(false);
	});

	test("an absolute path is ordinary user text, not a native command", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "redacted/project", src, "owner");
		const prompt = omo.commands.find((command) => command.type === "prompt");
		expect(promptBody(prompt?.params.message)).toBe("redacted/project");
		expect(prompt?.params.sessionTitlePrompt).toBe("redacted/project");
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		consumePrompt(hub, omo);
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		expect(events.filter((event) => event.type === "main.input.consumed")).toHaveLength(1);
		expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(1);
		await hub.rotateSession("main", "manual");
	});

	test("first message opens a retained read-only session, then prompts; a running turn is steered", async () => {
		const { hub, omo } = setup();
		await hub.sendText("main", "안녕", src, "owner");
		expect(omo.commands[0]).toEqual({
			type: "open_session",
			params: {
				sessionPath: "/sessions/zgw-main.jsonl",
				cwd: "/work",
				permissionPreset: "read-only",
				retain_on_disconnect: true,
				kind: "interactive",
				promptSurface: "app",
				context: { zgw_conv: "main", zgw_role: "main" },
			},
		});
		expect(omo.commands[1]).toMatchObject({ type: "prompt", params: { sessionId: "rpc-1", streamingBehavior: "steer" } });
		expect(promptBody(omo.commands[1]?.params.message)).toBe("안녕");
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		await hub.sendText("main", "추가 지시", src, "owner");
		expect(omo.commands.at(-1)).toMatchObject({ type: "prompt", params: { sessionId: "rpc-1", streamingBehavior: "steer" } });
		expect(promptBody(omo.commands.at(-1)?.params.message)).toBe("추가 지시");
	});

	test("a fresh session keeps native effective automatic compaction before the first prompt", async () => {
		const { hub, omo } = setup();
		omo.attached = false;
		omo.autoCompactionEnabled = false;
		await hub.sendText("main", "안녕", src, "owner");
		expect(omo.commands.map((command) => command.type)).toEqual(["open_session", "prompt"]);
		expect(omo.autoCompactionEnabled).toBe(false);
	});

	test("interrupt aborts the turn and cancels a pending permission prompt so the turn can end", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "파일 써줘", src, "owner");
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		hub.onEvent({
			type: "extension_ui_request",
			sessionId: "rpc-1",
			id: "ui-1",
			method: "select",
			title: "Permission required: write zgw-note.txt",
			options: ["Allow once", "Allow always", "Deny"],
		});
		await hub.interrupt("main");
		expect(omo.commands.at(-1)).toEqual({ type: "abort", params: { sessionId: "rpc-1" } });
		expect(omo.sent).toEqual([{ type: "extension_ui_response", id: "ui-1", sessionId: "rpc-1", cancelled: true }]);
		expect(events.find((e) => e.type === "action.resolved")?.data).toMatchObject({ by: "cancelled" });
	});

	test("an aborted answer is reported as a notice, not an error", async () => {
		const { hub, events } = setup();
		await hub.sendText("main", "hi", src, "owner");
		hub.onEvent({ type: "message_start", sessionId: "rpc-1", message: { role: "assistant" } });
		hub.onEvent({
			type: "message_end",
			sessionId: "rpc-1",
			message: { role: "assistant", content: [], stopReason: "aborted", errorMessage: "This operation was aborted" },
		});
		expect(events.some((e) => e.type === "error")).toBe(false);
		expect(events.find((e) => e.type === "notice")?.data).toEqual({ message: "Stopped the task.", level: "info" });
	});

	test("assistant streaming maps to delta/final and settle completes the turn", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "hi", src, "owner");
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		hub.onEvent({ type: "message_start", sessionId: "rpc-1", message: { role: "user" } });
		consumePrompt(hub, omo);
		hub.onEvent({ type: "message_start", sessionId: "rpc-1", message: { role: "assistant" } });
		hub.onEvent({ type: "message_update", sessionId: "rpc-1", assistantMessageEvent: { type: "text_delta", delta: "안녕" } });
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "assistant", content: [{ type: "text", text: "안녕!" }] } });
		hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		const types = events.map((e) => e.type);
		expect(types).toContain("turn.started");
		expect(events.find((e) => e.type === "message.final")?.data).toMatchObject({ text: "안녕!" });
		expect(types.at(-1)).toBe("turn.completed");
	});

	test("a legacy app-server thread id is replaced by an absolute session path", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-hub-legacy-"));
		dirs.push(dir);
		const store = new Store(dir);
		store.createConversation("main", "main");
		store.setThread("main", "01a0d8d5-1f40-75c6-8a24-e72f48a48327");
		const omo = new FakeOmo();
		const hub = new Hub(store, new DialogGate(60_000), stt, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
		hub.attachOmo(omo as unknown as OmoClient);
		await hub.onOmoStatus("ready");
		await hub.sendText("main", "오?", src, "owner");
		expect(omo.commands[0]?.params.sessionPath).toBe("/sessions/zgw-main.jsonl");
		expect(store.getConversation("main")?.threadId).toBe("/sessions/zgw-main.jsonl");
	});

	test("thinking streams and finalizes under the same item as the answer", async () => {
		const { hub, events } = setup();
		await hub.sendText("main", "hi", src, "owner");
		hub.onEvent({ type: "message_start", sessionId: "rpc-1", message: { role: "assistant" } });
		hub.onEvent({ type: "message_update", sessionId: "rpc-1", assistantMessageEvent: { type: "thinking_delta", delta: "생각 중" } });
		hub.onEvent({
			type: "message_end",
			sessionId: "rpc-1",
			message: { role: "assistant", content: [{ type: "thinking", thinking: "생각 중" }, { type: "text", text: "답" }] },
		});
		const delta = events.find((e) => e.type === "thinking.delta");
		const final = events.find((e) => e.type === "thinking.final");
		const answer = events.find((e) => e.type === "message.final");
		expect(final?.data).toMatchObject({ text: "생각 중" });
		expect((delta?.data as { itemId: string }).itemId).toBe((answer?.data as { itemId: string }).itemId);
		expect((final?.data as { itemId: string }).itemId).toBe((answer?.data as { itemId: string }).itemId);
		expect(events.indexOf(final as Envelope)).toBeLessThan(events.indexOf(answer as Envelope));
	});

	test("events of unknown sessions are ignored", () => {
		const { hub, events } = setup();
		const before = events.length;
		hub.onEvent({ type: "agent_start", sessionId: "rpc-9" });
		expect(events.length).toBe(before);
	});

	test("permission select is relayed and the chosen option goes back as extension_ui_response", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "write", src, "owner");
		hub.onEvent({
			type: "extension_ui_request",
			sessionId: "rpc-1",
			id: "ui-7",
			method: "select",
			title: "Permission required: write\n\nFile: a.txt",
			options: ["Allow once", "Allow always", "Deny", "Deny with feedback"],
		});
		const req = events.find((e) => e.type === "action.request");
		expect(req?.data).toMatchObject({ permission: true, method: "select", detail: "File: a.txt" });
		const actionId = (req?.data as { actionId: string }).actionId;
		expect(hub.answerAction({ actionId, value: "Deny" })).toBe(true);
		expect(omo.sent).toEqual([{ type: "extension_ui_response", uiRequestId: "ui-7", sessionId: "rpc-1", value: "Deny" }]);
		expect(events.at(-1)?.type).toBe("action.resolved");
	});

	test("confirm and input dialogs map to confirmed / value responses", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "q", src, "owner");
		hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "c1", method: "confirm", title: "진행할까요?" });
		hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "i1", method: "input", title: "이유" });
		const [c, i] = events.filter((e) => e.type === "action.request").map((e) => (e.data as { actionId: string }).actionId);
		hub.answerAction({ actionId: c ?? "", confirmed: true });
		hub.answerAction({ actionId: i ?? "", value: "아직 안 돼" });
		expect(omo.sent).toEqual([
			{ type: "extension_ui_response", uiRequestId: "c1", sessionId: "rpc-1", confirmed: true },
			{ type: "extension_ui_response", uiRequestId: "i1", sessionId: "rpc-1", value: "아직 안 돼" },
		]);
	});

	test("an ask_user_question request shows one card, the answer goes back as answers/comment, and omo's resolution closes it", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "q", src, "owner");
		const frame = { type: "extension_ui_request", sessionId: "rpc-1", id: "q-1", method: "question", questions: [QUESTION], askedAtMs: 1, deadlineAtMs: 2 };
		hub.onEvent(frame);
		hub.onEvent(frame);
		const cards = events.filter((e) => e.type === "action.request");
		expect(cards.map((e) => e.data)).toEqual([expect.objectContaining({ actionId: scopedActionId("conv:main", "q-1"), sourceRequestId: "q-1", method: "question", questions: [QUESTION], deadlineAt: 2 })]);
		expect((hub.snapshot().approvals as unknown[]).length).toBe(1);
		const answers = { db: { selected: ["SQLite", "Postgres"] } };
		expect(hub.answerAction({ actionId: scopedActionId("conv:main", "q-1"), answers, comment: "둘 다" })).toBe(true);
		expect(omo.sent).toEqual([{ type: "extension_ui_response", id: "q-1", sessionId: "rpc-1", answers, comment: "둘 다" }]);
		hub.onEvent({ type: "question_resolved", sessionId: "rpc-1", id: "q-1", outcome: "answered", answers, comment: "둘 다" });
		expect(events.at(-1)).toMatchObject({ type: "action.resolved", data: { actionId: scopedActionId("conv:main", "q-1"), by: "user", answer: { kind: "question", answers } } });
		expect(hub.snapshot().approvals).toEqual([]);
		expect(hub.answerAction({ actionId: "q-1", cancel: true })).toBe(false);
	});

	test("native dialog and question cards carry their observed durable decision identities", async () => {
		const { hub, store, events } = setup();
		const decisions = new DecisionService(store, {
			liveBinding: (decision) => hub.decisionLiveBinding(decision),
			sendLive: (decision) => hub.sendDecisionLive(decision),
			dispatchMain: (input) => hub.dispatchDecisionMain(input),
			dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
			reconcile: (decision) => hub.reconcileDecisionMain(decision.ownerConv),
		}, () => {}, { onHistory: (event) => hub.publishStored(event) });
		hub.attachDecisions(decisions);
		try {
			// Given a current native owner with durable decision observation enabled.
			await hub.commands("main");

			// When a generic dialog and a grouped question are emitted.
			hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "confirm-id", method: "confirm", title: "Continue?" });
			hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "question-id", method: "question", questions: [QUESTION] });

			// Then each card carries the exact decision created from its scoped action alias.
			const cards = events.filter((event) => event.type === "action.request");
			for (const sourceRequestId of ["confirm-id", "question-id"]) {
				const actionId = scopedActionId("conv:main", sourceRequestId);
				const decision = store.getDecisionByAlias("conv:main", actionId);
				if (!decision) throw new Error(`decision_missing:${sourceRequestId}`);
				expect(cards.find((event) => (event.data as { actionId?: string }).actionId === actionId)?.data)
					.toMatchObject({ actionId, decisionId: decision.id });
			}
		} finally {
			decisions.stop();
			hub.onOmoStatus("disconnected");
			store.close();
		}
	});

	test("main and worker questions displayed in one conversation keep independent identities and answer routes", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "q", src, "owner");
		const worker = { conv: "main", scope: "work:w1", sessionId: "rpc-worker", sessionPath: "/sessions/work-w1.jsonl" };
		expect(hub.bindScopedUiOwner(worker)).toBe(true);
		hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "shared", method: "question", questions: [QUESTION] });
		hub.handleScopedUiRequest(worker, { type: "extension_ui_request", sessionId: "rpc-worker", id: "shared", method: "question", questions: [QUESTION] });

		const mainId = scopedActionId("conv:main", "shared");
		const workerId = scopedActionId("work:w1", "shared");
		expect(events.filter((event) => event.type === "action.request").map((event) => (event.data as { actionId: string }).actionId)).toEqual([mainId, workerId]);
		expect(hub.answerAction({ actionId: "shared", answers: { db: { selected: ["SQLite"] } } })).toBe(false);
		expect(hub.answerAction({ actionId: workerId, answers: { db: { selected: ["Postgres"] } } })).toBe(true);
		expect(hub.answerAction({ actionId: mainId, answers: { db: { selected: ["SQLite"] } } })).toBe(true);
		expect(omo.sent).toEqual([
			{ type: "extension_ui_response", id: "shared", sessionId: "rpc-worker", answers: { db: { selected: ["Postgres"] } }, comment: "" },
			{ type: "extension_ui_response", id: "shared", sessionId: "rpc-1", answers: { db: { selected: ["SQLite"] } }, comment: "" },
		]);

		hub.handleScopedQuestionResolution(worker, { type: "question_resolved", sessionId: "rpc-worker", id: "shared", outcome: "answered", answers: { db: { selected: ["Postgres"] } } });
		hub.onEvent({ type: "question_resolved", sessionId: "rpc-1", id: "shared", outcome: "answered", answers: { db: { selected: ["SQLite"] } } });
		expect(events.filter((event) => event.type === "action.resolved").map((event) => (event.data as { actionId: string }).actionId)).toEqual([workerId, mainId]);
	});

	test("main settle, interrupt, and rotation leave worker-owned UI requests answerable", async () => {
		const { hub, omo } = setup();
		await hub.sendText("main", "q", src, "owner");
		consumePrompt(hub, omo);
		const worker = { conv: "main", scope: "work:w1", sessionId: "rpc-worker", sessionPath: "/sessions/work-w1.jsonl" };
		expect(hub.bindScopedUiOwner(worker)).toBe(true);
		hub.handleScopedUiRequest(worker, { type: "extension_ui_request", sessionId: "rpc-worker", id: "worker-select", method: "select", title: "Worker", options: ["A"] });
		hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "main-select", method: "select", title: "Main", options: ["A"] });
		hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		expect(hub.answerAction({ actionId: scopedActionId("conv:main", "main-select"), value: "A" })).toBe(false);
		expect(hub.answerAction({ actionId: scopedActionId("work:w1", "worker-select"), value: "A" })).toBe(true);

		hub.handleScopedUiRequest(worker, { type: "extension_ui_request", sessionId: "rpc-worker", id: "worker-confirm", method: "confirm", title: "Continue?" });
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		await hub.interrupt("main");
		expect(hub.answerAction({ actionId: scopedActionId("work:w1", "worker-confirm"), confirmed: true })).toBe(true);

		hub.handleScopedUiRequest(worker, { type: "extension_ui_request", sessionId: "rpc-worker", id: "worker-question", method: "question", questions: [QUESTION] });
		hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		await hub.rotateSession("main", "manual");
		expect(hub.answerAction({ actionId: scopedActionId("work:w1", "worker-question"), answers: { db: { selected: ["SQLite"] } } })).toBe(true);
		expect(omo.sent.at(-1)).toEqual({
			type: "extension_ui_response",
			id: "worker-question",
			sessionId: "rpc-worker",
			answers: { db: { selected: ["SQLite"] } },
			comment: "",
		});
	});

	test("disconnect rejects stale worker handles, then replay binds the card to the reconnected owner", async () => {
		const { hub, omo, events } = setup();
		const oldOwner = { conv: "main", scope: "work:w1", sessionId: "rpc-worker-old", sessionPath: "/sessions/work-w1.jsonl" };
		const frame = { type: "extension_ui_request", sessionId: oldOwner.sessionId, id: "q-reconnect", method: "question", questions: [QUESTION] };
		expect(hub.bindScopedUiOwner(oldOwner)).toBe(true);
		hub.handleScopedUiRequest(oldOwner, frame);
		hub.onOmoStatus("disconnected");
		expect(hub.answerAction({ actionId: scopedActionId("work:w1", "q-reconnect"), cancel: true })).toBe(false);
		await hub.onOmoStatus("ready");

		const currentOwner = { ...oldOwner, sessionId: "rpc-worker-new" };
		expect(hub.bindScopedUiOwner(currentOwner)).toBe(true);
		hub.handleScopedUiRequest(currentOwner, { ...frame, sessionId: currentOwner.sessionId });
		hub.releaseScopedUiOwner(oldOwner);
		expect(events.filter((event) => event.type === "action.request")).toHaveLength(1);
		expect(hub.answerAction({ actionId: "q-reconnect", answers: { db: { selected: ["SQLite"] } } })).toBe(true);
		expect(omo.sent.at(-1)).toEqual({
			type: "extension_ui_response",
			id: "q-reconnect",
			sessionId: "rpc-worker-new",
			answers: { db: { selected: ["SQLite"] } },
			comment: "",
		});
	});

	test("generic dialogs retain their source IDs, survive owner loss, replay once, and reject stale handles", () => {
		const { hub, omo, events } = setup();
		const oldOwner = { conv: "main", scope: "work:w1", sessionId: "rpc-worker-old", sessionPath: "/sessions/work-w1.jsonl" };
		const select = { type: "extension_ui_request", sessionId: oldOwner.sessionId, id: "source-select", method: "select", title: "Choose", options: ["A"] };
		expect(hub.bindScopedUiOwner(oldOwner)).toBe(true);
		hub.handleScopedUiRequest(oldOwner, select);
		hub.releaseScopedUiOwner(oldOwner);

		const selectId = scopedActionId("work:w1", "source-select");
		expect(hub.answerAction({ actionId: selectId, value: "A" })).toBe(false);
		expect((hub.snapshot().approvals as { actionId: string }[]).map((card) => card.actionId)).toContain(selectId);

		const currentOwner = { ...oldOwner, sessionId: "rpc-worker-new" };
		expect(hub.bindScopedUiOwner(currentOwner)).toBe(true);
		hub.handleScopedUiRequest(currentOwner, { ...select, sessionId: currentOwner.sessionId });
		hub.handleScopedUiRequest(oldOwner, { type: "extension_ui_request", sessionId: oldOwner.sessionId, id: "stale-confirm", method: "confirm", title: "Stale?" });
		expect(events.filter((event) => event.type === "action.request")).toHaveLength(1);
		expect(hub.answerAction({ actionId: selectId, value: "A" })).toBe(true);
		expect(omo.sent.at(-1)).toEqual({ type: "extension_ui_response", uiRequestId: "source-select", sessionId: "rpc-worker-new", value: "A" });

		const confirm = { type: "extension_ui_request", sessionId: currentOwner.sessionId, id: "source-confirm", method: "confirm", title: "Continue?" };
		hub.handleScopedUiRequest(currentOwner, confirm);
		hub.releaseScopedUiOwner(currentOwner);
		const confirmId = scopedActionId("work:w1", "source-confirm");
		expect(hub.answerAction({ actionId: confirmId, confirmed: true })).toBe(false);
		expect((hub.snapshot().approvals as { actionId: string }[]).map((card) => card.actionId)).toContain(confirmId);

		const reconnectedOwner = { ...currentOwner, sessionId: "rpc-worker-reconnected" };
		expect(hub.bindScopedUiOwner(reconnectedOwner)).toBe(true);
		hub.handleScopedUiRequest(reconnectedOwner, { ...confirm, sessionId: reconnectedOwner.sessionId });
		expect(events.filter((event) => event.type === "action.request")).toHaveLength(2);
		expect(hub.answerAction({ actionId: "source-confirm", confirmed: true })).toBe(true);
		expect(omo.sent.at(-1)).toEqual({ type: "extension_ui_response", uiRequestId: "source-confirm", sessionId: "rpc-worker-reconnected", confirmed: true });
		expect((hub.snapshot().approvals as unknown[])).toEqual([]);
	});

	test("a raw alias shared by a generic dialog and grouped question is rejected before dispatch", async () => {
		const { hub, omo } = setup();
		await hub.sendText("main", "q", src, "owner");
		const worker = { conv: "main", scope: "work:w1", sessionId: "rpc-worker", sessionPath: "/sessions/work-w1.jsonl" };
		expect(hub.bindScopedUiOwner(worker)).toBe(true);
		hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "mixed", method: "confirm", title: "Main confirm" });
		hub.handleScopedUiRequest(worker, { type: "extension_ui_request", sessionId: worker.sessionId, id: "mixed", method: "question", questions: [QUESTION] });

		expect(hub.answerAction({ actionId: "mixed", cancel: true })).toBe(false);
		expect(omo.sent).toEqual([]);
		expect((hub.snapshot().approvals as { actionId: string }[]).map((card) => card.actionId)).toEqual([
			scopedActionId("conv:main", "mixed"),
			scopedActionId("work:w1", "mixed"),
		]);
		expect(hub.answerAction({ actionId: scopedActionId("conv:main", "mixed"), confirmed: true })).toBe(true);
		expect(hub.answerAction({ actionId: scopedActionId("work:w1", "mixed"), cancel: true })).toBe(true);
		expect(omo.sent).toEqual([
			{ type: "extension_ui_response", uiRequestId: "mixed", sessionId: "rpc-1", confirmed: true },
			{ type: "extension_ui_response", id: "mixed", sessionId: "rpc-worker", cancelled: true },
		]);
	});

	test("released stale events and pending sync cannot establish authority before a legitimate reattachment", () => {
		const { hub, omo, events } = setup();
		const oldOwner = { conv: "main", scope: "work:w1", sessionId: "rpc-worker-old", sessionPath: "/sessions/work-w1.jsonl" };
		const question = { type: "extension_ui_request", sessionId: oldOwner.sessionId, id: "live-question", method: "question", questions: [QUESTION] };
		expect(hub.bindScopedUiOwner(oldOwner)).toBe(true);
		hub.handleScopedUiRequest(oldOwner, question);
		hub.releaseScopedUiOwner(oldOwner);

		hub.handleScopedUiRequest(oldOwner, { type: "extension_ui_request", sessionId: oldOwner.sessionId, id: "late-old", method: "confirm", title: "Late" });
		hub.syncScopedQuestions(oldOwner, []);
		expect(events.filter((event) => event.type === "action.resolved")).toEqual([]);
		expect((hub.snapshot().approvals as { actionId: string }[]).map((card) => card.actionId)).toEqual([scopedActionId("work:w1", "live-question")]);

		const currentOwner = { ...oldOwner, sessionId: "rpc-worker-new" };
		expect(hub.bindScopedUiOwner(currentOwner)).toBe(true);
		hub.syncScopedQuestions(currentOwner, [{ id: "live-question", questions: [QUESTION] }]);
		hub.releaseScopedUiOwner(oldOwner);
		expect(hub.answerAction({ actionId: "live-question", answers: { db: { selected: ["SQLite"] } } })).toBe(true);
		expect(omo.sent.at(-1)).toEqual({
			type: "extension_ui_response",
			id: "live-question",
			sessionId: "rpc-worker-new",
			answers: { db: { selected: ["SQLite"] } },
			comment: "",
		});
		hub.handleScopedQuestionResolution(currentOwner, {
			type: "question_resolved",
			sessionId: currentOwner.sessionId,
			id: "live-question",
			outcome: "answered",
			answers: { db: { selected: ["SQLite"] } },
		});
	});

	test("disconnected events cannot bind an unstarted transport or consume generic cards", async () => {
		const { hub, omo, events } = setup();
		const oldOwner = { conv: "main", scope: "work:w1", sessionId: "rpc-worker-old", sessionPath: "/sessions/work-w1.jsonl" };
		expect(hub.bindScopedUiOwner(oldOwner)).toBe(true);
		hub.handleScopedUiRequest(oldOwner, { type: "extension_ui_request", sessionId: oldOwner.sessionId, id: "live-confirm", method: "confirm", title: "Confirm" });
		await hub.onOmoStatus("disconnected");

		hub.attachOmo(new OmoClient("ws://127.0.0.1:1", "not-started", { onEvent: (event) => hub.onEvent(event), onStatus: (status) => void hub.onOmoStatus(status) }));
		expect(hub.bindScopedUiOwner(oldOwner)).toBe(false);
		hub.handleScopedUiRequest(oldOwner, { type: "extension_ui_request", sessionId: oldOwner.sessionId, id: "late-confirm", method: "confirm", title: "Late" });
		expect(hub.answerAction({ actionId: scopedActionId("work:w1", "live-confirm"), confirmed: true })).toBe(false);
		expect((hub.snapshot().approvals as { actionId: string }[]).map((card) => card.actionId)).toEqual([scopedActionId("work:w1", "live-confirm")]);
		expect(events.some((event) => event.type === "action.resolved" && (event.data as { by?: string }).by === "user")).toBe(false);

		hub.attachOmo(omo as unknown as OmoClient);
		await hub.onOmoStatus("ready");
		const currentOwner = { ...oldOwner, sessionId: "rpc-worker-new" };
		expect(hub.bindScopedUiOwner(currentOwner)).toBe(true);
		hub.handleScopedUiRequest(currentOwner, {
			type: "extension_ui_request",
			sessionId: currentOwner.sessionId,
			id: "live-confirm",
			method: "confirm",
			title: "Confirm",
		});
		expect(hub.answerAction({ actionId: "live-confirm", confirmed: true })).toBe(true);
		expect(omo.sent.at(-1)).toEqual({ type: "extension_ui_response", uiRequestId: "live-confirm", sessionId: "rpc-worker-new", confirmed: true });
	});

	test("connecting with no unfinished turn opens no session", () => {
		const { omo } = setup();
		expect(omo.commands).toEqual([]);
	});

	test("voice input is transcribed and marked with the voice trust tier", async () => {
		const { hub, events } = setup();
		await hub.sendVoice("main", new Blob(["x"]), "v.webm", src);
		expect(events.find((e) => e.type === "message.user")?.data).toMatchObject({ text: "음성으로 한 말", trust: "owner-voice" });
	});
});

describe("Hub recovery after a gateway restart", () => {
	const PATH = "/sessions/zgw-main.jsonl";
	const msg = (id: string, role: string, extra: Record<string, unknown> = {}) => ({ type: "message", id, timestamp: "2099-01-01T00:00:00.000Z", message: { role, ...extra } });
	const text = (t: string) => [{ type: "text", text: t }];

	function restarted(configure: (omo: FakeOmo) => void) {
		const dir = mkdtempSync(join(tmpdir(), "zgw-hub-recover-"));
		dirs.push(dir);
		const store = new Store(dir);
		store.createConversation("main", "main");
		store.setThread("main", PATH);
		store.appendEvent("main", "message.user", { text: "긴 작업 해줘" });
		store.appendEvent("main", "turn.started", {});
		store.appendEvent("main", "message.final", { itemId: "m1", text: "시작할게요" });
		const omo = new FakeOmo();
		configure(omo);
		const events: Envelope[] = [];
		const hub = new Hub(store, new DialogGate(60_000), stt, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, (e) => events.push(e));
		hub.attachOmo(omo as unknown as OmoClient);
		return { hub, omo, store, events };
	}
	const prompts = (omo: FakeOmo) => omo.commands.filter((c) => c.type === "prompt").map((c) => promptBody(c.params.message));
	const finals = (events: Envelope[]) => events.filter((e) => e.type === "message.final").map((e) => (e.data as { text: string }).text);
	const noticeKinds = (events: Envelope[]) => events.filter((e) => e.type === "notice").map((e) => (e.data as { kind: string }).kind);

	test("a turn still running in omo is reattached, missed answers are filled, and live events finish it", async () => {
		const { hub, omo, events } = restarted((omo) => {
			omo.streaming = true;
			omo.entries = [msg("e1", "user", { content: text("긴 작업 해줘") }), msg("e2", "assistant", { content: text("시작할게요"), stopReason: "toolUse" }), msg("e3", "toolResult"), msg("e4", "assistant", { content: text("중간 보고"), stopReason: "toolUse" })];
		});
		await hub.onOmoStatus("ready");
		expect(omo.commands[0]).toMatchObject({ type: "open_session", params: { sessionPath: PATH, promptSurface: "app" } });
		expect(finals(events)).toEqual(["중간 보고"]);
		expect(noticeKinds(events)).toEqual(["reattached"]);
		expect(prompts(omo)).toEqual([]);
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "assistant", content: text("다 했어요") } });
		hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		expect(finals(events)).toEqual(["중간 보고", "다 했어요"]);
		expect(events.at(-1)?.type).toBe("turn.completed");
	});

	test("a turn that finished while the gateway was down shows its answer and completes, advancing the ledger cursor", async () => {
		const { hub, omo, store, events } = restarted((omo) => {
			omo.entries = [msg("e1", "user", { content: text("긴 작업 해줘") }), msg("e2", "assistant", { content: text("다 했어요"), stopReason: "stop" })];
		});
		await hub.onOmoStatus("ready");
		expect(finals(events)).toEqual(["다 했어요"]);
		expect(noticeKinds(events)).toEqual(["recovered"]);
		expect(events.at(-1)?.type).toBe("turn.completed");
		expect(prompts(omo)).toEqual([]);
		expect(store.getLedger("main")?.lastEntryId).toBe("e2");
	});

	test("a legacy continuation with uncertain consumption is not dispatched again", async () => {
		const { hub, omo, store, events } = restarted((omo) => {
			omo.entries = [msg("e1", "user", { content: text("긴 작업 해줘") }), msg("e2", "assistant", { content: text("시작할게요"), stopReason: "toolUse" }), msg("e3", "toolResult")];
		});
		// A pre-ledger cursor has no stored evidence before it: the first read is a full one, later reads are incremental.
		store.setCursor("main", "e0");
		await hub.onOmoStatus("ready");
		expect(omo.commands.find((c) => c.type === "get_entries")?.params).toEqual({ sessionId: "rpc-1", maxBytes: PAGE_BYTES });
		expect(prompts(omo)).toHaveLength(1);
		expect(String(prompts(omo)[0])).toStartWith("[게이트웨이 알림]");
		await hub.recover();
		await hub.recover();
		expect(prompts(omo)).toHaveLength(1);
		const reads = omo.commands.filter((c) => c.type === "get_entries");
		expect(reads.length).toBeGreaterThan(2);
		expect(reads.slice(1).every((c) => c.params.since === "e3")).toBe(true);
		expect(noticeKinds(events)).toEqual(["auto-continue", "user-input-consumption-unknown"]);
		expect(events.some((event) => event.type === "turn.completed")).toBe(false);
	});

	test("a prompt that never reached omo is sent again as the original instruction", async () => {
		const { hub, omo } = restarted((omo) => {
			omo.entries = [];
		});
		await hub.onOmoStatus("ready");
		expect(prompts(omo)).toEqual(["긴 작업 해줘"]);
	});

	test("failed activity recovery remains unknown instead of claiming idle", async () => {
		const { hub } = restarted((omo) => {
			omo.entriesError = new Error("owned_recovery_failure");
		});
		const recovery = await hub.onOmoStatus("ready");
		expect(recovery).toBeNumber();
		if (recovery === null) throw new Error("activity_recovery_token_missing");
		expect(hub.finishActivityRecovery(recovery)).toBe(false);
		expect(hub.activity("main")).toMatchObject({ main: false, works: 0, state: "unknown" });
	});

	test("a question still pending in omo is re-armed without a second card, and a card omo no longer has is closed", async () => {
		const { hub, omo, store, events } = restarted((omo) => {
			omo.streaming = true;
			omo.pendingQuestions = [{ type: "extension_ui_request", method: "question", id: "q-live", questions: [QUESTION], deadlineAtMs: 5 }];
		});
		store.appendEvent("main", "action.request", { actionId: "q-live", conv: "main", method: "question", questions: [QUESTION] });
		store.appendEvent("main", "action.request", { actionId: "q-gone", conv: "main", method: "question", questions: [QUESTION] });
		await hub.onOmoStatus("ready");
		expect(events.filter((e) => e.type === "action.request")).toEqual([]);
		expect(events.filter((e) => e.type === "action.resolved").map((e) => e.data)).toEqual([expect.objectContaining({ actionId: "q-gone", by: "cancelled" })]);
		expect(hub.answerAction({ actionId: "q-live", answers: { db: { selected: ["SQLite"] } } })).toBe(true);
		expect(omo.sent).toEqual([{ type: "extension_ui_response", id: "q-live", sessionId: "rpc-1", answers: { db: { selected: ["SQLite"] } }, comment: "" }]);
	});

	test("an open question card alone reattaches the session after a restart, even with no unfinished turn", async () => {
		const { hub, omo, store } = restarted((omo) => {
			omo.pendingQuestions = [{ id: "q-late", questions: [QUESTION] }];
		});
		store.appendEvent("main", "turn.completed", { status: "completed" });
		store.appendEvent("main", "action.request", { actionId: "q-late", conv: "main", method: "question", questions: [QUESTION] });
		await hub.onOmoStatus("ready");
		expect(omo.commands.map((c) => c.type)).toEqual(["open_session"]);
		expect(hub.answerAction({ actionId: "q-late", cancel: true })).toBe(true);
	});
});

describe("Hub ask_user_question whose card never arrives", () => {
	const ASK = { type: "tool_execution_start", sessionId: "rpc-1", toolCallId: "call-1", toolName: "ask_user_question", args: { questions: [QUESTION] } };

	test("re-attaching picks up the question omo still waits on and shows it as a card", async () => {
		const { hub, omo, next } = setup(0);
		await hub.sendText("main", "질문해 줘", src, "owner");
		omo.pendingQuestions = [{ id: "q-routed", toolCallId: "call-1", questions: [QUESTION] }];
		const card = next("action.request");
		hub.onEvent(ASK);
		expect((await card).data).toMatchObject({ actionId: scopedActionId("conv:main", "q-routed"), sourceRequestId: "q-routed", method: "question" });
		expect(omo.commands.filter((c) => c.type === "open_session")).toHaveLength(2);
	});

	test("when omo has no such question either, its text is shown as a warning notice", async () => {
		const { hub, next } = setup(0);
		await hub.sendText("main", "질문해 줘", src, "owner");
		const notice = next("notice");
		hub.onEvent(ASK);
		const data = (await notice).data as { kind: string; message: string };
		expect(data.kind).toBe("question-unreachable");
		expect(data.message).toContain("[DB] Which databases? (multiple choices allowed): SQLite / Postgres");
	});

	test("a card that arrives normally cancels the recovery", async () => {
		const { hub, omo, events } = setup(0);
		await hub.sendText("main", "질문해 줘", src, "owner");
		const timers = new Map<ReturnType<typeof setTimeout>, () => void>();
		let serial = 0;
		const schedule = spyOn(globalThis, "setTimeout").mockImplementation(((callback: () => void) => {
			const id = ++serial as unknown as ReturnType<typeof setTimeout>;
			timers.set(id, callback);
			return id;
		}) as typeof setTimeout);
		const cancel = spyOn(globalThis, "clearTimeout").mockImplementation((id) => {
			timers.delete(id as ReturnType<typeof setTimeout>);
		});
		try {
			hub.onEvent(ASK);
			hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", method: "question", id: "q-direct", toolCallId: "call-1", questions: [QUESTION] });
			for (const callback of timers.values()) callback();
			expect(omo.commands.filter((c) => c.type === "open_session")).toHaveLength(1);
			expect(events.filter((e) => e.type === "notice")).toEqual([]);
			expect(hub.answerAction({ actionId: "q-direct", cancel: true })).toBe(true);
		} finally {
			schedule.mockRestore();
			cancel.mockRestore();
		}
	});
});

describe("Hub session rotation", () => {
	const HOUR = 60 * 60 * 1000;
	const NEW_PATH = /\/zgw-main-\d{8}T\d{6}Z-[a-f0-9]{8}\.jsonl$/;

	function rotating(opts: { offsetMs?: () => number; bytes?: number } = {}) {
		const dir = mkdtempSync(join(tmpdir(), "zgw-hub-rotate-"));
		dirs.push(dir);
		const sessionDir = join(dir, "sessions");
		mkdirSync(sessionDir);
		const store = new Store(dir);
		const transcript = new TranscriptLog(join(dir, "transcripts"), "Asia/Seoul");
		const events: Envelope[] = [];
		const omo = new FakeOmo();
		const hub = new Hub(
			store,
			new DialogGate(60_000),
			stt,
			{
				cwd: "/work",
				sessionDir,
				permissionPreset: "read-only",
				sttLanguage: "ko",
				now: () => Date.now() + (opts.offsetMs?.() ?? 0),
				transcript,
			},
			(e) => events.push(e),
		);
		hub.attachOmo(omo as unknown as OmoClient);
		hub.onOmoStatus("ready");
		const answer = (text: string) => hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "assistant", content: [{ type: "text", text }] } });
		if (opts.bytes !== undefined) {
			const path = join(dir, "large-session.jsonl");
			writeFileSync(path, " ".repeat(opts.bytes));
			store.setThread("main", path);
		}
		const prompts = () => omo.commands.filter((c) => c.type === "prompt").map((c) => promptBody(c.params.message));
		return { hub, omo, store, events, dir, answer, prompts };
	}

	test("manual rotation closes the old session, moves to a new file, and hands recent context to the next prompt once", async () => {
		const { hub, omo, store, events, dir, answer, prompts } = rotating();
		await hub.sendText("main", "안녕", src, "owner");
		consumePrompt(hub, omo);
		answer("반가워요");
		hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		const before = store.getConversation("main")?.threadId;
		await hub.rotateSession("main", "manual");
		const after = store.getConversation("main")?.threadId ?? "";
		expect(omo.commands.find((c) => c.type === "close_session")?.params).toEqual({ sessionId: "rpc-1" });
		expect(after).toMatch(NEW_PATH);
		expect(events.find((e) => e.type === "session.rotated")?.data).toEqual({ reason: "manual", from: before, to: after });
		await hub.sendText("main", "다음", src, "owner");
		await hub.sendText("main", "또", src, "owner");
		expect(omo.commands.filter((c) => c.type === "open_session").at(-1)?.params.sessionPath).toBe(after);
		const [, handedOff, plain] = prompts();
		expect(handedOff).toContain("Me: 안녕\nZig: 반가워요");
		expect(handedOff).toContain(`이전 세션의 전체 기록은 ${before}`);
		expect(handedOff).toEndWith("[이번 메시지]\n다음");
		expect(plain).toBe("또");
		const day = readdirSync(join(dir, "transcripts", "main"))[0] ?? "";
		const lines = readFileSync(join(dir, "transcripts", "main", day), "utf8").trim().split("\n").map((l) => JSON.parse(l));
		expect(lines.map((l) => [l.role, l.event ?? l.text])).toEqual([
			["user", "안녕"],
			["assistant", "반가워요"],
			["system", "session.rotated"],
			["user", "다음"],
			["user", "또"],
		]);
		expect(lines.at(-1).session).toBe(after);
	});

	test("the hand-off names the agent's lines with the agent name the gateway keeps", async () => {
		const { hub, omo, store, answer, prompts } = rotating();
		saveProfile(store, { agentName: "자비스" });
		await hub.sendText("main", "안녕", src, "owner");
		consumePrompt(hub, omo);
		answer("반가워요");
		hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		await hub.rotateSession("main", "manual");
		await hub.sendText("main", "다음", src, "owner");
		expect(prompts().at(-1)).toContain("Me: 안녕\n자비스: 반가워요");
	});

	test("missing or unknown readiness retains the exact source without closing it", async () => {
		const { hub, omo, store } = rotating();
		await hub.sendText("main", "establish parent", src, "owner");
		consumePrompt(hub, omo);
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		const source = store.getConversation("main")?.threadId;
		omo.continuity = "unknown";
		await expect(hub.rotateSession("main", "manual")).rejects.toThrow("session_ownership_unknown");
		expect(omo.commands.some((command) => command.type === "close_session")).toBe(false);
		expect(store.getConversation("main")?.threadId).toBe(source);
	});

	test("input queued during readiness invalidates retirement and dispatches once on the source", async () => {
		const { hub, omo, store, events, prompts } = rotating();
		await hub.sendText("main", "establish parent", src, "owner");
		consumePrompt(hub, omo);
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		const source = store.getConversation("main")?.threadId;
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const command = omo.command.bind(omo);
		omo.command = async (type, params = {}) => {
			const result = await command(type, params);
			if (type === "extension_request" && params.name === "zgw.continuity_readiness") {
				entered.resolve();
				await release.promise;
			}
			return result;
		};
		const rotation = hub.rotateSession("main", "manual").catch((error: unknown) => error);
		await entered.promise;
		expect(hub.snapshot().sessionTransitions).toEqual(["main"]);
		expect(events.filter((event) => event.type === "session.transition").at(-1)?.data).toEqual({
			active: true,
			label: "Switching session",
		});
		const queued = hub.sendText("main", "queued during readiness", src, "owner");
		expect(prompts()).toEqual(["establish parent"]);
		release.resolve();
		expect(await rotation).toBeInstanceOf(Error);
		await queued;
		expect(hub.snapshot().sessionTransitions).toEqual([]);
		expect(events.filter((event) => event.type === "session.transition").at(-1)?.data).toEqual({
			active: false,
			label: null,
		});
		expect(store.getConversation("main")?.threadId).toBe(source);
		expect(prompts()).toEqual(["establish parent", "queued during readiness"]);
		expect(omo.commands.some((command) => command.type === "close_session")).toBe(false);
	});

	test("input admitted after close starts waits and dispatches once on the successor", async () => {
		const { hub, omo, store, prompts } = rotating();
		await hub.sendText("main", "establish parent", src, "owner");
		consumePrompt(hub, omo);
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		const source = store.getConversation("main")?.threadId;
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const command = omo.command.bind(omo);
		omo.command = async (type, params = {}) => {
			if (type === "close_session") {
				entered.resolve();
				await release.promise;
			}
			return command(type, params);
		};
		const rotation = hub.rotateSession("main", "manual");
		await entered.promise;
		const queued = hub.sendText("main", "queued after close admission", src, "owner");
		expect(prompts()).toEqual(["establish parent"]);
		release.resolve();
		await rotation;
		await queued;
		expect(store.getConversation("main")?.threadId).not.toBe(source);
		expect(prompts()).toHaveLength(2);
		const successorPrompt = prompts().at(-1) ?? "";
		expect(successorPrompt).toEndWith("[이번 메시지]\nqueued after close admission");
		expect(successorPrompt.match(/queued after close admission/g)).toHaveLength(1);
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(2);
	});

	test("uncertain close pins queued input until inventory confirms retirement", async () => {
		const { hub, omo, store, events, prompts } = rotating();
		await hub.sendText("main", "establish parent", src, "owner");
		consumePrompt(hub, omo);
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		const source = store.getConversation("main")?.threadId;
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const command = omo.command.bind(omo);
		omo.command = async (type, params = {}) => {
			if (type === "close_session") {
				entered.resolve();
				await release.promise;
				throw new Error("fixture close failed");
			}
			return command(type, params);
		};
		const rotation = hub.rotateSession("main", "manual").catch((error: unknown) => error);
		await entered.promise;
		const queued = hub.sendText("main", "must remain pinned", src, "owner").catch((error: unknown) => error);
		release.resolve();
		expect(await rotation).toBeInstanceOf(Error);
		expect(await queued).toBeUndefined();
		expect(store.getConversation("main")?.threadId).toBe(source);
		expect(events.filter((event) => event.type === "session.close.unknown")).toHaveLength(1);
		expect(prompts()).toEqual(["establish parent"]);
		try {
			await hub.recover();
			expect(store.getConversation("main")?.threadId).not.toBe(source);
			expect(events.filter((event) => event.type === "session.rotated")).toHaveLength(1);
			expect(prompts()).toHaveLength(2);
		} finally {
			await hub.onOmoStatus("disconnected");
			store.close();
		}
	});

	test.each(["close-error", "retained-attachment", "malformed-registry"])("uncertain retirement %s reconciles ownership before input replay", async (failure) => {
		const { hub, omo, store, events, prompts } = rotating();
		await hub.commands("main");
		const source = store.getConversation("main")?.threadId;
		const command = omo.command.bind(omo);
		omo.command = async (type, params) => {
			const result = await command(type, params);
			if (type === "close_session" && failure === "close-error") throw new Error("fixture close failed");
			if (type === "list_sessions") return { sessions: failure === "malformed-registry" ? null : [{ sessionId: "rpc-1", sessionPath: source }] };
			return result;
		};
		await expect(hub.rotateSession("main", "manual")).rejects.toThrow();
		try {
			await hub.sendText("main", "retained pending input", src, "owner");
			expect(store.pendingMainUsers("main")).toHaveLength(1);
			expect(prompts()).toHaveLength(0);
			await hub.onOmoStatus("disconnected");
			await hub.onOmoStatus("ready");
			expect(store.getConversation("main")?.threadId).toBe(source);
			expect(events.filter((event) => event.type === "session.close.unknown")).toHaveLength(1);
			expect(events.filter((event) => event.type === "session.rotated")).toHaveLength(0);
			if (failure === "malformed-registry") {
				expect(store.pendingMainUsers("main")).toHaveLength(1);
				expect(prompts()).toHaveLength(0);
				expect(events.filter((event) => event.type === "session.close.resolved")).toHaveLength(0);
			} else {
				expect(events.filter((event) => event.type === "session.close.resolved")).toHaveLength(1);
				expect(prompts()).toHaveLength(1);
			}
		} finally {
			await hub.onOmoStatus("disconnected");
			store.close();
		}
	});

	test("gateway reports and pending approvals hold ordinary manual retirement", async () => {
		const { hub, omo } = rotating();
		await hub.commands("main");
		const held = Promise.withResolvers<Response>();
		const report = hub.admitWorkRequest(() => held.promise);
		try {
			await expect(hub.rotateSession("main", "manual")).rejects.toThrow("turn_running");
		} finally { held.resolve(new Response()); await report; }
		hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "held-approval", method: "confirm", title: "Fixture approval", message: "Continue?" });
		await expect(hub.rotateSession("main", "manual")).rejects.toThrow("turn_running");
		expect(omo.commands.filter((call) => call.type === "close_session")).toHaveLength(0);
		hub.answerAction({ actionId: "held-approval", confirmed: false }, "main");
	});

	test("a work recovery that meets a session replacement runs when the replacement ends (bug 666)", async () => {
		const { hub, omo } = rotating();
		await hub.commands("main");
		let runs = 0;
		const recover = () => hub.admitWorkRecovery(async () => { runs++; return new Response(); });
		expect((await recover()).status).toBe(200);
		expect(runs).toBe(1);
		const gate = Promise.withResolvers<void>();
		const command = omo.command.bind(omo);
		omo.command = async (type, params) => {
			const result = await command(type, params);
			if (type === "close_session") await gate.promise;
			return result;
		};
		const entered = omo.waitFor("close_session", 1);
		const rotation = hub.rotateSession("main", "manual");
		let recovery: Promise<Response> | undefined;
		try {
			await entered;
			expect((await hub.admitWorkRequest(async () => new Response())).status).toBe(409);
			recovery = recover();
			expect(runs).toBe(1);
		} finally { gate.resolve(); await rotation; }
		expect((await recovery)?.status).toBe(200);
		expect(runs).toBe(2);
	});

	test("an admitted model change holds retirement until its native mutation finishes", async () => {
		const { hub, omo } = rotating();
		await hub.commands("main");
		const gate = Promise.withResolvers<void>();
		const command = omo.command.bind(omo);
		omo.command = async (type, params) => {
			const result = await command(type, params);
			if (type === "get_available_models") await gate.promise;
			return result;
		};
		const entered = omo.waitFor("get_available_models", 1);
		const selecting = hub.setModel("chatgpt-subscription", "gpt-6");
		try {
			await entered;
			await expect(hub.rotateSession("main", "manual")).rejects.toThrow("turn_running");
			expect(omo.commands.filter((call) => call.type === "close_session")).toHaveLength(0);
		} finally { gate.resolve(); await selecting; }
	});

	test("rotation is refused while a turn is running", async () => {
		const { hub } = rotating();
		await hub.sendText("main", "긴 작업", src, "owner");
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		await expect(hub.rotateSession("main", "manual")).rejects.toThrow("turn_running");
	});

	test("a session file over the old size limit stays on the same session", async () => {
		const { hub, omo, store, prompts } = rotating();
		await hub.sendText("main", "첫 메시지", src, "owner");
		const before = store.getConversation("main")?.threadId;
		writeFileSync(before ?? "", new Uint8Array(9 * 1024 * 1024));
		await hub.sendText("main", "두 번째", src, "owner");
		expect(omo.commands.filter((c) => c.type === "close_session")).toHaveLength(0);
		expect(store.getConversation("main")?.threadId).toBe(before);
		expect(prompts()).toEqual(["첫 메시지", "두 번째"]);
	});

	test("the automatic sweep treats three hours as eligibility and rotates only a used quiet session", async () => {
		let offset = 0;
		const { hub, omo, store } = rotating({ offsetMs: () => offset });
		await hub.sendText("main", "오늘 할 일", src, "owner");
		consumePrompt(hub, omo);
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		const before = store.getConversation("main")?.threadId;
		offset = 2 * HOUR;
		await hub.sweepSessions();
		expect(omo.commands.some((c) => c.type === "close_session")).toBe(false);
		expect(store.getConversation("main")?.threadId).toBe(before);
		offset = 4 * HOUR;
		await hub.sweepSessions();
		const rotated = store.getConversation("main")?.threadId;
		expect(rotated).not.toBe(before);
		omo.commands.length = 0;
		offset = 8 * HOUR;
		await hub.sweepSessions();
		expect(omo.commands.some((c) => c.type === "close_session")).toBe(false);
		expect(store.getConversation("main")?.threadId).toBe(rotated);
	});

	test("a synchronous overflow failure keeps the session and never replays the prompt", async () => {
		const { hub, omo, store, events, prompts } = rotating();
		omo.failPrompts = ["prompt: Context overflow recovery failed after one compact-and-retry attempt."];
		await hub.sendText("main", "hello", src, "owner");
		expect(prompts()).toEqual(["hello"]);
		expect(store.getConversation("main")?.threadId).toMatch(/\/zgw-main\.jsonl$/);
		expect(omo.commands.some((c) => c.type === "close_session")).toBe(false);
		expect(events.filter((e) => e.type === "error").at(-1)?.data).toMatchObject({ kind: "continuity-protected" });
	});

	test("an asynchronous overflow failure keeps the session and never replays the prompt", async () => {
		const { hub, omo, store, events, prompts } = rotating();
		await hub.sendText("main", "hello", src, "owner");
		const before = store.getConversation("main")?.threadId;
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		hub.onEvent({
			type: "message_end",
			sessionId: "rpc-1",
			message: { role: "assistant", content: [], stopReason: "error", errorMessage: "Prompt is too long · the request is ~1337753 tokens (limit 1000000)" },
		});
		consumePrompt(hub, omo);
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		expect(prompts()).toEqual(["hello"]);
		expect(store.getConversation("main")?.threadId).toBe(before);
		expect(omo.commands.some((c) => c.type === "close_session")).toBe(false);
		expect(events.filter((e) => e.type === "error").at(-1)?.data).toMatchObject({ kind: "continuity-protected" });
	});

	test("public Android envelopes match notices emitted by the real Hub", async () => {
		// Given: the public shared display fixture, not an alternate notice renderer.
		const fixture: unknown = JSON.parse(readFileSync(join(import.meta.dir, "../../android/core/src/test/resources/compaction-envelopes.json"), "utf8"));
		if (typeof fixture !== "object" || fixture === null) throw new Error("invalid_public_compaction_fixture");
		const { hub, events } = rotating();
		await hub.models();
		// The shipped Android fixture holds the Korean copy, so the Hub speaks Korean here.
		setServerLanguage(() => "ko");
		try {
		for (const [scenario, expected] of Object.entries(fixture)) {
			if (!Array.isArray(expected)) throw new Error("invalid_public_compaction_envelopes");
			const first: unknown = expected[0];
			if (typeof first !== "object" || first === null || !("data" in first) || typeof first.data !== "object" ||
				first.data === null || !("requestId" in first.data) || typeof first.data.requestId !== "string") throw new Error("missing_public_request_id");
			const requestId = first.data.requestId;
			const at = events.length;
			// When: native start and terminal events traverse the normal Hub path.
			hub.onEvent({ type: "compaction_start", sessionId: "rpc-1", requestId, reason: "threshold" });
			const end = { type: "compaction_end", sessionId: "rpc-1", requestId, reason: "threshold",
				accepted: scenario === "success", aborted: scenario === "cancelled",
				...(scenario === "failure-duplicate" ? { failure: { kind: "refused" }, errorMessage: "PRIVATE_FIXTURE" } : {}) };
			hub.onEvent(end);
			if (scenario === "failure-duplicate") hub.onEvent(end);
			// Then: shipped-copy equality keeps Android fixtures tied to actual gateway output.
			const shape = (event: unknown) => {
				if (typeof event !== "object" || event === null || !("type" in event) || !("data" in event)) throw new Error("invalid_public_envelope");
				return { type: event.type, data: event.data };
			};
			expect(events.slice(at).filter((event) => event.type === "notice" || event.type === "error").map(shape)).toEqual(expected.map(shape));
		}
		} finally {
			setServerLanguage(() => "en");
		}
	});

	test("blocking compaction deduplicates safe progress and structured failure through reconnect", async () => {
		// Given: the normal Hub fixture owns a native session.
		const { hub, events, prompts } = rotating();
		await hub.sendText("main", "public fixture input", src, "owner");
		const start = { type: "compaction_start", sessionId: "rpc-1", reason: "threshold", requestId: "compact-safe" };
		const end = { ...start, type: "compaction_end", aborted: true, accepted: false,
			rejectionCause: "cancelled-by-extension", failure: { kind: "refused", provider: "PRIVATE_FIXTURE", model: "PRIVATE_FIXTURE" },
			errorMessage: "PRIVATE_FIXTURE" };
		// When: a failed extension cancellation and its duplicates arrive.
		hub.onEvent(start);
		hub.onEvent(start);
		hub.onEvent(end);
		hub.onEvent(end);
		await hub.onOmoStatus("disconnected");
		await hub.onOmoStatus("ready");
		hub.onEvent(end);
		// Then: one start and one failure reach both live consumers and history.
		const notices = events.filter((event) => ["notice", "error"].includes(event.type) &&
			String((event.data as { kind?: string }).kind).startsWith("compaction-"));
		expect(notices.map((event) => event.type)).toEqual(["notice", "error"]);
		expect(notices.map((event) => (event.data as { kind: string }).kind)).toEqual(["compaction-started", "compaction-failed"]);
		expect(notices[1]?.data).toMatchObject({ failureKind: "refused", requestId: "compact-safe", action: "retry" });
		expect(events.filter((event) => event.type === "session.compaction").map((event) => (event.data as { status: string }).status)).toEqual(["running", "failed"]);
		expect(JSON.stringify(events)).not.toContain("PRIVATE_FIXTURE");
		expect(prompts()).toEqual(["public fixture input"]);
	});

	test("compaction cancellation and failure are surfaced without replacing the session", async () => {
		const { hub, omo, store, events, prompts } = rotating();
		await hub.sendText("main", "hello", src, "owner");
		const before = store.getConversation("main")?.threadId;
		hub.onEvent({ type: "compaction_start", sessionId: "rpc-1", reason: "overflow", requestId: "compact-1" });
		hub.onEvent({ type: "compaction_end", sessionId: "rpc-1", reason: "overflow", requestId: "compact-1", aborted: true });
		hub.onEvent({ type: "compaction_end", sessionId: "rpc-1", reason: "threshold", requestId: "compact-2", errorMessage: "provider unavailable" });
		hub.onEvent({ type: "compaction_end", sessionId: "rpc-1", aborted: false });
		hub.onEvent({ type: "compaction_end", sessionId: "rpc-1", accepted: false, rejectionCause: "hook_error", aborted: false });
		hub.onEvent({ type: "compaction_end", sessionId: "rpc-1", accepted: true, aborted: false });
		hub.onEvent({ type: "compaction_end", sessionId: "rpc-1", aborted: false, result: { summary: "retained", firstKeptEntryId: "entry", tokensBefore: 100 } });
		expect(events.filter((e) => e.type === "session.compaction").map((e) => (e.data as { status: string }).status)).toEqual(["running", "cancelled", "failed", "failed", "failed", "completed", "completed"]);
		expect(events.filter((e) => e.type === "notice" && (e.data as { kind?: string }).kind === "compaction-cancelled")).toHaveLength(1);
		expect(events.filter((e) => e.type === "error").at(-1)?.data).toMatchObject({ kind: "compaction-failed" });
		expect(store.getConversation("main")?.threadId).toBe(before);
		expect(omo.commands.some((c) => c.type === "close_session")).toBe(false);
		expect(prompts()).toEqual(["hello"]);
	});

	test.each([
		{ aborted: true, kind: "compaction-cancelled", status: "cancelled" },
		{ aborted: false, errorMessage: "fixture provider exhausted", kind: "compaction-failed", status: "failed" },
		{ aborted: true, errorMessage: "fixture provider rejected by extension", kind: "compaction-cancelled", status: "cancelled" },
		{ aborted: false, accepted: false, rejectionCause: "extension-rejected", kind: "compaction-failed", status: "failed" },
		{ aborted: false, kind: "compaction-failed", status: "failed" },
	])("compaction outcome $kind preserves input and the native owner through reconnect", async (outcome) => {
		const { hub, omo, store, events, prompts } = rotating();
		await hub.sendText("main", "original input", src, "owner");
		const before = store.getConversation("main")?.threadId;
		const input = store.mainTurn("main")?.inputs[0];
		const commandsBefore = omo.commands.length;
		hub.onEvent({ type: "compaction_start", sessionId: "rpc-1", reason: "threshold" });
		hub.onEvent({ type: "compaction_end", sessionId: "rpc-1", reason: "threshold", ...outcome });
		expect(events.some((event) =>
			(event.data as { kind?: string }).kind === outcome.kind)).toBe(true);
		expect([...events].reverse().find((event) => event.type === "session.compaction")?.data).toMatchObject({ status: outcome.status });
		expect(omo.commands).toHaveLength(commandsBefore);
		expect(store.mainTurn("main")?.inputs[0]?.seq).toBe(input?.seq);
		await hub.onOmoStatus("disconnected");
		await hub.onOmoStatus("ready");
		expect(store.getConversation("main")?.threadId).toBe(before);
		expect(prompts()).toEqual(["original input"]);
		expect(omo.commands.filter((command) => command.type === "close_session")).toHaveLength(0);
		await hub.sendText("main", "explicit subsequent input", src, "owner");
		expect(prompts()).toEqual(["original input", "explicit subsequent input"]);
		expect(omo.commands.filter((command) => command.type === "prompt").every((command) => command.params.sessionId === "rpc-1")).toBe(true);
	});
});


describe("Hub image attachments", () => {
	test("attached uploads reach omo as image blocks with their Mac path, and the echo lists them; unknown names are dropped", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-hub-"));
		dirs.push(dir);
		const media = join(dir, "media");
		mkdirSync(media);
		writeFileSync(join(media, "up-1.png"), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]));
		const hostMedia = ["","Users","me","media"].join("/");
		const events: Envelope[] = [];
		const omo = new FakeOmo();
		const hub = new Hub(
			new Store(dir),
			new DialogGate(60_000),
			stt,
			{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", media: { dir: media, hostDir: hostMedia } },
			(e) => events.push(e),
		);
		hub.attachOmo(omo as unknown as OmoClient);
		hub.onOmoStatus("ready");
		await hub.sendText("main", "", src, "owner", ["up-1.png", "../secret.png", "missing.png"]);
		const prompt = omo.commands.find((c) => c.type === "prompt")?.params as { message: string; images: { type: string; mimeType: string; data: string }[] };
		expect(prompt.images).toEqual([{ type: "image", mimeType: "image/png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]).toString("base64") }]);
		expect(promptBody(prompt.message)).toBe(`[첨부 이미지 1장: ${hostMedia}/up-1.png]`);
		expect(events.find((e) => e.type === "message.user")?.data).toMatchObject({ text: "", images: ["up-1.png"] });
		await hub.sendText("main", "", src, "owner", ["missing.png"]);
		expect(omo.commands.filter((c) => c.type === "prompt")).toHaveLength(1);
	});
});

describe("Hub model choice", () => {
	test.each([false, undefined])("cold persisted attachment %s preserves native controls", async (attached) => {
		const { hub, omo, store } = setup();
		omo.attached = attached;
		omo.persisted = true;
		omo.autoCompactionEnabled = false;
		store.setSetting("omo.model", JSON.stringify({ provider: "chatgpt-subscription", modelId: "gpt-6" }));
		await hub.commands("main");
		expect(omo.model.id).toBe("claude-opus-5-5");
		expect(omo.autoCompactionEnabled).toBe(false);
	});

	test.each([true, false, undefined])("session attachment %s preserves controls only for an already hosted session", async (attached) => {
		const { hub, omo, store } = setup();
		omo.attached = attached;
		omo.autoCompactionEnabled = false;
		store.setSetting("omo.model", JSON.stringify({ provider: "chatgpt-subscription", modelId: "gpt-6" }));
		await hub.commands("main");
		expect(omo.model.id).toBe(attached === true ? "claude-opus-5-5" : "gpt-6");
		expect(omo.autoCompactionEnabled).toBe(false);
	});

	test("explicit model selection still changes an attached session", async () => {
		const { hub, omo } = setup();
		omo.attached = true;
		const info = await hub.setModel("chatgpt-subscription", "gpt-6");
		expect(info.current?.id).toBe("gpt-6");
		expect(omo.model.id).toBe("gpt-6");
	});

	function hubOn(dir: string, omo: FakeOmo) {
		const events: Envelope[] = [];
		const hub = new Hub(new Store(dir), new DialogGate(60_000), stt, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, (e) => events.push(e));
		hub.attachOmo(omo as unknown as OmoClient);
		hub.onOmoStatus("ready");
		return { hub, events };
	}

	test("the list is what omo offers, without dated snapshots of an offered alias, and names the current model", async () => {
		const { hub } = setup();
		const info = await hub.models();
		expect(info.current).toEqual({ provider: "anthropic-subscription", id: "claude-opus-5-5", name: "Claude Opus 5.5" });
		expect(info.options.map((o) => o.id)).toEqual(["claude-opus-5-5", "claude-haiku-4-5", "gpt-6"]);
	});

	test("choosing a model switches the open session, tells every client, and survives a restart", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-model-"));
		dirs.push(dir);
		const first = new FakeOmo();
		const { hub, events } = hubOn(dir, first);
		const info = await hub.setModel("chatgpt-subscription", "gpt-6");
		expect(info.current?.id).toBe("gpt-6");
		expect(first.commands.filter((c) => c.type === "extension_request").map((c) => c.params)).toEqual([
			{ sessionId: "rpc-1", name: "zgw.set_model", data: { provider: "chatgpt-subscription", modelId: "gpt-6" } },
		]);
		expect(events.find((e) => e.type === "model.changed")?.data).toMatchObject({ current: { id: "gpt-6" } });

		const second = new FakeOmo();
		const { hub: restarted } = hubOn(dir, second);
		await restarted.sendText("main", "안녕", src, "owner");
		expect(second.commands.find((c) => c.type === "open_session")?.params)
			.toMatchObject({ provider: "chatgpt-subscription", modelId: "gpt-6" });
		expect(second.commands.some((c) => c.type === "extension_request" && c.params.name === "zgw.set_model")).toBe(false);
		expect(second.model.id).toBe("gpt-6");
	});

	test("a switch held until compaction is reported as pending, not as the current model, and clears once it applies", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-model-"));
		dirs.push(dir);
		const omo = new FakeOmo();
		omo.deferSwitch = true;
		const { hub, events } = hubOn(dir, omo);
		const info = await hub.setModel("anthropic-subscription", "claude-haiku-4-5");
		expect(info.current?.id).toBe("claude-opus-5-5");
		expect(info.pending).toEqual({ provider: "anthropic-subscription", id: "claude-haiku-4-5", name: "Claude Haiku 4.5" });
		expect(events.filter((e) => e.type === "model.changed").at(-1)?.data).toMatchObject({ pending: { id: "claude-haiku-4-5" } });

		// The next send compacts and applies the held switch; the settled turn tells every client.
		omo.model = omo.models.find((m) => m.id === "claude-haiku-4-5") ?? omo.model;
		omo.pendingModelSwitch = null;
		const before = events.length;
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		expect(events.slice(before).find((e) => e.type === "model.changed")?.data)
			.toMatchObject({ current: { id: "claude-haiku-4-5" }, pending: null });
	});

	test("a hold found by reading the model (e.g. after a gateway restart) is announced once it applies", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-model-"));
		dirs.push(dir);
		const omo = new FakeOmo();
		omo.pendingModelSwitch = { provider: "chatgpt-subscription", id: "gpt-6" };
		const { hub, events } = hubOn(dir, omo);
		expect((await hub.models()).pending?.id).toBe("gpt-6");
		omo.model = omo.models.find((m) => m.id === "gpt-6") ?? omo.model;
		omo.pendingModelSwitch = null;
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		expect(events.find((e) => e.type === "model.changed")?.data).toMatchObject({ current: { id: "gpt-6" }, pending: null });
	});

	test("an immediate switch reports no pending model", async () => {
		const { hub } = setup();
		const info = await hub.setModel("chatgpt-subscription", "gpt-6");
		expect(info).toMatchObject({ current: { id: "gpt-6" }, pending: null });
	});

	test("a model omo does not offer is refused and nothing is remembered", async () => {
		const { hub, omo } = setup();
		await expect(hub.setModel("openai", "gpt-4")).rejects.toThrow("unknown_model");
		expect(omo.commands.some((c) => c.type === "extension_request")).toBe(false);
		await hub.sendText("main", "안녕", src, "owner");
		expect(omo.commands.some((c) => c.type === "extension_request")).toBe(false);
	});
});

describe("Hub security check (improvement 165)", () => {
	test("receipt write failure rolls back accepted input before recovery and restart", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-hub-security-receipt-"));
		dirs.push(dir);
		let store = new Store(dir);
		const failed = Promise.withResolvers<void>();
		const timer = setTimeout(() => failed.reject(new Error("no_failed_security_state")), 2000);
		let guard = new MessageGuard(new SecurityChecker(RULES, ALLOW), null, () => {}, {
			store, state: (state) => { if (state.status === "failed") { clearTimeout(timer); failed.resolve(); } },
		});
		const connect = (current: Store, security: MessageGuard) => {
			const omo = new FakeOmo();
			const hub = new Hub(current, new DialogGate(60_000), stt, {
				cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", guard: security,
			}, () => {});
			hub.attachOmo(omo as unknown as OmoClient);
			return { hub, omo };
		};
		let { hub, omo } = connect(store, guard);
		const update = store.updateSecurityHold.bind(store);
		const receiptWrite = spyOn(store, "updateSecurityHold").mockImplementation((id, change, receipt, intent) => {
			if (receipt) throw new Error("synthetic_receipt_write_failure");
			return update(id, change, receipt, intent);
		});
		try {
			await hub.onOmoStatus("ready");
			await hub.sendText("main", SAMPLES.ip, src, "owner");
			const id = guard.list()[0]!.id;
			await guard.resolve(id, { send: true, remember: true, expectedRevision: 1, submissionId: crypto.randomUUID() },
				{ client: "web", deviceId: null });
			await failed.promise;
			const pendingAfterFailure = store.pendingMainUsers("main").length;
			receiptWrite.mockRestore();
			await hub.recover();
			const recoveryDispatches = omo.commands.filter((command) => command.type === "prompt").length;
			await hub.onOmoStatus("disconnected");
			guard.stop();
			store.close();

			store = new Store(dir);
			guard = new MessageGuard(new SecurityChecker(RULES, ALLOW), null, () => {}, { store });
			({ hub, omo } = connect(store, guard));
			await hub.onOmoStatus("ready");
			expect({ pendingAfterFailure, recoveryDispatches,
				restartDispatches: omo.commands.filter((command) => command.type === "prompt").length,
				pendingAfterRestart: store.pendingMainUsers("main").length,
				storedMessages: store.recentEvents("main").filter((event) => event.type === "message.user").length,
			}).toEqual({ pendingAfterFailure: 0, recoveryDispatches: 0, restartDispatches: 0, pendingAfterRestart: 0, storedMessages: 0 });
			expect(guard.detail(id)).toMatchObject({ status: "failed", errorCode: "state_persist_failed", remembered: true });
			expect(store.securityAllowedValues().values.map((entry) => entry.value)).toEqual([SAMPLES.ip]);
		} finally {
			clearTimeout(timer);
			receiptWrite.mockRestore();
			await hub.onOmoStatus("disconnected");
			guard.stop();
			store.close();
		}
	});

	const guarded = (on = true) => {
		const guard = new MessageGuard(new SecurityChecker(RULES, ALLOW), null);
		guard.set(on);
		return setup(undefined, { guard });
	};

	test("a message with a finding is held: no prompt, no stored event, the card goes out as a broadcast; send delivers it", async () => {
		const cards: unknown[] = [];
		const guard = new MessageGuard(new SecurityChecker(RULES, ALLOW), null, (held) => cards.push(held));
		const { hub, store, omo, events } = setup(undefined, { guard });
		const before = store.lastSeq("main", "message.user");
		await hub.sendText("main", `deploy with ${SAMPLES.github}`, src, "owner");
		expect(omo.commands.some((command) => command.type === "prompt")).toBe(false);
		expect(store.lastSeq("main", "message.user")).toBe(before);
		expect(JSON.stringify(events)).not.toContain(SAMPLES.github);
		expect(cards[0]).toMatchObject({ conv: "main", source: "message", findings: [{ kind: "token", count: 1 }], occurrences: [{ value: SAMPLES.github, line: 1, column: 13 }] });
		expect(await guard.decide(guard.list()[0]!.id, true)).toBe("sent");
		const prompt = omo.commands.find((command) => command.type === "prompt");
		expect(String(prompt?.params.message)).toContain(SAMPLES.github);
	});

	test("a dropped held message never reaches omo or the store", async () => {
		const guard = new MessageGuard(new SecurityChecker(RULES, ALLOW), null);
		const { hub, store, omo } = setup(undefined, { guard });
		await hub.sendText("main", `deploy with ${SAMPLES.github}`, src, "owner");
		expect(await guard.decide(guard.list()[0]!.id, false)).toBe("dropped");
		expect(omo.commands.some((command) => command.type === "prompt")).toBe(false);
		expect(JSON.stringify(hub.history("main", {}))).not.toContain(SAMPLES.github);
	});

	test("a referenced message with a finding blocks the new message too", async () => {
		const { hub, store, omo } = guarded();
		const original = store.appendEvent("main", "message.final", { itemId: "a", text: `path ${SAMPLES.home}` });
		await hub.sendText("main", "look at this", src, "owner", [], [original.seq]);
		expect(omo.commands.some((command) => command.type === "prompt")).toBe(false);
	});

	test("a clean message and a guarded message with the check off reach omo", async () => {
		const { hub, omo } = guarded();
		await hub.sendText("main", "hello", src, "owner");
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
		const off = guarded(false);
		await off.hub.sendText("main", `deploy with ${SAMPLES.github}`, src, "owner");
		const prompt = off.omo.commands.find((command) => command.type === "prompt");
		expect(String(prompt?.params.message)).toContain(SAMPLES.github);
	});

	test("held dispatch uses inspected references and never resolves edited reference ids", async () => {
		const guard = new MessageGuard(new SecurityChecker(RULES, ALLOW), null);
		const { hub, store, omo } = setup(undefined, { guard });
		const original = store.appendEvent("main", "message.final", { text: SAMPLES.ip });
		const references = [original.seq];
		await hub.sendText("main", "inspect", src, "owner", [], references);
		references.push(999999);
		await guard.decide(guard.list()[0]!.id, true);
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
		expect(String(omo.commands.find((command) => command.type === "prompt")?.params.message)).toContain(SAMPLES.ip);
		guard.stop();
	});

	test("same message submission returns its held identity before any second dispatch", async () => {
		const guard = new MessageGuard(new SecurityChecker(RULES, ALLOW), null);
		const { hub, omo } = setup(undefined, { guard });
		const submission = crypto.randomUUID();
		await hub.sendText("main", SAMPLES.ip, src, "owner", [], undefined, false, submission);
		const id = guard.list()[0]!.id;
		await hub.sendText("main", SAMPLES.ip, src, "owner", [], undefined, false, submission);
		expect(guard.list().map((held) => held.id)).toEqual([id]);
		await expect(hub.sendText("main", SAMPLES.email, src, "owner", [], undefined, false, submission)).rejects.toMatchObject({ code: "held_conflict" });
		await guard.decide(id, true);
		await hub.sendText("main", SAMPLES.ip, src, "owner", [], undefined, false, submission);
		expect(omo.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
		guard.stop();
	});

	test("held provider errors never copy sensitive exception text into general events", async () => {
		const guard = new MessageGuard(new SecurityChecker(RULES, ALLOW), null);
		const { hub, omo, events } = setup(undefined, { guard });
		await hub.sendText("main", SAMPLES.ip, src, "owner");
		omo.failPrompts.push(SAMPLES.github);
		await guard.decide(guard.list()[0]!.id, true);
		expect(JSON.stringify(events)).not.toContain(SAMPLES.github);
		guard.stop();
	});
});
