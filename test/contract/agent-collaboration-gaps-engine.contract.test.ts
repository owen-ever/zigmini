import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentContentFiles } from "../../src/agent/file-core.ts";
import { CollaborationAdmission } from "../../src/agent/collaboration-admission.ts";
import { gapsRig, record, type Observation } from "../fixtures/agent-collaboration-gaps-rig.ts";

const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const question = { waitForAnswer: true, questions: [{ header: "Detail", question: "Which detail?", multiSelect: false, options: [{ label: "Short" }, { label: "Long" }] }] };
const evidence = (name: string, value: unknown, home: string) => console.log(`GAPS_EVIDENCE ${name} ${JSON.stringify(value).replaceAll(home, "<fixture>")}`);
const of = (rows: readonly Observation[], actor: string, phase: string) => rows.filter(row => row.actor === actor && row.phase === phase);
const starts = (rows: readonly Observation[], actor: string, phase: string) => of(rows, actor, phase).filter(row => row.ordinal === 0);
const json = (text: string | undefined): Record<string, unknown> => {
	const value: unknown = JSON.parse(text ?? "null");
	if (!record(value)) throw new TypeError(`tool_result_not_object:${text}`);
	return value;
};

test("Q-01 main stages a brief to A, A seals outputs/answer.txt with result DONE, and main reads the sealed bytes", async () => {
	const rig = await gapsRig("q01");
	try {
		// Given: a staged brief in main's work folder and agent A without targets.
		const a = rig.define("A", []);
		const convA = rig.hub().createConversation("A", a);
		const input = Buffer.from("INPUT_292\r\n"), output = "OUTPUT_292";
		writeFileSync(join(rig.h.workDir, "brief.txt"), input);
		await rig.script({
			"main:Q01_START": [{ name: "zgw_agent_files", arguments: { operation: "stage", agentId: a, path: "brief.txt" } },
				{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Summarize the brief.", files: ["$staged"] } }],
			"A:request": [{ name: "zgw_agent_files", arguments: { operation: "read", requestId: "$requestId", artifactId: "$file0" } },
				{ name: "write", arguments: { path: "outputs/answer.txt", content: output } },
				{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "DONE", outputs: ["outputs/answer.txt"] } }],
			"main:reply": [{ name: "zgw_agent_files", arguments: { operation: "read", requestId: "$requestId", artifactId: "$manifest0" } }],
		});
		await rig.connect();
		// When: the owner starts main once and the whole exchange settles.
		await rig.owner("main", "Q01_START");
		await rig.waitUntil("main consumed and settled A's reply", () => {
			const [request] = rig.store.listAgentRequests("main").requests;
			return request?.state === "completed" && rig.store.agentActivations(request.id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced);
		});
		await rig.settle();
		expect(rig.errors).toEqual([]);
		// Then: A read INPUT_292, the result is DONE with the sealed OUTPUT_292, and main read those exact bytes.
		const [request] = rig.store.listAgentRequests("main").requests;
		if (!request?.resultId) throw new TypeError("q01_result_missing");
		const result = rig.store.agentResult(request.resultId)!;
		expect([result.text, result.outcome, result.manifest.length]).toEqual(["DONE", "completed", 1]);
		const artifact = result.manifest[0]!;
		expect(artifact.sha256).toBe(sha(output));
		using core = new AgentContentFiles(rig.files.root);
		expect(core.read([".collaboration", "artifacts", artifact.sealedName]).toString()).toBe(output);
		expect(rig.store.agentArtifact(request.payload.files[0]!)?.sha256).toBe(sha(input));
		const rows = await rig.observations();
		const sourceRead = json(of(rows, "A", "request").find(row => row.ordinal === 1)?.toolResults[0]);
		expect([sourceRead.sha256, sourceRead.preview]).toEqual([sha(input), input.toString()]);
		const outputRead = json(of(rows, "main", "reply").find(row => row.ordinal === 1)?.toolResults[0]);
		expect([outputRead.sha256, outputRead.preview, outputRead.artifactId]).toEqual([sha(output), output, artifact.id]);
		// And: one native input per activation, delegated trust only, and no owner message besides the start.
		const activations = rig.store.agentActivations(request.id);
		expect(activations.map(x => `${x.direction}:${x.state}`).sort()).toEqual(["reply:consumed", "request:consumed"]);
		for (const activation of activations) {
			const journal = rig.store.eventsAfter(activation.targetConv, 0, -1).filter(e => e.type === "main.input" && record(e.data) && e.data.input_id === activation.inputId);
			expect(journal).toHaveLength(1);
		}
		expect(of(rows, "main", "reply").filter(row => row.ordinal === 0)).toHaveLength(1);
		expect(rig.store.eventsAfter(convA.id, 0, -1).filter(e => e.type === "message.user")).toHaveLength(0);
		expect(rig.store.eventsAfter("main", 0, -1).filter(e => e.type === "message.user")).toHaveLength(1);
		expect([convA.id, "main"].flatMap(conv => rig.store.eventsAfter(conv, 0, -1).filter(e => e.type === "message.collaboration"))
			.every(e => record(e.data) && e.data.trust === "delegated")).toBe(true);
		evidence("Q-01", { requestId: request.id, result: { text: result.text, sha256: artifact.sha256 }, sourceRead, outputRead,
			activations: activations.map(x => ({ direction: x.direction, inputId: x.inputId, state: x.state })) }, rig.h.home);
	} finally { await rig.stop(); }
}, 300000);

test("Q-01 a peer's first call that reaches HTTP before the Hub handles its consumption frame is still admitted", async () => {
	const answered = Promise.withResolvers<number>();
	let holding = false, released = false;
	const rig = await gapsRig("q01r", undefined, {
		holdFrame: event => {
			if (released || holding || event.type !== "message_end" || !JSON.stringify(event).includes("ZGW_COLLABORATION_INPUT ")) return undefined;
			holding = true;
			return answered.promise.then(() => { released = true; });
		},
		afterIngress: status => { if (holding) answered.resolve(status); },
	});
	try {
		// Given: A's consumption frame is held from the Hub until A's first HTTP call has been answered.
		const a = rig.define("A", []);
		rig.hub().createConversation("A", a);
		await rig.script({
			"main:Q01R_START": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Answer at once." } }],
			"A:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "RACE OK" } }],
		});
		await rig.connect();
		// When: main asks A and A submits its result as its very first call.
		await rig.owner("main", "Q01R_START");
		expect(await answered.promise).toBe(202);
		await rig.waitUntil("main consumed A's reply", () => {
			const [request] = rig.store.listAgentRequests("main").requests;
			return request !== undefined && rig.store.agentActivations(request.id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced);
		});
		await rig.settle();
		expect(rig.errors).toEqual([]);
		// Then: the authenticated native consumption admitted the call; the result committed once and reached main once.
		const [request] = rig.store.listAgentRequests("main").requests;
		expect(request?.state).toBe("completed");
		expect(rig.store.agentResult(request!.resultId!)?.text).toBe("RACE OK");
		const activation = rig.store.agentActivations(request!.id).find(x => x.direction === "request")!;
		const consumed = rig.store.eventsAfter(activation.targetConv, 0, -1).filter(e => e.type === "main.input.consumed" && record(e.data) && e.data.input_id === activation.inputId);
		expect(consumed).toHaveLength(1);
		const rows = await rig.observations();
		expect(of(rows, "A", "request").find(row => row.ordinal === 1)?.toolResults.join("")).not.toMatch(/collaboration_http_/);
		expect(starts(rows, "main", "reply")).toHaveLength(1);
		evidence("Q-01-early-call", { requestId: request!.id, firstCallStatus: 202, consumedEvents: consumed.length }, rig.h.home);
	} finally { answered.resolve(0); await rig.stop(); }
}, 300000);

test("Q-07 a child request under an open owner question stays blocked while an independent request runs, until the owner answers", async () => {
	const rig = await gapsRig("q07q");
	try {
		// Given: A may ask B, B may ask C; C is busy with its own owner turn.
		const c = rig.define("C", []), b = rig.define("B", [c]), a = rig.define("A", [b]);
		const convA = rig.hub().createConversation("A", a), convB = rig.hub().createConversation("B", b), convC = rig.hub().createConversation("C", c);
		await rig.script({
			"C:Q07_C_BUSY": [{ park: "c" }],
			"A:Q07_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Parent question." } }],
			"B:request": [{ name: "zgw_agent_request", arguments: { agentId: c, kind: "question", text: "Dependent child." } },
				{ name: "ask_user_question", arguments: question }],
			"main:Q07_MAIN": [{ name: "zgw_agent_request", arguments: { agentId: c, kind: "task", text: "Independent task." } }],
			"C:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "C DONE" } }],
			"C:Q07_C_OWNER": [{ text: "OWNER TURN OK" }],
		});
		await rig.connect();
		await rig.owner(convC.id, "Q07_C_BUSY");
		await rig.parked("c");
		// When: B queues a child to C and then asks the owner a required question.
		await rig.owner(convA.id, "Q07_START");
		const parent = () => rig.store.listAgentRequests(convA.id).requests.find(r => r.requesterConv === convA.id);
		const child = () => rig.store.listAgentRequests(convB.id).requests.find(r => r.requesterConv === convB.id);
		await rig.waitUntil("B's question released with the child queued", () => child() !== undefined &&
			rig.store["allDecisions"](`conv:${convB.id}`).some(d => d.method === "question" && d.reason === "main_released"));
		const decision = rig.store["allDecisions"](`conv:${convB.id}`).find(d => d.method === "question")!;
		const blockedState = parent()!.state;
		// And: main sends C an independent task queued after the child; then C becomes idle.
		await rig.owner("main", "Q07_MAIN");
		const independent = () => rig.store.listAgentRequests("main").requests.find(r => r.targetConv === convC.id);
		await rig.waitUntil("independent request queued", () => independent() !== undefined);
		await rig.unpark("c");
		await rig.waitUntil("independent request completed and main settled", () => independent()?.state === "completed" &&
			rig.store.agentActivations(independent()!.id).some(x => x.direction === "reply" && x.quiesced));
		// Then: the dependent child never dispatched, and the parent's blocked state and question are unchanged.
		const childRequest = child()!;
		expect(childRequest.state).toBe("queued");
		expect(rig.store.agentActivations(childRequest.id).map(x => [x.state, x.binding])).toEqual([["queued", null]]);
		expect(rig.store.getDecision(decision.id)?.status).toBe("pending");
		expect(parent()!.state).toBe(blockedState);
		expect(["waiting_owner", "waiting_peer"]).toContain(blockedState);
		let rows = await rig.observations();
		expect(starts(rows, "C", "request").map(row => row.requestId)).toEqual([independent()!.id]);
		// And: C's owner keeps the turn authority: an owner turn runs and does not consume the blocked child.
		const sessionC = await rig.sessionId(convC.id), cursor = rig.h.events.length;
		const ownerSettled = rig.h.waitForEvent("C owner turn settled", e => e.type === "agent_settled" && e.sessionId === sessionC && rig.h.events.indexOf(e) >= cursor, 120000);
		await rig.owner(convC.id, "Q07_C_OWNER");
		await ownerSettled;
		await rig.settle();
		rows = await rig.observations();
		expect(of(rows, "C", "Q07_C_OWNER")).toHaveLength(1);
		expect(rig.store.agentBinding(convC.id)?.activationId).toBeNull();
		expect(rig.store.agentActivations(childRequest.id).map(x => x.state)).toEqual(["queued"]);
		expect(rig.store.getDecision(decision.id)?.status).toBe("pending");
		// And: only the owner's real answer releases the child, which then dispatches once.
		const info = rig.service().get(decision.id);
		const questionId = (info.payload as { questions: { id: string }[] }).questions[0]!.id;
		const answered = await fetch(`${rig.server.url.origin}/api/decisions/${decision.id}/answer`, { method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: info.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { answers: { [questionId]: { selected: ["Short"] } } } }) });
		expect(answered.status).toBe(200);
		await rig.waitUntil("child dispatched after the answer", () => rig.store.agentActivations(childRequest.id).some(x => x.direction === "request" && x.state === "consumed"), 60000);
		await rig.settle();
		expect(rig.errors).toEqual([]);
		expect(starts(await rig.observations(), "C", "request").map(row => row.requestId)).toEqual([independent()!.id, childRequest.id]);
		evidence("Q-07-question", { parent: parent()!.id, blockedState, child: childRequest.id, independent: independent()!.id, decision: decision.id }, rig.h.home);
	} finally { await rig.stop(); }
}, 300000);

for (const restart of [false, true]) test(`Q-06 an owner's answer given while the asking turn still runs reaches the peer once, and the requester gets its result once${restart ? ", across a gateway restart" : ""}`, async () => {
	// Bug 454: B's history read, which proves the asking input was consumed, returns only after the owner's answer (never to a gateway that died).
	let asking: unknown, held = true;
	const answered = Promise.withResolvers<void>();
	const rig = await gapsRig(restart ? "q06r" : "q06e", async (call, forward) => {
		if (call.type === "prompt" && typeof call.params.message === "string" && call.params.message.startsWith("ZGW_COLLABORATION_INPUT ")) asking ??= call.params.sessionId;
		if (held && call.type === "get_entries" && asking !== undefined && call.params.sessionId === asking) await answered.promise;
		return forward();
	});
	try {
		// Given: B asked the owner a required question for A's request, and B's model still works in that same turn.
		const b = rig.define("B", []), a = rig.define("A", [b]);
		const convA = rig.hub().createConversation("A", a), convB = rig.hub().createConversation("B", b);
		await rig.script({
			"A:Q06_EARLY": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Which detail does the owner want?" } }],
			"B:request": [{ name: "ask_user_question", arguments: question }, { park: "asking" }],
			"B:answer": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "THE OWNER CHOSE" } }],
		});
		await rig.connect();
		await rig.owner(convA.id, "Q06_EARLY");
		await rig.parked("asking");
		const request = () => rig.store.listAgentRequests(convA.id).requests[0]!;
		const decision = rig.store["allDecisions"](`conv:${convB.id}`).find(d => d.method === "question")!;
		expect([request().state, decision.reason]).toEqual(["waiting_owner", "main_released"]);
		// When: the owner's one answer is submitted (and submitted again), then the history read returns and the asking turn ends.
		const info = rig.service().get(decision.id);
		const questionId = (info.payload as { questions: { id: string }[] }).questions[0]!.id;
		const body = JSON.stringify({ expectedRevision: info.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { answers: { [questionId]: { selected: ["Short"] } } } });
		const submit = async () => (await fetch(`${rig.server.url.origin}/api/decisions/${decision.id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body })).status;
		expect(await submit()).toBe(200);
		expect(rig.store.eventsAfter(convB.id, 0, -1).filter(e => e.type === "main.input.consumed")).toEqual([]);
		held = false;
		if (restart) {
			await rig.crash();
			rig.rebuild();
			await rig.connect();
		} else answered.resolve();
		expect(await submit()).toBe(200);
		await rig.unpark("asking");
		await rig.waitUntil("A settled on B's final reply", () => rig.store.agentActivations(request().id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced));
		await rig.settle();
		// Then: B got the answer in one continuation and submitted one result, and A was told once.
		const rows = await rig.observations(), activations = rig.store.agentActivations(request().id);
		expect(request().state).toBe("completed");
		expect(rig.store.agentResult(request().resultId!)?.text).toBe("THE OWNER CHOSE");
		expect(activations.filter(x => x.direction === "owner_answer").map(x => [x.state, x.quiesced])).toEqual([["consumed", true]]);
		expect([starts(rows, "B", "answer").length, starts(rows, "A", "reply").length]).toEqual([1, 1]);
		expect(rig.store.getDecision(decision.id)?.status).toBe("delivered");
		expect(rig.errors).toEqual([]);
		evidence("Q-06-early-answer", { restart, requestId: request().id, state: request().state, decision: decision.id }, rig.h.home);
	} finally { answered.resolve(); await rig.stop(); }
}, 300000);

test("Q-07 a child request under a security-held artifact read stays blocked while an independent request runs", async () => {
	const rig = await gapsRig("q07h");
	try {
		// Given: A may ask B; B may ask C and D; D is busy with its own owner turn.
		const d = rig.define("D", []), c = rig.define("C", []), b = rig.define("B", [c, d]), a = rig.define("A", [b]);
		const convA = rig.hub().createConversation("A", a), convB = rig.hub().createConversation("B", b);
		rig.hub().createConversation("C", c);
		const convD = rig.hub().createConversation("D", d);
		await rig.script({
			"D:Q07H_D_BUSY": [{ park: "d" }],
			"A:Q07H_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Parent question." } }],
			"B:request": [{ name: "zgw_agent_request", arguments: { agentId: c, kind: "question", text: "Produce evidence." } }],
			"C:request": [{ name: "write", arguments: { path: "outputs/evidence.txt", content: "EVIDENCE_292" } },
				{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "Evidence ready.", outputs: ["outputs/evidence.txt"] } }],
			"B:reply": [{ name: "zgw_agent_files", arguments: { operation: "read", requestId: "$requestId", artifactId: "$manifest0" } },
				{ name: "zgw_agent_request", arguments: { agentId: d, kind: "question", text: "Dependent on the held evidence." } }],
			"main:Q07H_MAIN": [{ name: "zgw_agent_request", arguments: { agentId: d, kind: "task", text: "Independent task." } }],
			"D:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "D DONE" } }],
			"D:Q07H_D_OWNER": [{ text: "OWNER TURN OK" }],
		});
		await rig.connect();
		await rig.owner(convD.id, "Q07H_D_BUSY");
		await rig.parked("d");
		// When: B reads C's sealed evidence and queues a dependent child to busy D.
		await rig.owner(convA.id, "Q07H_START");
		const parent = () => rig.store.listAgentRequests(convA.id).requests.find(r => r.requesterConv === convA.id);
		const children = () => rig.store.listAgentRequests(convB.id).requests.filter(r => r.requesterConv === convB.id);
		await rig.waitUntil("B's reply turn queued the dependent child and settled", () => children().length === 2 &&
			children().some(r => r.targetConv !== convD.id && rig.store.agentActivations(r.id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced)));
		const evidenceRequest = children().find(r => r.targetConv !== convD.id)!, dependent = children().find(r => r.targetConv === convD.id)!;
		// And: the owner's security review holds that read (the Store's hold API; no production adapter creates holds yet).
		const reader = rig.store.eventsAfter(convB.id, 0, -1).find(e => e.type === "agent.collaboration.reader");
		if (!reader || !record(reader.data) || typeof reader.data.readId !== "string") throw new TypeError("q07h_reader_missing");
		const replyActivation = rig.store.agentActivations(evidenceRequest.id).find(x => x.direction === "reply")!;
		const artifactId = rig.store.agentResult(evidenceRequest.resultId!)!.manifest[0]!.id;
		const hold = rig.store.createArtifactSecurityHold({ readOperationId: reader.data.readId, originInputSeq: replyActivation.inputSeq!, ownerPrincipalRef: "owner:q07",
			representation: { sha256: sha("EVIDENCE_292"), revision: 1, view: "text", range: { start: 0, end: 12 }, coverageDigest: "coverage:q07", scanRevision: "scan:q07" },
			readArguments: { requestId: evidenceRequest.id, artifactId, view: "text" } },
		replyActivation.binding!, new CollaborationAdmission(rig.store, rig.files).gate(parent()));
		const heldState = parent()!.state;
		expect(heldState).toBe("waiting_owner");
		// And: main sends D an independent task queued after the child; then D becomes idle.
		await rig.owner("main", "Q07H_MAIN");
		const independent = () => rig.store.listAgentRequests("main").requests.find(r => r.targetConv === convD.id);
		await rig.waitUntil("independent request queued", () => independent() !== undefined);
		await rig.unpark("d");
		await rig.waitUntil("independent request completed and main settled", () => independent()?.state === "completed" &&
			rig.store.agentActivations(independent()!.id).some(x => x.direction === "reply" && x.quiesced));
		// Then: the dependent child never dispatched; the hold, its decision and the parent state are unchanged.
		expect(rig.store.getAgentRequest(dependent.id)?.state).toBe("queued");
		expect(rig.store.agentActivations(dependent.id).map(x => [x.state, x.binding])).toEqual([["queued", null]]);
		expect(rig.store.artifactSecurityHold(hold.id)?.state).toBe("pending");
		expect(rig.store.getDecision(hold.decisionId)?.status).toBe("pending");
		expect(parent()!.state).toBe(heldState);
		// And: D's owner turn still runs and does not consume the blocked child.
		const sessionD = await rig.sessionId(convD.id), cursor = rig.h.events.length;
		const ownerSettled = rig.h.waitForEvent("D owner turn settled", e => e.type === "agent_settled" && e.sessionId === sessionD && rig.h.events.indexOf(e) >= cursor, 120000);
		await rig.owner(convD.id, "Q07H_D_OWNER");
		await ownerSettled;
		await rig.settle();
		expect(rig.errors).toEqual([]);
		const rows = await rig.observations();
		expect(of(rows, "D", "Q07H_D_OWNER")).toHaveLength(1);
		expect(starts(rows, "D", "request").map(row => row.requestId)).toEqual([independent()!.id]);
		expect(rig.store.agentBinding(convD.id)?.activationId).toBeNull();
		expect(rig.store.agentActivations(dependent.id).map(x => x.state)).toEqual(["queued"]);
		evidence("Q-07-security-hold", { parent: parent()!.id, heldState, hold: hold.id, dependent: dependent.id, independent: independent()!.id }, rig.h.home);
	} finally { await rig.stop(); }
}, 300000);

test("Q-13 a definition reload between the applied-SHA handshake and bind dispatches nothing and records version_conflict; the applied SHA is kept afterwards", async () => {
	let race: { readonly target: string; readonly reload: () => Promise<void> } | undefined;
	const bindErrors: string[] = [];
	const rig = await gapsRig("q13h", async (call, forward) => {
		const data = call.params.data;
		if (call.type === "extension_request" && call.params.name === "zgw.agent_collaboration_bind" && race && record(data) &&
			record(data.binding) && data.binding.convId === race.target && data.binding.activationId !== null) {
			const armed = race; race = undefined;
			await armed.reload();
			try { return await forward(); }
			catch (error) { bindErrors.push(error instanceof Error ? error.message : String(error)); throw error; }
		}
		return forward();
	});
	try {
		// Given: A may ask B; B's open session applied revision 1.
		const b = rig.define("B", []), a = rig.define("A", [b]);
		const convA = rig.hub().createConversation("A", a), convB = rig.hub().createConversation("B", b);
		await rig.script({
			"A:Q13_FIRST": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "First question." } }],
			"A:Q13_SECOND": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Second question." } }],
			"A:Q13_THIRD": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Third question." } }],
			"B:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "B ANSWER" } }],
		});
		await rig.connect();
		const requests = () => rig.store.listAgentRequests(convA.id).requests.filter(r => r.requesterConv === convA.id);
		// When: between the runtime handshake and the bind, B's definition changes and the native runtime reloads.
		race = { target: convB.id, reload: async () => {
			rig.redefine(b, "B", [], 2);
			await rig.native("reload", { sessionId: await rig.sessionId(convB.id) });
		} };
		await rig.owner(convA.id, "Q13_FIRST");
		await rig.waitUntil("first dispatch refused", () => requests().length === 1 && bindErrors.length === 1 &&
			rig.store.eventsAfter(convB.id, 0, -1).some(e => e.type === "agent.collaboration.blocked" || e.type === "agent.collaboration.rejected"));
		await rig.settle();
		// Then: nothing reached B and the request records version_conflict instead of waiting to run on the new definition.
		const first = requests()[0]!;
		expect(bindErrors[0]).toContain("version_conflict");
		expect(rig.store.getAgentRequest(first.id)?.state).toBe("version_conflict");
		expect(rig.store.agentActivations(first.id).filter(x => x.direction === "request").map(x => [x.state, x.binding])).toEqual([["rejected", null]]);
		// A, the requester, is told of the version_conflict once.
		expect(rig.store.agentActivations(first.id).filter(x => x.direction === "reply").map(x => x.targetConv)).toEqual([convA.id]);
		const sessionB = await rig.sessionId(convB.id);
		expect(rig.prompts.filter(p => p.sessionId === sessionB && p.collaboration)).toHaveLength(0);
		expect(of(await rig.observations(), "B", "request")).toHaveLength(0);
		// And: a new request dispatches on the actually applied revision 2 and records that SHA.
		const applied = async () => {
			const warnings: unknown = await rig.native("extension_request", { sessionId: await rig.sessionId(convB.id), name: "zgw.agent_warnings" });
			return record(warnings) ? warnings.appliedSha : undefined;
		};
		const revision2 = rig.appliedSha(b);
		expect(await applied()).toBe(revision2);
		// An owner message during the reply's bind takes the reply out (bug 757); this test is about the definition.
		await rig.waitUntil("the refusal reached A", () => rig.store.agentActivations(first.id).some(x => x.direction === "reply" && x.quiesced));
		await rig.owner(convA.id, "Q13_SECOND");
		await rig.waitUntil("second request completed", () => requests().some(r => r.payload.text === "Second question." && r.state === "completed" &&
			rig.store.agentActivations(r.id).some(x => x.direction === "reply" && x.quiesced)));
		const second = requests().find(r => r.payload.text === "Second question.")!;
		expect(rig.store.agentActivations(second.id).find(x => x.direction === "request")?.binding?.definitionSha).toBe(revision2);
		// And: a later file edit without a native reload keeps recording the applied revision 2, not the new file SHA.
		rig.redefine(b, "B", [], 3);
		expect(rig.appliedSha(b)).not.toBe(revision2);
		await rig.owner(convA.id, "Q13_THIRD");
		await rig.waitUntil("third request completed", () => requests().some(r => r.payload.text === "Third question." && r.state === "completed" &&
			rig.store.agentActivations(r.id).some(x => x.direction === "reply" && x.quiesced)));
		await rig.settle();
		expect(rig.errors).toEqual([]);
		const third = requests().find(r => r.payload.text === "Third question.")!;
		expect(rig.store.agentActivations(third.id).find(x => x.direction === "request")?.binding?.definitionSha).toBe(revision2);
		expect(await applied()).toBe(revision2);
		expect(rig.store.getAgentRequest(first.id)?.state).toBe("version_conflict");
		evidence("Q-13-handshake", { first: first.id, bindError: bindErrors[0], second: second.id, third: third.id, appliedSha: revision2 }, rig.h.home);
	} finally { await rig.stop(); }
}, 300000);

test("Q-13 a cold restore that reapplies a different definition never continues the waiting request and records version_conflict", async () => {
	const rig = await gapsRig("q13c");
	try {
		// Given: A asks B; B's revision-1 execution waits on a required owner question.
		const b = rig.define("B", []), a = rig.define("A", [b]);
		const convA = rig.hub().createConversation("A", a), convB = rig.hub().createConversation("B", b);
		await rig.script({
			"A:Q13C_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Needs the owner." } }],
			"B:request": [{ name: "ask_user_question", arguments: question }],
			"B:answer": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "Continued." } }],
		});
		await rig.connect();
		await rig.owner(convA.id, "Q13C_START");
		await rig.waitUntil("B's question released and B's run settled", () => {
			const [row] = rig.store.listAgentRequests(convA.id).requests;
			return rig.store["allDecisions"](`conv:${convB.id}`).some(d => d.method === "question" && d.reason === "main_released") &&
				row?.state === "waiting_owner" && rig.store.agentActivations(row.id).some(x => x.direction === "request" && x.quiesced);
		});
		await rig.settle();
		const [request] = rig.store.listAgentRequests(convA.id).requests;
		const original = rig.store.agentActivations(request!.id).find(x => x.direction === "request")!.binding!.definitionSha;
		// When: the gateway stops, B's native session closes, B's definition changes, and a new gateway restores cold.
		await rig.disconnect();
		const sessionB = await rig.sessionId(convB.id), threadB = rig.store.getConversation(convB.id)!.threadId!;
		await rig.native("close_session", { sessionId: sessionB });
		const listed: { sessions: { sessionPath: string; status?: string }[] } = await rig.native("list_sessions", { include_all: true, include_workers: true });
		expect(listed.sessions.filter(session => session.sessionPath === threadB && session.status === "open")).toHaveLength(0);
		rig.redefine(b, "B", [], 2);
		rig.rebuild();
		await rig.connect();
		const decision = rig.store["allDecisions"](`conv:${convB.id}`).find(d => d.method === "question")!;
		const info = rig.service().get(decision.id);
		const questionId = (info.payload as { questions: { id: string }[] }).questions[0]!.id;
		const promptsBefore = rig.prompts.length;
		const answered = await fetch(`${rig.server.url.origin}/api/decisions/${decision.id}/answer`, { method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: info.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { answers: { [questionId]: { selected: ["Short"] } } } }) });
		expect(answered.status).toBe(200);
		const continuation = () => rig.store.agentActivations(request!.id).find(x => x.direction === "owner_answer");
		await rig.waitUntil("owner answer continuation left the queue", () => {
			const activation = continuation();
			return activation !== undefined && (activation.state === "rejected" || activation.quiesced);
		});
		// A, the requester, is told of the version_conflict once and settles that turn.
		await rig.waitUntil("A consumed the version_conflict reply", () => rig.store.agentActivations(request!.id).some(x => x.direction === "reply" && x.quiesced));
		await rig.settle();
		expect(rig.store.agentActivations(request!.id).filter(x => x.direction === "reply").map(x => [x.targetConv, x.state])).toEqual([[convA.id, "consumed"]]);
		// Then: the reopened session applied revision 2, the revision-1 execution was not continued, and the request is version_conflict.
		const reopened = await rig.sessionId(convB.id);
		const warnings: unknown = await rig.native("extension_request", { sessionId: reopened, name: "zgw.agent_warnings" });
		expect(record(warnings) ? warnings.appliedSha : undefined).toBe(rig.appliedSha(b));
		expect(rig.appliedSha(b)).not.toBe(original);
		expect(continuation()?.state).toBe("rejected");
		expect(rig.store.getAgentRequest(request!.id)?.state).toBe("version_conflict");
		expect(rig.prompts.slice(promptsBefore).filter(p => p.collaboration && p.sessionId === reopened)).toHaveLength(0);
		expect(of(await rig.observations(), "B", "answer")).toHaveLength(0);
		expect(rig.errors).toEqual([]);
		evidence("Q-13-cold-restore", { request: request!.id, originalSha: original, reappliedSha: rig.appliedSha(b), closedSession: sessionB,
			continuation: continuation()?.state }, rig.h.home);
	} finally { await rig.stop(); }
}, 300000);

test("Q-16 collaboration writes to MEMORY/notes are refused while outputs succeed; the owner's later write succeeds; a revoked allowlist refuses new peer admission", async () => {
	const rig = await gapsRig("q16");
	try {
		// Given: A may ask B; B's knowledge starts with an empty MEMORY.md.
		const b = rig.define("B", []), a = rig.define("A", [b]);
		const convA = rig.hub().createConversation("A", a), convB = rig.hub().createConversation("B", b);
		const knowledge = join(rig.files.root, b, "knowledge"), memory = join(knowledge, "MEMORY.md");
		const before = readFileSync(memory);
		await rig.script({
			"A:Q16_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Record what you learn." } }],
			"B:request": [{ name: "write", arguments: { path: "MEMORY.md", content: "PEER MEMORY\n" } },
				{ name: "write", arguments: { path: "notes/peer.md", content: "PEER NOTE\n" } },
				{ name: "write", arguments: { path: "outputs/peer.txt", content: "PEER OUTPUT\n" } },
				{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "Recorded.", outputs: ["outputs/peer.txt"] } }],
			"B:Q16_OWNER_WRITE": [{ name: "write", arguments: { path: "MEMORY.md", content: "OWNER MEMORY\n" } },
				{ name: "write", arguments: { path: "notes/owner.md", content: "OWNER NOTE\n" } }],
			"A:Q16_AFTER_REVOKE": [{ name: "write", arguments: { path: "outputs/brief.txt", content: "A BRIEF\n" } },
				{ name: "zgw_agent_files", arguments: { operation: "stage", agentId: b, path: "outputs/brief.txt" } },
				{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Question after revoke." } }],
		});
		await rig.connect();
		// When: B runs a collaboration activation that tries knowledge writes and one output write.
		await rig.owner(convA.id, "Q16_START");
		const [request] = await rig.waitUntil("A consumed B's reply", () => {
			const [row] = rig.store.listAgentRequests(convA.id).requests;
			return row?.state === "completed" && rig.store.agentActivations(row.id).some(x => x.direction === "reply" && x.quiesced);
		}).then(() => rig.store.listAgentRequests(convA.id).requests);
		let rows = await rig.observations();
		const peer = of(rows, "B", "request");
		// Then: MEMORY.md and notes/ writes were refused, nothing changed on disk, and the output was sealed.
		expect(peer.find(row => row.ordinal === 1)?.toolResults.join("")).toContain("path_forbidden");
		expect(peer.find(row => row.ordinal === 2)?.toolResults.join("")).toContain("path_forbidden");
		expect(peer.find(row => row.ordinal === 3)?.toolResults.join("")).not.toContain("path_forbidden");
		expect(readFileSync(memory).equals(before)).toBe(true);
		expect(existsSync(join(knowledge, "notes/peer.md"))).toBe(false);
		const result = rig.store.agentResult(request!.resultId!)!;
		using core = new AgentContentFiles(rig.files.root);
		expect(core.read([".collaboration", "artifacts", result.manifest[0]!.sealedName]).toString()).toBe("PEER OUTPUT\n");
		// When: B's owner writes MEMORY.md and notes/ in a normal user turn.
		const sessionB = await rig.sessionId(convB.id), cursor = rig.h.events.length;
		const ownerSettled = rig.h.waitForEvent("B owner turn settled", e => e.type === "agent_settled" && e.sessionId === sessionB && rig.h.events.indexOf(e) >= cursor, 120000);
		await rig.owner(convB.id, "Q16_OWNER_WRITE");
		await ownerSettled;
		// Then: both owner writes are kept.
		expect(readFileSync(memory, "utf8")).toBe("OWNER MEMORY\n");
		expect(readFileSync(join(knowledge, "notes/owner.md"), "utf8")).toBe("OWNER NOTE\n");
		// When: A's allowlist no longer names B and A tries a new file grant and a new request.
		rig.redefine(a, "A", [], 2);
		const sessionA = await rig.sessionId(convA.id), cursorA = rig.h.events.length;
		const revoked = rig.h.waitForEvent("A revoked turn settled", e => e.type === "agent_settled" && e.sessionId === sessionA && rig.h.events.indexOf(e) >= cursorA, 120000);
		await rig.owner(convA.id, "Q16_AFTER_REVOKE");
		await revoked;
		await rig.settle();
		expect(rig.errors).toEqual([]);
		// Then: both are refused; no request, activation or grant reaches B.
		rows = await rig.observations();
		const after = of(rows, "A", "Q16_AFTER_REVOKE");
		expect(after.find(row => row.ordinal === 2)?.toolResults.join("")).toMatch(/collaboration_http_4\d\d/);
		expect(after.find(row => row.ordinal === 3)?.toolResults.join("")).toMatch(/collaboration_http_4\d\d/);
		expect(rig.store.listAgentRequests(convA.id).requests.filter(r => r.requesterConv === convA.id)).toHaveLength(1);
		expect(rig.store.listAgentRequests(convB.id).requests.filter(r => r.targetConv === convB.id)).toHaveLength(1);
		expect(of(rows, "B", "request")).toHaveLength(peer.length);
		evidence("Q-16", { request: request!.id, peerResults: peer.map(row => row.toolResults.join("").slice(0, 120)),
			revokedResults: after.map(row => row.toolResults.join("").slice(0, 120)) }, rig.h.home);
	} finally { await rig.stop(); }
}, 300000);
