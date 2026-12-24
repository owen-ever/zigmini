import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { whileAttached } from "../../src/omo/generations.ts";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { cleanupInbox, startInboxServer, type InboxDevice, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

function updated(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}
function post(device: InboxDevice, decision: DecisionInfo, mode: "answer" | "resume" | "recheck", response?: unknown, submissionId = crypto.randomUUID()) {
	const body = {
		expectedRevision: decision.revision, submissionId, mode,
		...(response === undefined ? {} : { response }),
	};
	return {
		body,
		send: () => device.request(`/api/decisions/${decision.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
		}),
	};
}
async function detail(device: InboxDevice, id: string): Promise<DecisionInfo> {
	const response = await device.request(`/api/decisions/${id}`);
	expect(response.status).toBe(200);
	return response.json() as Promise<DecisionInfo>;
}
function waitDecision(socket: InboxSocket, predicate: (decision: DecisionInfo) => boolean, after = socket.events.length, timeout = 30_000) {
	return socket.wait((event) => {
		const decision = updated(event);
		return decision !== undefined && predicate(decision);
	}, after, timeout).then((event) => updated(event)!);
}

/** Require both the actual native response and its gateway completion, not bootstrap idle. */
/** `gatewayTurn: false` for a turn OMO starts itself (an optional answer's delivery): the gateway shows its reply but owns no turn.completed. */
async function fixtureTurn(server: InboxServer, socket: InboxSocket, tokens: readonly string[], after: number, gatewayTurn = true): Promise<void> {
	const mark = socket.events.length;
	const completed = !gatewayTurn ? Promise.resolve() : socket.wait((event) => event.type === "message.final" &&
		tokens.includes(String((event.data as { text?: string }).text)), mark).then((final) =>
		socket.wait((event) => event.type === "turn.completed", socket.events.indexOf(final) + 1));
	// Attach rejection handling before waiting for native events.
	const native = (async () => {
	const final = await server.waitRpc("fixture response", (event) => {
		if (event.sessionId !== server.mainSessionId || event.type !== "message_end") return false;
		const message = event.message as { role?: string; content?: { type?: string; text?: string }[] } | undefined;
		return message?.role === "assistant" && Array.isArray(message.content) &&
			tokens.includes(message.content.filter((part) => part.type === "text").map((part) => part.text ?? "").join(""));
	}, after);
	await server.waitRpc("owning native idle", (event) =>
		event.type === "agent_idle" && event.sessionId === final.sessionId, server.rpcEvents.indexOf(final) + 1);
	})();
	await Promise.all([completed, native]);
}

test("real gateway: authenticated races, legacy completeness, recheck, receipt bound, expiry/restart and revocation", async () => {
	const server = await startInboxServer({
		extensions: [new URL("../fixtures/rpc-probe.ts", import.meta.url).pathname],
	});
	const sockets: InboxSocket[] = [];
	const trace: Record<string, unknown>[] = [];
	let gate: string | undefined;
	let workerGate: string | undefined;
	let failure: unknown;
	try {
		const first = await server.pair();
		const second = await server.pair();
		let a = await first.connect();
		let b = await second.connect();
		sockets.push(a, b);
		const initial = await first.request("/api/decisions?limit=1");
		expect(initial.status).toBe(200);
		const initialPage = await initial.json() as { counters: { unresolved: number }; nextCursor: string | null };
		expect(initialPage.counters.unresolved).toBe(3);
		expect(initialPage.nextCursor).toBeString();

		const pathToken = `path_${crypto.randomUUID()}`;
		const pathCompleted = fixtureTurn(server, a, [pathToken], server.rpcEvents.length);
		// Improvement 165: a home folder path is held by the security check until the user chooses send on its card.
		const heldCard = a.wait((event) => event.type === "security-check.held");
		a.socket.send(JSON.stringify({
			type: "input.text", conv: "main", data: { text: `/Users/example/project\nZGW_TEST_MAIN_PING ${pathToken}` },
		}));
		const heldId = ((await heldCard).data as { id: string }).id;
		expect((await first.request(`/api/security-check/held/${heldId}`, { method: "POST", body: JSON.stringify({ send: true }) })).status).toBe(200);
		await pathCompleted;
		trace.push({ scenario: "cold-main-absolute-path", completion: "native-response-and-gateway-completion" });

		// A seeded expired question is deliberately sent through the real main port.
		// Seed presence alone is not counted as delivery evidence.
		const expired = await detail(first, server.ids.expired);
		const deliveredA = waitDecision(a, (decision) => decision.id === expired.id && decision.status === "delivered");
		const deliveredB = waitDecision(b, (decision) => decision.id === expired.id && decision.status === "delivered");
		const left = post(first, expired, "resume", { value: "A" });
		const right = post(second, expired, "resume", { value: "B" });
		const completed = fixtureTurn(server, a, [
			`ZGW_DECISION_RECEIVED ${left.body.submissionId}`,
			`ZGW_DECISION_RECEIVED ${right.body.submissionId}`,
		], server.rpcEvents.length);
		// Own every signal before triggering HTTP. A rejected signal must not
		// become an unhandled rejection while another signal is awaited.
		const [responses, observedA, observedB] = await Promise.all([
			Promise.all([left.send(), right.send()]), deliveredA, deliveredB, completed,
		]);
		expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
		const winner = responses[0]!.status === 200 ? left : right;
		expect(observedA.submissionId).toBe(winner.body.submissionId);
		expect(observedB.submissionId).toBe(winner.body.submissionId);
		expect((await winner.send()).status).toBe(200);
		trace.push({ scenario: "authenticated-race", statuses: responses.map((response) => response.status), submissionId: winner.body.submissionId });

		const historyWait = a.wait((event) => event.type === "history", a.events.length);
		a.socket.send(JSON.stringify({ type: "history.get", conv: "main", limit: 500 }));
		const history = (await historyWait).data as { events: Envelope[] };
		const messages = history.events.filter((event) => event.type === "message.user" &&
			(event.data as { text?: string }).text?.includes(winner.body.submissionId));
		expect(messages).toHaveLength(1);
		const input = history.events.find((event) => event.type === "main.input" &&
			(event.data as { input_ref?: { message_seq?: number } }).input_ref?.message_seq === messages[0]?.seq);
		expect(input).toBeDefined();
		expect(history.events.some((event) => event.type === "main.input.ack" &&
			(event.data as { input_seq?: number }).input_seq === input?.seq)).toBe(true);

		async function askGroup(): Promise<{ decision: DecisionInfo; token: string; rpcMark: number }> {
			const mark = a.events.length;
			const rpcMark = server.rpcEvents.length;
			const id = crypto.randomUUID().replaceAll("-", "");
			const permissionWait = waitDecision(a, (decision) => decision.permission &&
				decision.id !== server.ids.permission && decision.status === "pending", mark);
			const questionWait = waitDecision(a, (decision) => decision.method === "question" &&
				decision.status === "pending" && decision.bindingState === "live", mark);
			const result = Promise.all([
				questionWait,
				permissionWait.then(async (permission) => {
					expect((await post(first, permission, "answer", { value: "Allow once" }).send()).status).toBe(200);
				}),
			]);
			a.socket.send(JSON.stringify({
				type: "input.text", conv: "main",
				data: { text: `ZGW_TEST_INBOX_QUESTION ${id}` },
			}));
			const [decision] = await result;
			return { decision, token: `ZGW_INBOX_GROUP_FINISHED ${id}`, rpcMark };
		}

		const groupRun = await askGroup();
		const group = groupRun.decision;
		const questions = (group.payload as { questions: { id: string; options: { label: string }[] }[] }).questions;
		expect(questions).toHaveLength(2);
		const partialError = a.wait((event) => event.type === "error" &&
			(event.data as { message?: string }).message === "invalid_decision_answer", a.events.length);
		a.socket.send(JSON.stringify({
			type: "input.action", conv: "main",
			data: { actionId: group.legacyActionId, answers: { [questions[0]!.id]: { selected: [questions[0]!.options[0]!.label] } } },
		}));
		await partialError;
		expect((await detail(first, group.id)).submissionId).toBeNull();
		const commentError = a.wait((event) => event.type === "error" &&
			(event.data as { message?: string }).message === "invalid_decision_answer", a.events.length);
		a.socket.send(JSON.stringify({ type: "input.action", conv: "main", data: { actionId: group.legacyActionId, comment: "later" } }));
		await commentError;
		expect((await detail(first, group.id)).submissionId).toBeNull();
		const fullA = waitDecision(a, (decision) => decision.id === group.id && decision.status === "delivered");
		const fullB = waitDecision(b, (decision) => decision.id === group.id && decision.status === "delivered");
		// The group is optional (a waiting main question is released at once), so its answer reaches main as a turn OMO
		// starts itself; the mark is taken now so the token proves that the answer was delivered.
		const groupFinished = fixtureTurn(server, a, [groupRun.token], server.rpcEvents.length, false);
		a.socket.send(JSON.stringify({
			type: "input.action", conv: "main", data: {
				actionId: group.legacyActionId, comment: "from inbox",
				answers: Object.fromEntries(questions.map((question) => [question.id, { selected: [question.options[0]!.label] }])),
			},
		}));
		await Promise.all([fullA, fullB, groupFinished]);
		trace.push({ scenario: "real-input-action", decisionId: group.id, partial: "rejected", commentOnly: "rejected", completeWithComment: "question_receipt" });

		const deferredRun = await askGroup();
		const deferred = deferredRun.decision;
		const deferredWait = waitDecision(a, (decision) => decision.id === deferred.id &&
			decision.status === "needs_review" && decision.reason === "user_deferred");
		const deferredFinished = fixtureTurn(server, a, [deferredRun.token], deferredRun.rpcMark, false);
		a.socket.send(JSON.stringify({ type: "input.action", conv: "main", data: { actionId: deferred.legacyActionId, cancel: true } }));
		const [deferredState] = await Promise.all([deferredWait, deferredFinished]);
		expect(deferredState.required).toBe(true);

		// Bug 511: a recheck of an answer that never left the gateway sends that stored answer to its owner once; nothing
		// is asked again and no replacement card appears.
		const storedSource = await detail(first, server.ids.pending);
		const storedAnswer = post(first, storedSource, "answer", { value: "A" });
		const uncertain = await storedAnswer.send();
		expect(uncertain.status).toBe(200);
		const stored = await uncertain.json() as DecisionInfo;
		expect(stored).toMatchObject({ status: "needs_review", reason: "binding_unknown", answerRoute: null });
		const storedMark = a.events.length;
		const storedDelivered = waitDecision(a, (decision) => decision.id === storedSource.id && decision.status === "delivered", storedMark);
		const storedRecheck = post(first, stored, "recheck");
		const [resent] = await Promise.all([
			storedDelivered,
			fixtureTurn(server, a, [`ZGW_DECISION_RECEIVED ${storedAnswer.body.submissionId}`], server.rpcEvents.length),
			storedRecheck.send().then((response) => { expect(response.status).toBe(200); }),
		]);
		expect(resent).toMatchObject({ answer: { value: "A" }, answerRoute: "follow_up_command", reason: "command_receipt", supersededBy: null });
		expect(a.events.slice(storedMark).filter((event) => event.type === "action.request").length).toBe(0);
		trace.push({ scenario: "main-recheck-stored-answer", decisionId: storedSource.id, receipt: resent.reason });

		// A recheck with no stored answer to send (here the user's own cancel) asks the owner again; the explicit replacement
		// keeps the previous answer on the old decision.
		const review = await detail(first, deferred.id);
		expect(review).toMatchObject({ status: "needs_review", reason: "user_deferred", allowedActions: ["recheck"] });
		const old = review;
		const mark = a.events.length;
		const recheckPermission = waitDecision(a, (decision) => decision.permission &&
			decision.id !== server.ids.permission && decision.status === "pending", mark);
		const replaced = waitDecision(a, (decision) => decision.id === old.id && decision.status === "closed", mark);
		const replacedB = waitDecision(b, (decision) => decision.id === old.id && decision.status === "closed");
		const replacementCard = a.wait((event) => event.type === "action.request" &&
			(event.data as { decisionId?: string; permission?: boolean; scope?: string }).decisionId !== old.id &&
			(event.data as { permission?: boolean }).permission === false &&
			(event.data as { scope?: string }).scope === "conv:main", mark);
		const recheck = post(first, review, "recheck");
		const [closed, closedB, card] = await Promise.all([
			replaced, replacedB, replacementCard,
			recheckPermission.then(async (permission) => {
				expect((await post(first, permission, "answer", { value: "Allow once" }).send()).status).toBe(200);
			}),
			fixtureTurn(server, a, [`ZGW_DECISION_RECEIVED ${recheck.body.submissionId}`], server.rpcEvents.length),
			recheck.send().then((response) => { expect(response.status).toBe(200); }),
		]);
		expect(closed.answer).toEqual({ cancelled: true });
		expect(closed.answerRoute).toBe(review.answerRoute);
		expect(closed.supersededBy).toBeString();
		expect(closedB.supersededBy).toBe(closed.supersededBy);
		if (closed.supersededBy === null) throw new TypeError("replacement decision missing");
		const replacement = await detail(first, closed.supersededBy);
		expect(replacement).toMatchObject({ bindingState: "closed", status: "pending", reason: "report_only", required: true });
		expect(card.data).toMatchObject({
			conv: "main", decisionId: replacement.id, createdAt: Date.parse(replacement.createdAt), deadlineAt: null,
		});
		const mainSessionId = server.mainSessionId;
		if (mainSessionId === null) throw new TypeError("main session missing");
		const entries = await server.harness.omo.command<{ entries: { id: string; type: string; customType?: string; data?: unknown }[] }>(
			"get_entries", { sessionId: mainSessionId },
		);
		const reportEntry = entries.entries.find((entry) => entry.type === "custom" && entry.customType === "zgw.work_report" &&
			typeof entry.data === "object" && entry.data !== null && "details" in entry.data &&
			typeof entry.data.details === "object" && entry.data.details !== null &&
			"replaces_decision_id" in entry.data.details && entry.data.details.replaces_decision_id === old.id);
		if (!reportEntry || typeof reportEntry.data !== "object" || reportEntry.data === null ||
			!("report_id" in reportEntry.data) || typeof reportEntry.data.report_id !== "string") {
			throw new TypeError("replacement report entry missing");
		}
		const replay = await fetch(`${server.webUrl}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
			body: JSON.stringify({
				operation: "report", sourceSessionPath: server.mainPath, requestKey: reportEntry.data.report_id,
				payload: { work_id: null, owner_conv: "main", entry_id: reportEntry.id, report: reportEntry.data },
			}),
			signal: AbortSignal.timeout(30_000),
		});
		expect(replay.status).toBe(200);
		const replacementCardCount = a.events.slice(mark).filter((event) => event.type === "action.request" &&
			(event.data as { decisionId?: string }).decisionId === replacement.id).length;
		expect(replacementCardCount).toBe(1);
		expect((await post(first, replacement, "resume", { value: "A" }).send()).status).toBe(400);
		// Main models have reported recheck details as a JSON string; that real shape must replace too.
		const stringMark = a.events.length;
		const stringPermission = waitDecision(a, (decision) => decision.permission &&
			decision.id !== server.ids.permission && decision.status === "pending", stringMark);
		const stringReplaced = waitDecision(a, (decision) => decision.id === replacement.id && decision.status === "closed", stringMark);
		const stringRecheck = post(first, replacement, "recheck");
		const [stringClosed] = await Promise.all([
			stringReplaced,
			stringPermission.then(async (permission) => {
				expect((await post(first, permission, "answer", { value: "Allow once" }).send()).status).toBe(200);
			}),
			fixtureTurn(server, a, [`ZGW_DECISION_RECEIVED ${stringRecheck.body.submissionId}`], server.rpcEvents.length),
			stringRecheck.send().then((response) => { expect(response.status).toBe(200); }),
		]);
		expect(stringClosed.reason).toBe("replaced");
		expect(stringClosed.supersededBy).toBeString();
		if (stringClosed.supersededBy === null) throw new TypeError("string replacement decision missing");
		const stringReplacement = await detail(first, stringClosed.supersededBy);
		expect(stringReplacement).toMatchObject({
			bindingState: "closed", status: "pending", required: true, payload: expect.objectContaining({ title: "String choice" }),
		});
		trace.push({ scenario: "main-recheck-string-details", old: replacement.id, replacement: stringReplacement.id, oldReason: stringClosed.reason });
		const replacementDeliveredA = waitDecision(a, (decision) => decision.id === stringReplacement.id && decision.status === "delivered");
		const replacementDelivered = waitDecision(b, (decision) => decision.id === stringReplacement.id && decision.status === "delivered");
		const replacementAnswer = post(first, stringReplacement, "resume", { value: "Continue" });
		await Promise.all([
			replacementDeliveredA, replacementDelivered,
			fixtureTurn(server, a, [`ZGW_DECISION_RECEIVED ${replacementAnswer.body.submissionId}`], server.rpcEvents.length),
			replacementAnswer.send().then((response) => { expect(response.status).toBe(200); }),
		]);
		trace.push({
			scenario: "main-recheck", old: old.id, replacement: replacement.id, receipt: "command_receipt",
			liveCard: true, replayStatus: replay.status, replacementCardCount,
			card: { conv: (card.data as { conv?: unknown }).conv, createdAt: (card.data as { createdAt?: unknown }).createdAt,
				deadlineAt: (card.data as { deadlineAt?: unknown }).deadlineAt },
		});

		workerGate = `worker_${crypto.randomUUID().replaceAll("-", "")}`;
		const workerControl = (operation: string, method: string) => fetch(
			`${server.harness.fakeModelUrl}/__control/${operation}/${workerGate}`,
			{ method, signal: AbortSignal.timeout(30_000) },
		);
		expect((await workerControl("hold", "POST")).status).toBe(200);
		const workerEntered = workerControl("entered", "GET");
		const startMark = a.events.length;
		const mainAcceptedWork = a.wait((event) => event.type === "turn.completed", startMark);
		const startPermission = waitDecision(a, (decision) =>
			decision.permission && decision.status === "pending", startMark);
		a.socket.send(JSON.stringify({
			type: "input.text", conv: "main",
			data: { text: `ZGW_TEST_WORK_START ${JSON.stringify({ count: 1, cwd: server.harness.workDir, gate: workerGate })}` },
		}));
		await Promise.all([
			mainAcceptedWork,
			workerEntered.then((response) => { expect(response.status).toBe(200); }),
			startPermission.then(async (permission) => {
				expect((await post(first, permission, "answer", { value: "Allow once" }).send()).status).toBe(200);
			}),
		]);
		const sessions = await server.harness.omo.command<{
			sessions: { sessionId: string; durableSessionId?: string; sessionPath?: string; status: string }[];
		}>("list_sessions", { include_workers: true });
		// The gateway opened these sessions; the engine takes a request from this connection only while it is attached (senpi#7598).
		const ask = <T>(session: { sessionId: string; durableSessionId?: string }, name: string, data?: object) =>
			whileAttached(server.harness.omo, session, () => server.harness.omo.command<T>("extension_request", { sessionId: session.sessionId, name, ...(data === undefined ? {} : { data }) }));
		const snapshots = await Promise.all(sessions.sessions.map(async (session) => ({
			session,
			snapshot: await ask<{ sessionContext?: { zgw_role?: string; zgw_work?: string } }>(session, "zgw.contract.snapshot"),
		})));
		const worker = snapshots.find(({ snapshot }) =>
			snapshot.sessionContext?.zgw_role === "work" && typeof snapshot.sessionContext.zgw_work === "string");
		if (!worker?.session.sessionPath || !worker.snapshot.sessionContext?.zgw_work) {
			throw new TypeError("native worker session missing");
		}
		const workerId = worker.snapshot.sessionContext.zgw_work;
		const workerDecisionWait = waitDecision(a, (decision) =>
			decision.scope === `work:${workerId}` && decision.method === "question" &&
			decision.bindingState === "expired" && decision.status === "pending");
		const [, workerDecision] = await Promise.all([
			ask(worker.session, "zgw.contract.timeout_question"),
			workerDecisionWait,
		]);
		const workerRecheck = post(first, workerDecision, "recheck");
		const workerRecheckResponse = await workerRecheck.send();
		expect(workerRecheckResponse.status).toBe(200);
		await workerRecheckResponse.json() as DecisionInfo;
		const getWork = await fetch(`${server.webUrl}/internal/work`, {
			method: "POST",
			headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
			body: JSON.stringify({
				operation: "get", sourceSessionPath: server.mainPath,
				requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]),
				payload: { work_id: workerId },
			}),
			signal: AbortSignal.timeout(30_000),
		});
		expect(getWork.status).toBe(200);
		const workerState = await getWork.json() as {
			commands: {
				id: string; seq: number;
				payload: { decision_id?: string; submission_id?: string };
			}[];
		};
		const recheckCommand = workerState.commands.find((command) =>
			command.payload.decision_id === workerDecision.id &&
			command.payload.submission_id === workerRecheck.body.submissionId);
		if (!recheckCommand) throw new TypeError("worker recheck command state missing");
		const workerReportId = JSON.stringify([worker.session.sessionPath, crypto.randomUUID()]);
		const workerReport = {
			report_id: workerReportId, work_id: workerId, command_id: recheckCommand.id,
			command_seq: recheckCommand.seq, kind: "question", summary: "Current worker question",
			details: {
				replaces_decision_id: workerDecision.id,
				submission_id: workerRecheck.body.submissionId,
				replacement: {
					method: "select", required: true,
					payload: { title: "Current worker choice", options: ["Continue", "Change"] },
				},
			},
		};
		await ask(worker.session, "zgw.contract.append_entry", { customType: "zgw.work_report", data: workerReport });
		const workerEntries = await server.harness.omo.command<{
			entries: { id: string; type: string; customType?: string; data?: unknown }[];
		}>("get_entries", { sessionId: worker.session.sessionId });
		const workerReportEntry = workerEntries.entries.find((entry) =>
			entry.customType === "zgw.work_report" &&
			typeof entry.data === "object" && entry.data !== null &&
			"report_id" in entry.data && entry.data.report_id === workerReportId);
		if (!workerReportEntry) throw new TypeError("worker replacement report entry missing");
		const workerCardMark = a.events.length;
		const workerCardWait = a.wait((event) => event.type === "action.request" &&
			(event.data as { scope?: string; decisionId?: string }).scope === `work:${workerId}` &&
			(event.data as { decisionId?: string }).decisionId !== workerDecision.id, workerCardMark);
		const workerReportResponse = await fetch(`${server.webUrl}/internal/work`, {
			method: "POST",
			headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
			body: JSON.stringify({
				operation: "report", sourceSessionPath: worker.session.sessionPath,
				requestKey: workerReportId,
				payload: {
					work_id: workerId, entry_id: workerReportEntry.id, report: workerReport,
				},
			}),
			signal: AbortSignal.timeout(30_000),
		});
		expect(workerReportResponse.status).toBe(200);
		const workerCard = await workerCardWait;
		const replacedWorkerDecision = await detail(first, workerDecision.id);
		if (replacedWorkerDecision.supersededBy === null) throw new TypeError("worker replacement decision missing");
		let newestSeq = Math.max(0, ...a.events.slice(0, workerCardMark)
			.map((event) => event.seq).filter((seq): seq is number => typeof seq === "number"));
		const accepted = a.events.slice(workerCardMark).filter((event) => {
			if (typeof event.seq !== "number") return true;
			if (event.seq <= newestSeq) return false;
			newestSeq = event.seq;
			return true;
		});
		const acceptedWorkerCards = accepted.filter((event) => event.type === "action.request" &&
			(event.data as { decisionId?: string }).decisionId === replacedWorkerDecision.supersededBy);
		expect(acceptedWorkerCards).toHaveLength(1);
		expect(workerCard.seq).toBe(acceptedWorkerCards[0]?.seq);
		expect((await fetch(`${server.webUrl}/internal/work`, {
			method: "POST",
			headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
			body: JSON.stringify({
				operation: "report", sourceSessionPath: worker.session.sessionPath,
				requestKey: workerReportId,
				payload: { work_id: workerId, entry_id: workerReportEntry.id, report: workerReport },
			}),
			signal: AbortSignal.timeout(30_000),
		})).status).toBe(200);
		expect(a.events.slice(workerCardMark).filter((event) => event.type === "action.request" &&
			(event.data as { decisionId?: string }).decisionId === replacedWorkerDecision.supersededBy)).toHaveLength(1);
		trace.push({
			scenario: "worker-recheck", workId: workerId, old: workerDecision.id,
			replacement: replacedWorkerDecision.supersededBy, rawCardCount: 1,
			sequenceAcceptedCardCount: acceptedWorkerCards.length,
			sentSeq: a.events.slice(workerCardMark)
				.filter((event) => typeof event.seq === "number")
				.map((event) => ({ type: event.type, seq: event.seq })),
		});

		// Main cannot report completion or another work/conversation.
		for (const patch of [{ kind: "completed" }, { owner_conv: "other" }, { work_id: crypto.randomUUID() }]) {
			const report = {
				report_id: JSON.stringify([server.mainPath, crypto.randomUUID()]),
				kind: "question", owner_conv: "main", work_id: null, command_id: "invalid",
				command_seq: null, summary: "forbidden", details: { replaces_decision_id: old.id }, ...patch,
			};
			const response = await fetch(`${server.webUrl}/internal/work`, {
				method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
				body: JSON.stringify({
					operation: "report", sourceSessionPath: server.mainPath, requestKey: report.report_id,
					payload: { work_id: report.work_id, owner_conv: report.owner_conv, entry_id: "invalid", report },
				}),
				signal: AbortSignal.timeout(30_000),
			});
			expect(response.status).toBe(403);
		}

		// Keep the actual agent turn active while the missing native receipt reaches
		// the production 30s bound. No sleep or fabricated receipt is used.
		gate = `receipt_${crypto.randomUUID().replaceAll("-", "")}`;
		const control = (operation: string, method: string) => fetch(`${server.harness.fakeModelUrl}/__control/${operation}/${gate}`, {
			method, signal: AbortSignal.timeout(45_000),
		});
		expect((await control("hold", "POST")).status).toBe(200);
		const nativeWait = waitDecision(a, (decision) => decision.permission &&
			decision.id !== server.ids.permission && decision.status === "pending");
		a.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_TEST_INBOX_WRITE_HOLD ${gate}` } }));
		const native = await nativeWait;
		const correlated = typeof native.payload === "object" && native.payload !== null && "nativePermission" in native.payload;
		const bounded = waitDecision(a, (decision) => decision.id === native.id &&
			(correlated ? decision.status === "delivered" && decision.reason === "native_permission_receipt"
				: decision.status === "needs_review" && decision.reason === "receipt_unknown"), a.events.length, 40_000);
		const entered = control("entered", "GET");
		const [unknown] = await Promise.all([
			bounded,
			entered.then((response) => { expect(response.status).toBe(200); }),
			post(first, native, "answer", { value: "Allow once" }).send().then((response) => {
				expect(response.status).toBe(200);
			}),
		]);
		expect(unknown.answerRoute).toBe("live_response");
		expect(unknown.commandId).toBeNull();
		const gateSession = await server.harness.omo.command<{ sessionId: string; state?: { atomicQueuedResume?: boolean } }>("open_session", {
			sessionPath: server.mainPath, cwd: server.harness.workDir,
		});
		const lateToken = `late_${crypto.randomUUID()}`;
		const inputGate = (operation: string) => server.harness.omo.command("extension_request", {
			sessionId: gateSession.sessionId, name: "zgw.contract.input_gate", data: { operation, token: lateToken },
		});
		await inputGate("arm");
		const held = inputGate("held");
		const queued = inputGate("disposition");
		const lateMark = a.events.length;
		a.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_TEST_MAIN_PING ${lateToken}` } }));
		await held;
		const settled = fixtureTurn(server, a, [`ZGW_INBOX_WRITE_FINISHED ${gate}`], server.rpcEvents.length);
		await Promise.all([
			settled,
			control("release", "POST").then((response) => { expect(response.status).toBe(200); }),
		]);
		trace.push({ scenario: correlated ? "native-correlated-receipt" : "native-receipt-bound", decisionId: native.id,
			status: unknown.status, nativeDeliveredClaim: correlated });
		gate = undefined;
		const automatic = gateSession.state?.atomicQueuedResume === true
			? fixtureTurn(server, a, [lateToken], server.rpcEvents.length) : null;
		await inputGate("release");
		expect(await queued).toBe("queued");
		// Follow the message by its own input, not by the notice: the engine may run a queued message by itself before the gateway looks at
		// the queue, and then nothing is left there to tell about.
		const lateInputSeq = a.events.slice(lateMark).find((event) => event.type === "main.input")!.seq;
		const priorCompletion = a.events.slice(lateMark).find((event) => event.type === "turn.completed");
		expect(priorCompletion?.data).toMatchObject({ pending_input_seqs: expect.arrayContaining([lateInputSeq]) });
		if (automatic) await automatic;
		else {
			expect(a.events.slice(a.events.indexOf(priorCompletion!) + 1).some((event) => event.type === "turn.completed")).toBe(false);
			// Unmodified runtimes still require explicit user continuation, and the user is told so.
			await a.wait((event) => event.type === "notice" && (event.data as { kind?: string; input_seq?: number }).kind === "user-input-queued" &&
				(event.data as { input_seq?: number }).input_seq === lateInputSeq, lateMark);
			const continued = fixtureTurn(server, a, [lateToken], server.rpcEvents.length);
			a.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "." } }));
			await continued;
		}
		expect(a.events.filter((event) => event.type === "main.input.consumed" &&
			(event.data as { input_seq?: number }).input_seq === lateInputSeq)).toHaveLength(1);
		const late = a.events.slice(lateMark);
		expect(late.filter((event) => event.type === "message.final" && (event.data as { text?: string }).text === lateToken)).toHaveLength(1);
		// At most one notice, that the message is still queued, and only while it was: never after it ran, and never that its fate is unknown.
		const told = late.filter((event) => event.type === "notice" && (event.data as { input_seq?: number }).input_seq === lateInputSeq);
		expect(told.map((event) => (event.data as { kind?: string }).kind)).toEqual(told.length === 0 ? [] : ["user-input-queued"]);
		if (told[0]) expect(late.indexOf(told[0])).toBeLessThan(late.findIndex((event) => event.type === "main.input.consumed" &&
			(event.data as { input_seq?: number }).input_seq === lateInputSeq));
		trace.push({ scenario: "late-queued-input", inputSeq: lateInputSeq, priorRunCarried: true,
			automaticResume: automatic !== null, explicitContinueCompleted: automatic === null });

		// The test-only SDK probe creates a real engine-timed-out ordinary question.
		const attached = await server.harness.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: server.mainPath, cwd: server.harness.workDir,
		});
		const timedOut = waitDecision(a, (decision) => decision.method === "question" &&
			decision.bindingState === "expired" && decision.status === "pending");
		const timeoutCall = server.harness.omo.command("extension_request", {
			sessionId: attached.sessionId, name: "zgw.contract.timeout_question",
		});
		const [expiredNative] = await Promise.all([timedOut, timeoutCall]);
		const aClosed = a.closed;
		const bClosed = b.closed;
		await server.restart();
		await Promise.all([aClosed, bClosed]);
		a = await first.connect();
		b = await second.connect();
		sockets.push(a, b);
		const reopened = await detail(first, expiredNative.id);
		expect(reopened).toMatchObject({ bindingState: "expired", status: "pending" });
		const resumedA = waitDecision(a, (decision) => decision.id === reopened.id && decision.status === "delivered");
		const resumedB = waitDecision(b, (decision) => decision.id === reopened.id && decision.status === "delivered");
		const resumed = post(first, reopened, "resume", { answers: { q1: { selected: ["one"] } } });
		await Promise.all([
			resumedA, resumedB,
			fixtureTurn(server, a, [`ZGW_DECISION_RECEIVED ${resumed.body.submissionId}`], server.rpcEvents.length),
			resumed.send().then((response) => { expect(response.status).toBe(200); }),
		]);
		trace.push({ scenario: "native-question-expiry-restart-resume", decisionId: reopened.id, receipt: "command_receipt" });

		const revoked = b.closed;
		expect((await fetch(`${server.webUrl}/api/devices/${second.id}`, { method: "DELETE" })).status).toBe(200);
		expect((await revoked).code).toBe(4401);
		expect((await second.request("/api/decisions")).status).toBe(401);
		expect((await second.request(`/api/decisions/${reopened.id}/answer`, {
			method: "POST", body: JSON.stringify({ expectedRevision: reopened.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { answers: { q1: { selected: ["one"] } } } }),
		})).status).toBe(401);
		expect((await first.request("/api/decisions")).status).toBe(200);
		trace.push({ scenario: "revocation", socketCode: 4401, httpStatus: 401 });
		console.log(`TASK7_REAL_SURFACE_TRACE ${JSON.stringify(trace)}`);
	} catch (error) {
		failure = error;
		console.error(`TASK7_PARTIAL_TRACE ${JSON.stringify(trace)}`);
		console.error(`TASK7_NATIVE_TRACE ${JSON.stringify(server.rpcEvents.slice(-30))}`);
		console.error(server.log());
	} finally {
		try {
			await cleanupInbox(server, sockets, gate || workerGate ? async () => {
				for (const id of [gate, workerGate]) {
					if (!id) continue;
					const released = await fetch(`${server.harness.fakeModelUrl}/__control/release/${id}`, {
						method: "POST", signal: AbortSignal.timeout(10_000),
					});
					if (!released.ok) throw new Error(`fixture_gate_cleanup:${released.status}`);
				}
			} : undefined);
			expect(existsSync(server.dataDir)).toBe(false);
			console.log(`TASK7_CLEANUP ${JSON.stringify({ dataDir: server.dataDir, removed: true })}`);
		} catch (cleanup) {
			failure = failure === undefined ? cleanup : new AggregateError([failure, cleanup], "decision QA and cleanup failed");
		}
	}
	if (failure !== undefined) throw failure;
}, 240_000);
