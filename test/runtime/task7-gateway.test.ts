import { expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { cleanupInbox, startInboxServer, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

async function userTurn(server: InboxServer, socket: InboxSocket, text: string, token: string): Promise<void> {
	const mark = socket.events.length;
	const completed = socket.wait((event) => event.type === "message.final" &&
		(event.data as { text?: string }).text === token, mark).then((final) =>
		socket.wait((event) => event.type === "turn.completed", socket.events.indexOf(final) + 1));
	const native = server.waitRpc("exact user response", (event) => {
		const message = event.message as { role?: string; content?: { type?: string; text?: string }[] } | undefined;
		return event.type === "message_end" && message?.role === "assistant" && Array.isArray(message.content) &&
			message.content.filter((part) => part.type === "text").map((part) => part.text ?? "").join("") === token;
	}).then((final) => server.waitRpc("exact user run idle", (event) =>
		event.type === "agent_idle" && event.sessionId === final.sessionId, server.rpcEvents.indexOf(final) + 1));
	const done = Promise.all([completed, native]);
	socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
	await done;
}

test("real gateway keeps native denial feedback optional while confirming the permission receipt", async () => {
	const server = await startInboxServer();
	const sockets: InboxSocket[] = [];
	try {
		const client = await server.pair();
		const socket = await client.connect();
		sockets.push(socket);
		const decisionOf = (event: Envelope) => event.type === "decision.updated"
			? (event.data as DecisionUpdatedData).decision : undefined;
		const waitDecision = (predicate: (decision: DecisionInfo) => boolean) => socket.wait((event) => {
			const decision = decisionOf(event);
			return decision !== undefined && predicate(decision);
		}, socket.events.length).then((event) => {
			const decision = decisionOf(event);
			if (!decision) throw new Error("decision_event_missing");
			return decision;
		});
		const answer = async (decision: DecisionInfo, value: string) => {
			const response = await client.request(`/api/decisions/${decision.id}/answer`, {
				method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
					mode: "answer", response: { value } }),
			});
			expect(response.status).toBe(200);
		};
		const asked = waitDecision((decision) => decision.permission &&
			(decision.payload as { nativePermission?: unknown }).nativePermission !== undefined);
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "please write a note" } }));
		const permission = await asked;
		const feedback = waitDecision((decision) => decision.method === "input" && !decision.permission);
		await answer(permission, "Deny with feedback");
		const field = await feedback;
		expect(field.required).toBe(false);
		const delivered = waitDecision((decision) => decision.id === permission.id && decision.status === "delivered");
		const ended = socket.wait((event) => event.type === "turn.completed", socket.events.length);
		await answer(field, "fixture rejection reason");
		await Promise.all([delivered, ended]);
		expect(existsSync(join(server.harness.workDir, "zgw-note.txt"))).toBe(false);
		console.log(`NATIVE_FEEDBACK_TRACE ${JSON.stringify({ permissionId: permission.id, feedbackId: field.id,
			feedbackRequired: field.required, permissionReceipt: "delivered", fileWritten: false })}`);
	} catch (error) {
		console.error(server.log());
		throw error;
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 120_000);

test("real gateway preserves transformed input identity without retiring ambiguous intent", async () => {
	let legacyInputSeq = 0;
	const server = await startInboxServer({
		prepare(harness, dataDir) {
			const prompts = join(harness.agentDir, "prompts");
			const skill = join(harness.agentDir, "skills", "identity-probe");
			mkdirSync(prompts, { recursive: true });
			mkdirSync(skill, { recursive: true });
			writeFileSync(join(prompts, "identity-template.md"), "ZGW_TEST_MAIN_PING $1\n");
			writeFileSync(join(skill, "SKILL.md"), "---\nname: identity-probe\ndescription: Test input identity\n---\nReturn the fixture token.\n");
			const store = new Store(dataDir);
			try {
				const message = store.appendEvent("main", "message.user", { text: "ZGW_TEST_MAIN_PING obsolete_input_must_not_run" });
				legacyInputSeq = store.appendEvent("main", "main.input", {
					origin: "user", input_ref: { message_seq: message.seq },
					session_path: join(harness.sessionDir, "zgw-main.jsonl"), handoff: null,
				}).seq;
			} finally { store.close(); }
		},
	});
	const sockets: InboxSocket[] = [];
	try {
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		const beforeRotation = `before_${crypto.randomUUID()}`;
		await userTurn(server, socket, `ZGW_TEST_MAIN_PING ${beforeRotation}`, beforeRotation);
		const firstCompletion = socket.events.filter((event) => event.type === "turn.completed").at(-1);
		expect(firstCompletion?.data).toMatchObject({ status: "completed", pending_input_seqs: [legacyInputSeq] });
		const attached = await server.harness.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: server.mainPath, cwd: server.harness.workDir,
		});
		const history = await server.harness.omo.command<{ entries: { message?: { role?: string; content?: unknown } }[] }>("get_entries", { sessionId: attached.sessionId });
		expect(history.entries.filter((entry) => entry.message?.role === "user")
			.some((entry) => JSON.stringify(entry.message?.content).includes("obsolete_input_must_not_run"))).toBe(false);
		const rotationMark = socket.events.length;
		const sourceSessionPath = server.mainPath;
		const refused = socket.wait((event) => event.conv === "main" &&
			(event.type === "session.rotated" || event.type === "error"), rotationMark);
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
		expect((await refused).type).toBe("error");
		expect(server.mainPath).toBe(sourceSessionPath);
		expect(socket.events.slice(rotationMark).some((event) => event.type === "session.rotated")).toBe(false);
		expect(socket.events.slice(rotationMark).some((event) => event.type === "turn.completed" &&
			(event.data as { status?: string }).status === "interrupted")).toBe(false);
		expect(socket.events.some((event) => event.type === "main.input.consumed" &&
			(event.data as { input_seq?: number }).input_seq === legacyInputSeq)).toBe(false);
		for (const command of ["identity-template", "skill:identity-probe"]) {
			const token = `transformed_${crypto.randomUUID()}`;
			const text = command === "identity-template" ? `/${command} ${token}` : `/${command} ZGW_TEST_MAIN_PING ${token}`;
			const mark = socket.events.length;
			await userTurn(server, socket, text, token);
			const input = socket.events.slice(mark).find((event) => event.type === "main.input");
			expect(input?.data).toMatchObject({ native_identity: true, wire_message: text });
			expect(socket.events.slice(mark).filter((event) => event.type === "main.input.consumed" &&
				(event.data as { input_seq?: number }).input_seq === input?.seq)).toHaveLength(1);
		}
		console.log(`GATEWAY_INPUT_IDENTITY_TRACE ${JSON.stringify({ legacyInputSeq, legacyReplayed: false, explicitRotation: "deferred", sourceSessionPath, transformedRuns: 2 })}`);
	} catch (error) {
		console.error(server.log());
		throw error;
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 180_000);

test("real worker expires an unanswered permission, obtains a new approval, links it explicitly and completes", async () => {
	const server = await startInboxServer({ approvalTimeoutMs: 3_000 });
	const sockets: InboxSocket[] = [];
	const pendingAnswers = new Set<Promise<void>>();
	const errors: unknown[] = [];
	let listener: ((event: MessageEvent) => void) | undefined;
	let gate: string | undefined;
	try {
		const first = await server.pair();
		const second = await server.pair();
		const a = await first.connect();
		const b = await second.connect();
		sockets.push(a, b);
		const caseId = crypto.randomUUID().replaceAll("-", "");
		let workId: string | undefined;
		let oldId: string | undefined;
		let newId: string | undefined;
		let releaseNew = false;
		let submissionId: string | undefined;
		const answered = new Set<string>();
		const updated = (event: Envelope) => event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
		const waitDecision = (socket: InboxSocket, predicate: (decision: DecisionInfo) => boolean, after = socket.events.length) =>
			socket.wait((event) => {
				const decision = updated(event);
				return decision !== undefined && predicate(decision);
			}, after).then((event) => {
				const decision = updated(event);
				if (!decision) throw new Error("decision_event_missing");
				return decision;
			});
		const detail = async (id: string): Promise<DecisionInfo> => {
			const response = await first.request(`/api/decisions/${id}`);
			expect(response.status).toBe(200);
			return response.json() as Promise<DecisionInfo>;
		};
		const submit = (decision: DecisionInfo, body: Record<string, unknown>) => first.request(`/api/decisions/${decision.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), ...body }),
		});
		const handle = (event: Envelope) => {
			const decision = updated(event);
			if (!decision || decision.workId !== workId || !decision.permission ||
				decision.status !== "pending" || decision.bindingState !== "live") return;
			const payload = decision.payload as { detail?: string };
			if (payload.detail?.includes(`expired-${caseId}.txt`)) { oldId = decision.id; return; }
			if (submissionId && payload.detail?.includes(`permission-${submissionId}.txt`)) {
				newId = decision.id;
				if (!releaseNew) return;
			}
			if (answered.has(decision.id)) return;
			answered.add(decision.id);
			const pending = submit(decision, { mode: "answer", response: { value: "Allow once" } }).then(async (response) => {
				if (response.status !== 200) throw new Error(`fixture_approval:${response.status}:${await response.text()}`);
			});
			pendingAnswers.add(pending);
			void pending.catch((error) => { errors.push(error); }).finally(() => pendingAnswers.delete(pending));
		};
		listener = (message) => handle(JSON.parse(String(message.data)) as Envelope);
		a.socket.addEventListener("message", listener);
		const internal = async (operation: string, payload: Record<string, unknown>) => {
			const response = await fetch(`${server.webUrl}/internal/work`, {
				method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
				body: JSON.stringify({ operation, payload, sourceSessionPath: server.mainPath,
					requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]) }),
				signal: AbortSignal.timeout(30_000),
			});
			expect(response.status).toBe(200);
			return response.json() as Promise<{ work: { id: string; status: string }; commands?: unknown[] }>;
		};
		const workerFinished = async (expected: string) => {
			const final = await server.waitRpc("permission worker final", (event) => {
				const message = event.message as { role?: string; content?: { type?: string; text?: string }[] } | undefined;
				return event.type === "message_end" && message?.role === "assistant" && Array.isArray(message.content) &&
					message.content.map((part) => part.text ?? "").join("") === expected;
			});
			await server.waitRpc("permission worker idle", (event) =>
				event.type === "agent_idle" && event.sessionId === final.sessionId, server.rpcEvents.indexOf(final) + 1);
		};
		const blocked = workerFinished(`ZGW_PERMISSION_BLOCKED ${caseId}`);
		const started = await internal("start", {
			title: "permission closure", goal: "verify exact new permission",
			cwd: server.harness.workDir, instructions: `fixture:permission-expire:${caseId}`,
		});
		workId = started.work.id;
		for (const event of a.events) handle(event);
		await blocked;
		expect(errors).toEqual([]);
		if (!oldId) throw new Error("old_permission_not_observed");
		const expired = await detail(oldId);
		expect(expired).toMatchObject({ bindingState: "expired", status: "pending", required: true });
		expect((await internal("get", { work_id: workId })).work.status).toBe("waiting_input");
		expect(existsSync(join(server.harness.workDir, `expired-${caseId}.txt`))).toBe(false);
		expect((await submit(expired, { mode: "request_permission", response: { value: "Allow once" } })).status).toBe(400);

		submissionId = crypto.randomUUID();
		gate = `permission_link_${submissionId.replaceAll("-", "")}`;
		const control = async (operation: string, method: string) => {
			const response = await fetch(`${server.harness.fakeModelUrl}/__control/${operation}/${gate}`, { method, signal: AbortSignal.timeout(30_000) });
			expect(response.status).toBe(200);
		};
		await control("hold", "POST");
		const newQuestion = waitDecision(a, (decision) => decision.workId === workId && decision.permission &&
			(decision.payload as { detail?: string }).detail?.includes(`permission-${submissionId}.txt`) === true);
		const requested = await submit(expired, { mode: "request_permission", submissionId });
		expect(requested.status).toBe(200);
		const fresh = await newQuestion;
		newId = fresh.id;
		expect(fresh.id).not.toBe(expired.id);
		expect(fresh).toMatchObject({ required: true, status: "pending" });
		expect((await detail(expired.id)).status).not.toBe("closed");
		expect((await internal("get", { work_id: workId })).work.status).not.toBe("completed");
		const deliveredA = waitDecision(a, (decision) => decision.id === fresh.id && decision.status === "delivered");
		const deliveredB = waitDecision(b, (decision) => decision.id === fresh.id && decision.status === "delivered");
		const held = control("entered", "GET");
		const approved = Promise.all([deliveredA, deliveredB, held]);
		releaseNew = true;
		for (const event of a.events) if (updated(event)?.id === fresh.id) handle(event);
		await approved;
		expect((await detail(expired.id)).status).not.toBe("closed");
		expect((await internal("get", { work_id: workId })).work.status).not.toBe("completed");
		const closedA = waitDecision(a, (decision) => decision.id === expired.id && decision.status === "closed" && decision.supersededBy === fresh.id);
		const closedB = waitDecision(b, (decision) => decision.id === expired.id && decision.status === "closed" && decision.supersededBy === fresh.id);
		const completed = workerFinished(`ZGW_PERMISSION_DONE ${submissionId}`);
		await Promise.all([closedA, closedB, completed, control("release", "POST")]);
		gate = undefined;
		await Promise.all(pendingAnswers);
		expect(errors).toEqual([]);
		expect((await internal("get", { work_id: workId })).work.status).toBe("completed");
		expect(existsSync(join(server.harness.workDir, `permission-${submissionId}.txt`))).toBe(true);
		console.log(`NATIVE_PERMISSION_CLOSURE_TRACE ${JSON.stringify({ workId, oldId, newId, submissionId,
			completionBlockedBeforeReplacement: true, newReceipt: "delivered", explicitlyLinked: true, workStatus: "completed", clients: 2 })}`);
	} catch (error) {
		console.error(`PERMISSION_CLOSURE_ERRORS ${JSON.stringify(errors.map(String))}`);
		console.error(server.log());
		throw error;
	} finally {
		if (listener && sockets[0]) sockets[0].socket.removeEventListener("message", listener);
		await cleanupInbox(server, sockets, gate ? async () => {
			await fetch(`${server.harness.fakeModelUrl}/__control/release/${gate}`, { method: "POST", signal: AbortSignal.timeout(10_000) });
		} : undefined);
	}
}, 180_000);
