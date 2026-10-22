import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DecisionUpdatedData } from "../../src/protocol.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { appendContinuityHistory, evidence, workingProjection, type Message } from "../fixtures/compaction-policy.ts";

test("gateway reconnect keeps a running native parent and does not repeat accepted input or tools", async () => {
	const server = await startInboxServer();
	const sockets: InboxSocket[] = [];
	const gate = `continuity_${crypto.randomUUID().replaceAll("-", "")}`;
	const control = (operation: string, method: string) => fetch(
		`${server.harness.fakeModelUrl}/__control/${operation}/${gate}`,
		{ method, signal: AbortSignal.timeout(30_000) },
	);
	try {
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		expect((await control("hold", "POST")).status).toBe(200);
		const entered = control("entered", "GET");
		const permission = socket.wait((event) => {
			if (event.type !== "decision.updated") return false;
			const decision = (event.data as DecisionUpdatedData).decision;
			return decision.scope === "conv:main" && decision.permission && decision.status === "pending" &&
				decision.bindingState === "live";
		}, socket.events.length);
		const message = `ZGW_TEST_INBOX_WRITE_HOLD ${gate}`;
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: message } }));
		await Promise.all([
			entered.then((response) => { expect(response.status).toBe(200); }),
			permission.then(async (event) => {
				const decision = (event.data as DecisionUpdatedData).decision;
				const response = await device.request(`/api/decisions/${decision.id}/answer`, {
					method: "POST", headers: { "content-type": "application/json" },
					body: JSON.stringify({
						expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
						mode: "answer", response: { value: "Allow once" },
					}),
				});
				expect(response.status).toBe(200);
			}),
		]);
		const sessionId = server.mainSessionId;
		if (!sessionId) throw new TypeError("gateway main session not attached");
		const before = await server.harness.omo.command<{ sessionId: string; sessionFile: string; isStreaming: boolean }>("get_state", { sessionId });
		expect(before.isStreaming).toBe(true);
		const refused = socket.wait((event) => event.type === "error" && event.conv === "main", socket.events.length);
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
		await refused;
		expect(server.mainSessionId).toBe(sessionId);
		await server.restart();
		expect(server.mainSessionId).toBe(sessionId);
		const reconnected = await device.connect();
		sockets.push(reconnected);
		const final = reconnected.wait((event) => event.type === "message.final" &&
			(event.data as { text?: string }).text === `ZGW_INBOX_WRITE_FINISHED ${gate}`);
		const idle = server.waitRpc("original parent completes after gateway restart", (event) =>
			event.sessionId === sessionId && event.type === "agent_idle", server.rpcEvents.length);
		await Promise.all([control("release", "POST"), final, idle]);
		const after = await server.harness.omo.command<{ sessionId: string; sessionFile: string }>("get_state", { sessionId });
		expect(after.sessionId).toBe(before.sessionId);
		expect(after.sessionFile).toBe(before.sessionFile);
		const entries = await server.harness.omo.command<{
			entries: { type: string; message?: { role: string; content?: { type?: string; text?: string; name?: string }[] } }[];
		}>("get_entries", { sessionId });
		expect(entries.entries.filter((entry) => entry.message?.role === "user" &&
			entry.message.content?.some((part) => part.text?.includes(message)))).toHaveLength(1);
		expect(entries.entries.flatMap((entry) => entry.message?.content ?? []).filter((part) =>
			part.type === "toolCall" && part.name === "write")).toHaveLength(1);
		expect(server.rpcEvents.filter((event) => event.sessionId === sessionId &&
			(event.type === "session_closed" || event.type === "session_replaced"))).toHaveLength(0);
		console.log("GATEWAY_RECONNECT", JSON.stringify({ nativeSessionId: after.sessionId, sessionPath: after.sessionFile, originalInputs: 1, writes: 1 }));
	} finally {
		await cleanupInbox(server, sockets, async () => { await control("release", "POST"); });
	}
}, 180_000);

test("gateway compaction failure and restart retain native goal todo child and explicit recovery", async () => {
	const server = await startInboxServer({
		modelFixture: new URL("../fixtures/continuity-model.ts", import.meta.url).pathname,
		extensions: [new URL("../fixtures/continuity-probe.ts", import.meta.url).pathname],
	});
	const sockets: InboxSocket[] = [];
	const gate = `gateway_${crypto.randomUUID().replaceAll("-", "")}`;
	const control = (path: string, method = "POST") => fetch(`${server.harness.fakeModelUrl}${path}`, { method, signal: AbortSignal.timeout(90_000) });
	type State = { sessionId: string; sessionPath: string; goal: { goal: { id: string; status: string } };
		branch: { customType?: string; data?: { phases?: unknown } }[] };
	const phases = (state: State) => state.branch.filter((entry) => entry.customType === "senpi.todo-state").at(-1)?.data?.phases;
	try {
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		await control(`/__control/hold/${gate}`);
		const decisionWait = () => socket.wait((event) => {
			if (event.type !== "decision.updated") return false;
			const decision = (event.data as DecisionUpdatedData).decision;
			return decision.scope === "conv:main" && decision.permission && decision.status === "pending" && decision.bindingState === "live";
		}, socket.events.length);
		let permission = decisionWait();
		const completed = socket.wait((event) => event.conv === "main" && event.type === "turn.completed", socket.events.length);
		const entered = control(`/__control/entered/${gate}`, "GET");
		const childRegistered = server.waitRpc("gateway child registered", (event) => {
			const data = event.data as { tasks?: { status: string }[] } | undefined;
			return event.name === "omo.task.updated" && data?.tasks?.some((task) => task.status === "running") === true;
		});
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `CONTINUITY_SETUP ${gate}` } }));
		// OMO 5.0.1 asks for every setup tool; OMO 5.1 exempts its internal tools. Answer prompts until the turn completes.
		const setupCompleted = completed.then(() => null);
		for (;;) {
			const prompt = await Promise.race([permission, setupCompleted]);
			if (!prompt) break;
			const decision = prompt.data as DecisionUpdatedData;
			permission = decisionWait();
			const response = await device.request(`/api/decisions/${decision.decision.id}/answer`, {
				method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify({ expectedRevision: decision.decision.revision, submissionId: crypto.randomUUID(),
					mode: "answer", response: { value: "Allow once" } }),
			});
			expect(response.status).toBe(200);
		}
		const [, , childEvent] = await Promise.all([completed, entered, childRegistered]);
		const child = (childEvent.data as { tasks: { task_id: string; status: string }[] }).tasks.find((task) => task.status === "running");
		const sessionId = server.mainSessionId;
		if (!child || !sessionId) throw new TypeError("native ownership fixture incomplete");
		await server.harness.omo.command("prompt", { sessionId, message: "/goal pause" });
		const before = await server.harness.omo.command<State>("extension_request", { sessionId, name: "zgw.contract.continuity_state" });
		await control("/__summary/fail");
		for (let index = 0; index < 20; index++) await server.harness.omo.command("append_user_message", {
			sessionId, content: `gateway-history-${index}\n${"x".repeat(30)}`,
		});
		await appendContinuityHistory(server.harness, sessionId);
		const recordsBefore = await server.harness.omo.command<{ entries: { id: string; type: string }[] }>("get_entries", { sessionId });
		const contextBefore = await server.harness.omo.command<{ messages: Message[] }>("get_messages", { sessionId });
		// A failed provider attempt must never become a completed deterministic fallback.
		const compactionEnded = socket.wait((event) => event.type === "session.compaction" &&
			(event.data as { status?: string }).status === "failed", socket.events.length);
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "CONTINUITY_CONTINUE" } }));
		await compactionEnded;
		const recordsAfter = await server.harness.omo.command<{ entries: { id: string; type: string }[] }>("get_entries", { sessionId });
		const contextAfter = await server.harness.omo.command<{ messages: Message[] }>("get_messages", { sessionId });
		for (const entry of recordsBefore.entries) expect(recordsAfter.entries.find((current) => current.id === entry.id)).toEqual(entry);
		expect(recordsAfter.entries.filter((entry) => entry.type === "compaction")).toHaveLength(0);
		expect(workingProjection(contextAfter.messages.slice(0, contextBefore.messages.length))).toEqual(workingProjection(contextBefore.messages));
		await server.restart();
		expect(server.mainSessionId).toBe(sessionId);
		const after = await server.harness.omo.command<State>("extension_request", { sessionId, name: "zgw.contract.continuity_state" });
		expect(after).toMatchObject({ sessionId: before.sessionId, sessionPath: before.sessionPath, goal: { goal: { id: before.goal.goal.id, status: "paused" } } });
		expect(phases(after)).toEqual(phases(before));
		const childState = await server.harness.omo.command("extension_request", {
			sessionId, name: "omo.task.output", data: { task_id: child.task_id, mode: "status" },
		});
		expect(childState).toMatchObject({ kind: "status", snapshot: { task_id: child.task_id, parent_session_id: before.sessionId, status: "running", residency_state: "resident" } });
		const next = await device.connect();
		sockets.push(next);
		await control("/__summary/normal");
		const recovered = next.wait((event) => event.type === "message.final" && (event.data as { text?: string }).text === "CONTINUITY_PARENT_READY", next.events.length);
		next.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "CONTINUITY_EXPLICIT_RETRY" } }));
		await recovered;
		const finished = server.waitRpc("same child finishes after failure and reconnect", (event) => {
			const data = event.data as { tasks?: { task_id: string; status: string }[] } | undefined;
			return event.name === "omo.task.updated" && data?.tasks?.some((task) => task.task_id === child.task_id && task.status === "completed") === true;
		});
		await control(`/__control/release/${gate}`);
		await finished;
		expect((await (await control(`/__control/entered/${gate}`, "GET")).json() as { count: number }).count).toBe(1);
		expect(server.rpcEvents.filter((event) => event.sessionId === sessionId &&
			(event.type === "session_closed" || event.type === "session_replaced"))).toHaveLength(0);
		console.log("GATEWAY_FAILURE_RECOVERY", JSON.stringify({ nativeSessionId: before.sessionId, goalId: before.goal.goal.id, childId: child.task_id }));
	} finally {
		try {
			evidence("task-7-failure", `ownership-observed-${crypto.randomUUID()}`, {
				terminal: server.rpcEvents.filter((event) => event.type === "compaction_end").map((event) => ({
					accepted: event.accepted, reason: event.reason, failure: event.failure, aborted: event.aborted,
				})),
				gatewayCompaction: sockets.flatMap((socket) => socket.events).filter((event) =>
					event.type === "session.compaction").map((event) => event.data),
			});
			if (process.env.ZGW_TEST_EVIDENCE_DIR) {
				mkdirSync(process.env.ZGW_TEST_EVIDENCE_DIR, { recursive: true });
				writeFileSync(join(process.env.ZGW_TEST_EVIDENCE_DIR, "gateway-failure-reconnect.json"),
					JSON.stringify({ rpc: server.rpcEvents, clients: sockets.flatMap((socket) => socket.events) }, null, 2));
			}
		} finally { await cleanupInbox(server, sockets, async () => { await control(`/__control/release/${gate}`); }); }
	}
}, 240_000);

test("gateway replaces a positively quiet conversation and retains its unrelated pending main approvals", async () => {
	const server = await startInboxServer();
	const sockets: InboxSocket[] = [];
	try {
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		const created = socket.wait((event) => event.type === "conversation.created", socket.events.length);
		socket.socket.send(JSON.stringify({ type: "conversation.create", data: { title: "Continuity idle fixture" } }));
		const conv = (await created).data as { id: string };
		const roundTrip = async (token: string) => {
			const mark = server.rpcEvents.length;
			const nativeIdle = server.waitRpc("quiet native response", (event) => {
				const message = event.message as { role?: string; content?: { text?: string }[] } | undefined;
				return event.type === "message_end" && message?.role === "assistant" &&
					message.content?.some((part) => part.text === token) === true;
			}, mark).then(async (response) => {
				await server.waitRpc("quiet native idle", (event) => event.sessionId === response.sessionId && event.type === "agent_idle",
					server.rpcEvents.indexOf(response) + 1);
				return response.sessionId;
			});
			const completed = socket.wait((event) => event.conv === conv.id && event.type === "turn.completed", socket.events.length);
			socket.socket.send(JSON.stringify({ type: "input.text", conv: conv.id, data: { text: `ZGW_TEST_MAIN_PING ${token}` } }));
			const [sessionId] = await Promise.all([nativeIdle, completed]);
			return server.harness.omo.command<{ sessionId: string; sessionFile: string }>("get_state", { sessionId });
		};
		const before = await roundTrip("before-idle-retirement");
		const rotated = socket.wait((event) => event.conv === conv.id && event.type === "session.rotated", socket.events.length);
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: conv.id }));
		const event = await rotated;
		const after = await roundTrip("after-idle-retirement");
		expect(after.sessionId).not.toBe(before.sessionId);
		expect(after.sessionFile).not.toBe(before.sessionFile);
		expect(event.data).toMatchObject({ reason: "manual", from: before.sessionFile, to: after.sessionFile });
		const decisions = await (await device.request("/api/decisions")).json() as { counters: { unresolved: number } };
		expect(decisions.counters.unresolved).toBe(3);
		console.log("GATEWAY_IDLE_RETIREMENT", JSON.stringify({ before, after }));
	} finally { await cleanupInbox(server, sockets); }
}, 180_000);
