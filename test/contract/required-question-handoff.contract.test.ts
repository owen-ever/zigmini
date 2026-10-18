import { expect, setDefaultTimeout, test } from "bun:test";
import { closeSync, constants, openSync, readFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import { type Harness, type HarnessOptions, omoUnderTest, startHarness, within } from "./harness.ts";
import { askUserDir } from "./required-question-resume.guards.ts";

setDefaultTimeout(180_000);
const askDir = askUserDir(omoUnderTest());
const { parseAskUserAnswerFrame } = await import(join(askDir, "format.js"));

async function boot(options: HarnessOptions = {}): Promise<Harness> {
	const h = await startHarness(options);
	try {
		const info = await h.omo.command<{ capabilities: string[] }>("get_protocol_info");
		for (const capability of ["close_session_interrupt_required_questions", "handoff_park_required_questions"]) {
			if (!info.capabilities.includes(capability)) {
				throw new Error(`OMO candidate lacks required capability: ${capability}; build the revision-2 manifest and set ZGW_OMO_BIN`);
			}
		}
		return h;
	} catch (error) {
		await h.stop();
		throw error;
	}
}

type Opened = { sessionId: string; state: { pendingQuestions?: { toolCallId: string }[] } };
type Asked = { sessionId: string; sessionPath: string; cwd: string; question: OmoEvent };
const isQuestion = (sessionId: string) => (e: OmoEvent) => e.type === "extension_ui_request" && e.method === "question" && e.sessionId === sessionId;

function after(h: Harness, from: number, label: string, pred: (e: OmoEvent) => boolean): Promise<OmoEvent> {
	return h.waitForEvent(label, (e) => h.events.indexOf(e) >= from && pred(e));
}

async function ask(h: Harness, message = "please ask me which database"): Promise<Asked> {
	const sessionPath = join(h.sessionDir, `handoff-${crypto.randomUUID()}.jsonl`);
	const opened = await h.omo.command<Opened>("open_session", { sessionPath, cwd: h.workDir, permissionPreset: "full-access", retain_on_disconnect: true });
	const from = h.events.length;
	const question = after(h, from, "live required question", isQuestion(opened.sessionId));
	await h.omo.command("prompt", { sessionId: opened.sessionId, message });
	return { sessionId: opened.sessionId, sessionPath, cwd: h.workDir, question: await question };
}

async function reopen(h: Harness, asked: Asked, route: "close_session" | "native_drain"): Promise<{ opened: Opened; question?: OmoEvent }> {
	const from = h.events.length;
	const opened = await h.omo.command<Opened>("open_session", { sessionPath: asked.sessionPath, cwd: asked.cwd, permissionPreset: "full-access", retain_on_disconnect: true });
	if (!opened.state.pendingQuestions?.length) return { opened };
	const question = await after(h, from, "reissued required question", isQuestion(opened.sessionId));
	if (typeof asked.question.toolCallId !== "string") throw new Error("required_question_tool_call_id_missing");
	expect(opened.state.pendingQuestions.map((p) => p.toolCallId)).toEqual([asked.question.toolCallId]);
	expect(question.toolCallId).toBe(asked.question.toolCallId);
	expect(question.waitForAnswer).toBe(true);
	// requestId is the durable question id. id is the new UI response-routing UUID.
	console.log(`HANDOFF_QUESTION_IDS ${JSON.stringify({
		route, toolCallId: question.toolCallId, requestId: question.requestId, id: question.id,
		previousId: asked.question.id, requestIdEqualsToolCallId: question.requestId === question.toolCallId,
	})}`);
	expect(question.requestId).toBe(question.toolCallId);
	expect(question.id).not.toBe(asked.question.id);
	expect(question.id).not.toBe(question.toolCallId);
	return { opened, question };
}

async function answerOnce(h: Harness, asked: Asked, opened: Opened, question: OmoEvent): Promise<void> {
	const from = h.events.length;
	const resolved = after(h, from, "question answer receipt", (e) => e.type === "question_resolved" && e.sessionId === opened.sessionId && e.id === question.id);
	const started = after(h, from, "answered turn started", (e) => e.type === "agent_start" && e.sessionId === opened.sessionId);
	const questions = question.questions as { id: string }[];
	const questionId = questions[0]?.id;
	if (!questionId) throw new Error("question_fixture_id_missing");
	h.omo.send({ type: "extension_ui_response", sessionId: opened.sessionId, id: question.id, answers: { [questionId]: { selected: ["SQLite"] } } });
	expect(await resolved).toMatchObject({ outcome: "answered", toolCallId: asked.question.toolCallId });
	const start = await started;
	await after(h, h.events.indexOf(start) + 1, "answered turn idle", (e) => e.type === "agent_idle" && e.sessionId === opened.sessionId);
	expect(h.events.slice(from).filter((e) => e.type === "question_resolved" && e.id === question.id)).toHaveLength(1);
	const entries = readFileSync(asked.sessionPath, "utf8").trim().split("\n").map((line) => JSON.parse(line));
	const answers = entries.flatMap((entry) => {
		if (entry.type !== "message" || entry.message.role !== "user") return [];
		const content = entry.message.content;
		const texts = typeof content === "string" ? [content] : content.filter((part: { type: string }) => part.type === "text").map((part: { text: string }) => part.text);
		return texts.flatMap((text: string) => {
			const frame = parseAskUserAnswerFrame(text);
			return frame?.requestId === asked.question.toolCallId ? [frame] : [];
		});
	});
	expect(answers).toHaveLength(1);
	// The provider combines extension context and the user input into one user message.
	const framePrefix = `[Answer to question ${asked.question.toolCallId}]\n`;
	expect(h.fakeModelRequests().some((request) => request.userMessages.some((text) => {
		const at = text.indexOf(framePrefix);
		return at >= 0 && parseAskUserAnswerFrame(text.slice(at))?.requestId === asked.question.toolCallId;
	}))).toBe(true);
}

async function nativePid(h: Harness): Promise<number> {
	const bridge = Number(readFileSync(join(h.home, "run/omo-bridge.pid"), "utf8"));
	const proc = Bun.spawn(["pgrep", "-P", String(bridge)], { stdout: "pipe", stderr: "pipe" });
	const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
	expect(code).toBe(0);
	const pids = out.trim().split(/\s+/).map(Number);
	expect(pids).toHaveLength(1);
	const pid = pids[0];
	if (!pid) throw new Error("owned_native_pid_missing");
	return pid;
}

for (const flag of [true, false, undefined]) test(`close_session interruptRequiredQuestions=${flag} across distinct hosts`, async () => {
	const a = await boot();
	let b: Harness | undefined;
	try {
		b = await boot();
		expect(await nativePid(a)).not.toBe(await nativePid(b));
		const asked = await ask(a);
		const options = flag === undefined ? {} : { interruptRequiredQuestions: flag };
		await a.omo.command("close_session", { sessionId: asked.sessionId, ...options });
		const restored = await reopen(b, asked, "close_session");
		if (flag === true) {
			if (!restored.question) throw new Error("required_question_not_reissued_after_opt_in_close");
			await answerOnce(b, asked, restored.opened, restored.question);
		} else {
			expect(restored.opened.state.pendingQuestions ?? []).toEqual([]);
			expect(restored.question).toBeUndefined();
		}
	} finally {
		try { await b?.stop(); } finally { await a.stop(); }
	}
});

test("native handoff parks required questions but waits for a FIFO tool, optional question and pending UI", async () => {
	const a = await boot({ extensions: [join(import.meta.dir, "../fixtures/required-question-handoff-dialog.ts")] });
	let b: Harness | undefined;
	let fd: number | undefined;
	let bash: Promise<unknown> | undefined;
	let released = false;
	try {
		b = await boot();
		const asked = await ask(a);
		const guarded = await ask(a);
		const optional = await ask(a, "please ask me later");
		expect(optional.question.waitForAnswer).toBe(false);
		const uiFrom = a.events.length;
		const uiAsked = after(a, uiFrom, "live permission-channel UI", (e) => e.type === "extension_ui_request" && e.method === "select" && e.sessionId === guarded.sessionId);
		const [, dialog] = await Promise.all([
			a.omo.command("extension_request", { sessionId: guarded.sessionId, name: "zgw.contract.launch_handoff_dialog" }),
			uiAsked,
		]);
		const busy = await a.omo.command<Opened>("open_session", { sessionPath: join(a.sessionDir, "busy.jsonl"), cwd: a.workDir, permissionPreset: "full-access", retain_on_disconnect: true });
		const fifo = join(a.workDir, "handoff-release.fifo");
		expect(await Bun.spawn(["mkfifo", fifo], { stdout: "ignore", stderr: "ignore" }).exited).toBe(0);
		fd = openSync(fifo, constants.O_RDWR | constants.O_NONBLOCK);
		const from = a.events.length;
		const started = after(a, from, "FIFO bash started", (e) => e.type === "bash_start" && e.sessionId === busy.sessionId);
		// Capture the result immediately, then assert it after releasing the latch.
		bash = a.omo.command("bash", { sessionId: busy.sessionId, command: `read release < '${fifo}'`, excludeFromContext: true })
			.then(() => null, (error: unknown) => error);
		await started;
		const parkedQuestion = after(a, from, "required question parked", (e) => e.type === "session_parked" && e.sessionId === asked.sessionId);
		process.kill(await nativePid(a), "SIGUSR1");
		await parkedQuestion;
		expect(a.events.slice(from).filter((e) => e.type === "session_parked" && e.sessionId === busy.sessionId)).toEqual([]);
		const list = await a.omo.command<{ sessions: { sessionId: string; status: string }[] }>("list_sessions");
		const openSessions = list.sessions.filter((s) => s.status === "open").map((s) => s.sessionId);
		expect(openSessions).toContain(busy.sessionId);
		expect(openSessions).toContain(guarded.sessionId);
		expect(openSessions).toContain(optional.sessionId);
		for (const sessionId of [guarded.sessionId, optional.sessionId]) {
			expect(a.events.slice(from).filter((e) => e.type === "session_parked" && e.sessionId === sessionId)).toEqual([]);
		}
		const restored = await reopen(b, asked, "native_drain");
		if (!restored.question) throw new Error("required_question_not_reissued_after_native_handoff");
		await answerOnce(b, asked, restored.opened, restored.question);
		const guardedParked = after(a, from, "question parked after UI reply", (e) => e.type === "session_parked" && e.sessionId === guarded.sessionId);
		a.omo.send({ type: "extension_ui_response", sessionId: guarded.sessionId, id: dialog.id, value: "Allow once" });
		await guardedParked;
		const optionalParked = after(a, from, "optional question parked after cancellation", (e) => e.type === "session_parked" && e.sessionId === optional.sessionId);
		a.omo.send({ type: "extension_ui_response", sessionId: optional.sessionId, id: optional.question.id, cancelled: true });
		await optionalParked;
		const parkedBash = after(a, from, "released bash parked", (e) => e.type === "session_parked" && e.sessionId === busy.sessionId);
		writeSync(fd, "release\n");
		released = true;
		const failure = await within(bash, "FIFO bash result", 30_000);
		if (failure !== null) throw failure;
		await parkedBash;
	} finally {
		if (fd !== undefined) {
			if (!released) writeSync(fd, "release\n");
			closeSync(fd);
		}
		try {
			if (bash) await within(bash, "FIFO bash cleanup", 10_000);
		} finally {
			try { await b?.stop(); } finally { await a.stop(); }
		}
	}
});

test("handoff activity rejects other tools, output streaming, queued input and optional questions", async () => {
	const { isSessionHandoffBusy } = await import(join(askDir, "../../../..", "modes/rpc/handoff-activity.js"));
	const { registerPendingQuestion } = await import(join(askDir, "registry.js"));
	const id = `handoff-guard-${crypto.randomUUID()}`;
	const snapshot = { isStreaming: true, isBashRunning: false, isCompacting: false, hasSessionWork: false, hasActiveWakeSource: false };
	const state = { pendingToolCalls: new Set(["required"]), streamingMessage: undefined };
	const session = { sessionManager: { getSessionId: () => id }, activitySnapshot: snapshot, agent: { state, hasQueuedMessages: () => false }, pendingMessageCount: 0, retryAttempt: 0 };
	const unregister = registerPendingQuestion(id, { request: { requestId: "required", waitForAnswer: true } });
	try {
		expect(isSessionHandoffBusy(session)).toBe(false);
		for (const field of ["isBashRunning", "isCompacting", "hasSessionWork", "hasActiveWakeSource"] as const) {
			expect(isSessionHandoffBusy({ ...session, activitySnapshot: { ...snapshot, [field]: true } })).toBe(true);
		}
		expect(isSessionHandoffBusy({ ...session, agent: { ...session.agent, state: { ...state, pendingToolCalls: new Set(["required", "other-tool"]) } } })).toBe(true);
		expect(isSessionHandoffBusy({ ...session, agent: { ...session.agent, state: { ...state, streamingMessage: {} } } })).toBe(true);
		expect(isSessionHandoffBusy({ ...session, pendingMessageCount: 1 })).toBe(true);
		expect(isSessionHandoffBusy({ ...session, agent: { ...session.agent, hasQueuedMessages: () => true } })).toBe(true);
		expect(isSessionHandoffBusy({ ...session, retryAttempt: 1 })).toBe(true);
		const optional = registerPendingQuestion(id, { request: { requestId: "optional", waitForAnswer: false } });
		try {
			expect(isSessionHandoffBusy(session)).toBe(true);
			expect(isSessionHandoffBusy({ ...session, activitySnapshot: { ...snapshot, isStreaming: false } })).toBe(true);
		} finally { optional(); }
	} finally { unregister(); }
});
