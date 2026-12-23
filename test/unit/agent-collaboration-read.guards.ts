import { expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiWorld } from "../fixtures/agent-collaboration-api.ts";
import { mixedPdf, textPdf } from "../fixtures/collaboration-pdf.ts";
import type { Guard } from "../fixtures/mutation.ts";
import type { CollaborationBinding, CollaborationGate } from "../../src/agent/collaboration-types.ts";
import type { DecisionInfo } from "../../src/protocol.ts";

/**
 * files.read through the real managed wire (AgentCollaboration.handle) and owner route (handleOwner) over one Store and
 * Hub, with the gateway MessageGuard and the packaged 293 native document reader. Modules come from `src` so the
 * mutation watcher can swap a mutated copy in.
 */
export async function load(src: string) {
	const api: typeof import("../../src/agent/collaboration.ts") = await import(join(src, "agent/collaboration.ts"));
	const hub: typeof import("../../src/hub.ts") = await import(join(src, "hub.ts"));
	const store: typeof import("../../src/store.ts") = await import(join(src, "store.ts"));
	const files: typeof import("../../src/agent/files.ts") = await import(join(src, "agent/files.ts"));
	const core: typeof import("../../src/agent/file-core.ts") = await import(join(src, "agent/file-core.ts"));
	const security: typeof import("../../src/security-check.ts") = await import(join(src, "security-check.ts"));
	const decisions: typeof import("../../src/decisions.ts") = await import(join(src, "decisions.ts"));
	return { ...api, Hub: hub.Hub, Store: store.Store, AgentFileStore: files.AgentFileStore, AgentContentFiles: core.AgentContentFiles,
		MessageGuard: security.MessageGuard, SecurityChecker: security.SecurityChecker, DecisionService: decisions.DecisionService };
}
type Modules = Awaited<ReturnType<typeof load>>;

const ROOT = new URL("../..", import.meta.url).pathname;
const permissive: CollaborationGate = { mode: "standalone", assertAccess: () => undefined };
/** A fixture-only rule: the marker is not a real secret shape, so the repository privacy scan stays clean. */
export const MARK = ["HOLD", "MARK", "482913"].join("");
const json = (body: unknown) => ({ method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

function packagedReader(home: string) {
	const assets = join(ROOT, "assets", "document-reader");
	const manifest: { executables: Record<string, { sourceSha256: string; buildSha256: string }> } = JSON.parse(readFileSync(join(assets, "manifest.json"), "utf8"));
	const reader = manifest.executables["document-reader"];
	if (!reader) throw new TypeError("packaged_reader_missing");
	mkdirSync(home, { mode: 0o700 });
	return { executable: join(assets, "document-reader"), sourceSha256: reader.sourceSha256, buildSha256: reader.buildSha256, privateHome: home };
}

/**
 * Main asks the target for a report; the target's actual activation seals `content` as its result; main's reply
 * activation is dispatched through the Hub, so main's managed binding is a peer activation reading a sealed result.
 */
export async function resultWorld(m: Modules, input: { readonly content: Buffer | string; readonly name?: string; readonly mediaType?: string;
	readonly reader?: "packaged" | null; readonly dispatchReply?: boolean }) {
	const guard = new m.MessageGuard(new m.SecurityChecker([{ id: "fixture-marker", severity: "secret", pattern: "HOLDMARK[0-9]{6}" }], []), null);
	const readerRoot = input.reader === null ? null : realpathSync(mkdtempSync(join(tmpdir(), "read-guard-")));
	const w = await apiWorld(m, "main", "started", { owner: () => ({ ownerRef: "owner" }), guard,
		documentReader: readerRoot === null ? null : packagedReader(join(readerRoot, "reader-home")), temps: readerRoot === null ? [] : [readerRoot] });
	const accepted = await w.execute("request", { agentId: w.target, kind: "task", text: "make the report", files: [] });
	expect(accepted.status).toBe(202);
	const { requestId }: { requestId: string } = await accepted.json();
	const queued = w.store.agentActivations(requestId).find(a => a.direction === "request");
	const request = w.store.getAgentRequest(requestId);
	if (!queued || !request) throw new TypeError("fixture_request_missing");
	const binding: CollaborationBinding = { convId: w.targetConv, agentId: w.target, lifecycleEpoch: w.store.ensureAgentLifecycle(w.target),
		inputId: queued.inputId, activationId: queued.id, sessionPath: w.store.getConversation(w.targetConv)?.threadId ?? join(w.root, "target.jsonl"),
		durableSessionId: "durable-target", gatewayGeneration: "fixture", definitionSha: "a".repeat(64), ownerInputRevision: 0 };
	w.store.recordAgentBinding(binding);
	const claimed = w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: request.revision }, binding, permissive);
	w.store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, binding);
	using core = new m.AgentContentFiles(w.files.root);
	const sealed = core.publish({ directory: [".collaboration", "artifacts"], name: randomUUID(), bytes: Buffer.from(input.content), immutable: true, exact: true });
	const current = w.store.getAgentRequest(requestId);
	if (!current) throw new TypeError("fixture_request_missing");
	const [artifact] = w.store.prepareAgentResult({ requestId, expectedRevision: current.revision, files: [{ sha256: sealed.sha256, bytes: sealed.bytes,
		mediaType: input.mediaType ?? "text/plain", name: input.name ?? "report.txt", sealedName: sealed.name }] }, binding);
	if (!artifact) throw new TypeError("fixture_artifact_missing");
	const activation = w.store.getAgentActivation(queued.id);
	if (!activation) throw new TypeError("fixture_activation_missing");
	w.store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: "target-settled", ownedInFlight: 0, reconciled: true }, binding);
	const prepared = w.store.getAgentRequest(requestId);
	if (!prepared) throw new TypeError("fixture_request_missing");
	w.store.commitAgentResult({ requestId, expectedRevision: prepared.revision, toolCallId: "result:fixture", text: "DONE", outcome: "completed", artifacts: [artifact.id] }, binding, permissive);
	const idle = { sessionId: w.durable, sessionFile: w.sessionPath, isStreaming: false, isCompacting: false, isBashRunning: false, pendingMessageCount: 0, pendingQuestions: [] };
	w.native(type => type === "get_state" ? idle : undefined);
	if (input.dispatchReply !== false) {
		// The owner's turn ends and settles; only then may the Hub deliver the queued reply activation.
		await w.hub.onEvent({ type: "agent_end", sessionId: w.sessionId, messages: [] });
		await w.hub.onEvent({ type: "agent_settled", sessionId: w.sessionId });
		await w.hub.dispatchCollaboration(w.conv);
		const reply = w.store.agentActivations(requestId).find(a => a.direction === "reply");
		if (reply?.state !== "consumed" || w.store.agentBinding(w.conv)?.activationId !== reply.id) {
			await w.close();
			throw new TypeError(`fixture_reply_not_consumed:${reply?.state}`);
		}
	}
	const read = (extra: Record<string, unknown> = {}) => w.execute("files", { operation: "read", requestId, artifactId: artifact.id, ...extra });
	const releases = () => w.store.eventsAfter(w.conv, 0, -1).filter(e => e.type === "agent.collaboration.release");
		const owner = (holdId: string, body: Record<string, unknown>) =>
		w.ingress.handleOwner(new Request(`http://localhost/api/agent-collaboration/holds/${holdId}`, json(body)), true);
	/** The reply activation's native turn ends and settles; the Hub records the exact settle from the ledger. */
	const settle = async () => {
		w.finishTurn();
		await w.hub.onEvent({ type: "agent_end", sessionId: w.sessionId, messages: [] });
		await w.hub.onEvent({ type: "agent_settled", sessionId: w.sessionId });
		await w.hub.dispatchCollaboration(w.conv);
	};
	return { w, requestId, artifact, read, releases, owner, settle };
}
type Result = Awaited<ReturnType<typeof resultWorld>>;

async function held(r: Result, extra: Record<string, unknown> = {}) {
	const response = await r.read(extra);
	const text = await response.text();
	expect([response.status, text.includes(MARK)]).toEqual([202, false]);
	const receipt: { state: string; holdId: string; revision: number; contentReleased: boolean; unscannedPages?: number[] } = JSON.parse(text);
	expect([receipt.state, receipt.contentReleased]).toEqual(["held", false]);
	return receipt;
}

/** The DecisionService of main.ts over this world's Store and Hub (what GET /api/decisions and decision.updated carry), attached to the Hub. */
function decisions(m: Modules, w: Result["w"], publish: (data: { decision: DecisionInfo }) => void = () => {}) {
	const service = new m.DecisionService(w.store, {
		liveBinding: decision => w.hub.decisionLiveBinding(decision), sendLive: decision => w.hub.sendDecisionLive(decision),
		dispatchWork: async () => {}, dispatchMain: input => w.hub.dispatchDecisionMain(input), dispatchCollaboration: conv => w.hub.dispatchCollaboration(conv),
		reconcile: decision => w.hub.reconcileDecisionMain(decision.ownerConv),
	}, publish, { onError: () => {} });
	w.hub.attachDecisions(service);
	return service;
}
const SUMMARY = { findings: [{ kind: "other", count: 1 }], unscannedPages: [] };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "clean text view comes from the native document reader, honors cursor/limit and is released", async run(m) {
		// Given: main's reply activation and a sealed two-line text result without findings.
		const r = await resultWorld(m, { content: "FIRST LINE\nSECOND LINE\n", reader: "packaged" });
		try {
			// When: main reads one line, then follows the returned cursor.
			const first = await r.read({ view: "text", limit: 1 });
			const page: { view: string; content: { type: string; text: string }[]; nextCursor?: string } = await first.json();
			expect(first.status).toBe(200);
			expect([page.view, page.content]).toEqual(["text", [{ type: "text", text: "FIRST LINE\n" }]]);
			if (!page.nextCursor) throw new TypeError("cursor_missing");
			const second = await r.read({ view: "text", limit: 1, cursor: page.nextCursor });
			const next: { content: { type: string; text: string }[]; nextCursor?: string } = await second.json();
			// Then: each chunk is a released read and no security hold exists.
			expect([second.status, next.content, next.nextCursor]).toEqual([200, [{ type: "text", text: "SECOND LINE\n" }], undefined]);
			expect(r.releases()).toHaveLength(2);
			expect(r.w.store.unsettledArtifactHolds(r.w.store.agentBinding(r.w.conv)!.activationId!)).toEqual([]);
		} finally { await r.w.close(); }
	} },
	{ name: "flagged text read is held with an owner inbox decision and nothing is released", async run(m) {
		// Given: a sealed result whose text carries a MessageGuard finding.
		const r = await resultWorld(m, { content: `REPORT ${MARK}\n`, reader: "packaged" });
		try {
			// When: main's peer activation reads it as text.
			const receipt = await held(r, { view: "text" });
			// Then: one pending hold with a pending security-check decision; no release event; the parked read is not claimable.
			const hold = r.w.store.artifactSecurityHold(receipt.holdId);
			expect([hold?.state, hold?.representation.view, hold?.readArguments]).toEqual(["pending", "text",
				{ requestId: r.requestId, artifactId: r.artifact.id, view: "text" }]);
			const decision = r.w.store.getDecision(receipt.holdId);
			expect([decision?.status, decision?.payload]).toEqual(["pending", { kind: "security-check", purpose: "collaboration_artifact_review", holdId: receipt.holdId, scopeDigest: hold?.scopeDigest }]);
			expect(r.releases()).toHaveLength(0);
		} finally { await r.w.close(); }
	} },
	{ name: "flagged raw download is held with a JSON receipt instead of bytes", async run(m) {
		// Given: raw bytes carrying a finding, read through the download route.
		const r = await resultWorld(m, { content: `RAW ${MARK}`, reader: null });
		try {
			// When / Then: the extension's GET answers 202 with a receipt; the bytes never leave.
			const receipt = await held(r);
			expect(r.w.store.artifactSecurityHold(receipt.holdId)?.representation.view).toBe("raw");
			expect(r.releases()).toHaveLength(0);
		} finally { await r.w.close(); }
	} },
	{ name: "a denied hold releases nothing and never resumes", async run(m) {
		const r = await resultWorld(m, { content: `REPORT ${MARK}\n`, reader: "packaged" });
		try {
			// Given: a held text read whose activation settled.
			const receipt = await held(r, { view: "text" });
			await r.settle();
			const settled = r.w.store.artifactSecurityHold(receipt.holdId);
			// When: the owner denies it.
			const denied = await r.owner(receipt.holdId, { choice: "deny", expectedRevision: settled?.revision, submissionId: randomUUID() });
			const body: { reviewState: string; contentReleased: boolean; resumeState: string } = await denied.json();
			// Then: the review is recorded, the decision closes, no continuation is queued and no release exists.
			expect([denied.status, body.reviewState, body.contentReleased, body.resumeState]).toEqual([200, "denied", false, "unrequested"]);
			expect(r.w.store.getDecision(receipt.holdId)?.status).toBe("closed");
			expect(r.w.store.nextArtifactReadInput(r.w.conv)).toBeNull();
			expect(r.releases()).toHaveLength(0);
		} finally { await r.w.close(); }
	} },
	{ name: "an allowed hold resumes the stored read once after the exact settle and delivers it once", async run(m) {
		const r = await resultWorld(m, { content: `REPORT ${MARK}\n`, reader: "packaged" });
		try {
			// Given: a held text read; the owner allows before the settle, which alone cannot resume it.
			const receipt = await held(r, { view: "text" });
			const allowed = await r.owner(receipt.holdId, { choice: "allow", expectedRevision: receipt.revision, submissionId: randomUUID() });
			const review: { reviewState: string; resumeState: string } = await allowed.json();
			expect([allowed.status, review.reviewState, review.resumeState]).toEqual([200, "allowed", "unrequested"]);
			// When: the reply activation settles; the Hub queues and dispatches the one continuation.
			await r.settle();
			const bound = r.w.store.agentBinding(r.w.conv);
			expect([bound?.activationId, bound?.readContinuationId]).toEqual([null, r.w.store.artifactSecurityHold(receipt.holdId)?.continuation.id]);
			// Then: the continuation's identical read is released once with the reviewed content; a repeat is refused.
			const resumed = await r.read({ view: "text" });
			const page: { content: { type: string; text: string }[] } = await resumed.json();
			expect([resumed.status, page.content]).toEqual([200, [{ type: "text", text: `REPORT ${MARK}\n` }]]);
			expect(r.w.store.artifactSecurityHold(receipt.holdId)?.continuation.state).toBe("released");
			const repeat = await r.read({ view: "text" });
			expect([repeat.status, await repeat.json()]).toEqual([409, { error: "artifact_review_stale" }]);
			expect(r.releases()).toHaveLength(1);
		} finally { await r.w.close(); }
	} },
	{ name: "an owner allow after the exact settle resumes the read through the owner route", async run(m) {
		const r = await resultWorld(m, { content: `REPORT ${MARK}\n`, reader: "packaged" });
		try {
			// Given: a held text read whose reply activation already settled.
			const receipt = await held(r, { view: "text" });
			await r.settle();
			const settled = r.w.store.artifactSecurityHold(receipt.holdId);
			expect([settled?.continuation.settledReceipt?.activationId, settled?.continuation.state]).toEqual([settled?.readScope.activationId, "unrequested"]);
			// When: the owner allows it.
			const allowed = await r.owner(receipt.holdId, { choice: "allow", expectedRevision: settled?.revision, submissionId: randomUUID() });
			const review: { reviewState: string; resumeState: string } = await allowed.json();
			await r.w.hub.dispatchCollaboration(r.w.conv);
			// Then: the route queued the continuation and the identical read is delivered once.
			expect([allowed.status, review.reviewState, review.resumeState]).toEqual([200, "allowed", "queued"]);
			const resumed = await r.read({ view: "text" });
			expect(resumed.status).toBe(200);
			expect(r.releases()).toHaveLength(1);
		} finally { await r.w.close(); }
	} },
	{ name: "pages view renders through the native reader and a finding in those pages' text layer holds it", async run(m) {
		// Given: a real two-page PDF result whose second page carries a finding.
		const r = await resultWorld(m, { content: textPdf(["PAGE ONE CLEAN", `PAGE TWO ${MARK}`]), name: "report.pdf", mediaType: "application/pdf", reader: "packaged" });
		try {
			// When: main reads page one, then follows the cursor to page two.
			const first = await r.read({ view: "pages", limit: 1 });
			const page: { coverage: { pages: { page: number; representation: string }[] }; content: { type: string }[]; nextCursor?: string } = await first.json();
			expect([first.status, page.coverage.pages, page.content.map(item => item.type)]).toEqual([200, [{ page: 1, representation: "rendered-image" }], ["image"]]);
			if (!page.nextCursor) throw new TypeError("cursor_missing");
			const receipt = await held(r, { view: "pages", limit: 1, cursor: page.nextCursor });
			// Then: page one was released; page two is parked as a pages hold covering exactly page two.
			expect(r.w.store.artifactSecurityHold(receipt.holdId)?.representation.range).toEqual({ start: 2, end: 2 });
			expect(r.releases()).toHaveLength(1);
		} finally { await r.w.close(); }
	} },
	{ name: "an absent native reader answers native_reader_unavailable and releases nothing", async run(m) {
		const r = await resultWorld(m, { content: "FIRST LINE\n", reader: null });
		try {
			for (const view of ["text", "pages"]) {
				const response = await r.read({ view });
				expect([response.status, await response.json()]).toEqual([view === "text" ? 503 : 400, { error: view === "text" ? "native_reader_unavailable" : "view_unavailable" }]);
			}
			expect(r.releases()).toHaveLength(0);
		} finally { await r.w.close(); }
	} },
	{ name: "a flagged hold records the finding kinds and counts, never the value, and its decision offers the owner allow/deny through the hold route only", async run(m) {
		const r = await resultWorld(m, { content: `REPORT ${MARK}\n`, reader: "packaged" });
		const service = decisions(m, r.w);
		try {
			// Given: a held text read of main's reply activation.
			const receipt = await held(r, { view: "text" });
			const hold = r.w.store.artifactSecurityHold(receipt.holdId);
			expect([hold?.summary, JSON.stringify(hold).includes(MARK)]).toEqual([SUMMARY, false]);
			// When: the owner's inbox reads the decision.
			const info = service.get(receipt.holdId);
			// Then: it carries the hold view (agent, file, part, summary) with the answer action; the generic answer route stays refused.
			expect(info.allowedActions).toEqual(["answer"]);
			expect(info.artifactReview).toEqual({ holdId: receipt.holdId, revision: receipt.revision, state: "pending", resumeState: "unrequested", agentId: null,
				requestId: r.requestId, artifactId: r.artifact.id, fileName: "report.txt", view: "text", range: hold!.representation.range, summary: SUMMARY });
			expect(JSON.stringify(info).includes(MARK)).toBe(false);
			expect(() => service.answer(receipt.holdId, { expectedRevision: info.revision, submissionId: randomUUID(), mode: "answer", response: { confirmed: true } })).toThrow("security_endpoint_required");
			expect(r.w.store.artifactSecurityHold(receipt.holdId)?.state).toBe("pending");
			// And: after the owner denies through the hold route the decision is closed with no action left and the denied state shown.
			await r.settle();
			const denied = await r.owner(receipt.holdId, { choice: "deny", expectedRevision: r.w.store.artifactSecurityHold(receipt.holdId)?.revision, submissionId: randomUUID() });
			expect(denied.status).toBe(200);
			const after = service.get(receipt.holdId);
			expect([after.status, after.allowedActions, after.artifactReview?.state, after.artifactReview?.resumeState]).toEqual(["closed", [], "denied", "unrequested"]);
			expect(r.releases()).toHaveLength(0);
		} finally { service.stop(); await r.w.close(); }
	} },
	{ name: "a hold's creation, settle and owner review each publish decision.updated with the current revision for the inbox", async run(m) {
		const r = await resultWorld(m, { content: `REPORT ${MARK}\n`, reader: "packaged" });
		const published: DecisionInfo[] = [];
		const service = decisions(m, r.w, data => published.push(data.decision));
		const ofHold = (id: string) => published.filter(decision => decision.id === id);
		try {
			// Given / When: the read is held; the web learns of the new pending decision at once.
			const receipt = await held(r, { view: "text" });
			expect(ofHold(receipt.holdId).map(decision => [decision.status, decision.allowedActions, decision.artifactReview?.state])).toEqual([["pending", ["answer"], "pending"]]);
			// When: the reply activation settles, the hold's revision moves and the inbox follows it.
			await r.settle();
			const settled = r.w.store.artifactSecurityHold(receipt.holdId);
			expect([settled?.revision, ofHold(receipt.holdId).at(-1)?.revision]).toEqual([receipt.revision + 1, receipt.revision + 1]);
			// When: the owner allows with the revision on screen.
			const allowed = await r.owner(receipt.holdId, { choice: "allow", expectedRevision: settled?.revision, submissionId: randomUUID() });
			expect(allowed.status).toBe(200);
			// Then: the delivered decision with the queued resume is published; nothing is released by the review itself.
			const last = ofHold(receipt.holdId).at(-1);
			expect([last?.status, last?.allowedActions, last?.artifactReview?.state, last?.artifactReview?.resumeState]).toEqual(["delivered", [], "allowed", "queued"]);
			expect(r.releases()).toHaveLength(0);
		} finally { service.stop(); await r.w.close(); }
	} },
	{ name: "a raster-only page has no text layer to check and is held fail-closed naming the page; the text page before it is released", async run(m) {
		// Given: a two-page PDF whose second page is one image without any text layer.
		const r = await resultWorld(m, { content: mixedPdf(["PAGE ONE CLEAN", null]), name: "scan.pdf", mediaType: "application/pdf", reader: "packaged" });
		try {
			// When: main reads page one, then follows the cursor to page two.
			const first = await r.read({ view: "pages", limit: 1 });
			const page: { coverage: { pages: { page: number; representation: string }[] }; nextCursor?: string } = await first.json();
			expect([first.status, page.coverage.pages]).toEqual([200, [{ page: 1, representation: "rendered-image" }]]);
			if (!page.nextCursor) throw new TypeError("cursor_missing");
			const receipt = await held(r, { view: "pages", limit: 1, cursor: page.nextCursor });
			// Then: page two is parked with no finding and the page in the summary; no image byte left; page one alone was released.
			const hold = r.w.store.artifactSecurityHold(receipt.holdId);
			expect([receipt.unscannedPages, hold?.representation.view, hold?.representation.range, hold?.summary]).toEqual([[2], "pages", { start: 2, end: 2 }, { findings: [], unscannedPages: [2] }]);
			expect(JSON.stringify(receipt).includes("image/")).toBe(false);
			expect(r.releases()).toHaveLength(1);
		} finally { await r.w.close(); }
	} },
	{ name: "a page range mixing a text page and a raster page is held as a whole, naming only the raster page", async run(m) {
		const r = await resultWorld(m, { content: mixedPdf(["PAGE ONE CLEAN", null]), name: "scan.pdf", mediaType: "application/pdf", reader: "packaged" });
		try {
			const receipt = await held(r, { view: "pages", limit: 2 });
			const hold = r.w.store.artifactSecurityHold(receipt.holdId);
			expect([receipt.unscannedPages, hold?.representation.range, hold?.summary]).toEqual([[2], { start: 1, end: 2 }, { findings: [], unscannedPages: [2] }]);
			expect(r.releases()).toHaveLength(0);
		} finally { await r.w.close(); }
	} },
	{ name: "a flagged read in the owner's own turn is refused without a hold", async run(m) {
		const r = await resultWorld(m, { content: `REPORT ${MARK}`, reader: null, dispatchReply: false });
		try {
			expect(r.w.store.agentBinding(r.w.conv)?.activationId).toBeNull();
			const response = await r.read();
			expect([response.status, await response.json()]).toEqual([409, { error: "collaboration_security_review_required" }]);
			expect(r.releases()).toHaveLength(0);
			expect(r.w.store.eventsAfter(r.w.conv, 0, -1).some(e => e.type === "agent.collaboration.reader")).toBe(true);
		} finally { await r.w.close(); }
	} },
];
