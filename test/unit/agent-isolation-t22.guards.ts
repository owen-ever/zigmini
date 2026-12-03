import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { apiWorld } from "../fixtures/agent-collaboration-api.ts";
import { load as loadAttachments, sha, world as attachmentWorld, type Modules as AttachmentModules } from "../fixtures/attachments/api/world.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { type FakeExtension, loadNativeSdk, withAgent } from "../fixtures/agent-control.ts";
import type { CollaborationBinding, CollaborationGate } from "../../src/agent/collaboration-types.ts";
import type { SelectedAttachmentExport } from "../../src/attachments/types.ts";

// Guards for plan agent-isolation-review-20261114 todo 22: the public zgw_agent_files stage of an attachment goes metadata preflight ->
// owner transfer authority -> the real 293 exporter -> an independent seal (src/agent/collaboration.ts, src/attachments/service.ts). They
// drive the real bridge collaboration tool, managed-call proof, Hub, ingress, Store and AttachmentService in process; the real engine and
// bridge are covered by test/contract/agent-collaboration-api.contract.test.ts (T22 cases).

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/collaboration.ts", anchor: "case \"attachment\": case \"artifact\": return this.stageScoped(call, payload.agentId, payload.source, gate);", lines: 1 },
	{ file: "src/agent/collaboration.ts", anchor: "private stageScoped(", lines: 27 },
	{ file: "src/agent/collaboration.ts", anchor: "private stageReceipt(stage: AgentArtifactStage): Response {", lines: 14 },
	{ file: "src/agent/collaboration.ts", anchor: "private async answerTransfer(", lines: 13 },
	{ file: "src/agent/collaboration.ts", anchor: "const transfer = url.pathname.match(", lines: 1 },
	{ file: "src/agent/collaboration.ts", anchor: "if (transfer && req.method === \"POST\") {", lines: 6 },
	{ file: "src/attachments/service.ts", anchor: "selectExport(input: ExportRequest): SelectedAttachmentExport {", lines: 5 },
	{ file: "src/attachments/service.ts", anchor: "async exportBytes(receipt: SelectedAttachmentExport)", lines: 7 },
	{ file: "src/agent/collaboration-admission.ts", anchor: "...(this.exports ? {", lines: 1 },
	// D10: what a peer request's scan calls and shell launches copy (host/omo-bridge/agent-control.ts peerScanCopy).
	{ file: "host/omo-bridge/agent-control.ts", anchor: "export function peerScanCopy(", lines: 16 },
	// D10: the peer branch of the scan calls (startScan) and of the code tools (runCode, CodeProject's copy rule).
	{ file: "host/omo-bridge/agent-control.ts", anchor: "const { skipped } = peer ? peerScanCopy(", lines: 2 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "const project = new CodeProject({ knowledge: root, check, queue: sdk.withFileMutationQueue,", lines: 2 },
	{ file: "host/omo-bridge/agent-tool-adapters.ts", anchor: "if (this.deps.fill) {", lines: 5 },
];

export async function load(src: string) {
	const collaboration: typeof import("../../src/agent/collaboration.ts") = await import(join(src, "agent/collaboration.ts"));
	const files: typeof import("../../src/agent/files.ts") = await import(join(src, "agent/files.ts"));
	const attachments: AttachmentModules = await loadAttachments(src);
	const control: typeof import("../../host/omo-bridge/agent-control.ts") = await import(join(src, "../host/omo-bridge/agent-control.ts"));
	const adapters: typeof import("../../host/omo-bridge/agent-tool-adapters.ts") = await import(join(src, "../host/omo-bridge/agent-tool-adapters.ts"));
	const execution: typeof import("../../host/omo-bridge/agent-execution.ts") = await import(join(src, "../host/omo-bridge/agent-execution.ts"));
	return { AgentCollaboration: collaboration.AgentCollaboration, AgentFileStore: files.AgentFileStore, Hub: attachments.Hub, Store: attachments.Store, attachments, control,
		adapters, execution };
}
type Modules = Awaited<ReturnType<typeof load>>;
/** Counts every export of the real exporter (the tree before todo 22 has no exportBytes: nothing to count). */
export function countExports(service: { exportBytes?: (receipt: { sourceGrantId: string }) => Promise<unknown> }, exports: string[]): void {
	const real = service.exportBytes?.bind(service);
	if (real) service.exportBytes = async (receipt) => { exports.push(receipt.sourceGrantId); return await real(receipt); };
}
type Attachments = ReturnType<typeof attachmentWorld>;
const DRAFTS = ["22222222-0000-4000-8000-000000000001", "22222222-0000-4000-8000-000000000002", "22222222-0000-4000-8000-000000000003"];
const SENTINEL = "T22_GUARD_STAGE_SENTINEL";

/**
 * The agent source world: the owner sends `own.txt` to the source agent (and `foreign.txt` to the target) before the turn whose tool calls
 * stage; every export the real exporter performs is counted.
 */
async function transferWorld(m: Modules) {
	let a: Attachments | undefined;
	const exports: string[] = [];
	const sent: { own: string; ownGrant: string; foreign: string } = { own: "", ownGrant: "", foreign: "" };
	const w = await apiWorld(m, "agent", "started", {
		owner: () => ({ ownerRef: "owner" }),
		attachments: (store, root) => {
			const made = attachmentWorld(m.attachments, { store, root });
			countExports(made.service, exports);
			a = made;
			return made.service;
		},
		prepare: async (conv, targetConv) => {
			if (!a) throw new TypeError("attachment_world_missing");
			const own = await a.select("own.txt", SENTINEL, DRAFTS[0], conv);
			const accepted = await a.send({ convId: conv, attachments: [own.attachmentId] });
			const foreign = await a.select("foreign.txt", "T22_GUARD_FOREIGN", DRAFTS[1], targetConv);
			await a.send({ convId: targetConv, attachments: [foreign.attachmentId] });
			Object.assign(sent, { own: own.attachmentId, ownGrant: accepted.attachments[0].grantId, foreign: foreign.attachmentId });
		},
	});
	if (!a) throw new TypeError("attachment_world_missing");
	const stage = (args: Record<string, unknown>, id?: string) => w.execute("files", { operation: "stage", agentId: w.target, ...args }, id);
	/** The owner's answer as the web would send it: the decision revision the card showed, a submission ID and the stage's scope digest. */
	const answerBody = (transferId: string, choice: "allow" | "deny") => {
		const stored = w.store.agentStage(transferId);
		const decision = stored?.decisionId ? w.store.getDecision(stored.decisionId) : null;
		ok(stored && decision, "the stage has no owner decision");
		return JSON.stringify({ choice, expectedRevision: decision.revision, submissionId: crypto.randomUUID(), scopeDigest: stored.scopeDigest });
	};
	const post = (transferId: string, body: string) => w.ingress.handleOwner(new Request(`http://127.0.0.1/api/agent-collaboration/transfers/${encodeURIComponent(transferId)}`,
		{ method: "POST", body }), true);
	const answer = (transferId: string, choice: "allow" | "deny") => post(transferId, answerBody(transferId, choice));
	const sealed = () => { const dir = join(w.files.root, ".collaboration", "artifacts"); return existsSync(dir) ? readdirSync(dir) : []; };
	return { w, a, exports, sent, stage, answer, answerBody, post, sealed };
}
/**
 * D10: the recipient's knowledge folder (source, notes, MEMORY.md, a public output and another top-level folder) and one peer request's
 * folder, laid out as todo 19 binds them. `copy` runs the copy a peer's scan call reads and returns its files with their text; a folder
 * is listed with a trailing slash.
 */
function peerCopyWorld(requestOutputs: boolean) {
	const agents = realpathSync(mkdtempSync(join(tmpdir(), "t22-d10-"))), made = [agents];
	const knowledge = join(agents, "b", "knowledge"), request = join(agents, ".collaboration", "work", "b", "1", "t22-request");
	for (const [path, text] of [["source/s.md", "T22_D10_SOURCE"], ["notes/n.md", "T22_D10_NOTE"], ["MEMORY.md", "T22_D10_MEMORY"],
		["outputs/public.md", "T22_D10_PUBLIC"], ["other/x.md", "T22_D10_OTHER"]] as const) {
		mkdirSync(dirname(join(knowledge, path)), { recursive: true });
		writeFileSync(join(knowledge, path), text);
	}
	// A request that has written nothing yet has no folder at all (todo 19 creates it with the first write).
	if (requestOutputs) {
		mkdirSync(join(request, "outputs", "deep"), { recursive: true });
		writeFileSync(join(request, "outputs", "deep", "own.md"), "T22_D10_OWN");
	}
	const copy = (m: Modules, paths: readonly string[]): Record<string, string> => {
		const parent = realpathSync(mkdtempSync(join(tmpdir(), "t22-d10-copy-"))), into = join(parent, "knowledge");
		made.push(parent);
		m.control.peerScanCopy({ agents, knowledge, request, into, paths: paths.map((path) => join(knowledge, path)), bytes: true });
		return Object.fromEntries(readdirSync(into, { recursive: true, withFileTypes: true }).map((entry) => {
			const path = join(entry.parentPath, entry.name);
			return entry.isDirectory() ? [`${path.slice(into.length + 1)}/`, ""] : [path.slice(into.length + 1), readFileSync(path, "utf8")];
		}));
	};
	return { agents, knowledge, request, copy, close: () => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); } };
}
/** Every file under `root`, by its path relative to `root`, in order. */
const filesUnder = (root: string): string[] => readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
	.map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1)).sort();
/**
 * D10: a collaboration peer request of the fixture agent on the real agent-control extension (withAgent fixture), bound and its input
 * consumed as the Hub's peer dispatch does. The recipient has a public output and a note; the request has an output of its own. grep is
 * granted (the owner's push of an unmanaged session).
 */
async function withPeer(m: Modules, run: (peer: { readonly api: FakeExtension; readonly knowledge: string }) => Promise<void>): Promise<void> {
	const source = process.env.AGENT_TOOL_ENGINE_SOURCE;
	const loadSdk = async () => source ? await import(join(source, "node_modules/@code-yeongyu/senpi/dist/index.js")) : await loadNativeSdk();
	await withAgent(m.control, async (f) => {
		mkdirSync(join(f.knowledge, "outputs"), { recursive: true });
		writeFileSync(join(f.knowledge, "outputs", "pub.ts"), "export const T22_PUBLIC_OUTPUT = 1;\n");
		writeFileSync(join(f.knowledge, "notes", "n.md"), "T22_NOTE\n");
		const request = join(f.home, "agents", ".collaboration", "work", "fixture", "1", "request");
		mkdirSync(join(request, "outputs"), { recursive: true });
		writeFileSync(join(request, "outputs", "own.ts"), "export const T22_OWN_OUTPUT = 1;\n");
		(f.api as unknown as { getAllTools: () => unknown[] }).getAllTools = () =>
			[{ name: "grep", parameters: { type: "object", properties: {} }, sourceInfo: { source: "builtin", path: "builtin:grep", scope: "system" } }];
		deepStrictEqual(f.api.rpcHandlers.get("zgw.agent_tool_tools")?.({ revision: 1, names: ["grep"] }), { revision: 1, applied: true });
		const sessionPath = join(f.home, "session-a.jsonl"), definitionSha = (f.settings.definition as { sha: string }).sha;
		f.api.rpcHandlers.get("zgw.agent_collaboration_bind")?.({
			identity: { role: "agent", agentId: "fixture", convId: "conv", convEpoch: 1, lifecycleEpoch: 1, sessionPath, durableSessionId: "session-a",
				sessionIncarnation: "incarnation", gatewayGeneration: "generation", inputId: "input", toolCallId: "binding", logicalCallId: "binding", activationId: "activation" },
			binding: { convId: "conv", agentId: "fixture", lifecycleEpoch: 1, inputId: "input", activationId: "activation", sessionPath,
				durableSessionId: "session-a", gatewayGeneration: "generation", definitionSha, ownerInputRevision: 3 },
			requestId: "request", rootId: "root", secret: "c".repeat(64),
		});
		await f.api.emit("input", { text: "peer text", inputId: "input" });
		await run({ api: f.api, knowledge: f.knowledge });
	}, { loadSdk });
}
const filesOnly = (copied: Record<string, string>) => Object.fromEntries(Object.entries(copied).filter(([path]) => !path.endsWith("/")));
const PERMISSIVE: CollaborationGate = { mode: "standalone", assertAccess: () => undefined };
/**
 * A result artifact the source holds a read grant for: the source asks the target, the target's activation is claimed and consumed, and
 * the target answers with one file (the Store's real request, activation and result path, as the gaps-http guards drive it).
 */
async function grantedResult(t: Awaited<ReturnType<typeof transferWorld>>): Promise<{ readonly requestId: string; readonly artifactId: string }> {
	const { w } = t;
	const accepted = await w.request("t22-scoped-request");
	strictEqual(accepted.status, 202, await accepted.clone().text());
	const requestId = String((await json(accepted)).requestId);
	const queued = w.store.agentActivations(requestId).find((activation) => activation.direction === "request"), request = w.store.getAgentRequest(requestId);
	ok(queued && request, "the request has no queued activation");
	// The target's session file is its thread, as an opened agent session records it.
	const sessionPath = join(w.root, "target.jsonl");
	w.store.setThread(w.targetConv, sessionPath);
	const binding: CollaborationBinding = { convId: w.targetConv, agentId: w.target, lifecycleEpoch: w.store.ensureAgentLifecycle(w.target), inputId: queued.inputId,
		activationId: queued.id, sessionPath, durableSessionId: "durable-target", gatewayGeneration: "fixture", definitionSha: "a".repeat(64), ownerInputRevision: 0 };
	w.store.recordAgentBinding(binding);
	const claimed = w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: request.revision }, binding, PERMISSIVE);
	w.store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, binding);
	const current = w.store.getAgentRequest(requestId);
	ok(current);
	const files = w.store.prepareAgentResult({ requestId, expectedRevision: current.revision,
		files: [{ sha256: sha("T22_SCOPED_RESULT"), bytes: Buffer.byteLength("T22_SCOPED_RESULT"), mediaType: "text/plain", name: "result.txt", sealedName: "t22-result" }] }, binding);
	const activation = w.store.getAgentActivation(queued.id);
	ok(activation);
	w.store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: `settled:${activation.id}`, ownedInFlight: 0, reconciled: true }, binding);
	const prepared = w.store.getAgentRequest(requestId);
	ok(prepared);
	const result = w.store.commitAgentResult({ requestId, expectedRevision: prepared.revision, toolCallId: "t22-scoped-result", outcome: "completed", text: "DONE",
		artifacts: files.map((file) => file.id) }, binding, PERMISSIVE);
	const artifact = result.manifest[0];
	ok(artifact && w.store.agentArtifactGrant(artifact.id, w.conv, requestId), "the source holds no grant on the result");
	return { requestId, artifactId: artifact.id };
}
async function withTransfer(m: Modules, run: (t: Awaited<ReturnType<typeof transferWorld>>) => Promise<void>): Promise<void> {
	const t = await transferWorld(m);
	try { await run(t); } finally { await t.w.close(); }
}
const json = async (response: Response) => await response.json() as Record<string, unknown>;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T22-H: an attachment stage waits for the owner, then the real exporter and an independent seal give the source an owned staged copy", run: (m) => withTransfer(m, async (t) => {
		const waiting = await t.stage({ attachmentId: t.sent.own }, "stage-h");
		strictEqual(waiting.status, 202);
		const pending = await json(waiting);
		deepStrictEqual(Object.keys(pending).sort(), ["decisionId", "state", "transferId"]);
		strictEqual(pending.state, "awaiting_transfer_authority");
		deepStrictEqual([t.exports.length, t.sealed().length], [0, 0], "bytes were exported before the transfer authority");
		const allowBody = t.answerBody(String(pending.transferId), "allow");
		const allowed = await t.post(String(pending.transferId), allowBody);
		strictEqual(allowed.status, 200, await allowed.clone().text());
		const staged = await json(allowed);
		strictEqual(staged.state, "staged");
		strictEqual(staged.storageClass, "scoped_document");
		strictEqual(staged.sha256, sha(SENTINEL));
		strictEqual(staged.bytes, Buffer.byteLength(SENTINEL));
		const artifact = t.w.store.agentArtifact(String(staged.artifactId));
		ok(artifact);
		strictEqual(artifact.producerConv, t.w.conv);
		strictEqual(readFileSync(join(t.w.files.root, ".collaboration", "artifacts", artifact.sealedName), "utf8"), SENTINEL);
		deepStrictEqual(t.exports, [t.sent.ownGrant]);
		// Staging is neither a request nor a recipient grant.
		deepStrictEqual(t.w.store.listAgentRequests(t.w.conv).requests, []);
		strictEqual(t.w.store.agentArtifactGrant(artifact.id, t.w.targetConv, "any"), null);
		// A wire retry of the same call and a repeated owner submission give the same artifact, with no second export.
		const retried = await json(await t.stage({ attachmentId: t.sent.own }, "stage-h"));
		strictEqual(retried.artifactId, staged.artifactId);
		strictEqual((await json(await t.post(String(pending.transferId), allowBody))).artifactId, staged.artifactId);
		strictEqual(t.exports.length, 1);
	}) },
	{ name: "T22-F: a denied transfer exports nothing, the same call stays refused and a later allow is refused", run: (m) => withTransfer(m, async (t) => {
		const pending = await json(await t.stage({ attachmentId: t.sent.own }, "stage-deny"));
		const denied = await t.answer(String(pending.transferId), "deny");
		strictEqual(denied.status, 200, await denied.clone().text());
		strictEqual((await json(denied)).state, "denied");
		const again = await t.stage({ attachmentId: t.sent.own }, "stage-deny");
		strictEqual(again.status, 409);
		strictEqual((await json(again)).error, "transfer_denied");
		const late = await t.answer(String(pending.transferId), "allow");
		strictEqual(late.status, 409);
		deepStrictEqual([t.exports.length, t.sealed().length], [0, 0]);
	}) },
	{ name: "T22-F: an export that fails after its read leaves the stage unknown with no sealed bytes, and a repeated allow does not export again", run: (m) => withTransfer(m, async (t) => {
		const pending = await json(await t.stage({ attachmentId: t.sent.own }, "stage-fail"));
		t.a.barrier.before = () => { t.a.barrier.before = undefined; throw new Error("t22_export_io_failed"); };
		const allowBody = t.answerBody(String(pending.transferId), "allow");
		await rejects(t.post(String(pending.transferId), allowBody), /t22_export_io_failed/);
		strictEqual(t.w.store.agentStage(String(pending.transferId))?.state, "unknown");
		const repeated = await t.post(String(pending.transferId), allowBody);
		strictEqual(repeated.status, 409);
		// A wire retry of the same stage call reports the unknown stage; it neither starts a new stage nor exports again.
		const retried = await t.stage({ attachmentId: t.sent.own }, "stage-fail");
		strictEqual(retried.status, 409, await retried.clone().text());
		const unknown = await json(retried);
		deepStrictEqual([unknown.state, unknown.transferId], ["unknown", pending.transferId]);
		deepStrictEqual([t.exports.length, t.sealed().length], [1, 0]);
	}) },
	{ name: "T22-F: a source original that is gone before the allow refuses the authority and exports nothing", run: (m) => withTransfer(m, async (t) => {
		const pending = await json(await t.stage({ attachmentId: t.sent.own }, "stage-gone"));
		rmSync(join(t.w.root, "attachments", t.sent.own, "original"));
		const refused = await t.answer(String(pending.transferId), "allow");
		strictEqual(refused.status, 410, await refused.clone().text());
		strictEqual((await json(refused)).error, "attachment_original_unavailable");
		strictEqual(t.w.store.agentStage(String(pending.transferId))?.state, "awaiting_transfer_authority");
		deepStrictEqual([t.exports.length, t.sealed().length], [0, 0]);
	}) },
	{ name: "T22-F: a source grant revoked at the export release barrier seals no bytes", run: (m) => withTransfer(m, async (t) => {
		const pending = await json(await t.stage({ attachmentId: t.sent.own }, "stage-revoke"));
		t.a.barrier.before = () => {
			t.a.barrier.before = undefined;
			t.a.service.revoke(t.a.principal(), t.sent.own, { grantId: t.sent.ownGrant, expectedRevision: 1 });
		};
		const refused = await t.answer(String(pending.transferId), "allow");
		strictEqual(refused.status, 410, await refused.clone().text());
		strictEqual((await json(refused)).error, "attachment_revoked");
		deepStrictEqual([t.exports.length, t.sealed().length], [1, 0]);
	}) },
	{ name: "T22-F: a replaced recipient (new lifecycle) refuses the owner allow before any export", run: (m) => withTransfer(m, async (t) => {
		const pending = await json(await t.stage({ attachmentId: t.sent.own }, "stage-recipient"));
		t.w.store.advanceAgentLifecycle(t.w.target, t.w.store.ensureAgentLifecycle(t.w.target));
		const refused = await t.answer(String(pending.transferId), "allow");
		strictEqual(refused.status, 409, await refused.clone().text());
		strictEqual((await json(refused)).error, "lifecycle_conflict");
		deepStrictEqual([t.exports.length, t.sealed().length], [0, 0]);
	}) },
	{ name: "T22-A: mixed selectors and model authority fields never reach the gateway; another conversation's attachment and another request's artifact are refused", run: (m) => withTransfer(m, async (t) => {
		const calls = t.w.calls.length;
		for (const args of [{ attachmentId: t.sent.own, path: "source/x.txt" }, { attachmentId: t.sent.own, grantId: t.sent.ownGrant },
			{ attachmentId: t.sent.own, sessionPath: "/session" }, { attachmentId: t.sent.own, hostPath: "/tmp/x" }, { attachmentId: t.sent.own, revision: 1 }]) {
			await rejects(t.stage(args), /invalid_payload/, JSON.stringify(Object.keys(args)));
		}
		strictEqual(t.w.calls.length, calls, "an invalid stage reached the gateway");
		const foreign = await t.stage({ attachmentId: t.sent.foreign });
		strictEqual(foreign.status, 410);
		strictEqual((await json(foreign)).error, "attachment_revoked");
		const otherRequest = await t.stage({ scopedArtifact: { requestId: crypto.randomUUID(), artifactId: crypto.randomUUID() } });
		strictEqual(otherRequest.status, 404);
		strictEqual((await json(otherRequest)).error, "artifact_not_found");
		deepStrictEqual([t.exports.length, t.sealed().length], [0, 0]);
	}) },
	{ name: "T22-F: a retry of the same operation keeps its first source grant after a newer Send of the file", run: async (m) => {
		const a = attachmentWorld(m.attachments);
		try {
			a.store.createConversation("conv-t22r", "agent", "t22r");
			const selected = await a.select("retry.txt", "T22_GUARD_RETRY", DRAFTS[2], "conv-t22r");
			const first = await a.send({ convId: "conv-t22r", attachments: [selected.attachmentId] });
			const select = (operationKey: string) => a.service.selectExport({ source: { convId: "conv-t22r", recipient: { kind: "agent", id: "t22r" } },
				attachmentId: selected.attachmentId, targetAgentId: "t22t", operationKey });
			const fixed = select("op-retry");
			strictEqual(fixed.sourceGrantId, first.attachments[0].grantId);
			await a.send({ convId: "conv-t22r", attachments: [selected.attachmentId] });
			strictEqual(select("op-retry").sourceGrantId, fixed.sourceGrantId, "a retry picked another grant");
			ok(select("op-new").originMessageSeq > fixed.originMessageSeq, "a new operation did not take the newest grant");
		} finally { a.close(); }
	} },
	{ name: "T22-A: the owner's answer needs a known choice, an integer revision, a submission ID and the scope digest; a GET of a transfer is no answer", run: (m) => withTransfer(m, async (t) => {
		const pending = await json(await t.stage({ attachmentId: t.sent.own }, "stage-answer"));
		const transferId = String(pending.transferId), valid = JSON.parse(t.answerBody(transferId, "allow")) as Record<string, unknown>;
		const { submissionId: _submissionId, ...noSubmission } = valid, { scopeDigest: _scopeDigest, ...noScope } = valid;
		for (const body of [{ ...valid, choice: "maybe" }, { ...valid, expectedRevision: String(valid.expectedRevision) }, noSubmission, noScope]) {
			const refused = await t.post(transferId, JSON.stringify(body));
			strictEqual(refused.status, 400, JSON.stringify(body));
			deepStrictEqual(await json(refused), { error: "invalid_payload" });
		}
		const get = await t.w.ingress.handleOwner(new Request(`http://127.0.0.1/api/agent-collaboration/transfers/${encodeURIComponent(transferId)}`), true);
		strictEqual(get.status, 405);
		strictEqual(t.w.store.agentStage(transferId)?.state, "awaiting_transfer_authority");
		deepStrictEqual([t.exports.length, t.sealed().length], [0, 0]);
	}) },
	{ name: "T22-A: a scoped artifact stage needs the source's own read grant: a granted result waits for the owner, the same artifact under another request is refused", run: (m) => withTransfer(m, async (t) => {
		const granted = await grantedResult(t);
		const waiting = await t.stage({ scopedArtifact: granted }, "stage-scoped");
		strictEqual(waiting.status, 202, await waiting.clone().text());
		strictEqual((await json(waiting)).state, "awaiting_transfer_authority");
		const ungranted = await t.stage({ scopedArtifact: { requestId: crypto.randomUUID(), artifactId: granted.artifactId } });
		strictEqual(ungranted.status, 404, await ungranted.clone().text());
		strictEqual((await json(ungranted)).error, "artifact_not_found");
	}) },
	{ name: "T22-A: a stage to an agent whose conversation is hidden is refused with no stage and no export", run: (m) => withTransfer(m, async (t) => {
		t.w.store.setConversationHidden(t.w.targetConv, true);
		const refused = await t.stage({ attachmentId: t.sent.own });
		strictEqual(refused.status, 404, await refused.clone().text());
		strictEqual((await json(refused)).error, "agent_not_found");
		deepStrictEqual([t.exports.length, t.sealed().length], [0, 0]);
	}) },
	{ name: "T22-F: without the attachment exporter a stage is refused (503) and an owner allow of a waiting transfer exports nothing", run: async (m) => {
		const bare = await apiWorld(m, "agent");
		try {
			const refused = await bare.execute("files", { operation: "stage", agentId: bare.target, attachmentId: crypto.randomUUID() });
			strictEqual(refused.status, 503, await refused.clone().text());
			deepStrictEqual(bare.store.listAgentRequests(bare.conv).requests, []);
		} finally { await bare.close(); }
		await withTransfer(m, async (t) => {
			const pending = await json(await t.stage({ attachmentId: t.sent.own }, "stage-no-exporter"));
			// A gateway built without the exporter (the same Store and files) answers the waiting transfer: its admission gate has no
			// attachment eligibility, so the answer is refused before any claim or export.
			const gateway = new m.AgentCollaboration({ hub: t.w.hub, store: t.w.store, files: t.w.files, owner: () => ({ ownerRef: "owner" }) }, "unit-token");
			const body = t.answerBody(String(pending.transferId), "allow");
			const answered = await gateway.handleOwner(new Request(`http://127.0.0.1/api/agent-collaboration/transfers/${encodeURIComponent(String(pending.transferId))}`,
				{ method: "POST", body }), true);
			strictEqual(answered.status, 503, await answered.clone().text());
			strictEqual((await json(answered)).error, "attachment_eligibility_unavailable");
			strictEqual(t.w.store.agentStage(String(pending.transferId))?.state, "awaiting_transfer_authority");
			deepStrictEqual([t.exports.length, t.sealed().length], [0, 0]);
		});
	} },
	{ name: "T22-F: an original whose bytes change after the owner's allow, inside the export, is not exported", run: (m) => withTransfer(m, async (t) => {
		const pending = await json(await t.stage({ attachmentId: t.sent.own }, "stage-changed"));
		// The bytes change after the admission gate passed and the stage was claimed, right before the exporter reads them, and are back
		// before its release check: only the exporter's own check of the bytes it read keeps them from going out.
		const original = join(t.w.root, "attachments", t.sent.own, "original"), exportBytes = t.a.service.exportBytes.bind(t.a.service);
		t.a.service.exportBytes = async (receipt: SelectedAttachmentExport) => {
			writeFileSync(original, "T22_GUARD_CHANGED_BYTES");
			return await exportBytes(receipt);
		};
		t.a.barrier.before = () => { t.a.barrier.before = undefined; writeFileSync(original, SENTINEL); };
		const refused = await t.answer(String(pending.transferId), "allow");
		strictEqual(refused.status, 410, await refused.clone().text());
		strictEqual((await json(refused)).error, "attachment_original_unavailable");
		strictEqual(t.w.store.agentStage(String(pending.transferId))?.state, "unknown");
		strictEqual(t.sealed().length, 0);
	}) },
	{ name: "T22-F: the export preflight refuses an empty or non-string operation key or target agent", run: async (m) => {
		const a = attachmentWorld(m.attachments);
		try {
			a.store.createConversation("conv-t22i", "agent", "t22i");
			const selected = await a.select("input.txt", "T22_GUARD_INPUT", DRAFTS[2], "conv-t22i");
			await a.send({ convId: "conv-t22i", attachments: [selected.attachmentId] });
			const select = (operationKey: unknown, targetAgentId: unknown) => a.service.selectExport({ source: { convId: "conv-t22i", recipient: { kind: "agent", id: "t22i" } },
				attachmentId: selected.attachmentId, targetAgentId, operationKey } as Parameters<typeof a.service.selectExport>[0]);
			for (const [operationKey, targetAgentId] of [["", "t22t"], [7, "t22t"], ["op-input", ""], ["op-input", 7]] as const) {
				throws(() => select(operationKey, targetAgentId), (error: Error & { code?: string }) => error.code === "invalid_attachment_input", JSON.stringify([operationKey, targetAgentId]));
			}
			strictEqual(select("op-input", "t22t").attachmentId, selected.attachmentId);
		} finally { a.close(); }
	} },
	{ name: "T22-A: a binding replaced during the export preflight refuses the stage before it exists", run: (m) => withTransfer(m, async (t) => {
		const select = t.a.service.selectExport.bind(t.a.service);
		// A newer owner input of the source conversation lands while the preflight runs: the call's binding is no longer current.
		t.a.service.selectExport = (input: Parameters<typeof select>[0]) => {
			const receipt = select(input);
			const binding = t.w.store.agentBinding(t.w.conv);
			ok(binding);
			t.w.store.recordAgentBinding({ ...binding, ownerInputRevision: binding.ownerInputRevision + 1 });
			return receipt;
		};
		const refused = await t.stage({ attachmentId: t.sent.own });
		strictEqual(refused.status, 403, await refused.clone().text());
		strictEqual((await json(refused)).error, "binding_mismatch");
		deepStrictEqual([t.exports.length, t.sealed().length], [0, 0]);
	}) },
	{ name: "T22-D10: a peer request's scan call copies its own outputs, never the recipient's public outputs (startScan)", run: (m) => withPeer(m, async ({ api }) => {
		const input: Record<string, unknown> = { pattern: "T22_", path: "outputs" };
		strictEqual(await api.emit("tool_call", { toolName: "grep", toolCallId: "t22-peer-scan", input }), undefined);
		const copied = String(input.path);
		try { deepStrictEqual(filesUnder(copied), ["own.ts"]); }
		finally { await api.emit("tool_result", { toolName: "grep", toolCallId: "t22-peer-scan", input, content: [], isError: false }); }
		strictEqual(existsSync(copied), false);
	}) },
	{ name: "T22-D10: a peer request's code tools launch over the peer copy: source, notes, MEMORY.md and its own outputs, never the public outputs (runCode)", run: (m) => withPeer(m, async ({ api, knowledge }) => {
		// The launch itself is a stand-in that exits 1 (no language server runs); the copy it was given reaches the trash call.
		const projects: Record<string, string>[] = [];
		const restore = m.execution.installExecutionHost({ sandboxExec: "/usr/bin/false", codeTools: { lsp: { command: [process.execPath], readRoots: [], executables: [] } },
			trash: async (root) => {
				const project = join(root, "project");
				projects.push(Object.fromEntries(filesUnder(project).map((path) => [path, readFileSync(join(project, path), "utf8")])));
				rmSync(root, { recursive: true, force: true });
			} });
		try {
			const registry = (globalThis as unknown as Record<symbol, WeakMap<object, (request: unknown) => Promise<unknown>> | undefined>)[Symbol.for("zgw.agentCodeExecution")];
			const runCode = registry?.get(api.context.sessionManager);
			ok(runCode, "no code runner installed for the session");
			await rejects(runCode({ kind: "lsp", tool: "symbols", args: { filePath: join(knowledge, "outputs", "own.ts") }, entry: import.meta.path, authorize: () => {} }),
				/agent_code_runtime_failed/);
		} finally { restore(); }
		deepStrictEqual(projects, [{ "MEMORY.md": "MEMORY_FIXTURE", "notes/n.md": "T22_NOTE\n", "outputs/own.ts": "export const T22_OWN_OUTPUT = 1;\n" }]);
	}) },
	{ name: "T22-D10: the code tools' peer copy is the peer rule; AST paths map into it and a peer edit is refused before any write", run: async (m) => {
		const world = peerCopyWorld(true), into = realpathSync(mkdtempSync(join(tmpdir(), "t22-d10-code-")));
		try {
			const project = new m.adapters.CodeProject({ knowledge: world.knowledge, queue: (_path, action) => action(),
				check: (_path, write) => { if (write) throw new Error("t22_peer_write_refused"); },
				fill: (target) => { m.control.peerScanCopy({ agents: world.agents, knowledge: world.knowledge, request: world.request, into: target, paths: [world.knowledge], bytes: true }); } });
			project.copy(into);
			deepStrictEqual(filesUnder(into), ["MEMORY.md", "notes/n.md", "outputs/deep/own.md", "source/s.md"]);
			// ast_grep runs through the same runCode -> CodeProject copy: its working folder and paths name this copy.
			const args = m.adapters.codeCallArgs("ast", "search", { pattern: "x", paths: ["outputs"] }, { knowledge: world.knowledge, copy: into, home: tmpdir() });
			deepStrictEqual([args.workdir, args.paths], [into, [join(into, "outputs")]]);
			deepStrictEqual(await project.apply(into, false), []);
			writeFileSync(join(into, "outputs", "deep", "own.md"), "T22_D10_CHANGED");
			await rejects(project.apply(into, true), /t22_peer_write_refused/);
			strictEqual(readFileSync(join(world.request, "outputs", "deep", "own.md"), "utf8"), "T22_D10_OWN");
		} finally { rmSync(into, { recursive: true, force: true }); world.close(); }
	} },
	{ name: "T22-D10: a peer copy of the knowledge folder holds source, notes, MEMORY.md and the request's own outputs, never the public outputs", run: (m) => {
		const world = peerCopyWorld(true);
		try {
			deepStrictEqual(filesOnly(world.copy(m, ["."])), { "MEMORY.md": "T22_D10_MEMORY", "notes/n.md": "T22_D10_NOTE", "outputs/deep/own.md": "T22_D10_OWN",
				"source/s.md": "T22_D10_SOURCE" });
		} finally { world.close(); }
	} },
	{ name: "T22-D10: a peer's named outputs paths read the request's folder; a public output and another top-level folder are left out", run: (m) => {
		const world = peerCopyWorld(true);
		try {
			deepStrictEqual(filesOnly(world.copy(m, ["outputs", "outputs/public.md", "other", "notes/n.md"])), { "notes/n.md": "T22_D10_NOTE", "outputs/deep/own.md": "T22_D10_OWN" });
			deepStrictEqual(filesOnly(world.copy(m, ["outputs/deep/own.md"])), { "outputs/deep/own.md": "T22_D10_OWN" });
			deepStrictEqual(world.copy(m, ["outputs/public.md"]), { "outputs/": "" });
		} finally { world.close(); }
	} },
	{ name: "T22-D10: a request that has written nothing yet scans an empty outputs folder, never the public one", run: (m) => {
		const world = peerCopyWorld(false);
		try {
			const copied = world.copy(m, [".", "outputs"]);
			strictEqual(copied["outputs/"], "");
			deepStrictEqual(filesOnly(copied), { "MEMORY.md": "T22_D10_MEMORY", "notes/n.md": "T22_D10_NOTE", "source/s.md": "T22_D10_SOURCE" });
		} finally { world.close(); }
	} },
];
