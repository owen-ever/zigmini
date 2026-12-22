import { expect, test } from "bun:test";
import { readFileSync, watch } from "node:fs";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { DecisionInfo, Envelope } from "../../src/protocol.ts";
import type { WorkCommand, WorkItem, WorkUpdate } from "../../src/store.ts";
import { omoUnderTest } from "../contract/harness.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket, type RpcWireFrame } from "../fixtures/inbox-server.ts";

// Bugs 668, 671, 672, 674 and 676 (work 29415ff1) on the real gateway process, the real bridge and the real engine with a scripted
// model. Each bug scenario asserts the fixed behaviour of its bug note (docs/patch-notes-next.md), so it fails on the code that has
// the bug; each control passes on both. Bug 675 has no scenario: the real engine did not reach its precondition (a git guard card
// left open after its tool call ended without the gateway's deadline); see .omo/evidence/stall-watch-668-676-29415ff1/real-engine-a.md. Waits are on gateway or engine frames. A plain wait of a set time appears only where
// the elapsed time is the condition under test (a question open longer than reportResponseMs, an engine link down that long, the
// gateway's fixed 30 s command ACK limit); each one says so.

const MODEL = new URL("../fixtures/work-watch-retest-a-model.ts", import.meta.url).pathname;
const SHORT_GATEWAY = new URL("../fixtures/watch-short-gateway.ts", import.meta.url).pathname;
/** src/work.ts ACK_TIMEOUT_MS: a prompt the engine does not acknowledge in this time becomes unknown (ack_timeout). */
const ACK_TIMEOUT_MS = 30_000;

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" && record(event.data) ? event.data.decision as DecisionInfo : undefined;
}

/** A failed expectation with the bug's own words, so the before-fix output shows why it failed. */
function must(condition: boolean, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

async function workRequest<T>(server: InboxServer, operation: string, payload: Record<string, unknown>): Promise<T> {
	const response = await fetch(`${server.webUrl}/internal/work`, {
		method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
		body: JSON.stringify({ operation, payload, sourceSessionPath: server.mainPath, requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]) }),
		signal: AbortSignal.timeout(90_000),
	});
	if (response.status !== 200) throw new Error(`work_${operation}:${response.status}:${await response.text()}`);
	return response.json();
}

function startWork(server: InboxServer, instructions: string, title = "retest"): Promise<WorkItem> {
	return workRequest<{ work: WorkItem }>(server, "start", { title, goal: "work watch retest", cwd: server.harness.workDir, instructions })
		.then((result) => result.work);
}

/** The work's stored commands and reports. `get` reads the work session again (a reconcile), so tests call it only after the window they judge. */
function workState(server: InboxServer, workId: string): Promise<{ work: WorkItem; commands: WorkCommand[]; updates: WorkUpdate[] }> {
	return workRequest(server, "get", { work_id: workId, include_observations: true, limit: 50 });
}

/** Watcher and reconcile alerts of a work main has not published yet; `list` reads no work session. */
async function alerts(server: InboxServer, workId: string): Promise<WorkUpdate[]> {
	const listed = await workRequest<{ unreported: WorkUpdate[] }>(server, "list", { filter: "unreported" });
	return listed.unreported.filter((update) => update.workId === workId && record(update.details) &&
		(update.details.source === "watcher" || String(update.details.reason ?? "").startsWith("reconcile_")));
}

/** A watcher alert keeps its reason in details; a reconcile alert only in its source key (src/work.ts reconcileWorkId). */
function alertReason(update: WorkUpdate): string {
	if (record(update.details) && typeof update.details.reason === "string") return update.details.reason;
	return /reconcile_[a-z_]+/.exec(update.sourceKey)?.[0] ?? "?";
}

/** The work's row in main's active work list (stored status and its reason); `list` reads no work session. */
async function storedStatus(server: InboxServer, workId: string): Promise<string> {
	const listed = await workRequest<{ works: { id: string; status?: string; status_reason?: string | null }[] }>(server, "list", { filter: "active" });
	const row = listed.works.find((work) => work.id === workId);
	return row ? `${row.status ?? "?"}/${row.status_reason ?? "-"}` : "not active";
}

async function boardState(server: InboxServer, workId: string): Promise<string> {
	const board = await (await fetch(`${server.webUrl}/api/work-status`, { signal: AbortSignal.timeout(30_000) })).json() as
		{ slots: ({ id: string; state: string; note?: string } | null)[] };
	const slot = board.slots.find((candidate) => candidate?.id === workId);
	return slot ? `${slot.state}${slot.note ? ` (${slot.note})` : ""}` : "none";
}

/** Each work update wakes main (a `main.input` from a work update); the alerts are read again on each one until `found` or the deadline. */
async function untilAlert(server: InboxServer, socket: InboxSocket, workId: string, found: (update: WorkUpdate) => boolean,
	timeoutMs: number): Promise<WorkUpdate | null> {
	const deadline = Date.now() + timeoutMs;
	let from = socket.events.length;
	for (;;) {
		const hit = (await alerts(server, workId)).find(found);
		if (hit) return hit;
		const left = deadline - Date.now();
		if (left <= 0) return null;
		const woke = await socket.wait((event) => event.type === "main.input", from, left).then((event) => event, () => null);
		if (woke === null) return (await alerts(server, workId)).find(found) ?? null;
		from = socket.events.indexOf(woke) + 1;
	}
}

/**
 * The operator's web socket. Every live permission request of the read-only test preset is answered once (as the e2e suite does),
 * except those `skip` names.
 */
async function operator(server: InboxServer, sockets: InboxSocket[], approvals: Promise<unknown>[],
	skip: (decision: DecisionInfo) => boolean = () => false): Promise<InboxSocket> {
	const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	sockets.push(socket);
	const answered = new Set<string>();
	socket.socket.addEventListener("message", (message) => {
		const value = decisionOf(JSON.parse(String(message.data)) as Envelope);
		if (!value?.permission || value.status !== "pending" || value.bindingState !== "live" || answered.has(value.id) || skip(value)) return;
		answered.add(value.id);
		approvals.push(fetch(`${server.webUrl}/api/decisions/${value.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: value.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
			signal: AbortSignal.timeout(30_000),
		}).catch((error: unknown) => error));
	});
	return socket;
}

/** The engine build the harness ran: the folder name of the omo under test (…/omo/<build>/node_modules/.bin/omo). */
function engineBuild(): string {
	return /\/omo\/([^/]+)\/node_modules\/\.bin\/omo$/.exec(omoUnderTest())?.[1] ?? "unknown";
}

function questionCard(socket: InboxSocket, workId: string, timeoutMs = 180_000): Promise<DecisionInfo> {
	return socket.wait((event) => {
		const value = decisionOf(event);
		return value !== undefined && value.workId === workId && value.method === "question" && !value.permission && value.status === "pending";
	}, 0, timeoutMs).then((event) => decisionOf(event)!);
}

function brokenCard(socket: InboxSocket, workId: string, after: number, timeoutMs: number): Promise<DecisionInfo | null> {
	return socket.wait((event) => {
		const value = decisionOf(event);
		return value !== undefined && record(value.payload) && value.payload.kind === "work_broken" && value.payload.workId === workId;
	}, after, timeoutMs).then((event) => decisionOf(event)!, () => null);
}

async function decisionNow(server: InboxServer, id: string): Promise<DecisionInfo> {
	return (await (await fetch(`${server.webUrl}/api/decisions/${id}`, { signal: AbortSignal.timeout(30_000) })).json()) as DecisionInfo;
}

function answerBody(card: DecisionInfo, mode: "answer" | "resume" = "answer"): string {
	const questions = (card.payload as { questions: { id: string }[] }).questions;
	return JSON.stringify({ expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode,
		response: { answers: { [questions[0]!.id]: { selected: ["Yes"] } } } });
}

async function answer(server: InboxServer, card: DecisionInfo, mode: "answer" | "resume"): Promise<DecisionInfo> {
	const response = await fetch(`${server.webUrl}/api/decisions/${card.id}/answer`, {
		method: "POST", headers: { "content-type": "application/json" }, body: answerBody(card, mode), signal: AbortSignal.timeout(30_000),
	});
	if (response.status !== 200) throw new Error(`answer ${card.id}: ${response.status} ${await response.text()}`);
	return response.json() as Promise<DecisionInfo>;
}

function promptText(frame: OmoEvent): string {
	return typeof frame.message === "string" ? frame.message : JSON.stringify(frame.message ?? "");
}

/** A watcher status request to the work: a prompt frame whose envelope says watcher status_request. */
function statusRequest(workId: string): (entry: RpcWireFrame) => boolean {
	return (entry) => entry.direction === "gateway-to-native" && entry.frame.type === "prompt" &&
		promptText(entry.frame).includes(`"watcher":"status_request"`) && promptText(entry.frame).includes(workId);
}

/** The work's turn that said `marker` ended: the engine's agent_end after that message. */
async function turnEnded(server: InboxServer, sessionPath: string, marker: string, timeoutMs = 180_000): Promise<number> {
	const said = await server.waitRpc(`work said ${marker}`, (event) => event.type === "message_end" &&
		event.sessionId === server.rpcSessionId(sessionPath) && JSON.stringify(event.message ?? "").includes(marker), 0, timeoutMs);
	const from = server.rpcEvents.indexOf(said);
	await server.waitRpc(`work turn after ${marker} ended`, (event) => event.type === "agent_end" && event.sessionId === said.sessionId, from, 60_000);
	return Date.now();
}

/** The elapsed time itself is the condition under test (see the file comment); nothing else can be waited for. */
function elapse(ms: number): Promise<void> {
	return Bun.sleep(Math.max(0, ms));
}

test("668 STEP 1: the order of an optional work question's answer receipt and the work's next turn on the real engine", async () => {
	const server = await startInboxServer({ modelFixture: MODEL, env: { ZGW_WATCH_REPORT_REQUEST_MS: "600000", ZGW_WATCH_REPORT_RESPONSE_MS: "600000" } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		const socket = await operator(server, sockets, approvals);
		const work = await startWork(server, "fixture:ask-later:probe", "order probe");
		const card = await questionCard(socket, work.id);
		const sessionId = server.rpcSessionId(work.sessionPath);
		expect(sessionId).not.toBeNull();
		await turnEnded(server, work.sessionPath, "ZGW_WORK_ASKED");
		const wireMark = server.rpcWire.length;
		const socketMark = socket.events.length;
		const eventMark = server.rpcEvents.length;
		const t0 = Date.now();
		const answered = await answer(server, card, "answer");
		const delivered = await socket.wait((event) => decisionOf(event)?.id === card.id && decisionOf(event)?.status === "delivered", socketMark, 60_000)
			.then(() => true, () => false);
		// Bounded: a turn that the answer starts comes within seconds; none within 30 s is recorded as no turn.
		const start = (event: OmoEvent) => event.sessionId === sessionId && event.type === "agent_start";
		const started = await server.waitRpc("work agent_start after the answer", start, eventMark, 30_000).then(() => true, () => false);
		if (started) {
			const from = server.rpcEvents.findIndex((event, index) => index >= eventMark && start(event));
			await server.waitRpc("work turn after the answer ended", (event) => event.sessionId === sessionId && event.type === "agent_end", from, 60_000);
		}
		const lines = [`engine ${engineBuild()}; answer route ${answered.answerRoute}; delivered ${delivered}; work agent_start after answer ${started}`];
		for (const entry of server.rpcWire.slice(wireMark)) {
			const frame = entry.frame;
			const mine = frame.sessionId === sessionId || (frame.type === "response" && entry.direction === "native-to-gateway");
			if (!mine || frame.type === "message_update") continue;
			const detail = frame.type === "question_resolved" ? ` outcome=${String(frame.outcome)}`
				: frame.type === "response" ? ` command=${String(frame.command)} success=${String(frame.success)}`
				: frame.type === "extension_ui_response" ? ` id=${String(frame.id)}` : "";
			lines.push(`+${entry.at - t0}ms ${entry.direction} ${frame.type}${detail}`);
		}
		for (const event of socket.events.slice(socketMark)) {
			const value = decisionOf(event);
			if (value?.id === card.id) lines.push(`socket decision.updated status=${value.status} reason=${value.reason ?? "-"} route=${value.answerRoute ?? "-"} updatedAt=${value.updatedAt}`);
		}
		console.log(`[668-order]\n${lines.join("\n")}`);
		expect(delivered).toBe(true);
		await Promise.all(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 240_000);

// Bug 668: the work answered the watcher's status request with an optional question (a kind=question report) and stopped. When the
// question ends, the work gets the full reportResponseMs from that end (docs/work-watcher-design.md 5.2, principle 2); before the fix
// the watcher counted only the stop and the status request's acceptance, so the work became broken the moment the question ended.
const R668 = 15_000;

async function questionOnStatusRequest(server: InboxServer, socket: InboxSocket) {
	const work = await startWork(server, "fixture:ask-on-request:q668", "question on status request");
	const card = await questionCard(socket, work.id);
	const requests = server.rpcWire.filter(statusRequest(work.id));
	must(requests.length === 1, `668 setup: the question answers the watcher's status request; status requests seen ${requests.length}`);
	const stoppedAt = await turnEnded(server, work.sessionPath, "ZGW_WORK_ASKED");
	// The question stays open longer than reportResponseMs after the stop: the time is the condition under test.
	await elapse(stoppedAt + R668 + 2_000 - Date.now());
	must(await brokenCard(socket, work.id, 0, 1) === null, "668 setup: no broken card while the question is open (input wait)");
	return { work, card };
}

// The answered case did not fail on the base code with the real engine: the engine reports the session active (session_lifecycle) before
// the answer's receipt, so the watcher judges the engine's run, not the unanswered status request. It stays as a real-engine check.
test("668 answered (real engine order): a work whose status request was answered by a question is not broken when the answer arrives", async () => {
	const server = await startInboxServer({ modelFixture: MODEL, env: { ZGW_WATCH_REPORT_REQUEST_MS: "1", ZGW_WATCH_REPORT_RESPONSE_MS: String(R668) } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		const socket = await operator(server, sockets, approvals);
		const { work, card } = await questionOnStatusRequest(server, socket);
		const mark = socket.events.length;
		expect((await answer(server, card, "answer")).answerRoute).toBe("live_response");
		const delivered = decisionOf(await socket.wait((event) => decisionOf(event)?.id === card.id && decisionOf(event)?.status === "delivered", mark, 60_000))!;
		const endedAt = Date.parse(delivered.updatedAt);
		const broken = await brokenCard(socket, work.id, mark, R668 + 90_000);
		must(broken !== null, `668: no broken card within ${R668 + 90_000} ms after the answer; the silent work must become broken reportResponseMs after the question ended`);
		const gap = Date.parse(broken.createdAt) - endedAt;
		console.log(`[668 answered] broken card ${gap} ms after the answer's receipt (reportResponseMs ${R668})`);
		must(gap >= R668, `668: broken card (${String((broken.payload as { reason?: unknown }).reason)}) opened ${gap} ms after the question ended ` +
			`(answer delivered ${delivered.updatedAt}); expected none before reportResponseMs = ${R668} ms from the end of the question`);
		expect((broken.payload as { reason: string }).reason).toBe("status_request_unanswered");
		await Promise.all(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 300_000);

test("668: a work whose status request was answered by a question is not broken when its answered card is deleted, only reportResponseMs after it", async () => {
	const server = await startInboxServer({ modelFixture: MODEL, rpcFaults: true,
		env: { ZGW_WATCH_REPORT_REQUEST_MS: "1", ZGW_WATCH_REPORT_RESPONSE_MS: String(R668) } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		const socket = await operator(server, sockets, approvals);
		const { work, card } = await questionOnStatusRequest(server, socket);
		// The answer's receipt never comes: the engine does not get the answer, so the card goes to review (receipt_unknown).
		// Only the answer is held; the deletion's cancel reaches the engine.
		server.faults.add({ type: "extension_ui_response", match: (frame) => frame.sessionId === server.rpcSessionId(work.sessionPath), action: "hold", limit: 1 });
		const mark = socket.events.length;
		await answer(server, card, "answer");
		const review = decisionOf(await socket.wait((event) => decisionOf(event)?.id === card.id && decisionOf(event)?.status === "needs_review", mark, 90_000))!;
		const dismissed = await fetch(`${server.webUrl}/api/decisions/${card.id}/dismiss`, {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedRevision: review.revision }),
			signal: AbortSignal.timeout(30_000),
		});
		expect(dismissed.status).toBe(200);
		const deleted = await dismissed.json() as DecisionInfo;
		expect(deleted.status).toBe("closed");
		const endedAt = Date.parse(deleted.updatedAt);
		const broken = await brokenCard(socket, work.id, mark, R668 + 90_000);
		must(broken !== null, `668 deleted: no broken card within ${R668 + 90_000} ms after the deletion`);
		const gap = Date.parse(broken.createdAt) - endedAt;
		console.log(`[668 deleted] broken card ${gap} ms after the answered card was deleted (reportResponseMs ${R668})`);
		must(gap >= R668, `668 deleted: broken card (${String((broken.payload as { reason?: unknown }).reason)}) opened ${gap} ms after the answered card was deleted ` +
			`(${deleted.updatedAt}); expected none before reportResponseMs = ${R668} ms from the end of the question`);
		await Promise.all(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 300_000);

test("668 control: a work that stays silent after the status request is broken reportResponseMs after the request, not before", async () => {
	const server = await startInboxServer({ modelFixture: MODEL, env: { ZGW_WATCH_REPORT_REQUEST_MS: "1", ZGW_WATCH_REPORT_RESPONSE_MS: String(R668) } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		const socket = await operator(server, sockets, approvals);
		const work = await startWork(server, "fixture:mute", "silent after the request");
		const request = await server.waitWire("status request", statusRequest(work.id), 0, 120_000);
		const broken = await brokenCard(socket, work.id, 0, R668 + 90_000);
		must(broken !== null, "668 control: the silent work is broken after reportResponseMs");
		expect(Date.parse(broken.createdAt) - request.at).toBeGreaterThanOrEqual(R668 - 1_000);
		expect((broken.payload as { reason: string }).reason).toBe("status_request_unanswered");
		await Promise.all(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 300_000);

// Bug 671: a work asked an optional question, reported kind=question and stopped; the gateway restarted while the question was open.
// The operator answers after the restart. Until the answer's receipt the work waits for input (design 4): no watcher status request.
// Before the fix the restart's omo_disconnected replaced the stored input wait and the sent answer (`submitted`) was not counted as
// open, so the interrupted work was asked at once.
test("671: after a gateway restart with a question open, the work gets no status request before the answer's receipt", async () => {
	const WINDOW = 15_000;
	const server = await startInboxServer({ modelFixture: MODEL, rpcFaults: true,
		env: { ZGW_WATCH_REPORT_REQUEST_MS: "600000", ZGW_WATCH_REPORT_RESPONSE_MS: "600000" } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		const first = await operator(server, sockets, approvals);
		const work = await startWork(server, "fixture:ask-later:q671", "question across a restart");
		const card = await questionCard(first, work.id);
		await turnEnded(server, work.sessionPath, "ZGW_WORK_ASKED");
		const wireMark = server.rpcWire.length;
		await server.restart();
		await first.closed;
		const socket = await operator(server, sockets, approvals);
		// The restarted gateway opened the work session again and the engine answered.
		const opened = await server.waitWire("work session opened after the restart", (entry) => entry.direction === "gateway-to-native" &&
			entry.frame.type === "open_session" && entry.frame.sessionPath === work.sessionPath, wireMark, 120_000);
		await server.waitWire("work session open answered", (entry) => entry.direction === "native-to-gateway" && entry.frame.type === "response" &&
			entry.frame.id === opened.frame.id, server.rpcWire.indexOf(opened), 120_000);
		const sessionId = server.rpcSessionId(work.sessionPath);
		const current = await decisionNow(server, card.id);
		// The receipt is held: a live answer's question_resolved, or a follow-up command's prompt ACK.
		const holdLive = server.faults.add({ type: "extension_ui_response", match: (frame) => frame.sessionId === sessionId, action: "hold" });
		const holdCommand = server.faults.add({ type: "prompt", match: (frame) => frame.sessionId === sessionId && promptText(frame).includes("decision_operation"), action: "hold" });
		const mode = current.allowedActions.includes("answer") ? "answer" : "resume";
		const answerMark = server.rpcWire.length;
		const before = `stored ${await storedStatus(server, work.id)}, board ${await boardState(server, work.id)}`;
		const sent = await answer(server, current, mode);
		const t0 = Date.now();
		const early = await server.waitWire("status request before the receipt", statusRequest(work.id), answerMark, WINDOW).then((entry) => entry, () => null);
		const stored = (await workState(server, work.id)).commands.filter((command) => record(command.payload) && command.payload.watcher === "status_request" &&
			Date.parse(command.createdAt) >= t0 - 1_000);
		const receiptSeen = holdLive.frames.length + holdCommand.frames.length;
		console.log(`[671] before the answer: ${before}; route ${sent.answerRoute}, mode ${mode}, binding ${current.bindingState}/${current.reason ?? "-"}; ` +
			`during the held receipt: stored ${await storedStatus(server, work.id)}, board ${await boardState(server, work.id)}, receipt frames held ${receiptSeen}`);
		must(early === null && stored.length === 0, `671: the work got a watcher status request ${early ? `${early.at - t0} ms` : "(stored)"} after the answer ` +
			`(route ${sent.answerRoute}, mode ${mode}, binding ${current.bindingState}/${current.reason ?? "-"}), before the answer's receipt ` +
			`(receipt frames held ${receiptSeen}); expected an input wait until the receipt`);
		holdLive.release();
		holdCommand.release();
		const settled = decisionOf(await socket.wait((event) => decisionOf(event)?.id === card.id && ["delivered", "closed"].includes(decisionOf(event)?.status ?? ""), 0, 60_000))!;
		expect(settled.status).toBe("delivered");
		await Promise.all(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 300_000);

// Bug 672: main's no-report instruct (like a merge notice) stays pending because the engine refused to open the work's session
// (session_path_in_use, no retry). The engine link then goes down; when it stays down longer than reportResponseMs and comes back, the
// command is about to be sent: main must get no stall_unconfirmed alert (design 5.2, row 11: a command still being sent is waited for).
// Before the fix the watcher judged on reconnect before the send and counted the pending command from its creation.
const R672 = 8_000;

async function noReportAcrossOutage(downMs: number) {
	const server = await startInboxServer({ modelFixture: MODEL, rpcFaults: true,
		env: { ZGW_WATCH_REPORT_REQUEST_MS: "600000", ZGW_WATCH_REPORT_RESPONSE_MS: String(R672) } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		await operator(server, sockets, approvals);
		const work = await startWork(server, "fixture:silent", "no-report instruct across an outage");
		await turnEnded(server, work.sessionPath, "ZGW_WORK_SILENT");
		// A short first outage unbinds the work; the engine then refuses to open its session again.
		const refusing = server.faults.add({ type: "open_session", match: (frame) => frame.sessionPath === work.sessionPath, action: "refuse", error: "session_path_in_use" });
		await server.faults.sever(async () => undefined);
		await refusing.frame(0, 60_000);
		const command = (await workRequest<{ command: WorkCommand }>(server, "send", { work_id: work.id, instructions: "fixture:silent", no_report: true })).command;
		await refusing.frame(1, 60_000);
		refusing.release();
		await server.faults.sever(async () => {
			// The engine link stays down for this long: the time is the condition under test.
			await elapse(downMs);
		});
		const delivered = await server.waitWire("no-report instruct sent after the reconnect", (entry) => entry.direction === "gateway-to-native" &&
			entry.frame.type === "prompt" && entry.frame.clientInputId === command.id, 0, 120_000);
		const unconfirmed = (await alerts(server, work.id)).filter((update) => alertReason(update) === "stall_unconfirmed");
		return { delivered, unconfirmed, command, stop: () => cleanupInbox(server, sockets) };
	} catch (error) {
		await cleanupInbox(server, sockets);
		throw error;
	}
}

test("672: a no-report instruct pending across an engine outage longer than reportResponseMs is sent on reconnect without a stall_unconfirmed alert", async () => {
	const run = await noReportAcrossOutage(R672 + 6_000);
	try {
		must(run.unconfirmed.length === 0, `672: main got ${run.unconfirmed.length} stall_unconfirmed alert(s) on reconnect ` +
			`(${run.unconfirmed.map((update) => update.receivedAt).join(", ")}), though the pending command ${run.command.seq} was sent at once ` +
			`(${new Date(run.delivered.at).toISOString()}); expected no alert while the command is being sent`);
	} finally {
		await run.stop();
	}
}, 300_000);

test("672 control: a no-report instruct pending across an engine outage shorter than reportResponseMs gets no stall_unconfirmed alert", async () => {
	const run = await noReportAcrossOutage(R672 / 4);
	try {
		expect(run.unconfirmed.map(alertReason)).toEqual([]);
	} finally {
		await run.stop();
	}
}, 300_000);

// Bug 674, problems 1 to 3: the engine does not answer the gateway's recovery reads for more than 30 s (READ_TIMEOUT_MS) after a
// reconnect. The fixture's RPC observer holds, delays or refuses the real engine's frames; the engine itself is unchanged.

async function lateFirstOpen(secondRefusal: string): Promise<{ asked: RpcWireFrame | null; released: string }> {
	const server = await startInboxServer({ modelFixture: MODEL, rpcFaults: true,
		env: { ZGW_WATCH_REPORT_REQUEST_MS: "600000", ZGW_WATCH_REPORT_RESPONSE_MS: "600000" } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		await operator(server, sockets, approvals);
		const work = await startWork(server, "fixture:silent", "late first open");
		await turnEnded(server, work.sessionPath, "ZGW_WORK_SILENT");
		const opens = (frame: OmoEvent) => frame.sessionPath === work.sessionPath;
		const late = server.faults.add({ type: "open_session", match: opens, action: "hold", limit: 1 });
		const refused = server.faults.add({ type: "open_session", match: opens, action: "refuse", error: secondRefusal, limit: 1 });
		await server.faults.sever(async () => undefined);
		await late.frame(0, 60_000);
		await refused.frame(0, 120_000);
		const mark = server.rpcWire.length;
		late.release();
		const released = new Date().toISOString();
		// After the reconnect (omo_disconnected) a stopped work without a report is asked at once once it is read (bug 108).
		const asked = await server.waitWire("status request after the late open", statusRequest(work.id), mark, 120_000).then((entry) => entry, () => null);
		await Promise.all(approvals);
		return { asked, released };
	} finally {
		await cleanupInbox(server, sockets);
	}
}

test("674 R1: a work whose first open_session is answered late, after the second open was refused (busy), is read and judged", async () => {
	const { asked, released } = await lateFirstOpen("busy");
	must(asked !== null, `674 R1: the late first open_session succeeded (released ${released}) but the work was never read: ` +
		"no status request within 120 s; expected the late-opened session to be read and judged (design 8)");
}, 300_000);

test("674 R1 control: with the second open refused as session_closing (retryable), the work is read and judged", async () => {
	const { asked } = await lateFirstOpen("session_closing");
	expect(asked).not.toBeNull();
}, 300_000);

async function lateRefusals(delayMs: number): Promise<{ found: WorkUpdate | null; refusals: number }> {
	const server = await startInboxServer({ modelFixture: MODEL, rpcFaults: true,
		env: { ZGW_WATCH_REPORT_REQUEST_MS: "600000", ZGW_WATCH_REPORT_RESPONSE_MS: "600000" } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		const socket = await operator(server, sockets, approvals);
		const work = await startWork(server, "fixture:silent", "late refusals");
		await turnEnded(server, work.sessionPath, "ZGW_WORK_SILENT");
		const refusing = server.faults.add({ type: "get_state", match: (frame) => frame.sessionId === server.rpcSessionId(work.sessionPath),
			action: "refuse", error: "busy", delayMs });
		await server.faults.sever(async () => undefined);
		await refusing.frame(0, 60_000);
		const found = await untilAlert(server, socket, work.id, (update) => alertReason(update) === "reconcile_confirm_unreachable", delayMs + 90_000);
		return { found, refusals: refusing.frames.length };
	} finally {
		await cleanupInbox(server, sockets);
	}
}

test("674 R2: every get_state of the work refused (busy) after 40 s still tells main the work is unreachable", async () => {
	const { found, refusals } = await lateRefusals(40_000);
	must(found !== null, `674 R2: no reconcile_confirm_unreachable alert within 130 s although ${refusals} get_state read(s) were refused (busy) after 40 s; ` +
		"expected a late refusal to count as reconcile evidence like an early one");
}, 300_000);

test("674 R2 control: every get_state of the work refused (busy) after 10 s tells main the work is unreachable", async () => {
	const { found } = await lateRefusals(10_000);
	expect(found === null ? null : alertReason(found)).toBe("reconcile_confirm_unreachable");
}, 300_000);

test("674 R3: a work waiting on a permission request raised while the link was down is not broken after the engine stood still for 75 s", async () => {
	const server = await startInboxServer({ modelFixture: MODEL, rpcFaults: true,
		env: { ZGW_WATCH_REPORT_REQUEST_MS: "600000", ZGW_WATCH_REPORT_RESPONSE_MS: "600000" } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	const control = (path: string) => fetch(`${server.harness.fakeModelUrl}${path}`, { method: path.includes("/hold/") || path.includes("/release/") ? "POST" : "GET",
		signal: AbortSignal.timeout(120_000) });
	let first: WorkItem | undefined;
	try {
		expect((await control("/__control/hold/r3write")).ok).toBe(true);
		const socket = await operator(server, sockets, approvals, (decision) => decision.workId === first?.id);
		first = await startWork(server, "fixture:write-after:r3write", "permission while down");
		const others = [await startWork(server, "fixture:silent", "second"), await startWork(server, "fixture:silent", "third")];
		for (const other of others) await turnEnded(server, other.sessionPath, "ZGW_WORK_SILENT");
		expect((await control("/__control/entered/r3write")).ok).toBe(true);
		const firstPath = first.sessionPath;
		let still = false;
		const standing = server.faults.add({ type: "*", action: "hold", match: (frame) => {
			if (still) return true;
			if (frame.type === "open_session" && frame.sessionPath === firstPath) still = true;
			return false;
		} });
		await server.faults.sever(async () => {
			// The write's permission request is raised while the gateway's link is down: the engine records the write call in the session
			// file, then asks. The file is the only signal while no link is up.
			const call = waitForFile(firstPath, "ww_");
			expect((await control("/__control/release/r3write")).ok).toBe(true);
			await call;
		});
		await standing.frame(0, 60_000);
		// The engine stands still for 75 s after the first work's open: the time is the condition under test.
		await elapse(75_000);
		const mark = socket.events.length;
		standing.release();
		const broken = await brokenCard(socket, first.id, mark, 90_000);
		const uncarded = (await alerts(server, first.id)).filter((update) => alertReason(update) === "human_request_without_card");
		must(broken === null && uncarded.length === 0, `674 R3: the work waiting on its permission request was judged broken after the engine stood still ` +
			`(card ${broken ? `${String((broken.payload as { reason?: unknown }).reason)} ${broken.createdAt}` : "none"}, alerts ${uncarded.length}); expected an input wait`);
		const permission = await socket.wait((event) => decisionOf(event)?.workId === first!.id && decisionOf(event)?.permission === true, 0, 60_000).then(() => true, () => false);
		expect(permission).toBe(true);
		await Promise.all(approvals);
	} finally {
		await control("/__control/release/r3write").catch(() => undefined);
		await cleanupInbox(server, sockets);
	}
}, 300_000);

/** Resolves once the session file holds `text`; bounded. */
function waitForFile(path: string, text: string, timeoutMs = 30_000): Promise<void> {
	return new Promise((resolve, reject) => {
		const has = () => { try { return readFileSync(path, "utf8").includes(text); } catch { return false; } };
		const finish = (error?: Error) => { watcher.close(); clearTimeout(timer); if (error) reject(error); else resolve(); };
		const watcher = watch(path, () => { if (has()) finish(); });
		const timer = setTimeout(() => finish(new Error(`${text} not in the session file within ${timeoutMs} ms`)), timeoutMs);
		if (has()) finish();
	});
}

// Bug 676: a no-report command (main's no-report instruct; a merge notice is the same kind of command) was sent but its receipt is
// unknown (ack_timeout). Then the operator acts on the closed question (a recheck); that becomes a new work command, pending behind the
// unknown one. Within reportResponseMs from when it became blocked, main must be woken by an alert. Before the fix the watcher judged
// the blocked answer as command_sending with no next judgement, and nothing told main.
test("676: an answer command blocked behind an unconfirmed no-report command wakes main within reportResponseMs", async () => {
	const R = 10_000;
	const server = await startInboxServer({ modelFixture: MODEL, rpcFaults: true,
		env: { ZGW_WATCH_REPORT_REQUEST_MS: "600000", ZGW_WATCH_REPORT_RESPONSE_MS: String(R) } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		const socket = await operator(server, sockets, approvals);
		const work = await startWork(server, "fixture:ask-later:q676", "answer behind an unconfirmed notice");
		const card = await questionCard(socket, work.id);
		await turnEnded(server, work.sessionPath, "ZGW_WORK_ASKED");
		const lost = server.faults.add({ type: "prompt", match: (frame) => promptText(frame).includes("fixture:notice-676"), action: "drop" });
		const notice = (await workRequest<{ command: WorkCommand }>(server, "send", { work_id: work.id, instructions: "fixture:notice-676", no_report: true })).command;
		await lost.frame(0, 60_000);
		// src/work.ts gives a prompt ACK_TIMEOUT_MS before its receipt is unknown (ack_timeout): the time is the condition under test.
		await elapse(ACK_TIMEOUT_MS + 2_000);
		let blocked: DecisionInfo | undefined;
		const severMark = server.rpcWire.length;
		await server.faults.sever(async () => {
			// The owner's link dropped: the optional question's native wait is closed (async_wait_closed), so its answer goes as a command.
			await socket.wait((event) => decisionOf(event)?.id === card.id && decisionOf(event)?.bindingState === "closed", 0, 60_000);
			// The notice is newer than the question, so the card is in review (context_changed) and takes a recheck: the operator's action,
			// which goes to the work as a new command like a resume answer.
			const closed = await decisionNow(server, card.id);
			must(closed.allowedActions.includes("recheck"), `676 setup: the closed question takes a recheck (${closed.status}/${closed.reason ?? "-"}/${closed.bindingState}, ${closed.allowedActions.join(",")})`);
			const response = await fetch(`${server.webUrl}/api/decisions/${card.id}/answer`, {
				method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(30_000),
				body: JSON.stringify({ expectedRevision: closed.revision, submissionId: crypto.randomUUID(), mode: "recheck" }),
			});
			if (response.status !== 200) throw new Error(`676 setup: recheck ${response.status} ${await response.text()}`);
			blocked = await response.json() as DecisionInfo;
		});
		must(blocked?.status === "submitted", `676 setup: the recheck is sent (${blocked?.status}/${blocked?.reason ?? "-"})`);
		// The work router is ready again once it reopens the work session (it recovers the works after main).
		await server.waitWire("work session reopened", (entry) => entry.direction === "gateway-to-native" && entry.frame.type === "open_session" &&
			entry.frame.sessionPath === work.sessionPath, severMark, 120_000);
		// The recheck is a work command behind the unknown notice. `get` reads the session (a reconcile); it runs once, before the window.
		const queued = (await workState(server, work.id)).commands.at(-1);
		must(queued !== undefined && record(queued.payload) && queued.payload.decision_operation === "recheck" && queued.delivery === "pending",
			`676 setup: the recheck waits as a pending work command (${queued?.delivery}, ${JSON.stringify(queued?.payload).slice(0, 120)})`);
		const blockedAt = Date.parse(queued.createdAt);
		const woke = await untilAlert(server, socket, work.id, () => true, blockedAt + R + 30_000 - Date.now());
		const state = await workState(server, work.id);
		const sent = state.commands.find((command) => command.id === notice.id);
		must(woke !== null, `676: no alert to main within reportResponseMs + 30 s after the answer command was blocked; ` +
			`notice ${sent?.delivery}/${sent?.error ?? "-"}, answer command ${state.commands.at(-1)?.delivery}; expected main to be woken`);
		await Promise.all(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 300_000);
