import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { DecisionInfo, Envelope } from "../../src/protocol.ts";
import type { WorkCommand, WorkItem, WorkUpdate } from "../../src/store.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

// Execute the proven native scenarios, rather than copying their fixtures or
// treating earlier evidence as a new run. See task-10/native/coverage.md.
import "../contract/decision-routing.contract.test.ts";
import "../contract/work-routing.contract.test.ts";
import "../runtime/task7-gateway.test.ts";
import "../runtime/task7-permission.test.ts";
import "../runtime/task7-runtime.test.ts";
import "../runtime/bridge-continuity.test.ts";

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nativeText(event: OmoEvent): string | undefined {
	const message = event.message;
	if (!record(message) || message.role !== "assistant" || !Array.isArray(message.content)) return;
	return message.content.filter(record).filter((part) => part.type === "text").map((part) => part.text).join("");
}

function decision(event: Envelope): DecisionInfo | undefined {
	if (event.type !== "decision.updated" || !record(event.data)) return;
	return event.data.decision as DecisionInfo;
}

function waitDecision(socket: InboxSocket, predicate: (value: DecisionInfo) => boolean) {
	return socket.wait((event) => {
		const value = decision(event);
		return value !== undefined && predicate(value);
	}, socket.events.length).then((event) => {
		const value = decision(event);
		if (!value) throw new Error("decision_event_missing");
		return value;
	});
}

async function mainPing(server: InboxServer, socket: InboxSocket, token: string, conv = "main"): Promise<void> {
	const final = socket.wait((event) => event.conv === conv && event.type === "message.final" &&
		record(event.data) && event.data.text === token, socket.events.length);
	const visible = final.then((event) => socket.wait((next) => next.type === "turn.completed", socket.events.indexOf(event) + 1));
	const native = server.waitRpc("exact main response", (event) => event.type === "message_end" && nativeText(event) === token)
		.then((event) => server.waitRpc("main response idle", (next) => next.type === "agent_idle" &&
			next.sessionId === event.sessionId, server.rpcEvents.indexOf(event) + 1));
	const done = Promise.all([visible, native]);
	socket.socket.send(JSON.stringify({ type: "input.text", conv, data: { text: `ZGW_TEST_MAIN_PING ${token}` } }));
	await done;
}

type WorkDetail = { readonly work: WorkItem; readonly commands: WorkCommand[]; readonly updates: WorkUpdate[] };

async function workRequest<T>(server: InboxServer, request: {
	readonly operation: string;
	readonly payload: Record<string, unknown>;
	readonly sourceSessionPath?: string;
	readonly requestKey?: string;
}): Promise<T> {
	const sourceSessionPath = request.sourceSessionPath ?? server.mainPath;
	const response = await fetch(`${server.webUrl}/internal/work`, {
		method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
		body: JSON.stringify({ ...request, sourceSessionPath,
			requestKey: request.requestKey ?? JSON.stringify([sourceSessionPath, crypto.randomUUID()]) }),
		signal: AbortSignal.timeout(30_000),
	});
	if (response.status !== 200) throw new Error(`work_${request.operation}:${response.status}:${await response.text()}`);
	return response.json();
}

test("Task10: ten exactly-once durable starts keep main responsive, preserve ordered worker ownership through manual rotation and gateway restart", async () => {
	// Given an actual gateway and native read-only worker sessions, with a model latch.
	const server = await startInboxServer({ extensions: [new URL("../fixtures/rpc-probe.ts", import.meta.url).pathname] });
	const sockets: InboxSocket[] = [];
	const startGates = Array.from({ length: 10 }, (_, index) => `ten_${index}_${crypto.randomUUID()}`);
	const followGate = `follow_${crypto.randomUUID()}`;
	const gates = [...startGates, followGate];
	const order: Record<string, unknown>[] = [];
	const approvals = new Map<string, Promise<void>>();
	const approvalErrors: unknown[] = [];
	let listener: ((message: MessageEvent) => void) | undefined;
	const control = async (operation: string, gate: string) => {
		const response = await fetch(`${server.harness.fakeModelUrl}/__control/${operation}/${gate}`, {
			method: operation === "entered" ? "GET" : "POST", signal: AbortSignal.timeout(60_000),
		});
		if (!response.ok) throw new Error(`model_gate_${operation}:${response.status}`);
		return response.json();
	};
	try {
		const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		sockets.push(socket);
		listener = (message) => {
			const value = decision(JSON.parse(String(message.data)));
			if (!value?.permission || value.status !== "pending" || value.bindingState !== "live" ||
				approvals.has(value.id)) return;
			// An explicit fixture-owned Allow once per current native request. Never
			// reuse an old approval, broaden the preset, or fabricate its receipt.
			const submitted = fetch(`${server.webUrl}/api/decisions/${value.id}/answer`, {
				method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify({ expectedRevision: value.revision, submissionId: crypto.randomUUID(),
					mode: "answer", response: { value: "Allow once" } }),
				signal: AbortSignal.timeout(30_000),
			}).then(async (response) => {
				if (response.status !== 200) throw new Error(`explicit_fixture_approval:${response.status}:${await response.text()}`);
				order.push({ event: "explicit-allow-once", decisionId: value.id, source: value.sourceRequestId,
					scope: value.scope, workId: value.workId, ownerConv: value.ownerConv,
					sessionPath: value.sourceSessionPath, payload: value.payload });
			});
			approvals.set(value.id, submitted);
			void submitted.catch((error: unknown) => approvalErrors.push(error));
		};
		socket.socket.addEventListener("message", listener);
		for (const gate of gates) await control("hold", gate);
		const entered = control("entered", startGates[0]!);
		const requests = Array.from({ length: 10 }, (_, index) => ({
			operation: "start", requestKey: JSON.stringify([server.mainPath, `task10-start-${index}`]),
			payload: { title: `task10-${index}`, goal: "native acceptance", cwd: server.harness.workDir, instructions: `fixture:hold:${startGates[index]}` },
		}));

		// When all starts are durably accepted, hold the actual admitted inference
		// while the main answers. Native admission may reject other opens.
		const [accepted] = await Promise.all([
			Promise.all(requests.map((request) => workRequest<{ work: WorkItem; command: WorkCommand }>(server, request))),
			entered.then((value) => order.push({ event: "native-worker-model-held", value })),
		]);
		expect(new Set(accepted.map((item) => item.work.id)).size).toBe(10);
		expect(new Set(accepted.map((item) => item.work.sessionPath)).size).toBe(10);
		for (const item of accepted) expect(item.command.delivery).toBe("pending");
		const replay = await Promise.all(requests.map((request) => workRequest<{ work: WorkItem; command: WorkCommand }>(server, request)));
		expect(replay.map((item) => item.command.id)).toEqual(accepted.map((item) => item.command.id));
		const listed = await workRequest<{ works: WorkItem[] }>(server, { operation: "list", payload: { filter: "all" } });
		expect(listed.works).toHaveLength(10);
		const token = `TASK10_MAIN_${crypto.randomUUID()}`;
		await mainPing(server, socket, token);
		order.push({ event: "actual-main-response-while-held", token, nativeIndex: server.rpcEvents.findIndex((event) => nativeText(event) === token) });
		const sessions = await server.harness.omo.command<{ sessions: { sessionId: string; sessionPath: string; status: string }[] }>(
			"list_sessions", { include_workers: true });
		const owned = accepted[0];
		if (!owned) throw new Error("native_worker_owner_missing");
		const worker = sessions.sessions.find((session) => session.sessionPath === owned.work.sessionPath);
		if (!worker) throw new Error("environment_failure:no_actual_native_worker");
		const original = await workRequest<WorkDetail>(server, { operation: "get", payload: { work_id: owned.work.id } });
		expect(original.commands).toHaveLength(1);
		expect(original.commands[0]?.delivery).toBe("accepted");
		expect(original.updates.filter((update) => update.kind === "completed")).toHaveLength(0);
		order.push({ event: "native-owner", sessionId: worker.sessionId, sessionPath: worker.sessionPath, workId: owned.work.id, commandId: owned.command.id });

		// Followups are serialized to ACK, not to inference completion.
		const followups: { command: WorkCommand }[] = [];
		for (let index = 0; index < 2; index++) {
			const token = `followup_${index}_${crypto.randomUUID()}`;
			const inputGate = (operation: string) => server.harness.omo.command("extension_request", {
				sessionId: worker.sessionId, name: "zgw.contract.input_gate", data: { operation, token },
			});
			await inputGate("arm");
			const held = inputGate("held");
			const disposition = inputGate("disposition");
			followups.push(await workRequest<{ command: WorkCommand }>(server, {
				operation: "send", payload: { work_id: owned.work.id, instructions: `fixture:hold:${followGate} ${token}` },
			}));
			await held;
			await inputGate("release");
			expect(["steered", "queued"]).toContain(String(await disposition));
		}
		const current = await workRequest<WorkDetail>(server, { operation: "get", payload: { work_id: owned.work.id } });
		expect(current.commands.map((command) => command.seq)).toEqual([1, 2, 3]);
		const queue = await server.harness.omo.command<{ ordered: { text: string; clientInputId?: string }[] }>(
			"get_state", { sessionId: worker.sessionId });
		expect(queue.ordered.map((input) => input.clientInputId)).toEqual(followups.map((item) => item.command.id));
		order.push({ event: "followups-queued-in-order", commandIds: queue.ordered.map((input) => input.clientInputId) });

		// The newer user policy forbids replacing an active source parent. Prove
		// deferral, then rotate an unrelated, positively idle conversation instead.
		const sourceSessionPath = server.mainPath;
		const rotationMark = socket.events.length;
		const refused = socket.wait((event) => event.conv === "main" &&
			(event.type === "session.rotated" || event.type === "error"), rotationMark);
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
		expect((await refused).type).toBe("error");
		expect(server.mainPath).toBe(sourceSessionPath);
		expect(socket.events.slice(rotationMark).some((event) => event.conv === "main" && event.type === "session.rotated")).toBe(false);
		order.push({ event: "active-main-retirement-deferred", sourceSessionPath });
		const idleTitle = `TASK10_IDLE_${crypto.randomUUID()}`;
		const created = socket.wait((event) => event.type === "conversation.created" &&
			record(event.data) && event.data.title === idleTitle, socket.events.length);
		socket.socket.send(JSON.stringify({ type: "conversation.create", data: { title: idleTitle } }));
		const idleData = (await created).data;
		if (!record(idleData) || typeof idleData.id !== "string") throw new Error("idle_conversation_missing");
		await mainPing(server, socket, `TASK10_IDLE_PING_${crypto.randomUUID()}`, idleData.id);
		const idleRotation = socket.wait((event) => event.conv === idleData.id &&
			(event.type === "session.rotated" || event.type === "error"), socket.events.length);
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: idleData.id }));
		const rotated = await idleRotation;
		expect(rotated.type).toBe("session.rotated");
		expect(server.mainPath).toBe(sourceSessionPath);
		order.push({ event: "idle-unrelated-conversation-rotated", conv: idleData.id, data: rotated.data });
		const stillRunning = await server.harness.omo.command<{ isStreaming: boolean }>("get_state", { sessionId: worker.sessionId });
		expect(stillRunning.isStreaming).toBe(true);
		const closed = socket.closed;
		await server.restart();
		await closed;
		const recovered = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		sockets.push(recovered);
		recovered.socket.addEventListener("message", listener);
		await mainPing(server, recovered, `TASK10_RESTART_${crypto.randomUUID()}`);
		const after = await server.harness.omo.command<{ sessions: { sessionId: string; sessionPath: string }[] }>(
			"list_sessions", { include_workers: true });
		expect(after.sessions.find((session) => session.sessionPath === worker.sessionPath)?.sessionId).toBe(worker.sessionId);
		order.push({ event: "gateway-restart-preserved-worker", sessionId: worker.sessionId });

		const followEntered = control("entered", followGate);
		order.push({ event: "release-first-worker-model" });
		await Promise.all([control("release", startGates[0]!), followEntered]);
		const state = await workRequest<WorkDetail>(server, {
			operation: "get", payload: { work_id: owned.work.id }, sourceSessionPath,
		});
		expect(state.work.latestCommandSeq).toBe(3);
		expect(state.work.status).not.toBe("completed");
		expect(state.commands.map((command) => command.id)).toEqual([owned.command.id, ...followups.map((item) => item.command.id)]);
		order.push({ event: "stale-first-completion-cannot-complete-latest", status: state.work.status, updates: state.updates });
		const latestId = followups.at(-1)?.command.id;
		if (!latestId) throw new Error("latest_followup_missing");
		const lastReport = server.waitRpc("latest queued worker report", (event) => event.sessionId === worker.sessionId &&
			event.type === "tool_execution_end" && event.toolCallId === `call_work_report_${latestId}`);
		const finished = lastReport.then((event) => server.waitRpc("latest worker idle", (next) =>
			next.sessionId === worker.sessionId && next.type === "agent_idle", server.rpcEvents.indexOf(event) + 1));
		await control("release", followGate);
		await finished;
		await Promise.all(approvals.values());
		expect(approvalErrors).toEqual([]);
		const completed = await workRequest<WorkDetail>(server, {
			operation: "get", payload: { work_id: owned.work.id }, sourceSessionPath,
		});
		expect(completed.work.status).toBe("completed");
		const consumed = server.rpcEvents.filter((event) => event.sessionId === worker.sessionId &&
			event.type === "message_end" && record(event.message) && event.message.role === "user")
			.map((event) => record(event.message) ? event.message.clientInputId : undefined)
			.filter((id) => followups.some((item) => item.command.id === id));
		expect(consumed).toEqual(followups.map((item) => item.command.id));
		const nativeReplies = server.rpcEvents.filter((event) => event.sessionId === worker.sessionId &&
			event.type === "extension_event" && event.name === "zgw.native_permission_replied");
		expect(nativeReplies.length).toBeGreaterThanOrEqual(2);
		for (const reply of nativeReplies) expect(reply.data).toMatchObject({ reply: "once", source: "user", choice: "Allow once" });
		expect(new Set(nativeReplies.map((event) => record(event.data) ? event.data.correlationId : undefined)).size).toBe(nativeReplies.length);
		order.push({ event: "native-receipts-and-final-report", sessionId: worker.sessionId,
			workId: owned.work.id, sessionPath: worker.sessionPath, ownerConv: owned.work.ownerConv,
			consumed, replies: nativeReplies, status: completed.work.status,
			reports: completed.updates.filter((update) => update.kind === "completed") });
		console.log(`TASK10_NATIVE_ORDER ${JSON.stringify(order)}`);
	} catch (error) {
		console.error("TASK10_FAILURE", error);
		console.error(`TASK10_CLIENT_TAIL ${JSON.stringify(sockets.map((socket) => socket.events.slice(-30)))}`);
		console.error(`TASK10_PARTIAL_ORDER ${JSON.stringify(order)}`);
		console.error(`TASK10_NATIVE_TAIL ${JSON.stringify(server.rpcEvents.slice(-40))}`);
		console.error(server.log());
		throw error;
	} finally {
		if (listener) for (const socket of sockets) socket.socket.removeEventListener("message", listener);
		await cleanupInbox(server, sockets, async () => {
			for (const gate of gates) await control("release", gate);
		});
		expect(existsSync(server.dataDir)).toBe(false);
		console.log(`TASK10_CLEANUP ${JSON.stringify({ dataDir: server.dataDir, removed: true })}`);
	}
}, 240_000);

test("Task10: two actual WebAPI clients CAS one expired answer and observe the same durable receipt", async () => {
	const server = await startInboxServer();
	const sockets: InboxSocket[] = [];
	try {
		const a = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		const b = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		sockets.push(a, b);
		const detail = await fetch(`${server.webUrl}/api/decisions/${server.ids.expired}`, { signal: AbortSignal.timeout(30_000) });
		expect(detail.status).toBe(200);
		const old: DecisionInfo = await detail.json();
		const submissions = ["A", "B"].map((value) => ({
			expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { value },
		}));
		const delivered = [a, b].map((socket) => waitDecision(socket, (value) => value.id === old.id && value.status === "delivered"));
		const native = server.waitRpc("winning actual WebAPI answer", (event) =>
			event.type === "message_end" && submissions.some((body) => nativeText(event) === `ZGW_DECISION_RECEIVED ${body.submissionId}`));
		const [responses, observed, receipt] = await Promise.all([
			Promise.all(submissions.map((body) => fetch(`${server.webUrl}/api/decisions/${old.id}/answer`, {
				method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
			}))), Promise.all(delivered), native,
		]);
		expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
		expect(observed).toHaveLength(2);
		expect(observed[0]?.submissionId).toBe(observed[1]?.submissionId);
		expect(nativeText(receipt)).toBe(`ZGW_DECISION_RECEIVED ${observed[0]?.submissionId}`);
		console.log(`TASK10_WEB_CAS ${JSON.stringify({ decisionId: old.id, statuses: responses.map((response) => response.status),
			submissionId: observed[0]?.submissionId, sourceSessionId: receipt.sessionId, nativeIndex: server.rpcEvents.indexOf(receipt) })}`);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 120_000);
