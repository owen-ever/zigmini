import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import type { SttProvider } from "../../src/adapters/voice/stt.ts";
import { Hub } from "../../src/hub.ts";
import type { OmoClient } from "../../src/omo/client.ts";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";

class FakeOmo {
	readonly commands: { type: string; params: Record<string, unknown> }[] = [];
	readonly sent: Record<string, unknown>[] = [];
	streaming = false;
	entries: Record<string, unknown>[] = [];
	pendingQuestions: Record<string, unknown>[] = [];
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		this.commands.push({ type, params });
		if (type === "open_session") return { sessionId: "rpc-1", state: { isStreaming: this.streaming, pendingQuestions: this.pendingQuestions } };
		if (type === "get_entries") return { entries: this.entries, leafId: this.entries.at(-1)?.id ?? null };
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

function setup(questionGraceMs?: number) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-hub-"));
	dirs.push(dir);
	const events: Envelope[] = [];
	const listeners = new Set<(e: Envelope) => void>();
	const omo = new FakeOmo();
	const hub = new Hub(
		new Store(dir),
		new DialogGate(60_000),
		stt,
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", questionGraceMs },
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
	return { hub, omo, events, next };
}

afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("Hub (native omo RPC)", () => {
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
				context: { zgw_conv: "main" },
			},
		});
		expect(omo.commands[1]).toEqual({ type: "prompt", params: { sessionId: "rpc-1", message: "안녕" } });
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		await hub.sendText("main", "추가 지시", src, "owner");
		expect(omo.commands.at(-1)).toEqual({ type: "prompt", params: { sessionId: "rpc-1", message: "추가 지시", streamingBehavior: "steer" } });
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
		expect(events.find((e) => e.type === "notice")?.data).toEqual({ message: "작업을 중단했습니다.", level: "info" });
	});

	test("assistant streaming maps to delta/final and settle completes the turn", async () => {
		const { hub, events } = setup();
		await hub.sendText("main", "hi", src, "owner");
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		hub.onEvent({ type: "message_start", sessionId: "rpc-1", message: { role: "user" } });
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
		expect(omo.sent).toEqual([{ type: "extension_ui_response", id: "ui-7", sessionId: "rpc-1", value: "Deny" }]);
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
			{ type: "extension_ui_response", id: "c1", sessionId: "rpc-1", confirmed: true },
			{ type: "extension_ui_response", id: "i1", sessionId: "rpc-1", value: "아직 안 돼" },
		]);
	});

	test("an ask_user_question request shows one card, the answer goes back as answers/comment, and omo's resolution closes it", async () => {
		const { hub, omo, events } = setup();
		await hub.sendText("main", "q", src, "owner");
		const frame = { type: "extension_ui_request", sessionId: "rpc-1", id: "q-1", method: "question", questions: [QUESTION], askedAtMs: 1, deadlineAtMs: 2 };
		hub.onEvent(frame);
		hub.onEvent(frame);
		const cards = events.filter((e) => e.type === "action.request");
		expect(cards.map((e) => e.data)).toEqual([expect.objectContaining({ actionId: "q-1", method: "question", questions: [QUESTION], deadlineAt: 2 })]);
		expect((hub.snapshot().approvals as unknown[]).length).toBe(1);
		const answers = { db: { selected: ["SQLite", "Postgres"] } };
		expect(hub.answerAction({ actionId: "q-1", answers, comment: "둘 다" })).toBe(true);
		expect(omo.sent).toEqual([{ type: "extension_ui_response", id: "q-1", sessionId: "rpc-1", answers, comment: "둘 다" }]);
		hub.onEvent({ type: "question_resolved", sessionId: "rpc-1", id: "q-1", outcome: "answered", answers, comment: "둘 다" });
		expect(events.at(-1)).toMatchObject({ type: "action.resolved", data: { actionId: "q-1", by: "user", answer: { kind: "question", answers } } });
		expect(hub.snapshot().approvals).toEqual([]);
		expect(hub.answerAction({ actionId: "q-1", cancel: true })).toBe(false);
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
	const prompts = (omo: FakeOmo) => omo.commands.filter((c) => c.type === "prompt").map((c) => c.params.message);
	const finals = (events: Envelope[]) => events.filter((e) => e.type === "message.final").map((e) => (e.data as { text: string }).text);
	const noticeKinds = (events: Envelope[]) => events.filter((e) => e.type === "notice").map((e) => (e.data as { kind: string }).kind);

	test("a turn still running in omo is reattached, missed answers are filled, and live events finish it", async () => {
		const { hub, omo, events } = restarted((omo) => {
			omo.streaming = true;
			omo.entries = [msg("e1", "user", { content: text("긴 작업 해줘") }), msg("e2", "assistant", { content: text("시작할게요"), stopReason: "toolUse" }), msg("e3", "toolResult"), msg("e4", "assistant", { content: text("중간 보고"), stopReason: "toolUse" })];
		});
		await hub.onOmoStatus("ready");
		expect(omo.commands[0]).toMatchObject({ type: "open_session", params: { sessionPath: PATH } });
		expect(finals(events)).toEqual(["중간 보고"]);
		expect(noticeKinds(events)).toEqual(["reattached"]);
		expect(prompts(omo)).toEqual([]);
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "assistant", content: text("다 했어요") } });
		hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		expect(finals(events)).toEqual(["중간 보고", "다 했어요"]);
		expect(events.at(-1)?.type).toBe("turn.completed");
	});

	test("a turn that finished while the gateway was down shows its answer and completes, advancing the cursor", async () => {
		const { hub, omo, store, events } = restarted((omo) => {
			omo.entries = [msg("e1", "user", { content: text("긴 작업 해줘") }), msg("e2", "assistant", { content: text("다 했어요"), stopReason: "stop" })];
		});
		await hub.onOmoStatus("ready");
		expect(finals(events)).toEqual(["다 했어요"]);
		expect(noticeKinds(events)).toEqual(["recovered"]);
		expect(events.at(-1)?.type).toBe("turn.completed");
		expect(prompts(omo)).toEqual([]);
		expect(store.getCursor("main")).toBe("e2");
	});

	test("a turn cut off in omo too is continued automatically, at most twice", async () => {
		const { hub, omo, store, events } = restarted((omo) => {
			omo.entries = [msg("e1", "user", { content: text("긴 작업 해줘") }), msg("e2", "assistant", { content: text("시작할게요"), stopReason: "toolUse" }), msg("e3", "toolResult")];
		});
		store.setCursor("main", "e0");
		await hub.onOmoStatus("ready");
		expect(omo.commands.find((c) => c.type === "get_entries")?.params).toEqual({ sessionId: "rpc-1", since: "e0" });
		expect(prompts(omo)).toHaveLength(1);
		expect(String(prompts(omo)[0])).toStartWith("[게이트웨이 알림]");
		await hub.recover();
		await hub.recover();
		expect(prompts(omo)).toHaveLength(2);
		expect(noticeKinds(events)).toEqual(["auto-continue", "auto-continue", "interrupted"]);
		expect(events.at(-1)?.data).toEqual({ status: "interrupted" });
	});

	test("a prompt that never reached omo is sent again as the original instruction", async () => {
		const { hub, omo } = restarted((omo) => {
			omo.entries = [];
		});
		await hub.onOmoStatus("ready");
		expect(prompts(omo)).toEqual(["긴 작업 해줘"]);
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
		expect((await card).data).toMatchObject({ actionId: "q-routed", method: "question" });
		expect(omo.commands.filter((c) => c.type === "open_session")).toHaveLength(2);
	});

	test("when omo has no such question either, its text is shown as a warning notice", async () => {
		const { hub, next } = setup(0);
		await hub.sendText("main", "질문해 줘", src, "owner");
		const notice = next("notice");
		hub.onEvent(ASK);
		const data = (await notice).data as { kind: string; message: string };
		expect(data.kind).toBe("question-unreachable");
		expect(data.message).toContain("[DB] Which databases? (여러 개 선택 가능): SQLite / Postgres");
	});

	test("a card that arrives normally cancels the recovery", async () => {
		const { hub, omo, events } = setup(0);
		await hub.sendText("main", "질문해 줘", src, "owner");
		hub.onEvent(ASK);
		hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", method: "question", id: "q-direct", toolCallId: "call-1", questions: [QUESTION] });
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(omo.commands.filter((c) => c.type === "open_session")).toHaveLength(1);
		expect(events.filter((e) => e.type === "notice")).toEqual([]);
	});
});
