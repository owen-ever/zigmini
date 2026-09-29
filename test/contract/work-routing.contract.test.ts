import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { type Harness, startHarness } from "./harness.ts";

setDefaultTimeout(60_000);

type OpenResult = { readonly sessionId: string; readonly attached?: boolean };
type PermissionAsked = { readonly id: string; readonly sessionID: string; readonly permission: string; readonly metadata: Readonly<Record<string, unknown>> };
type PermissionReplied = { readonly requestID: string; readonly sessionID: string; readonly reply: string };
type PermissionRequest = Awaited<ReturnType<typeof startPermission>>;
type PermissionRun = {
	readonly outgoing: Readonly<Record<string, unknown>>;
	readonly source: { readonly rpcRequestId: string; readonly nativeRequestId: string; readonly nativeSessionId: string; readonly routingSessionId: string; readonly toolCallId: string };
	readonly receipt: PermissionReplied;
};
type Snapshot = {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly activeTools: readonly string[];
	readonly asked: readonly PermissionAsked[];
	readonly replied: readonly PermissionReplied[];
	readonly inputs: readonly { inputId: string; text?: string; disposition?: string }[];
};

const PROBE_PATH = new URL("../fixtures/rpc-probe.ts", import.meta.url).pathname;
let h: Harness;
let serial = 0;

beforeAll(async () => {
	h = await startHarness({ extensions: [PROBE_PATH] });
	await h.omo.command("set_client_info", { width: 100, capabilities: ["question", "extension_events"] });
}, 120_000);
afterAll(async () => h?.stop(), 180_000);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}
function permissionAsked(event: OmoEvent): PermissionAsked | undefined {
	if (event.type !== "extension_event" || event.name !== "zgw.contract.permission_asked" || !isRecord(event.data)) return undefined;
	const data = event.data;
	if (typeof data.id !== "string" || typeof data.sessionID !== "string" || typeof data.permission !== "string" || !isRecord(data.metadata)) return undefined;
	return { id: data.id, sessionID: data.sessionID, permission: data.permission, metadata: data.metadata };
}
function permissionReplied(event: OmoEvent): PermissionReplied | undefined {
	if (event.type !== "extension_event" || event.name !== "zgw.contract.permission_replied" || !isRecord(event.data)) return undefined;
	const data = event.data;
	if (typeof data.requestID !== "string" || typeof data.sessionID !== "string" || typeof data.reply !== "string") return undefined;
	return { requestID: data.requestID, sessionID: data.sessionID, reply: data.reply };
}
function after(mark: number, sessionId: string, predicate: (event: OmoEvent) => boolean) {
	return (event: OmoEvent) => event.sessionId === sessionId && h.events.indexOf(event) >= mark && predicate(event);
}
async function openSession(name: string, kind: "worker" | "interactive" = "worker") {
	const unique = `${name}-${++serial}`;
	const cwd = join(h.workDir, unique);
	const sessionPath = join(h.sessionDir, `${unique}.jsonl`);
	mkdirSync(cwd, { recursive: true });
	const opened = await h.omo.command<OpenResult>("open_session", {
		sessionPath,
		cwd,
		permissionPreset: "read-only",
		retain_on_disconnect: true,
		kind,
		auto_title: false,
		context: kind === "worker" ? { zgw_role: "work", zgw_work: name } : { zgw_role: "main" },
	});
	return { ...opened, cwd, sessionPath };
}
async function snapshot(sessionId: string): Promise<Snapshot> {
	return h.omo.command<Snapshot>("extension_request", { sessionId, name: "zgw.contract.snapshot" });
}
async function startPermission(name: string) {
	const worker = await openSession(name);
	const mark = h.events.length;
	const uiPending = h.waitForEvent(`${name} permission UI`, after(mark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select"));
	const askedPending = h.waitForEvent(`${name} native permission request`, after(mark, worker.sessionId, (event) => permissionAsked(event) !== undefined));
	await h.omo.command("prompt", { sessionId: worker.sessionId, message: "please write a note" });
	const [ui, askedEvent] = await Promise.all([uiPending, askedPending]);
	const asked = permissionAsked(askedEvent);
	expect(asked).toBeDefined();
	expect(asked?.permission).toBe("edit");
	expect(asked?.metadata.toolName).toBe("write");
	const start = h.events.find(after(mark, worker.sessionId, (event) => event.type === "tool_execution_start"));
	expect(start?.toolName).toBe("write");
	expect(typeof start?.toolCallId).toBe("string");
	return { ...worker, mark, ui, asked: asked as PermissionAsked, toolCallId: String(start?.toolCallId) };
}
async function settlePermission(request: PermissionRequest, response: Readonly<Record<string, unknown>>): Promise<PermissionRun> {
	const outgoing = { type: "extension_ui_response", id: request.ui.id, sessionId: request.sessionId, ...response };
	const receiptPending = h.waitForEvent(`${request.sessionId} native permission receipt`, after(request.mark, request.sessionId, (event) => {
		const receipt = permissionReplied(event);
		return receipt?.requestID === request.asked.id && receipt.sessionID === request.asked.sessionID;
	}));
	const idlePending = h.waitForEvent(`${request.sessionId} idle`, after(request.mark, request.sessionId, (event) => event.type === "agent_idle"));
	h.omo.send(outgoing);
	const receipt = permissionReplied(await receiptPending);
	await idlePending;
	expect(receipt).toBeDefined();
	const settled = await snapshot(request.sessionId);
	expect(settled.asked).toHaveLength(1);
	expect(settled.replied).toHaveLength(1);
	return {
		outgoing,
		source: {
			rpcRequestId: String(request.ui.id),
			nativeRequestId: request.asked.id,
			nativeSessionId: request.asked.sessionID,
			routingSessionId: request.sessionId,
			toolCallId: request.toolCallId,
		},
		receipt: receipt ?? { requestID: "", sessionID: "", reply: "" },
	};
}
function isDeliveredPermission(run: PermissionRun): boolean {
	const outgoingCorrelated = run.outgoing.type === "extension_ui_response" && run.outgoing.id === run.source.rpcRequestId && run.outgoing.sessionId === run.source.routingSessionId;
	const nativeCorrelated = run.receipt.requestID === run.source.nativeRequestId && run.receipt.sessionID === run.source.nativeSessionId;
	if (!outgoingCorrelated || !nativeCorrelated) return false;
	if (run.outgoing.value === "Allow once") return run.receipt.reply === "once";
	if (run.outgoing.value === "Allow always") return run.receipt.reply === "always";
	if (run.outgoing.value === "Deny") return run.receipt.reply === "reject";
	return false;
}
function queued(value: unknown): unknown[] {
	return Array.isArray(value) ? value : isRecord(value) && Array.isArray(value.messages) ? value.messages : [];
}

async function connect(): Promise<OmoClient> {
	const ready = Promise.withResolvers<void>();
	const omo = new OmoClient(h.url, h.token, {
		onEvent: () => {},
		onStatus: (status, detail) => status === "ready" ? ready.resolve() : detail ? ready.reject(new Error(detail)) : undefined,
	});
	omo.start();
	await ready.promise;
	return omo;
}

describe("work routing pinned permission contract", () => {
	test("correlates real outgoing intent and native receipts across simultaneous, stale, cancel, missing, and late responses", async () => {
		const a = await startPermission("simultaneous-a");
		const b = await startPermission("simultaneous-b");
		h.omo.send({ type: "extension_ui_response", id: a.ui.id, sessionId: b.sessionId, value: "Deny" });
		expect((await snapshot(a.sessionId)).replied).toHaveLength(0);
		expect((await snapshot(b.sessionId)).replied).toHaveLength(0);

		const always = await settlePermission(a, { value: "Allow always" });
		const deny = await settlePermission(b, { value: "Deny" });
		const cancelRequest = await startPermission("cancel-worker");
		const cancel = await settlePermission(cancelRequest, { cancelled: true });
		const missingRequest = await startPermission("missing-intent-worker");
		const missing = await settlePermission(missingRequest, {});

		expect(isDeliveredPermission(always)).toBe(true);
		expect(always.receipt.reply).toBe("always");
		expect(isDeliveredPermission(deny)).toBe(true);
		expect(isDeliveredPermission(cancel)).toBe(false);
		expect(isDeliveredPermission(missing)).toBe(false);
		expect(isDeliveredPermission({ ...deny, outgoing: { ...deny.outgoing, id: always.source.rpcRequestId } })).toBe(false);
		expect(isDeliveredPermission({ ...deny, outgoing: { ...deny.outgoing, sessionId: always.source.routingSessionId } })).toBe(false);
		expect(isDeliveredPermission({ ...always, receipt: deny.receipt })).toBe(false);
		expect(isDeliveredPermission({ ...always, receipt: { ...always.receipt, reply: "reject" } })).toBe(false);

		h.omo.send({ type: "extension_ui_response", id: cancel.source.rpcRequestId, sessionId: cancel.source.routingSessionId, value: "Allow once" });
		expect((await snapshot(cancel.source.routingSessionId)).replied).toHaveLength(1);
		expect(existsSync(join(a.cwd, "zgw-note.txt"))).toBe(true);
		expect(existsSync(join(b.cwd, "zgw-note.txt"))).toBe(false);
		console.log(`NATIVE_PERMISSION_TRACE ${JSON.stringify({ always, deny, cancel, missing })}`);
	});
});

describe("work routing extension and session capabilities", () => {
	test("separates role tools and preserves worker context plus custom entries across attach and cold reopen", async () => {
		const worker = await openSession("reopen-worker");
		const main = await openSession("role-main", "interactive");
		const workerSnapshot = await snapshot(worker.sessionId);
		const mainSnapshot = await snapshot(main.sessionId);
		expect(workerSnapshot).toMatchObject({ sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: "reopen-worker" } });
		expect(workerSnapshot.activeTools).toContain("zgw_worker_probe");
		expect(workerSnapshot.activeTools).not.toContain("zgw_main_probe");
		expect(mainSnapshot.activeTools).toContain("zgw_main_probe");
		expect(mainSnapshot.activeTools).not.toContain("zgw_worker_probe");
		console.log(`ROLE_TOOL_TRACE ${JSON.stringify({ worker: workerSnapshot.activeTools.filter((name) => name.startsWith("zgw_")), main: mainSnapshot.activeTools.filter((name) => name.startsWith("zgw_")) })}`);

		await h.omo.command("extension_request", { sessionId: worker.sessionId, name: "zgw.contract.append_entry", data: { customType: "zgw.contract.marker", data: { marker: "persisted" } } });
		const attached = await h.omo.command<OpenResult>("open_session", { sessionPath: worker.sessionPath, cwd: worker.cwd });
		expect(attached).toMatchObject({ attached: true, sessionId: worker.sessionId });
		await h.omo.command("close_session", { sessionId: worker.sessionId });
		const reopened = await h.omo.command<OpenResult>("open_session", { sessionPath: worker.sessionPath, cwd: worker.cwd, kind: "worker", context: { zgw_role: "work", zgw_work: "reopen-worker" }, auto_title: false });
		const history = await h.omo.command<{ entries: { type: string; customType?: string; data?: unknown }[] }>("get_entries", { sessionId: reopened.sessionId });
		expect(history.entries).toContainEqual(expect.objectContaining({ type: "custom", customType: "zgw.contract.marker", data: { marker: "persisted" } }));
	});

	test("worker question stays pending while main continues and only a complete owning response resolves it", async () => {
		const worker = await openSession("question-worker");
		const main = await openSession("main", "interactive");
		const mark = h.events.length;
		const permissionPending = h.waitForEvent("question tool permission", after(mark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select"));
		const questionPending = h.waitForEvent("worker question", after(mark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "question"));
		await h.omo.command("prompt", { sessionId: worker.sessionId, message: "please ask me something" });
		const permission = await permissionPending;
		h.omo.send({ type: "extension_ui_response", id: permission.id, sessionId: worker.sessionId, value: "Allow once" });
		const question = await questionPending;
		const questions = question.questions as { id: string }[];
		const mainMark = h.events.length;
		const mainIdle = h.waitForEvent("main idle", after(mainMark, main.sessionId, (event) => event.type === "agent_idle"));
		await h.omo.command("prompt", { sessionId: main.sessionId, message: "hello" });
		await mainIdle;
		const resolvedPending = h.waitForEvent("owned question resolution", after(mark, worker.sessionId, (event) => event.type === "question_resolved" && event.id === question.id));
		h.omo.send({ type: "extension_ui_response", id: question.id, sessionId: worker.sessionId, answers: { [questions[0]?.id ?? "db"]: { selected: ["SQLite"] } } });
		const resolved = await resolvedPending;
		expect(resolved).toMatchObject({ id: question.id, sessionId: worker.sessionId, outcome: "answered", unanswered: [] });
		await h.waitForEvent("worker idle", after(mark, worker.sessionId, (event) => event.type === "agent_idle"));
	});

	test("executes select and question timeouts through the real runtime context with exact resolution events", async () => {
		const worker = await openSession("timeout-worker");
		const selectMark = h.events.length;
		const selectUi = h.waitForEvent("timeout select opened", after(selectMark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select"));
		const selectResolved = h.waitForEvent("timeout select result", after(selectMark, worker.sessionId, (event) => event.type === "extension_event" && event.name === "zgw.contract.dialog_result"));
		const selectCall = h.omo.command<{ kind: string; result?: unknown }>("extension_request", { sessionId: worker.sessionId, name: "zgw.contract.timeout_select" });
		expect((await selectUi).timeout).toBe(25);
		expect(await selectCall).toEqual({ kind: "timeout_select", result: undefined });
		expect((await selectResolved).data).toEqual({ kind: "timeout_select", result: undefined });

		const questionMark = h.events.length;
		const questionUi = h.waitForEvent("timeout question opened", after(questionMark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "question"));
		const questionResolved = h.waitForEvent("timeout question resolved", after(questionMark, worker.sessionId, (event) => event.type === "question_resolved"));
		const questionCall = h.omo.command<{ kind: string; result: { status: string; unanswered: string[]; autoResolvedAfterMs?: number } }>("extension_request", { sessionId: worker.sessionId, name: "zgw.contract.timeout_question" });
		const opened = await questionUi;
		expect(opened.requestId).toBe("zgw-contract-timeout-question");
		const resolved = await questionResolved;
		expect(resolved).toMatchObject({ id: opened.id, sessionId: worker.sessionId, outcome: "timed_out", unanswered: ["q1"] });
		const result = await questionCall;
		expect(result.kind).toBe("timeout_question");
		expect(result.result).toMatchObject({ status: "timed_out", unanswered: ["q1"] });
		expect(typeof result.result.autoResolvedAfterMs).toBe("number");
		console.log(`TIMEOUT_TRACE ${JSON.stringify({ select: { id: (await selectUi).id, result: await selectCall }, question: { id: opened.id, resolution: resolved, result } })}`);
	});

	test("correlates ordinary dialogs to real owning tool execution results and toolCallIds", async () => {
		const traces: unknown[] = [];
		const cases = [
			{ kind: "select", response: { value: "beta" }, expected: "beta" },
			{ kind: "confirm", response: { confirmed: true }, expected: true },
			{ kind: "input", response: { value: "typed value" }, expected: "typed value" },
			{ kind: "editor", response: { value: "edited value" }, expected: "edited value" },
		] as const;
		for (const scenario of cases) {
			const worker = await openSession(`tool-dialog-${scenario.kind}`);
			const mark = h.events.length;
			const startPending = h.waitForEvent(`${scenario.kind} tool start`, after(mark, worker.sessionId, (event) => event.type === "tool_execution_start" && event.toolName === "zgw_dialog_probe"));
			const permissionPending = h.waitForEvent(`${scenario.kind} tool permission`, after(mark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select" && Array.isArray(event.options) && event.options.includes("Allow once")));
			const uiPending = h.waitForEvent(`${scenario.kind} tool dialog`, after(mark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === scenario.kind && !(Array.isArray(event.options) && event.options.includes("Allow once"))));
			const endPending = h.waitForEvent(`${scenario.kind} tool end`, after(mark, worker.sessionId, (event) => event.type === "tool_execution_end" && event.toolName === "zgw_dialog_probe"));
			const idlePending = h.waitForEvent(`${scenario.kind} tool idle`, after(mark, worker.sessionId, (event) => event.type === "agent_idle"));
			await h.omo.command("prompt", { sessionId: worker.sessionId, message: `ordinary tool dialog ${scenario.kind}` });
			const [toolStart, permission] = await Promise.all([startPending, permissionPending]);
			h.omo.send({ type: "extension_ui_response", id: permission.id, sessionId: worker.sessionId, value: "Allow once" });
			const ui = await uiPending;
			const outgoing = { type: "extension_ui_response", id: ui.id, sessionId: worker.sessionId, ...scenario.response };
			h.omo.send(outgoing);
			const toolEnd = await endPending;
			await idlePending;
			expect(toolEnd).toMatchObject({ toolName: "zgw_dialog_probe", toolCallId: toolStart.toolCallId, isError: false });
			const details = (toolEnd.result as { details?: Record<string, unknown> }).details;
			expect(details).toMatchObject({ kind: scenario.kind, result: scenario.expected, toolCallId: toolStart.toolCallId });
			traces.push({ kind: scenario.kind, outgoing, toolStart: { toolCallId: toolStart.toolCallId }, toolEnd: { toolCallId: toolEnd.toolCallId, details } });
		}

		const overlapA = await openSession("overlapping-tool-select-a");
		const overlapB = await openSession("overlapping-tool-select-b");
		const overlapMark = h.events.length;
		const toolRun = (worker: Awaited<ReturnType<typeof openSession>>, marker: "a" | "b") => ({
			start: h.waitForEvent(`overlap ${marker} tool start`, after(overlapMark, worker.sessionId, (event) => event.type === "tool_execution_start" && event.toolName === "zgw_dialog_probe")),
			permission: h.waitForEvent(`overlap ${marker} permission`, after(overlapMark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select" && Array.isArray(event.options) && event.options.includes("Allow once"))),
			dialog: h.waitForEvent(`overlap ${marker} dialog`, after(overlapMark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select" && Array.isArray(event.options) && event.options.includes("alpha"))),
			end: h.waitForEvent(`overlap ${marker} tool end`, after(overlapMark, worker.sessionId, (event) => event.type === "tool_execution_end" && event.toolName === "zgw_dialog_probe")),
			idle: h.waitForEvent(`overlap ${marker} idle`, after(overlapMark, worker.sessionId, (event) => event.type === "agent_idle")),
		});
		const runA = toolRun(overlapA, "a");
		const runB = toolRun(overlapB, "b");
		await h.omo.command("prompt", { sessionId: overlapA.sessionId, message: "ordinary tool dialog select marker-a" });
		await h.omo.command("prompt", { sessionId: overlapB.sessionId, message: "ordinary tool dialog select marker-b" });
		const [startA, startB, permissionA, permissionB] = await Promise.all([runA.start, runB.start, runA.permission, runB.permission]);
		expect(startA.toolCallId).not.toBe(startB.toolCallId);
		h.omo.send({ type: "extension_ui_response", id: permissionA.id, sessionId: overlapA.sessionId, value: "Allow once" });
		h.omo.send({ type: "extension_ui_response", id: permissionB.id, sessionId: overlapB.sessionId, value: "Allow once" });
		const [dialogA, dialogB] = await Promise.all([runA.dialog, runB.dialog]);
		h.omo.send({ type: "extension_ui_response", id: dialogB.id, sessionId: overlapB.sessionId, value: "beta" });
		h.omo.send({ type: "extension_ui_response", id: dialogA.id, sessionId: overlapA.sessionId, value: "alpha" });
		const [endA, endB] = await Promise.all([runA.end, runB.end]);
		await Promise.all([runA.idle, runB.idle]);
		const detailsA = (endA.result as { details?: Record<string, unknown> }).details;
		const detailsB = (endB.result as { details?: Record<string, unknown> }).details;
		expect(endA.toolCallId).toBe(startA.toolCallId);
		expect(endB.toolCallId).toBe(startB.toolCallId);
		expect(detailsA).toMatchObject({ marker: "a", result: "alpha", toolCallId: startA.toolCallId });
		expect(detailsB).toMatchObject({ marker: "b", result: "beta", toolCallId: startB.toolCallId });
		traces.push({ kind: "overlapping-select", outgoing: [{ id: dialogB.id, sessionId: overlapB.sessionId, value: "beta" }, { id: dialogA.id, sessionId: overlapA.sessionId, value: "alpha" }], toolEnds: [{ sessionId: overlapA.sessionId, toolCallId: endA.toolCallId, details: detailsA }, { sessionId: overlapB.sessionId, toolCallId: endB.toolCallId, details: detailsB }] });
		console.log(`ORDINARY_TOOL_DIALOG_TRACE ${JSON.stringify(traces)}`);
	});

	test("starts idle steer and idle triggerTurn, then runs busy custom follow-up after its current turn", async () => {
		const idleSteer = await openSession("idle-steer-worker");
		let mark = h.events.length;
		let idlePending = h.waitForEvent("idle steer completion", after(mark, idleSteer.sessionId, (event) => event.type === "agent_idle"));
		const steerAck = await h.omo.command<{ disposition: string }>("prompt", { sessionId: idleSteer.sessionId, message: "idle steer contract", streamingBehavior: "steer" });
		expect(steerAck.disposition).toBe("started");
		await idlePending;
		expect(h.events.slice(mark).some((event) => event.sessionId === idleSteer.sessionId && event.type === "agent_start")).toBe(true);

		const idleTrigger = await openSession("idle-trigger-worker");
		mark = h.events.length;
		const idleStart = h.waitForEvent("idle custom start", after(mark, idleTrigger.sessionId, (event) => event.type === "agent_start"));
		idlePending = h.waitForEvent("idle custom completion", after(mark, idleTrigger.sessionId, (event) => event.type === "agent_idle"));
		await h.omo.command("send_custom_message", { sessionId: idleTrigger.sessionId, customType: "zgw.contract.trigger", content: "idle trigger", display: false, triggerTurn: true });
		await idleStart;
		await idlePending;

		const busy = await startPermission("busy-trigger-worker");
		const busyStart = h.waitForEvent("busy follow-up starts", after(busy.mark, busy.sessionId, (event) => event.type === "turn_start" && h.events.filter(after(busy.mark, busy.sessionId, (candidate) => candidate.type === "turn_start")).length >= 2));
		await h.omo.command("send_custom_message", { sessionId: busy.sessionId, customType: "zgw.contract.trigger", content: "busy follow-up trigger", display: false, triggerTurn: true, deliverAs: "followUp" });
		const receiptPending = h.waitForEvent("busy permission receipt", after(busy.mark, busy.sessionId, (event) => permissionReplied(event)?.requestID === busy.asked.id));
		const busyIdle = h.waitForEvent("busy follow-up idle", after(busy.mark, busy.sessionId, (event) => event.type === "agent_idle"));
		h.omo.send({ type: "extension_ui_response", id: busy.ui.id, sessionId: busy.sessionId, value: "Deny" });
		await receiptPending;
		await busyStart;
		await busyIdle;
		expect(h.events.filter(after(busy.mark, busy.sessionId, (event) => event.type === "turn_start")).length).toBeGreaterThanOrEqual(2);
		const deliveredHistory = await h.omo.command<{ entries: { type: string; customType?: string }[] }>("get_entries", { sessionId: busy.sessionId });
		expect(deliveredHistory.entries).toContainEqual(expect.objectContaining({ type: "custom_message", customType: "zgw.contract.trigger" }));
		console.log(`TRIGGER_TRACE ${JSON.stringify({ idleSteer: steerAck, idleTriggerSession: idleTrigger.sessionId, busySession: busy.sessionId, busyTurnStarts: h.events.filter(after(busy.mark, busy.sessionId, (event) => event.type === "turn_start")).length, customDelivered: true })}`);
	});

	test("observes and clears busy input queues, then aborts without writing", async () => {
		const worker = await startPermission("queue-worker");
		await h.omo.command("prompt", { sessionId: worker.sessionId, message: "steered instruction", streamingBehavior: "steer" });
		await h.omo.command("prompt", { sessionId: worker.sessionId, message: "follow-up instruction", streamingBehavior: "followUp" });
		expect(queued(await h.omo.command("get_steering_messages", { sessionId: worker.sessionId })).length).toBe(1);
		expect(queued(await h.omo.command("get_follow_up_messages", { sessionId: worker.sessionId })).length).toBe(1);
		await h.omo.command("clear_queue", { sessionId: worker.sessionId, abortWillFollow: true });
		expect(queued(await h.omo.command("get_steering_messages", { sessionId: worker.sessionId }))).toEqual([]);
		expect(queued(await h.omo.command("get_follow_up_messages", { sessionId: worker.sessionId }))).toEqual([]);
		const settled = h.waitForEvent("queue worker settled", after(worker.mark, worker.sessionId, (event) => event.type === "agent_settled"));
		await h.omo.command("abort", { sessionId: worker.sessionId });
		h.omo.send({ type: "extension_ui_response", id: worker.ui.id, sessionId: worker.sessionId, cancelled: true });
		await settled;
		expect(existsSync(join(worker.cwd, "zgw-note.txt"))).toBe(false);
	});

	test("retains and completes a prompt acknowledged at the disconnect boundary", async () => {
		const owner = await connect();
		const unique = `ack-disconnect-${++serial}`;
		const cwd = join(h.workDir, unique);
		const sessionPath = join(h.sessionDir, `${unique}.jsonl`);
		mkdirSync(cwd, { recursive: true });
		const opened = await owner.command<OpenResult>("open_session", { sessionPath, cwd, kind: "worker", auto_title: false, permissionPreset: "read-only", retain_on_disconnect: true, context: { zgw_role: "work", zgw_work: "ack-disconnect" } });
		const ack = await owner.command<{ disposition: string }>("prompt", { sessionId: opened.sessionId, message: "ack disconnect contract" });
		expect(ack.disposition).toBe("started");
		owner.stop();

		const mark = h.events.length;
		const idle = h.waitForEvent("reattached acknowledged turn idle", after(mark, opened.sessionId, (event) => event.type === "agent_idle"));
		const attached = await h.omo.command<OpenResult & { state: { isStreaming: boolean } }>("open_session", { sessionPath, cwd });
		expect(attached).toMatchObject({ attached: true, sessionId: opened.sessionId });
		if (attached.state.isStreaming) await idle;
		const history = await h.omo.command<{ entries: { type: string; message?: { role?: string; content?: { type: string; text?: string }[] } }[] }>("get_entries", { sessionId: attached.sessionId });
		const userText = history.entries.flatMap((entry) => entry.message?.role === "user" ? entry.message.content ?? [] : []).map((block) => block.text ?? "").join("");
		const assistantText = history.entries.flatMap((entry) => entry.message?.role === "assistant" ? entry.message.content ?? [] : []).map((block) => block.text ?? "").join("");
		expect(userText).toContain("ack disconnect contract");
		expect(assistantText).toContain("Hello from the fake model");
		console.log(`ACK_DISCONNECT_TRACE ${JSON.stringify({ sourceSessionId: opened.sessionId, attachedSessionId: attached.sessionId, ack, wasStreamingOnAttach: attached.state.isStreaming, userRetained: true, assistantCompleted: true })}`);
	});
});
