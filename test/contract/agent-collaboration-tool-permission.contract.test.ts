/**
 * Q-07 (292 x 294) on the real engine: a pinned engine clone with the agent-tool-authority patch, the real bridge
 * (agent-control.ts signs the card with the collaboration activation), Hub, DecisionService, the /internal/agent-tools
 * routes and the 294 authority provider wired as src/main.ts wires them. Only inference is scripted.
 */
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";
import { gapsRig, record, type Observation } from "../fixtures/agent-collaboration-gaps-rig.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

const of = (rows: readonly Observation[], actor: string, phase: string) => rows.filter(row => row.actor === actor && row.phase === phase);
const starts = (rows: readonly Observation[], actor: string, phase: string) => of(rows, actor, phase).filter(row => row.ordinal === 0);
const evidence = (name: string, value: unknown, home: string) => console.log(`GAPS_EVIDENCE ${name} ${JSON.stringify(value).replaceAll(home, "<fixture>")}`);

test("Q-07 a request held on a 294 tool permission card keeps its dependent child queued while an independent request and an owner turn run, and continues once after the owner's allow", async () => {
	const temp = mkdtempSync(join(tmpdir(), "q07p-engine-"));
	try {
		const rig = await gapsRig("q07p", undefined, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
		try {
			// Given: B is a managed agent the owner has talked to and has granted zgw_agent_request (a real 294 owner answer);
			// B may ask C, and C is busy with its own owner turn.
			const c = rig.define("C", []), b = rig.define("B", [c]);
			rig.store.toolPermissions.startManaged(b);
			const convB = rig.hub().createConversation("B", b), convC = rig.hub().createConversation("C", c);
			const hello = rig.store.appendEvent(convB.id, "message.user", { text: "Q07P_B_HELLO" });
			const grant = rig.store.createAgentToolRequest({ agentId: b, convId: convB.id, originInputSeq: hello.seq, originKind: "user", durableSessionId: "q07p-owner",
				logicalCallId: "agent-op:q07p-grant", sourceToolCallId: "q07p-grant", toolKey: { sourceKind: "extension", ownerId: "omo", originalName: "zgw_agent_request", registrationDigest: "0".repeat(64) },
				operation: "call", args: null, scope: null });
			rig.store.answerAgentToolDecision(grant.decisionId, { expectedRevision: rig.store.getDecision(grant.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: grant.proposalDigest } } }, { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" });
			await rig.script({
				"C:Q07P_C_BUSY": [{ park: "c" }],
				"main:Q07P_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "task", text: "Open the page." } }],
				"B:request": [{ name: "zgw_agent_request", arguments: { agentId: c, kind: "question", text: "Dependent child." } },
					{ name: "zgw_aside", arguments: { operation: "open_owned", url: "https://example.com/" } }],
				"main:Q07P_MAIN": [{ name: "zgw_agent_request", arguments: { agentId: c, kind: "task", text: "Independent task." } }],
				"C:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "C DONE" } }],
				"C:Q07P_C_OWNER": [{ text: "OWNER TURN OK" }],
				"B:permission": [{ text: "PERMISSION RECEIVED" }],
			});
			await rig.connect();
			await rig.owner(convC.id, "Q07P_C_BUSY");
			await rig.parked("c");
			// When: main asks B; B queues a child to C and then calls zgw_aside, which its grant does not name.
			await rig.owner("main", "Q07P_START");
			const parent = () => rig.store.listAgentRequests("main").requests.find(r => r.targetConv === convB.id);
			const child = () => rig.store.listAgentRequests(convB.id).requests.find(r => r.requesterConv === convB.id);
			const db = (rig.store as unknown as { db: Database }).db;
			const card = () => db.query<{ decision_id: string; origin_kind: string; collaboration_request_id: string | null; activation_id: string | null }, []>(
				"SELECT decision_id, origin_kind, collaboration_request_id, activation_id FROM agent_tool_requests WHERE origin_kind = 'agent_collaboration'").all();
			await rig.waitUntil("B's card asked with the child queued and B settled", () => child() !== undefined && card().length === 1 &&
				parent()?.state === "waiting_owner" && rig.store.agentActivations(parent()!.id).every(x => x.quiesced));
			const [asked] = card();
			const request = parent()!, blockedActivation = rig.store.agentActivations(request.id).find(x => x.direction === "request")!;
			// Then: the card is the 294 collaboration card of that execution, linked to its request.
			expect(asked).toEqual({ decision_id: expect.any(String), origin_kind: "agent_collaboration", collaboration_request_id: request.id, activation_id: blockedActivation.id });
			expect(rig.store.getDecision(asked!.decision_id)).toMatchObject({ permission: false, status: "pending" });
			// And: main sends C an independent task queued after the child; then C becomes idle.
			await rig.owner("main", "Q07P_MAIN");
			const independent = () => rig.store.listAgentRequests("main").requests.find(r => r.targetConv === convC.id);
			await rig.waitUntil("independent request queued", () => independent() !== undefined);
			await rig.unpark("c");
			await rig.waitUntil("independent request completed and main settled", () => independent()?.state === "completed" &&
				rig.store.agentActivations(independent()!.id).some(x => x.direction === "reply" && x.quiesced));
			// Then: the dependent child never dispatched, and the held request and its card are unchanged.
			const childRequest = child()!;
			expect(rig.store.agentActivations(childRequest.id).map(x => [x.state, x.binding])).toEqual([["queued", null]]);
			expect(rig.store.getDecision(asked!.decision_id)?.status).toBe("pending");
			expect(parent()!.state).toBe("waiting_owner");
			// And: C's owner turn runs and does not consume the held child.
			const sessionC = await rig.sessionId(convC.id), cursor = rig.h.events.length;
			const ownerSettled = rig.h.waitForEvent("C owner turn settled", e => e.type === "agent_settled" && e.sessionId === sessionC && rig.h.events.indexOf(e) >= cursor, 120000);
			await rig.owner(convC.id, "Q07P_C_OWNER");
			await ownerSettled;
			await rig.settle();
			let rows = await rig.observations();
			expect(of(rows, "C", "Q07P_C_OWNER")).toHaveLength(1);
			expect(rig.store.agentActivations(childRequest.id).map(x => x.state)).toEqual(["queued"]);
			expect(starts(rows, "B", "permission")).toHaveLength(0);
			// When: the owner allows the card through the real answer route.
			const info = rig.service().get(asked!.decision_id);
			const proposal = rig.store.toolPermissions.requestByDecision(asked!.decision_id)!;
			const body = JSON.stringify({ expectedRevision: info.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: proposal.proposalDigest } } });
			const answered = await fetch(`${rig.server.url.origin}/api/decisions/${asked!.decision_id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body });
			expect(answered.status).toBe(200);
			// Then: B receives the stored outcome once in a new continuation, and the child is released and dispatched once.
			await rig.waitUntil("B consumed its permission continuation", () => rig.store.agentActivations(request.id).some(x => x.direction === "owner_answer" && x.state === "consumed" && x.quiesced), 60000);
			await rig.waitUntil("child dispatched after the answer", () => rig.store.agentActivations(childRequest.id).some(x => x.direction === "request" && x.state === "consumed"), 60000);
			const replay = await fetch(`${rig.server.url.origin}/api/decisions/${asked!.decision_id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body });
			expect(replay.status).toBe(200);
			await rig.settle();
			expect(rig.errors).toEqual([]);
			rows = await rig.observations();
			const continuations = rig.store.agentActivations(request.id).filter(x => x.direction === "owner_answer");
			expect(continuations).toHaveLength(1);
			expect(starts(rows, "B", "permission")).toHaveLength(1);
			expect(starts(rows, "C", "request").map(row => row.requestId)).toEqual([independent()!.id, childRequest.id]);
			const outcome = rig.store.collaborationPermissionOutcome(asked!.decision_id);
			expect(outcome).toMatchObject({ outcome: "allowed", collaborationRequestId: request.id, blockedActivationId: blockedActivation.id });
			const journal = rig.store.eventsAfter(convB.id, 0, -1).filter(e => e.type === "main.input" && record(e.data) && e.data.origin === "agent_tool_permission");
			expect(journal).toHaveLength(1);
			expect(rig.store.eventsAfter(convB.id, 0, -1).filter(e => e.type === "agent.collaboration.blocked")).toEqual([]);
			// And: 294 never ran the collaboration call itself (292 owns that continuation).
			expect(await Promise.all(rig.toolDeliveries)).toEqual([{ state: "collaboration_owned" }]);
			evidence("Q-07-tool-permission", { parent: request.id, blockedActivation: blockedActivation.id, child: childRequest.id, independent: independent()!.id,
				decision: asked!.decision_id, continuation: continuations[0]!.id, outcome: outcome?.outcome, deliveries: rig.toolDeliveries.length }, rig.h.home);
		} finally { await rig.stop(); }
	} finally {
		removeOwnedTemp(temp);
	}
}, 600000);

test("Q-07 a target agent the owner never messaged still gets its collaboration card; the held request waits while an independent request runs, and the owner's allow continues it once", async () => {
	const temp = mkdtempSync(join(tmpdir(), "q07n-engine-"));
	try {
		const rig = await gapsRig("q07n", undefined, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
		try {
			// Given: B is a managed agent with no grant and no owner message at all; C is busy with its own owner turn.
			const c = rig.define("C", []), b = rig.define("B", []);
			rig.store.toolPermissions.startManaged(b);
			const convB = rig.hub().createConversation("B", b), convC = rig.hub().createConversation("C", c);
			await rig.script({
				"C:Q07N_C_BUSY": [{ park: "c" }],
				"main:Q07N_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "task", text: "Open the page." } }],
				"B:request": [{ name: "zgw_aside", arguments: { operation: "open_owned", url: "https://example.com/" } }],
				"main:Q07N_MAIN": [{ name: "zgw_agent_request", arguments: { agentId: c, kind: "task", text: "Independent task." } }],
				"C:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "C DONE" } }],
				"B:permission": [{ text: "PERMISSION RECEIVED" }],
			});
			await rig.connect();
			await rig.owner(convC.id, "Q07N_C_BUSY");
			await rig.parked("c");
			// When: main asks B, and B calls zgw_aside, which it has no grant for.
			await rig.owner("main", "Q07N_START");
			const parent = () => rig.store.listAgentRequests("main").requests.find(r => r.targetConv === convB.id);
			const db = (rig.store as unknown as { db: Database }).db;
			const card = () => db.query<{ decision_id: string; origin_kind: string; origin_input_seq: number; collaboration_request_id: string | null; activation_id: string | null }, []>(
				"SELECT decision_id, origin_kind, origin_input_seq, collaboration_request_id, activation_id FROM agent_tool_requests").all();
			await rig.waitUntil("B's card asked and B settled", () => card().length === 1 && parent()?.state === "waiting_owner" &&
				rig.store.agentActivations(parent()!.id).every(x => x.quiesced));
			const [asked] = card();
			const request = parent()!, blockedActivation = rig.store.agentActivations(request.id).find(x => x.direction === "request")!;
			// Then: B never had an owner message, and its card is the collaboration card at that execution's input.
			expect(rig.store.lastSeq(convB.id, "message.user")).toBe(0);
			expect(asked).toEqual({ decision_id: expect.any(String), origin_kind: "agent_collaboration", origin_input_seq: blockedActivation.inputSeq,
				collaboration_request_id: request.id, activation_id: blockedActivation.id });
			expect(rig.store.getDecision(asked!.decision_id)).toMatchObject({ permission: false, status: "pending" });
			// And: an independent request from main to C runs to completion while B's request waits.
			await rig.owner("main", "Q07N_MAIN");
			const independent = () => rig.store.listAgentRequests("main").requests.find(r => r.targetConv === convC.id);
			await rig.waitUntil("independent request queued", () => independent() !== undefined);
			await rig.unpark("c");
			await rig.waitUntil("independent request completed and main settled", () => independent()?.state === "completed" &&
				rig.store.agentActivations(independent()!.id).some(x => x.direction === "reply" && x.quiesced));
			expect(parent()!.state).toBe("waiting_owner");
			expect(starts(await rig.observations(), "B", "permission")).toHaveLength(0);
			// When: the owner allows the card through the real answer route (and the same submission is replayed).
			const info = rig.service().get(asked!.decision_id);
			const proposal = rig.store.toolPermissions.requestByDecision(asked!.decision_id)!;
			const body = JSON.stringify({ expectedRevision: info.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: proposal.proposalDigest } } });
			const answered = await fetch(`${rig.server.url.origin}/api/decisions/${asked!.decision_id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body });
			expect(answered.status).toBe(200);
			await rig.waitUntil("B consumed its permission continuation", () => rig.store.agentActivations(request.id).some(x => x.direction === "owner_answer" && x.state === "consumed" && x.quiesced), 60000);
			const replay = await fetch(`${rig.server.url.origin}/api/decisions/${asked!.decision_id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body });
			expect(replay.status).toBe(200);
			await rig.settle();
			// Then: B received the stored outcome exactly once, nothing was refused, and 294 left the run to 292.
			expect(rig.errors).toEqual([]);
			const continuations = rig.store.agentActivations(request.id).filter(x => x.direction === "owner_answer");
			expect(continuations).toHaveLength(1);
			expect(starts(await rig.observations(), "B", "permission")).toHaveLength(1);
			expect(rig.store.collaborationPermissionOutcome(asked!.decision_id)).toMatchObject({ outcome: "allowed", originInputSeq: blockedActivation.inputSeq, collaborationRequestId: request.id });
			expect(rig.store.eventsAfter(convB.id, 0, -1).filter(e => e.type === "main.input" && record(e.data) && e.data.origin === "agent_tool_permission")).toHaveLength(1);
			expect(rig.store.eventsAfter(convB.id, 0, -1).filter(e => e.type === "agent.collaboration.blocked")).toEqual([]);
			expect(await Promise.all(rig.toolDeliveries)).toEqual([{ state: "collaboration_owned" }]);
			evidence("Q-07-no-owner-message", { parent: request.id, blockedActivation: blockedActivation.id, originInputSeq: asked!.origin_input_seq, independent: independent()!.id,
				decision: asked!.decision_id, continuation: continuations[0]!.id }, rig.h.home);
		} finally { await rig.stop(); }
	} finally {
		removeOwnedTemp(temp);
	}
}, 600000);

test("F4-1 in the reply run of a request the owner started, a 294 tool call becomes an owner card (never binding_missing), and the owner's allow runs it once and continues A once", async () => {
	const temp = mkdtempSync(join(tmpdir(), "f41-engine-"));
	try {
		const rig = await gapsRig("f41", undefined, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
		try {
			// Given: A is a managed agent the owner granted zgw_agent_request (a real 294 owner answer); A may ask B.
			const b = rig.define("B", []), a = rig.define("A", [b]);
			rig.store.toolPermissions.startManaged(a);
			const convA = rig.hub().createConversation("A", a);
			rig.hub().createConversation("B", b);
			const hello = rig.store.appendEvent(convA.id, "message.user", { text: "Q41F_A_HELLO" });
			const grant = rig.store.createAgentToolRequest({ agentId: a, convId: convA.id, originInputSeq: hello.seq, originKind: "user", durableSessionId: "f41-owner",
				logicalCallId: "agent-op:f41-grant", sourceToolCallId: "f41-grant", toolKey: { sourceKind: "extension", ownerId: "omo", originalName: "zgw_agent_request", registrationDigest: "0".repeat(64) },
				operation: "call", args: null, scope: null });
			rig.store.answerAgentToolDecision(grant.decisionId, { expectedRevision: rig.store.getDecision(grant.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: grant.proposalDigest } } }, { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" });
			await rig.script({
				"A:Q41F_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Which page?" } }, { text: "ASKED B" }],
				"B:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "B ANSWER" } }],
				"A:reply": [{ name: "zgw_aside", arguments: { operation: "open_owned", url: "https://example.com/" } }, { text: "A WAITING" }, { text: "A CONTINUED" }],
			});
			await rig.connect();
			// When: the owner asks A; A asks B, B answers, and A's reply run calls zgw_aside, which A's grant does not name.
			await rig.owner(convA.id, "Q41F_START");
			const ask = () => rig.store.listAgentRequests(convA.id).requests.find(r => r.requesterConv === convA.id);
			const replyRun = () => rig.store.agentActivations(ask()!.id).find(x => x.direction === "reply");
			await rig.waitUntil("A's reply run settled", () => ask()?.state === "completed" && replyRun()?.quiesced === true, 120000);
			const db = (rig.store as unknown as { db: Database }).db;
			const cards = db.query<{ decision_id: string; origin_kind: string; origin_input_seq: number; collaboration_request_id: string | null; activation_id: string | null }, [string, string]>(
				"SELECT decision_id, origin_kind, origin_input_seq, collaboration_request_id, activation_id FROM agent_tool_requests WHERE conv_id = ? AND decision_id <> ?").all(convA.id, grant.decisionId);
			let rows = await rig.observations();
			// Then: the root request has no parent, and A's held call has its owner card at the owner's message (before the fix the
			// engine reported permission_pending while the bridge refused the card as binding_missing, so no card existed).
			expect(ask()!.parentId).toBeNull();
			expect(cards).toEqual([{ decision_id: expect.any(String), origin_kind: "user", origin_input_seq: rig.store.lastSeq(convA.id, "message.user"),
				collaboration_request_id: null, activation_id: null }]);
			const [asked] = cards;
			expect(rig.store.getDecision(asked!.decision_id)).toMatchObject({ permission: false, status: "pending" });
			expect(of(rows, "A", "reply").map(row => [row.ordinal, row.toolResults.map(result => (JSON.parse(result) as { state?: unknown }).state)]))
				.toEqual([[0, []], [1, ["permission_pending"]]]);
			// When: the owner allows the card through the real answer route (and the same submission is replayed).
			const info = rig.service().get(asked!.decision_id);
			const proposal = rig.store.toolPermissions.requestByDecision(asked!.decision_id)!;
			const body = JSON.stringify({ expectedRevision: info.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: proposal.proposalDigest } } });
			const sessionA = await rig.sessionId(convA.id), cursor = rig.h.events.length;
			const continued = rig.h.waitForEvent("A continuation settled", e => e.type === "agent_settled" && e.sessionId === sessionA && rig.h.events.indexOf(e) >= cursor, 120000);
			const answered = await fetch(`${rig.server.url.origin}/api/decisions/${asked!.decision_id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body });
			expect(answered.status).toBe(200);
			expect(rig.toolDeliveries).toHaveLength(1);
			const delivered = await rig.toolDeliveries[0]!;
			await continued;
			const replay = await fetch(`${rig.server.url.origin}/api/decisions/${asked!.decision_id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body });
			expect(replay.status).toBe(200);
			await rig.settle();
			// Then: the stored call ran once in the owner's own work, A continued exactly once, and nothing was refused.
			expect(rig.errors).toEqual([]);
			expect(delivered).toEqual({ state: "resumed", continuationId: expect.any(String) });
			expect(rig.toolDeliveries).toHaveLength(1);
			rows = await rig.observations();
			expect(of(rows, "A", "reply").map(row => row.ordinal)).toEqual([0, 1, 2]);
			expect(rig.store.collaborationPermissionOutcome(asked!.decision_id)).toBeNull();
			expect(rig.store.eventsAfter(convA.id, 0, -1).filter(e => e.type === "agent.collaboration.blocked")).toEqual([]);
			evidence("F4-1-root-reply-owner-card", { ask: ask()!.id, replyRun: replyRun()!.id, decision: asked!.decision_id, originInputSeq: asked!.origin_input_seq, delivered: delivered.state }, rig.h.home);
		} finally { await rig.stop(); }
	} finally {
		removeOwnedTemp(temp);
	}
}, 600000);

// Plan agent-isolation-review-20261114 todo 23 (Q1, operator decision "park, then resume on allow"): the owner's own message to B while B's peer
// request waits on a 294 card is answered normally; the request is parked, not ended, and the owner's later allow resumes it exactly once.
type Rig = Awaited<ReturnType<typeof gapsRig>>;
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;

/** Todo 23: main asks managed agent B (no grants); B calls zgw_aside, which needs the owner's 294 card; B settles with main's request held. */
async function heldOnCard(label: string, script: Parameters<Rig["script"]>[0]) {
	const temp = mkdtempSync(join(tmpdir(), `${label}-engine-`));
	let rig: Rig;
	try { rig = await gapsRig(label, undefined, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true }); }
	catch (error) { removeOwnedTemp(temp); throw error; }
	const b = rig.define("B", []);
	rig.store.toolPermissions.startManaged(b);
	const convB = rig.hub().createConversation("B", b);
	await rig.script({
		"main:Q23_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "task", text: "Open the page." } }],
		"B:request": [{ name: "zgw_aside", arguments: { operation: "open_owned", url: "https://example.com/" } }],
		"main:reply": [{ text: "MAIN GOT IT" }],
		...script,
	});
	await rig.connect();
	await rig.owner("main", "Q23_START");
	const parent = () => rig.store.listAgentRequests("main").requests.find(r => r.targetConv === convB.id);
	const db = (rig.store as unknown as { db: Database }).db;
	const card = () => db.query<{ decision_id: string }, []>("SELECT decision_id FROM agent_tool_requests WHERE origin_kind = 'agent_collaboration'").all();
	await rig.waitUntil("B's card asked and B settled", () => card().length === 1 && parent()?.state === "waiting_owner" &&
		rig.store.agentActivations(parent()!.id).every(x => x.quiesced));
	const request = parent()!, decisionId = card()[0]!.decision_id;
	/** The owner writes to B; resolves when that turn settled. */
	const ownerTurn = async (token: string) => {
		const sessionB = await rig.sessionId(convB.id), cursor = rig.h.events.length;
		const settled = rig.h.waitForEvent(`B ${token} settled`, e => e.type === "agent_settled" && e.sessionId === sessionB && rig.h.events.indexOf(e) >= cursor, 120000);
		await rig.owner(convB.id, token);
		await settled;
		await rig.settle();
	};
	const replies = () => rig.store.agentActivations(request.id).filter(x => x.direction === "reply");
	return { rig, b, convB, request, decisionId, ownerTurn, replies, stop: async () => { try { await rig.stop(); } finally { removeOwnedTemp(temp); } } };
}

test("T23-P an owner message to the held agent parks its peer request; the later allow resumes it once after the owner's turn and the requester gets the result", async () => {
	const w = await heldOnCard("t23p", {
		"B:Q23P_OWNER": [{ text: "OWNER TURN OK" }],
		"B:permission": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "T23P B DONE AFTER THE ANSWER" } }, { text: "B FINISHED" }],
	});
	try {
		const { rig, convB, request, decisionId } = w;
		// When: the owner writes to B before answering the card; the owner's turn runs and settles.
		await w.ownerTurn("Q23P_OWNER");
		const afterOwner = { state: rig.store.getAgentRequest(request.id)?.state, card: rig.store.getDecision(decisionId)?.status };
		// And: the owner then allows the card through the real answer route (the same submission is replayed).
		const info = rig.service().get(decisionId);
		const proposal = rig.store.toolPermissions.requestByDecision(decisionId)!;
		const body = JSON.stringify({ expectedRevision: info.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { toolGrant: { choice: "allow", proposalDigest: proposal.proposalDigest } } });
		const answered = await fetch(`${rig.server.url.origin}/api/decisions/${decisionId}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body });
		const replay = await fetch(`${rig.server.url.origin}/api/decisions/${decisionId}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body });
		let resumed = true;
		try { await rig.waitUntil("the parked request resumed once and its result reached main", () => rig.store.getAgentRequest(request.id)?.state === "completed" &&
			w.replies().some(x => x.quiesced), 120000); }
		catch { resumed = false; }
		await rig.settle();
		const rows = await rig.observations();
		const row = { afterOwner, answered: answered.status, replay: replay.status, resumed, final: rig.store.getAgentRequest(request.id)?.state,
			ownerTurns: of(rows, "B", "Q23P_OWNER").length, permissionStarts: starts(rows, "B", "permission").length,
			continuations: rig.store.agentActivations(request.id).filter(x => x.direction === "owner_answer").map(x => x.state),
			blocked: rig.store.eventsAfter(convB.id, 0, -1).filter(e => e.type === "agent.collaboration.blocked").map(e => record(e.data) ? e.data.code : null),
			next: rig.store.nextAgentInput(convB.id)?.activation.id ?? null };
		evidence("T23-P-park-resume", row, rig.h.home);
		// Then: the owner's turn ran once; the request was not ended by it; the allow resumed it once after that turn; nothing waits behind it.
		expect([answered.status, replay.status]).toEqual([200, 200]);
		expect(row.ownerTurns).toBe(1);
		expect(afterOwner).toEqual({ state: "waiting_owner", card: "pending" });
		expect([resumed, row.final, row.permissionStarts]).toEqual([true, "completed", 1]);
		expect(row.continuations).toEqual(["consumed"]);
		expect([row.blocked, row.next]).toEqual([[], null]);
		expect(starts(rows, "main", "reply")).toHaveLength(1);
		expect(rig.errors).toEqual([]);
	} finally { await w.stop(); }
}, 600000);

test("T23-S the owner's Stop on the agent ends its parked request, closes the request's card, and the requester's reply turn runs once", async () => {
	const w = await heldOnCard("t23s", { "B:Q23S_OWNER": [{ text: "OWNER TURN OK" }] });
	try {
		const { rig, convB, request, decisionId } = w;
		await w.ownerTurn("Q23S_OWNER");
		// When: the owner presses Stop on B while main's request is parked on its card.
		await rig.hub().interrupt(convB.id);
		await rig.waitUntil("main's reply turn ran", () => w.replies().some(x => x.quiesced), 60000);
		await rig.settle();
		const rows = await rig.observations();
		const row = { request: rig.store.getAgentRequest(request.id)?.state, card: rig.store.getDecision(decisionId)?.status,
			replies: w.replies().map(x => [x.state, x.quiesced]), mainReplyStarts: starts(rows, "main", "reply").length, permissionStarts: starts(rows, "B", "permission").length };
		evidence("T23-S-stop", row, rig.h.home);
		// Then: the request ended once with the card closed; main's model got exactly one reply turn; B never continued the tool call.
		expect(row).toEqual({ request: "interrupted", card: "closed", replies: [["consumed", true]], mainReplyStarts: 1, permissionStarts: 0 });
		expect(rig.errors).toEqual([]);
	} finally { await w.stop(); }
}, 600000);

test("T23-R revoke-all while the request is parked ends it and tells the requester once, with no route-level wake", async () => {
	const w = await heldOnCard("t23r", { "B:Q23R_OWNER": [{ text: "OWNER TURN OK" }] });
	try {
		const { rig, b, request, decisionId } = w;
		await w.ownerTurn("Q23R_OWNER");
		const mark = rig.store.eventsAfter("main", 0, -1).at(-1)?.seq ?? 0;
		// When: revoke-all exactly as the owner route runs it (ledger.revokeAll, then the inbox refresh); nothing else wakes the requester.
		rig.store.toolPermissions.revokeAll(b, { operationId: crypto.randomUUID(), expectedPolicyRevision: rig.store.toolPermissions.policyGrants(b).view.policyRevision }, OWNER);
		rig.service().refresh();
		await rig.waitUntil("main's reply was taken up", () => w.replies().some(x => x.quiesced), 60000);
		await rig.settle();
		const main = rig.store.eventsAfter("main", mark, -1);
		const row = { request: rig.store.getAgentRequest(request.id)?.state, card: rig.store.getDecision(decisionId)?.status,
			finalReplies: main.filter(e => e.type === "agent.collaboration.final_reply").length, notices: main.filter(e => e.type === "notice").length, replies: w.replies().length };
		evidence("T23-R-revoke-all", row, rig.h.home);
		// Then: the request ended at the revoke; main got one final reply and one notice; its reply did not wait for any other event.
		expect(row).toEqual({ request: "interrupted", card: "closed", finalReplies: 1, notices: 1, replies: 1 });
		expect(rig.errors).toEqual([]);
	} finally { await w.stop(); }
}, 600000);
