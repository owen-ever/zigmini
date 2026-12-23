import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gapsRig, record, type Observation } from "../fixtures/agent-collaboration-gaps-rig.ts";

// Task 12 strongest combined counterexample (Q-08 + Q-10 + Q-11 in one real-engine run): an early B result, an unrelated A
// owner turn, a gateway crash, a wire retry of B's result, an A session rotation and a stale ACK of A's reply input, in that
// order. Real engine, bridge, Hub, Store and HTTP ingress; only inference is scripted. ZGW_T12_EVIDENCE_DIR receives
// counterexample.json (the plan's task-12 evidence).

const starts = (rows: readonly Observation[], actor: string, phase: string) => rows.filter(row => row.actor === actor && row.phase === phase && row.ordinal === 0);
type Wire = { readonly path: string; readonly headers: [string, string][]; readonly body: string };

test("T12-QF early B result, unrelated A owner turn, gateway crash, result retry, A rotation and stale ACK give one result and one reply, never a false completion", async () => {
	const wire: Wire[] = [];
	const ack = Promise.withResolvers<void>();
	let holdAck = false, ackSession: unknown = null;
	const rig = await gapsRig("t12qf", async (call, forward) => {
		const message = call.params.message;
		if (call.type === "prompt" && holdAck && typeof message === "string" &&
			message.startsWith("ZGW_COLLABORATION_INPUT ") && message.includes('"direction":"reply"')) {
			holdAck = false;
			// The engine takes the reply input at once; only its RPC answer (the ACK) reaches the new gateway late.
			const answer = await forward();
			ackSession = call.params.sessionId;
			await ack.promise;
			return answer;
		}
		return forward();
	}, { onIngress: request => {
		const path = new URL(request.url).pathname;
		void request.text().then(body => { wire.push({ path, headers: [...request.headers], body }); });
	} });
	try {
		// Given: A may ask B; B has no targets.
		const b = rig.define("B", []), a = rig.define("A", [b]);
		const convA = rig.hub().createConversation("A", a), convB = rig.hub().createConversation("B", b);
		await rig.script({
			"A:Q12_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Q12 question." } }, { park: "a-start" }],
			"B:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "Q12 RESULT" } }],
			"A:Q12_A_OWNER": [{ park: "a-owner" }],
			"A:reply": [{ text: "A READ THE Q12 REPLY" }],
		});
		await rig.connect();
		const request = () => rig.store.listAgentRequests(convA.id).requests.find(r => r.requesterConv === convA.id);
		const replies = () => request() ? rig.store.agentActivations(request()!.id).filter(x => x.direction === "reply") : [];

		// When (1, early B result): A asks B and keeps running; B answers and settles before A does.
		await rig.owner(convA.id, "Q12_START");
		await rig.parked("a-start");
		await rig.waitUntil("B's result committed while A still runs", () => request()?.state === "completed" &&
			replies().length === 1 && replies()[0]!.state === "queued" && rig.store.agentActivations(request()!.id).some(x => x.direction === "request" && x.quiesced));
		const requestId = request()!.id, resultId = request()!.resultId!;
		await rig.waitUntil("B's result call captured", () => wire.some(row => JSON.parse(row.body).operation === "result"));
		const resultCall = wire.find(row => JSON.parse(row.body).operation === "result")!;

		// When (2, unrelated A owner turn): the owner writes to A before A's first run ends; that owner turn holds A.
		await rig.owner(convA.id, "Q12_A_OWNER");
		await rig.unpark("a-start");
		await rig.parked("a-owner");
		let rows = await rig.observations();
		const beforeCrash = { replyState: replies()[0]!.state, replyModelCalls: starts(rows, "A", "reply").length };
		expect(beforeCrash).toEqual({ replyState: "queued", replyModelCalls: 0 });

		// When (3, gateway crash): the gateway dies while A's unrelated owner turn still runs; a new gateway starts on the same Store.
		const threadA = rig.store.getConversation(convA.id)!.threadId;
		await rig.crash();
		rig.rebuild();
		holdAck = true;
		await rig.connect();

		// When (4, result retry): B's exact result HTTP request arrives again on the wire at the new gateway.
		const retried = await fetch(`${rig.server.url.origin}${resultCall.path}`, { method: "POST", headers: resultCall.headers, body: resultCall.body });
		const retry = { status: retried.status, body: await retried.json() as unknown };
		expect(retry.status).not.toBe(202);
		expect(rig.store.getAgentRequest(requestId)?.resultId).toBe(resultId);
		// A's owner turn then ends, so the queued reply may go out.
		await rig.unpark("a-owner");

		// Then: the reply reaches A once, in A's original session, while its ACK is still held.
		await rig.waitUntil("A consumed and settled the reply with its ACK held", () => ackSession !== null &&
			replies().length === 1 && replies()[0]!.state === "consumed" && replies()[0]!.quiesced, 120000);

		// While the reply prompt's ACK is outstanding the Hub refuses to rotate A: the input's outcome is not proven yet.
		const whileHeld = await rig.hub().rotateSession(convA.id, "manual").then(() => "rotated", (error: unknown) => error instanceof Error ? error.message : String(error));
		expect(whileHeld).toBe("turn_running");
		ack.resolve();
		await rig.settle();
		const replyFrames = rig.h.events.filter(e => e.sessionId === ackSession && e.type === "message_end" &&
			JSON.stringify(e).includes("ZGW_COLLABORATION_INPUT ") && JSON.stringify(e).includes(requestId));

		// When (5, A rotation): the owner rotates A's session after the reply turn.
		const rotation = await rig.hub().rotateSession(convA.id, "manual").then(() => "rotated", (error: unknown) => error instanceof Error ? error.message : String(error));
		const threadAfter = rig.store.getConversation(convA.id)!.threadId;
		await rig.settle();

		// When (6, stale ACK): the closed session's consumption and settle frames of the reply reach the new gateway again.
		const journal = () => [convA.id, convB.id].flatMap(conv => rig.store.eventsAfter(conv, 0, -1)).filter(e => e.type === "main.input" ||
			e.type === "main.input.consumed" || e.type === "message.collaboration" || e.type.startsWith("agent.collaboration.")).map(e => e.seq);
		const beforeStale = journal();
		const settledFrames = rig.h.events.filter(e => e.sessionId === ackSession && e.type === "agent_settled").slice(-1);
		const stale = [...replyFrames, ...settledFrames];
		expect(stale.length).toBeGreaterThan(0);
		for (const frame of stale) await rig.hub().onEvent(frame);
		await rig.settle();
		expect(rig.errors).toEqual([]);
		expect(journal()).toEqual(beforeStale);

		// Then: one committed result with B's text, unchanged by the retry; the request is completed exactly once.
		rows = await rig.observations();
		const final = rig.store.getAgentRequest(requestId)!;
		expect([final.state, final.resultId]).toEqual(["completed", resultId]);
		expect(rig.store.agentResult(resultId)?.text).toBe("Q12 RESULT");
		const resultEvents = [convA.id, convB.id].flatMap(conv => rig.store.eventsAfter(conv, 0, -1)
			.filter(e => e.type === "message.collaboration" && record(e.data) && e.data.direction === "reply" && e.data.requestId === requestId));
		expect(resultEvents.map(e => [e.conv, record(e.data) && e.data.outgoing === true, record(e.data) ? e.data.resultId : null]).sort())
			.toEqual([[convA.id, false, resultId], [convB.id, true, resultId]].sort());
		// And: no false completion: the request's states never left completed, nor reached it before the result commit.
		const states = rig.store.eventsAfter(convA.id, 0, -1).filter(e => e.type === "agent.collaboration.status" && record(e.data) && e.data.requestId === requestId)
			.map(e => (e.data as { state: string }).state);
		expect(states.filter(s => ["completed", "failed", "interrupted", "cancelled", "version_conflict", "unresolved_delivery"].includes(s))).toEqual(["completed"]);
		expect(states.indexOf("completed")).toBe(states.length - 1);
		// And: one reply delivery: one activation, one native input in A, one model turn of A on it; the owner turn never carried it.
		expect(replies().map(x => [x.targetConv, x.state, x.quiesced])).toEqual([[convA.id, "consumed", true]]);
		const replyInputs = rig.store.eventsAfter(convA.id, 0, -1).filter(e => e.type === "main.input" && record(e.data) && e.data.origin === "agent_collaboration" &&
			record(e.data.input_ref) && e.data.input_ref.direction === "reply");
		expect(replyInputs).toHaveLength(1);
		expect(replyInputs[0]!.data).toMatchObject({ session_path: threadA, input_ref: { request_id: requestId } });
		expect(starts(rows, "A", "reply").map(row => row.requestId)).toEqual([requestId]);
		expect(starts(rows, "A", "Q12_A_OWNER")).toHaveLength(1);
		// And: B ran its request once and never again (no replay after the crash or the retry).
		expect(starts(rows, "B", "request").map(row => row.requestId)).toEqual([requestId]);
		expect(rows.filter(row => row.actor === "B").map(row => `${row.phase}:${row.ordinal}`)).toEqual(["request:0", "request:1"]);
		expect(rig.store.agentActivations(requestId).filter(x => x.direction === "request").map(x => [x.state, x.quiesced])).toEqual([["consumed", true]]);
		expect(rig.prompts.filter(p => p.collaboration).length).toBe(2);
		expect(rig.store.nextAgentInput(convA.id)).toBeNull();
		expect(rig.store.nextAgentInput(convB.id)).toBeNull();
		// And: the rotation closed the session the reply was delivered in; the stale ACK changed nothing after it.
		expect(rotation).toBe("rotated");
		expect(threadAfter).not.toBe(threadA);

		const evidence = {
			case: "T12-QF", order: ["early B result", "unrelated A owner turn", "gateway crash", "result retry", "A rotation", "stale ACK"],
			requestId, resultId, beforeCrash, retry, rotationWhileAckHeld: whileHeld, rotation, staleFrames: stale.map(e => e.type), threadChanged: threadAfter !== threadA,
			requestStates: states, results: 1, replyActivations: replies().map(x => ({ state: x.state, quiesced: x.quiesced })),
			replyInputs: replyInputs.length, modelCalls: rows.map(row => `${row.actor}:${row.phase}:${row.ordinal}`),
			collaborationPrompts: rig.prompts.filter(p => p.collaboration).length, bReplays: starts(rows, "B", "request").length - 1,
		};
		console.log(`GAPS_EVIDENCE T12-QF ${JSON.stringify(evidence).replaceAll(rig.h.home, "<fixture>")}`);
		const dir = process.env.ZGW_T12_EVIDENCE_DIR;
		if (dir) {
			mkdirSync(dir, { recursive: true });
			writeFileSync(join(dir, "counterexample.json"), `${JSON.stringify(evidence, null, 2).replaceAll(rig.h.home, "<fixture>")}\n`);
		}
	} finally { ack.resolve(); await rig.stop(); }
}, 300000);
