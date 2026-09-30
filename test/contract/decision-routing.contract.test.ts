import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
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
async function fixtureTurn(server: InboxServer, socket: InboxSocket, tokens: readonly string[], after: number): Promise<void> {
	const mark = socket.events.length;
	const completed = socket.wait((event) => event.type === "message.final" &&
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
		a.socket.send(JSON.stringify({
			type: "input.text", conv: "main", data: { text: `/Users/example/project\nZGW_TEST_MAIN_PING ${pathToken}` },
		}));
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
		const groupFinished = fixtureTurn(server, a, [groupRun.token], groupRun.rpcMark);
		a.socket.send(JSON.stringify({
			type: "input.action", conv: "main", data: {
				actionId: group.legacyActionId,
				answers: Object.fromEntries(questions.map((question) => [question.id, { selected: [question.options[0]!.label] }])),
			},
		}));
		await Promise.all([fullA, fullB, groupFinished]);
		trace.push({ scenario: "real-input-action", decisionId: group.id, partial: "rejected", commentOnly: "rejected", complete: "question_receipt" });

		const deferredRun = await askGroup();
		const deferred = deferredRun.decision;
		const deferredWait = waitDecision(a, (decision) => decision.id === deferred.id &&
			decision.status === "needs_review" && decision.reason === "user_deferred");
		const deferredFinished = fixtureTurn(server, a, [deferredRun.token], deferredRun.rpcMark);
		a.socket.send(JSON.stringify({ type: "input.action", conv: "main", data: { actionId: deferred.legacyActionId, cancel: true } }));
		const [deferredState] = await Promise.all([deferredWait, deferredFinished]);
		expect(deferredState.required).toBe(true);

		// Recheck must preserve the previous answer and explicitly replace its decision.
		const old = await detail(first, server.ids.pending);
		const uncertain = await post(first, old, "answer", { value: "A" }).send();
		expect(uncertain.status).toBe(200);
		const review = await uncertain.json() as DecisionInfo;
		expect(review.status).toBe("needs_review");
		const mark = a.events.length;
		const recheckPermission = waitDecision(a, (decision) => decision.permission &&
			decision.id !== server.ids.permission && decision.status === "pending", mark);
		const replaced = waitDecision(a, (decision) => decision.id === old.id && decision.status === "closed", mark);
		const replacedB = waitDecision(b, (decision) => decision.id === old.id && decision.status === "closed");
		const recheck = post(first, review, "recheck");
		const [closed, closedB] = await Promise.all([
			replaced, replacedB,
			recheckPermission.then(async (permission) => {
				expect((await post(first, permission, "answer", { value: "Allow once" }).send()).status).toBe(200);
			}),
			fixtureTurn(server, a, [`ZGW_DECISION_RECEIVED ${recheck.body.submissionId}`], server.rpcEvents.length),
			recheck.send().then((response) => { expect(response.status).toBe(200); }),
		]);
		expect(closed.answer).toEqual({ value: "A" });
		expect(closed.answerRoute).toBe(review.answerRoute);
		expect(closed.supersededBy).toBeString();
		expect(closedB.supersededBy).toBe(closed.supersededBy);
		const replacement = await detail(first, closed.supersededBy!);
		expect(replacement).toMatchObject({ bindingState: "closed", status: "pending", reason: "report_only", required: true });
		expect((await post(first, replacement, "resume", { value: "A" }).send()).status).toBe(400);
		const replacementDeliveredA = waitDecision(a, (decision) => decision.id === replacement.id && decision.status === "delivered");
		const replacementDelivered = waitDecision(b, (decision) => decision.id === replacement.id && decision.status === "delivered");
		const replacementAnswer = post(first, replacement, "resume", { value: "Continue" });
		await Promise.all([
			replacementDeliveredA, replacementDelivered,
			fixtureTurn(server, a, [`ZGW_DECISION_RECEIVED ${replacementAnswer.body.submissionId}`], server.rpcEvents.length),
			replacementAnswer.send().then((response) => { expect(response.status).toBe(200); }),
		]);
		trace.push({ scenario: "main-recheck", old: old.id, replacement: replacement.id, receipt: "command_receipt" });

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
		const visibleQueued = a.wait((event) => event.type === "notice" &&
			(event.data as { kind?: string }).kind === "user-input-queued", lateMark);
		const automatic = gateSession.state?.atomicQueuedResume === true
			? fixtureTurn(server, a, [lateToken], server.rpcEvents.length) : null;
		await inputGate("release");
		expect(await queued).toBe("queued");
		const queuedNotice = await visibleQueued;
		const lateInputSeq = (queuedNotice.data as { input_seq: number }).input_seq;
		const priorCompletion = a.events.slice(lateMark).find((event) => event.type === "turn.completed");
		expect(priorCompletion?.data).toMatchObject({ pending_input_seqs: expect.arrayContaining([lateInputSeq]) });
		if (automatic) await automatic;
		else {
			expect(a.events.slice(a.events.indexOf(priorCompletion!) + 1).some((event) => event.type === "turn.completed")).toBe(false);
			// Unmodified runtimes still require explicit user continuation.
			const continued = fixtureTurn(server, a, [lateToken], server.rpcEvents.length);
			a.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "." } }));
			await continued;
		}
		expect(a.events.filter((event) => event.type === "main.input.consumed" &&
			(event.data as { input_seq?: number }).input_seq === lateInputSeq)).toHaveLength(1);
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
			await cleanupInbox(server, sockets, gate ? async () => {
				const released = await fetch(`${server.harness.fakeModelUrl}/__control/release/${gate}`, {
					method: "POST", signal: AbortSignal.timeout(10_000),
				});
				if (!released.ok) throw new Error(`fixture_gate_cleanup:${released.status}`);
			} : undefined);
			expect(existsSync(server.dataDir)).toBe(false);
			console.log(`TASK7_CLEANUP ${JSON.stringify({ dataDir: server.dataDir, removed: true })}`);
		} catch (cleanup) {
			failure = failure === undefined ? cleanup : new AggregateError([failure, cleanup], "decision QA and cleanup failed");
		}
	}
	if (failure !== undefined) throw failure;
}, 240_000);
