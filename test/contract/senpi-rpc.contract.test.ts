import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { OmoClient, OmoCommandError, type OmoEvent } from "../../src/omo/client.ts";
import { FAKE_MODEL, FAKE_PROVIDER, type Harness, startHarness } from "./harness.ts";

setDefaultTimeout(60_000);

let h: Harness;
beforeAll(async () => {
	h = await startHarness();
}, 120_000);
afterAll(async () => {
	await h?.stop();
}, 180_000);

type OpenResult = { sessionId: string; attached?: boolean; state: { model?: { id: string; provider: string }; thinkingLevel?: string; sessionFile?: string } };

let counter = 0;
async function openInteractive(extra: Record<string, unknown> = {}): Promise<{ sessionId: string; cwd: string; sessionPath: string; open: OpenResult }> {
	const name = `s${++counter}`;
	const cwd = join(h.workDir, name);
	mkdirSync(cwd, { recursive: true });
	const sessionPath = join(h.sessionDir, `zgw-${name}.jsonl`);
	const open = await h.omo.command<OpenResult>("open_session", {
		sessionPath,
		cwd,
		permissionPreset: "read-only",
		retain_on_disconnect: true,
		kind: "interactive",
		context: { zgw_conv: name },
		...extra,
	});
	return { sessionId: open.sessionId, cwd, sessionPath, open };
}

function after(mark: number, sessionId: string, type: string, pred: (e: OmoEvent) => boolean = () => true) {
	return (e: OmoEvent) => e.type === type && e.sessionId === sessionId && h.events.indexOf(e) >= mark && pred(e);
}

function assistantEnd(e: OmoEvent): boolean {
	return (e.message as { role?: string } | undefined)?.role === "assistant";
}

describe("senpi RPC: host handshake", () => {
	test("get_protocol_info reports protocol v1 in multi-session mode with the capabilities the gateway uses", async () => {
		const info = await h.omo.command<{ protocolVersion: number; mode: string; capabilities: string[]; engineVersion: string }>("get_protocol_info");
		expect(info.protocolVersion).toBe(1);
		expect(info.mode).toBe("multi");
		expect(info.capabilities).toEqual(expect.arrayContaining(["multi_session", "retain_on_disconnect", "session_context", "session_kind", "auto_title_per_session"]));
		expect(info.engineVersion).toMatch(/^\d{4}\.\d+\.\d+/);
	});
});

describe("senpi RPC: sessions", () => {
	test("open_session with sessionPath/cwd/preset/retain/kind/context opens the file-backed session on the default model", async () => {
		const { open, sessionPath } = await openInteractive();
		expect(typeof open.sessionId).toBe("string");
		expect(open.state.model).toMatchObject({ provider: FAKE_PROVIDER, id: FAKE_MODEL });
		expect(open.state.sessionFile).toBe(sessionPath);
	});

	test("reopening a path that is already open attaches to the same session (gateway restart / resume)", async () => {
		const { sessionId, sessionPath, cwd } = await openInteractive();
		const again = await h.omo.command<OpenResult>("open_session", { sessionPath, cwd });
		expect(again.attached).toBe(true);
		expect(again.sessionId).toBe(sessionId);
		await h.omo.command("close_session", { sessionId });
	});

	test("a worker session opens on an explicit provider/model/thinking level and closes (speech summaries)", async () => {
		const w = await h.omo.command<OpenResult>("open_session", {
			sessionPath: join(h.sessionDir, "zgw-summary-worker.jsonl"),
			cwd: h.workDir,
			provider: FAKE_PROVIDER,
			modelId: FAKE_MODEL,
			thinkingLevel: "off",
			permissionPreset: "read-only",
			kind: "worker",
			auto_title: false,
		});
		expect(w.state.model).toMatchObject({ provider: FAKE_PROVIDER, id: FAKE_MODEL });
		expect(w.state.thinkingLevel).toBe("off");
		await h.omo.command("close_session", { sessionId: w.sessionId });
		await expect(h.omo.command("prompt", { sessionId: w.sessionId, message: "x" })).rejects.toThrow();
	});

	test("set_thinking_level changes the level reported by get_state", async () => {
		const { sessionId } = await openInteractive();
		await h.omo.command("set_thinking_level", { sessionId, level: "high" });
		const state = await h.omo.command<{ thinkingLevel: string }>("get_state", { sessionId });
		expect(state.thinkingLevel).toBe("high");
	});
});

describe("senpi RPC: turn event stream", () => {
	test("a prompt streams text_delta updates, ends with an assistant message carrying provider/model, then settles and idles", async () => {
		const { sessionId } = await openInteractive();
		const mark = h.events.length;
		const res = await h.omo.command<{ disposition: string }>("prompt", { sessionId, message: "hello" });
		expect(res.disposition).toBe("started");
		await h.waitForEvent("agent_idle", after(mark, sessionId, "agent_idle"));
		const turn = h.events.slice(mark).filter((e) => e.sessionId === sessionId);
		const order = turn.map((e) => e.type);
		expect(order.indexOf("agent_start")).toBeGreaterThanOrEqual(0);
		expect(order.lastIndexOf("agent_settled")).toBeGreaterThan(order.indexOf("agent_start"));
		const deltas = turn
			.filter((e) => e.type === "message_update")
			.map((e) => e.assistantMessageEvent as { type?: string; delta?: string })
			.filter((d) => d?.type === "text_delta")
			.map((d) => d.delta)
			.join("");
		const end = turn.find((e) => e.type === "message_end" && assistantEnd(e))?.message as { content: { type: string; text?: string }[]; provider: string; model: string; stopReason: string };
		const text = end.content.filter((c) => c.type === "text").map((c) => c.text).join("");
		expect(deltas).toBe(text);
		expect(text).toContain("Hello from the fake model");
		expect(end).toMatchObject({ provider: FAKE_PROVIDER, model: FAKE_MODEL, stopReason: "stop" });
	});

	test("a prompt far larger than the unix socket buffer reaches omo whole, and the next command still works", async () => {
		const { sessionId } = await openInteractive();
		const mark = h.events.length;
		const long = `긴 인계 메모 ${"가나다라마바사아자차카타파하 ".repeat(1500)}끝`;
		expect(new TextEncoder().encode(long).length).toBeGreaterThan(40_000);
		await h.omo.command("prompt", { sessionId, message: long });
		const user = await h.waitForEvent("user message", after(mark, sessionId, "message_end", (e) => (e.message as { role?: string }).role === "user"));
		const content = (user.message as { content: { type: string; text?: string }[] }).content;
		expect(content.map((c) => c.text ?? "").join("")).toBe(long);
		await h.waitForEvent("agent_idle", after(mark, sessionId, "agent_idle"));
		await expect(h.omo.command("get_state", { sessionId })).resolves.toBeDefined();
	});

	test("get_entries returns entries with ids and a leaf, and `since` returns only later entries (resume after restart)", async () => {
		const { sessionId } = await openInteractive();
		const mark = h.events.length;
		await h.omo.command("prompt", { sessionId, message: "hello" });
		await h.waitForEvent("agent_idle", after(mark, sessionId, "agent_idle"));
		const all = await h.omo.command<{ entries: { id: string; type: string }[]; leafId: string | null }>("get_entries", { sessionId });
		expect(all.entries.length).toBeGreaterThan(2);
		expect(all.entries.every((e) => typeof e.id === "string" && typeof e.type === "string")).toBe(true);
		expect(all.leafId).toBe(all.entries.at(-1)?.id ?? null);
		const pivot = all.entries[1]?.id;
		const since = await h.omo.command<{ entries: { id: string }[] }>("get_entries", { sessionId, since: pivot });
		expect(since.entries.map((e) => e.id)).toEqual(all.entries.slice(2).map((e) => e.id));
		// The gateway ledger depends on these exact answers: an empty tail still names the leaf, and a lost cursor
		// fails with a code starting "Entry not found" (hub.ts readLedger rebuilds on it).
		const tail = await h.omo.command<{ entries: unknown[]; leafId: string | null }>("get_entries", { sessionId, since: all.entries.at(-1)?.id });
		expect(tail).toEqual({ entries: [], leafId: all.leafId });
		const lost = await h.omo.command("get_entries", { sessionId, since: "zgw-missing-entry" }).then(() => null, (error: unknown) => error);
		expect(lost).toBeInstanceOf(OmoCommandError);
		expect((lost as OmoCommandError).code).toStartWith("Entry not found");
	});
});

describe("senpi RPC: permission dialogs, steering and abort", () => {
	async function startWrite(): Promise<{ sessionId: string; cwd: string; mark: number; ui: OmoEvent }> {
		const s = await openInteractive();
		const mark = h.events.length;
		await h.omo.command("prompt", { sessionId: s.sessionId, message: "please write a note" });
		const ui = await h.waitForEvent("permission select", after(mark, s.sessionId, "extension_ui_request", (e) => e.method === "select"));
		return { sessionId: s.sessionId, cwd: s.cwd, mark, ui };
	}

	test("a write under the read-only preset asks with the permission title and the option labels the web UI maps", async () => {
		const { ui, sessionId, mark } = await startWrite();
		expect(String(ui.title)).toStartWith("Permission required:");
		expect(ui.options).toEqual(expect.arrayContaining(["Allow once", "Allow always", "Deny"]));
		expect(typeof ui.id).toBe("string");
		h.omo.send({ type: "extension_ui_response", id: ui.id, sessionId, value: "Deny" });
		await h.waitForEvent("agent_idle", after(mark, sessionId, "agent_idle"));
	});

	test("answering Allow once runs the tool and reports tool_execution_start/end with name, args and text result", async () => {
		const { ui, sessionId, cwd, mark } = await startWrite();
		h.omo.send({ type: "extension_ui_response", id: ui.id, sessionId, value: "Allow once" });
		const end = await h.waitForEvent("tool end", after(mark, sessionId, "tool_execution_end"));
		const start = h.events.find(after(mark, sessionId, "tool_execution_start"));
		expect(start).toMatchObject({ toolName: "write", toolCallId: end.toolCallId });
		expect((start?.args as { path?: string }).path).toBe("zgw-note.txt");
		expect(end.isError).toBe(false);
		expect(Array.isArray((end.result as { content?: unknown[] }).content)).toBe(true);
		await h.waitForEvent("agent_idle", after(mark, sessionId, "agent_idle"));
		expect(existsSync(join(cwd, "zgw-note.txt"))).toBe(true);
	});

	test("answering Deny does not write the file", async () => {
		const { ui, sessionId, cwd, mark } = await startWrite();
		h.omo.send({ type: "extension_ui_response", id: ui.id, sessionId, value: "Deny" });
		await h.waitForEvent("agent_idle", after(mark, sessionId, "agent_idle"));
		expect(existsSync(join(cwd, "zgw-note.txt"))).toBe(false);
	});

	test("a second prompt during a running turn is refused unless it asks to steer", async () => {
		const { ui, sessionId, mark } = await startWrite();
		await expect(h.omo.command("prompt", { sessionId, message: "again" })).rejects.toThrow(/already processing/i);
		await expect(h.omo.command("prompt", { sessionId, message: "also do this", streamingBehavior: "steer" })).resolves.toBeDefined();
		h.omo.send({ type: "extension_ui_response", id: ui.id, sessionId, value: "Deny" });
		await h.waitForEvent("agent_idle", after(mark, sessionId, "agent_idle"));
	});

	test("abort plus cancelling the pending dialog ends a turn that is waiting on a permission prompt", async () => {
		const { ui, sessionId, cwd, mark } = await startWrite();
		await h.omo.command("abort", { sessionId });
		h.omo.send({ type: "extension_ui_response", id: ui.id, sessionId, cancelled: true });
		await h.waitForEvent("agent_settled", after(mark, sessionId, "agent_settled"));
		expect(existsSync(join(cwd, "zgw-note.txt"))).toBe(false);
	});
});

type Conn = { omo: OmoClient; events: OmoEvent[]; wait(label: string, pred: (e: OmoEvent) => boolean): Promise<OmoEvent> };

/** A separate gateway connection, like the one a restarted gateway opens. */
async function connect(): Promise<Conn> {
	const events: OmoEvent[] = [];
	const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];
	const ready = Promise.withResolvers<void>();
	const omo = new OmoClient(h.url, h.token, {
		onEvent: (e) => {
			events.push(e);
			for (const w of [...waiters]) if (w.pred(e)) waiters.splice(waiters.indexOf(w), 1)[0]?.resolve(e);
		},
		onStatus: (s) => {
			if (s === "ready") ready.resolve();
		},
	});
	omo.start();
	await ready.promise;
	const wait = (label: string, pred: (e: OmoEvent) => boolean): Promise<OmoEvent> => {
		const hit = events.find(pred);
		if (hit) return Promise.resolve(hit);
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}; saw: ${events.map((e) => e.type).join(",")}`)), 30_000);
			waiters.push({ pred, resolve: (e) => (clearTimeout(timer), resolve(e)) });
		});
	};
	return { omo, events, wait };
}

describe("senpi RPC: ask_user_question with the question capability", () => {
	test("a question asked in a turn started by a gone connection is replayed to a new one, and its answer resumes the turn", async () => {
		const first = await connect();
		const s = await openInteractive();
		const sessionPath = s.sessionPath;
		const a = await first.omo.command<OpenResult>("open_session", { sessionPath, cwd: s.cwd });
		await first.omo.command("prompt", { sessionId: a.sessionId, message: "please ask me something" });
		const permission = await first.wait("permission", (e) => e.type === "extension_ui_request" && e.method === "select");
		first.omo.send({ type: "extension_ui_response", id: permission.id, sessionId: a.sessionId, value: "Allow once" });
		const asked = await first.wait("question", (e) => e.type === "extension_ui_request" && e.method === "question");
		const q = (asked.questions as { id: string; header: string; question: string; options: { label: string }[] }[])[0];
		expect(q).toMatchObject({ header: "DB", question: "Which databases?" });
		expect(q?.options.map((o) => o.label)).toEqual(expect.arrayContaining(["SQLite", "Postgres"]));
		expect(typeof asked.id).toBe("string");
		expect(typeof q?.id).toBe("string");
		expect(asked.sessionId).toBe(a.sessionId);
		// A waiting (required) question has no deadline under the zgw ask-user patch; JSON carries Infinity as null.
		expect(asked.deadlineAtMs ?? null).toBeNull();
		first.omo.stop();

		const second = await connect();
		const b = await second.omo.command<OpenResult & { state: { pendingQuestions?: { id: string }[] } }>("open_session", { sessionPath, cwd: s.cwd });
		expect(b.state.pendingQuestions?.map((p) => p.id)).toEqual([asked.id as string]);
		second.omo.send({ type: "extension_ui_response", id: asked.id, sessionId: b.sessionId, answers: { [q?.id ?? ""]: { selected: ["SQLite"] } } });
		const resolved = await second.wait("question_resolved", (e) => e.type === "question_resolved");
		expect(resolved).toMatchObject({ id: asked.id, outcome: "answered", sessionId: b.sessionId });
		const end = await second.wait("tool end", (e) => e.type === "tool_execution_end" && e.sessionId === b.sessionId);
		expect(end.isError).toBe(false);
		await second.wait("agent_idle", (e) => e.type === "agent_idle" && e.sessionId === b.sessionId);
		second.omo.stop();
	});
});
