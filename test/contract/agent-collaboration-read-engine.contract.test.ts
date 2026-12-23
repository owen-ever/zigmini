import { expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MessageGuard, SecurityChecker } from "../../src/security-check.ts";
import { gapsRig, record } from "../fixtures/agent-collaboration-gaps-rig.ts";
import { textPdf } from "../fixtures/collaboration-pdf.ts";
import { t22World } from "../fixtures/agent-isolation-t22-contract.ts";

const ROOT = new URL("../..", import.meta.url).pathname;
const MARK = ["HOLD", "MARK", "482913"].join("");
/** The gateway message security check with one fixture rule: any body carrying MARK is refused. */
const markerGuard = () => new MessageGuard(new SecurityChecker([{ id: "fixture-marker", severity: "secret", pattern: "HOLDMARK[0-9]{6}" }], []), null);
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
function packagedReader(home: string) {
	const assets = join(ROOT, "assets", "document-reader");
	const manifest: { executables: Record<string, { sourceSha256: string; buildSha256: string }> } = JSON.parse(readFileSync(join(assets, "manifest.json"), "utf8"));
	const reader = manifest.executables["document-reader"];
	if (!reader) throw new TypeError("packaged_reader_missing");
	const privateHome = join(home, "collaboration-reader");
	mkdirSync(privateHome, { mode: 0o700 });
	return { executable: join(assets, "document-reader"), sourceSha256: reader.sourceSha256, buildSha256: reader.buildSha256, privateHome };
}

test("F3 a peer's PDF text read is held, settles exactly, the owner allows it, and the resumed read is delivered once", async () => {
	const guard = markerGuard();
	const rig = await gapsRig("f3read", undefined, { guard, documentReader: packagedReader });
	const receipts: unknown[] = [];
	const receipt = (step: string, value: unknown) => receipts.push(JSON.parse(JSON.stringify({ step, ...record(value) ? value : { value } }).replaceAll(rig.h.home, "~fixture")));
	try {
		// Given: A writes a real one-page PDF whose text carries a MessageGuard finding and returns it as its result.
		const a = rig.define("A", []);
		rig.hub().createConversation("A", a);
		const pdf = textPdf([`QUARTERLY REPORT ${MARK}`]).toString("latin1");
		await rig.script({
			"main:Q61_START": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Write the report as a PDF." } }],
			"A:request": [{ name: "write", arguments: { path: "outputs/report.pdf", content: pdf } },
				{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "REPORT READY", outputs: ["outputs/report.pdf"] } }],
			"main:reply": [{ name: "zgw_agent_files", arguments: { operation: "read", requestId: "$requestId", artifactId: "$manifest0", view: "text" } }],
			"main:read": [{ name: "zgw_agent_files", arguments: { operation: "read", requestId: "$readRequestId", artifactId: "$readArtifactId", view: "text" } }],
		});
		await rig.connect();
		// When: main's reply activation reads the result PDF as text and its native turn settles.
		await rig.owner("main", "Q61_START");
		const request = () => rig.store.listAgentRequests("main").requests[0];
		const reply = () => { const r = request(); return r ? rig.store.agentActivations(r.id).find(x => x.direction === "reply") : undefined; };
		await rig.waitUntil("main's reply activation settled after its held read", () => reply()?.state === "consumed" && reply()?.quiesced === true);
		const rows = await rig.observations();
		const heldResult = rows.find(row => row.actor === "main" && row.phase === "reply" && row.ordinal === 1)?.toolResults[0];
		const held: { state?: string; holdId?: string; contentReleased?: boolean } = JSON.parse(heldResult ?? "{}");
		if (typeof held.holdId !== "string") throw new TypeError(`f3_hold_missing:${heldResult}`);
		const holdId = held.holdId;
		// Then: the peer got a held receipt, not the text; one pending hold and inbox decision exist; nothing was released.
		expect([held.state, held.contentReleased, heldResult?.includes(MARK)]).toEqual(["held", false, false]);
		const pending = rig.store.artifactSecurityHold(holdId);
		const decision = rig.store.getDecision(holdId);
		expect([pending?.state, decision?.status, decision?.payload]).toEqual(["pending", "pending",
			{ kind: "security-check", purpose: "collaboration_artifact_review", holdId, scopeDigest: pending?.scopeDigest }]);
		const releases = () => rig.store.eventsAfter("main", 0, -1).filter(e => e.type === "agent.collaboration.release");
		expect(releases()).toHaveLength(0);
		receipt("peer_read_held", { toolResult: held, hold: { id: holdId, state: pending?.state, view: pending?.representation.view, range: pending?.representation.range,
			readArguments: pending?.readArguments }, decision: { id: decision?.id, status: decision?.status, payload: decision?.payload }, releases: releases().length });
		// And: the exact settle of that reply activation is recorded on the hold; it alone queues nothing.
		const settled = rig.store.artifactSecurityHold(holdId);
		expect([settled?.continuation.settledReceipt?.activationId, settled?.continuation.settledReceipt?.inputId, settled?.continuation.state])
			.toEqual([reply()?.id, reply()?.inputId, "unrequested"]);
		receipt("exact_settle", { activationId: reply()?.id, quiesced: reply()?.quiesced, settledReceipt: settled?.continuation.settledReceipt, continuation: settled?.continuation.state });
		// When: the owner allows the hold through the owner route.
		const allowed = await rig.ingress().handleOwner(new Request(`http://localhost/api/agent-collaboration/holds/${holdId}`, { method: "POST",
			headers: { "content-type": "application/json" }, body: JSON.stringify({ choice: "allow", expectedRevision: settled?.revision, submissionId: randomUUID() }) }), true);
		const review: Record<string, unknown> = await allowed.json();
		expect([allowed.status, review.reviewState, review.contentReleased, review.resumeState]).toEqual([200, "allowed", false, "queued"]);
		receipt("owner_allow", { status: allowed.status, review });
		// Then: the Hub dispatches the one stored read; the continuation's identical call releases the PDF text once.
		await rig.waitUntil("the resumed read was delivered and its continuation settled", () =>
			rig.store.eventsAfter("main", 0, -1).some(e => e.type === "agent.collaboration.read.settled" && record(e.data) && e.data.holdId === holdId));
		await rig.settle();
		expect(rig.errors).toEqual([]);
		const resumedInputs = rig.store.eventsAfter("main", 0, -1).filter(e => e.type === "main.input" && record(e.data) && e.data.origin === "collaboration_artifact_read");
		const final = rig.store.artifactSecurityHold(holdId);
		receipt("resume", { inputs: resumedInputs.map(e => ({ seq: e.seq, origin: record(e.data) ? e.data.origin : null, input_ref: record(e.data) ? e.data.input_ref : null })),
			continuation: { id: final?.continuation.id, state: final?.continuation.state, dispatchReceiptId: final?.continuation.dispatchReceiptId, targetBinding: final?.continuation.targetBinding } });
		expect(resumedInputs).toHaveLength(1);
		const after = await rig.observations();
		const readRows = after.filter(row => row.actor === "main" && row.phase === "read");
		expect(readRows.filter(row => row.ordinal === 0)).toHaveLength(1);
		const deliveredText = readRows.find(row => row.ordinal === 1)?.toolResults[0];
		const delivered: { view?: string; content?: { type: string; text: string }[]; sha256?: string } = JSON.parse(deliveredText ?? "{}");
		expect([delivered.view, delivered.sha256, delivered.content?.[0]?.text.includes(`QUARTERLY REPORT ${MARK}`)]).toEqual(["text", sha(pdf), true]);
		expect([final?.state, final?.continuation.state]).toEqual(["allowed", "released"]);
		expect(releases().map(e => record(e.data) ? [e.data.kind, e.data.holdId] : null)).toEqual([["collaboration_artifact", holdId]]);
		receipt("pdf_text_delivered", { view: delivered.view, originalSha256: delivered.sha256, text: delivered.content?.[0]?.text, readStarts: readRows.filter(row => row.ordinal === 0).length,
			releases: releases().map(e => e.data), decision: rig.store.getDecision(holdId)?.status });
	} finally {
		// Bug 405: the receipts go to the rig's own temp home unless ZGW_TEST_EVIDENCE_DIR names a QA evidence folder. The committed
		// .omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl stays the original 292 QA record.
		const dir = process.env.ZGW_TEST_EVIDENCE_DIR ?? rig.h.home;
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "f3-receipts.jsonl"), receipts.map(row => JSON.stringify(row)).join("\n") + (receipts.length ? "\n" : ""));
		await rig.stop();
	}
}, 300000);

// Plan agent-isolation-review-20261114 todo 23 (Q2, operator decision A): the owner's answer to a stage that waited for transfer authority
// resumes the source model once through the 292 dispatcher, and the resumed turn uses the sealed artifact. Real engine, bridge and Hub.
test("T23-H stage: an owner-allowed stage resumes its source once, the resumed turn sends the sealed file, and the requester gets the reply", async () => {
	const t = await t22World();
	try {
		const { agents, rig } = t;
		const SENTINEL = "T23_STAGE_RESUME_SENTINEL";
		const own = await t.select("A", "t23-stage.txt", SENTINEL);
		await rig.script({
			"A:Q23S_STAGE": [t.files("stage", { agentId: agents.B!.id, attachmentId: own }), { text: "A WAITS FOR THE OWNER" }],
			"A:stage": [{ name: "zgw_agent_request", arguments: { agentId: agents.B!.id, kind: "question", text: "t23 read the staged file", files: ["$stagedArtifactId"] } },
				{ text: "A ASKED WITH THE FILE" }],
			"B:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "T23 B GOT THE FILE" } }, { text: "B DONE" }],
			"A:reply": [{ text: "A DONE" }],
		});
		const pending = t.parse((await t.turn("A", "Q23S_STAGE", [own]))[0]);
		const transferId = String(pending.transferId), submission = crypto.randomUUID();
		const sessionA = await rig.sessionId(agents.A!.conv), promptMark = rig.prompts.length;
		// When: the owner allows the transfer, and the identical answer (same revision and submission) arrives again.
		const body = JSON.stringify({ choice: "allow", expectedRevision: rig.store.getDecision(String(pending.decisionId))!.revision, submissionId: submission,
			scopeDigest: rig.store.agentStage(transferId)!.scopeDigest });
		const send = async () => {
			const response = await rig.ingress().handleOwner(new Request(`http://127.0.0.1/api/agent-collaboration/transfers/${encodeURIComponent(transferId)}`, { method: "POST", body }), true);
			return { status: response.status, body: await response.json() as Record<string, unknown> };
		};
		const allowed = await send();
		const replay = await send();
		const asked = () => rig.store.listAgentRequests(agents.A!.conv).requests.find(r => r.requesterConv === agents.A!.conv);
		const replied = () => rig.store.agentActivations(asked()?.id ?? "").some(a => a.direction === "reply" && a.quiesced);
		let resumed = true;
		try { await rig.waitUntil("A resumed after the allow and its request with the staged file was answered", () => asked()?.state === "completed" && replied(), 180_000); }
		catch { resumed = false; }
		await rig.settle();
		const stageInputs = () => rig.store.eventsAfter(agents.A!.conv, 0, -1).filter(e => e.type === "main.input" && record(e.data) && e.data.origin === "collaboration_stage");
		const artifactId = String(allowed.body.artifactId);
		const observed = (await rig.observations()).filter(o => o.actor === "A" && o.phase === "stage");
		const row: Record<string, unknown> = { allowed: [allowed.status, allowed.body.state], replay: [replay.status, replay.body.artifactId === allowed.body.artifactId], resumed,
			promptsToAAfterAllow: rig.prompts.slice(promptMark).filter(p => p.sessionId === sessionA).length, stageInputs: stageInputs().length,
			stageTurnStarts: observed.filter(o => o.ordinal === 0).length, request: asked() ? { state: asked()!.state, files: asked()!.payload.files } : null,
			artifact: rig.store.agentArtifact(artifactId) && { state: rig.store.agentArtifact(artifactId)!.state, bound: rig.store.agentArtifact(artifactId)!.requestId === asked()?.id },
			stageState: rig.store.agentStage(transferId)?.state };
		if (!resumed) {
			// Today's end state: nothing resumed, so A's next owner input rebinds A and the staged file can no longer be used.
			await rig.script({ "A:Q23S_NEXT": [{ text: "A NEXT" }] });
			await t.turn("A", "Q23S_NEXT");
			row.stageStateAfterNextInput = rig.store.agentStage(transferId)?.state;
		}
		t.record({ case: "T23-H-stage", ...row });
		expect([allowed.status, allowed.body.state, row.replay]).toEqual([200, "staged", [200, true]]);
		expect(resumed).toBe(true);
		expect([row.stageInputs, row.stageTurnStarts]).toEqual([1, 1]);
		expect(asked()?.payload.files).toEqual([artifactId]);
		expect(row.artifact).toEqual({ state: "committed", bound: true });
		expect(rig.store.eventsAfter(agents.A!.conv, 0, -1).filter(e => e.type === "agent.collaboration.blocked")).toEqual([]);
		expect(rig.errors).toEqual([]);
	} finally { await t.stop(); }
}, 900_000);

// Todo 23 attempt 2 (F9): after an owner-turn stage continuation's own turn has ended, the agent's next owner turn keeps its collaboration binding.
test("T23-B stage: the owner's next turn after a finished stage continuation still has its collaboration binding", async () => {
	const t = await t22World();
	try {
		const { agents, rig } = t;
		const own = await t.select("A", "t23b-stage.txt", "T23B_STAGE_SENTINEL");
		await rig.script({ "A:Q23B_STAGE": [t.files("stage", { agentId: agents.B!.id, attachmentId: own }), { text: "A WAITS" }], "A:stage": [{ text: "A RESUMED" }] });
		const pending = t.parse((await t.turn("A", "Q23B_STAGE", [own]))[0]);
		const sessionA = await rig.sessionId(agents.A!.conv), mark = rig.prompts.length;
		expect((await t.answer(String(pending.transferId), "allow")).status).toBe(200);
		const stageInput = () => rig.store.eventsAfter(agents.A!.conv, 0, -1).find(e => e.type === "main.input" && record(e.data) && e.data.origin === "collaboration_stage");
		await rig.waitUntil("A's stage continuation turn ended", () => rig.prompts.slice(mark).some(p => p.collaboration && p.sessionId === sessionA) &&
			stageInput() !== undefined && rig.store.mainInputConsumed(stageInput()!) && rig.store.mainTurn(agents.A!.conv) === null, 180_000);
		await rig.settle();
		const second = await t.select("A", "t23b-next.txt", "T23B_NEXT_SENTINEL");
		await rig.script({ "A:Q23B_NEXT": [t.files("stage", { agentId: agents.B!.id, attachmentId: second }), { text: "A STAGED AGAIN" }] });
		const results = (await t.turn("A", "Q23B_NEXT", [second])).map(t.parse);
		const blocked = rig.store.eventsAfter(agents.A!.conv, 0, -1).filter(e => e.type === "agent.collaboration.blocked").map(e => e.data);
		t.record({ case: "T23-B", results, blocked });
		expect(results[0]?.state).toBe("awaiting_transfer_authority");
		expect(rig.errors).toEqual([]);
	} finally { await t.stop(); }
}, 900_000);

test("T23-G stage: a definite refusal of an owner-turn stage continuation (its body fails the message check) ends that stage and never holds the agent's peer queue", async () => {
	const t = await t22World({ guard: markerGuard() });
	try {
		const { agents, rig } = t;
		const own = await t.select("A", `t23g-${MARK}.txt`, "T23G GUARD STAGE BODY");
		await rig.script({
			"A:Q23G_STAGE": [t.files("stage", { agentId: agents.B!.id, attachmentId: own }), { text: "A WAITS FOR THE OWNER" }],
			"A:stage": [{ text: "A RESUMED" }],
			"main:Q23G_MAIN": [{ name: "zgw_agent_request", arguments: { agentId: agents.A!.id, kind: "task", text: "t23g a later peer task for A" } }],
			"A:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "T23G A DID THE LATER TASK" } }, { text: "A DONE" }],
			"main:reply": [{ text: "MAIN GOT IT" }],
		});
		const pending = t.parse((await t.turn("A", "Q23G_STAGE", [own]))[0]);
		const transferId = String(pending.transferId);
		expect((await t.answer(transferId, "allow")).status).toBe(200);
		await rig.settle();
		// When: main asks A for a later task while A's allowed stage continuation is refused by the message check before it is sent.
		await rig.owner("main", "Q23G_MAIN");
		const later = () => rig.store.listAgentRequests("main").requests.find(r => r.targetConv === agents.A!.conv);
		await rig.waitUntil("main's later request to A completed", () => later()?.state === "completed", 90_000);
		await rig.settle();
		const events = rig.store.eventsAfter(agents.A!.conv, 0, -1);
		const row = { rejected: events.filter(e => e.type === "agent.collaboration.stage.rejected").length,
			stageTurns: (await rig.observations()).filter(o => o.actor === "A" && o.phase === "stage").length,
			nextStage: rig.store.nextStageInput(agents.A!.conv)?.stage.transferId === transferId, later: later()?.state };
		t.record({ case: "T23-G", ...row });
		// Then: the refused stage ended once and never ran; the later peer request ran.
		expect(row).toEqual({ rejected: 1, stageTurns: 0, nextStage: false, later: "completed" });
		expect(rig.errors).toEqual([]);
	} finally { await t.stop(); }
}, 900_000);
