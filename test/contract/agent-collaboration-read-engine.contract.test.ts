import { expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MessageGuard, SecurityChecker } from "../../src/security-check.ts";
import { gapsRig, record } from "../fixtures/agent-collaboration-gaps-rig.ts";
import { textPdf } from "../fixtures/collaboration-pdf.ts";

const ROOT = new URL("../..", import.meta.url).pathname;
const MARK = ["HOLD", "MARK", "482913"].join("");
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
	const guard = new MessageGuard(new SecurityChecker([{ id: "fixture-marker", severity: "secret", pattern: "HOLDMARK[0-9]{6}" }], []), null);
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
		const releases = () => rig.store.eventsAfter("main", 0).filter(e => e.type === "agent.collaboration.release");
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
			rig.store.eventsAfter("main", 0).some(e => e.type === "agent.collaboration.read.settled" && record(e.data) && e.data.holdId === holdId));
		await rig.settle();
		expect(rig.errors).toEqual([]);
		const resumedInputs = rig.store.eventsAfter("main", 0).filter(e => e.type === "main.input" && record(e.data) && e.data.origin === "collaboration_artifact_read");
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
