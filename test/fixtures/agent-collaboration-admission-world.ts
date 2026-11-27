import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import type { Store, LedgerEntryInput } from "../../src/store.ts";
import type { CollaborationBinding, CollaborationGate, CollaborationPermissionOutcome } from "../../src/agent/collaboration-types.ts";
import { removeOwnedTemp } from "./owned-temp.ts";

export function admissionWorld(Storage: typeof import("../../src/store.ts")) {
	const root = mkdtempSync(join(tmpdir(), "admission-world-")), store = new Storage.Store(root);
	const db = new Database(join(root, "gateway.sqlite"));
	db.exec("CREATE TABLE admission_outcome (id TEXT PRIMARY KEY, data TEXT)");
	const gate: CollaborationGate = { mode: "authority", assertAccess: () => undefined,
		access: (_tx, agentId) => ({ agentId, lifecycleEpoch: 1, accessState: "open", authorityEpoch: 4, policyRevision: 2 }),
		permissionOutcome(tx, decisionId) {
			const row = tx.query<{ data: string }, [string]>("SELECT data FROM admission_outcome WHERE id=?").get(decisionId);
			const outcome: CollaborationPermissionOutcome | null = row ? JSON.parse(row.data) : null;
			return outcome;
		} };
	const actor = (conv: string, agentId: string | null): CollaborationBinding => {
		store.createConversation(conv, conv, agentId ?? undefined); store.setThread(conv, `session:${conv}`);
		const binding: CollaborationBinding = { convId: conv, agentId, lifecycleEpoch: agentId ? store.ensureAgentLifecycle(agentId) : 1,
			inputId: `owner:${conv}`, activationId: null, ownerInputRevision: 0, sessionPath: `session:${conv}`, durableSessionId: `durable:${conv}`,
			gatewayGeneration: "generation:1", definitionSha: "definition" };
		store.recordAgentBinding(binding); return binding;
	};
	const main = actor("main", null), target = actor("target", "agent");
	const enqueue = (key: string) => {
		const receipt = store.acceptAgentRequest({ toolCallId: key, targetAgentId: "agent", kind: "task", text: "Equal input", files: [] }, main, gate);
		const request = store.getAgentRequest(receipt.requestId), activation = store.agentActivations(receipt.requestId)[0];
		if (!request || !activation) throw new TypeError("fixture_request_missing");
		const binding = { ...target, inputId: activation.inputId, activationId: activation.id };
		const input = { activationId: activation.id, activationRevision: activation.revision, requestRevision: request.revision,
			previousBinding: store.agentBinding("target"), wireMessage: "literal", nativeIdentity: true };
		return { request, activation, binding, input };
	};
	return {
		root, store, db, gate, main, target, enqueue,
		admit(item: ReturnType<typeof enqueue>) { return store.admitAgentInput(item.input, item.binding, gate); },
		entry(binding: CollaborationBinding, clientInputId = binding.inputId) {
			const entry: LedgerEntryInput = { entryId: `entry:${clientInputId}`, parentId: null, type: "message", role: "user",
				ts: null, stopReason: null, customType: null, notificationId: null, clientInputId, text: "literal", data: null };
			store.rebuildLedger(binding.convId, binding.sessionPath, binding.durableSessionId, [entry], entry.entryId);
			const saved = store.ledgerUser(binding.sessionPath, { clientInputId });
			if (!saved) throw new TypeError("fixture_entry_missing");
			return { entry: saved, durableId: binding.durableSessionId };
		},
		// Bug 469: the world removes its own folder.
		close() { db.close(); store.close(); removeOwnedTemp(root); },
	};
}

/** Unit authority provider: real SQLite rows, not a claim of actual 294 owner ingress. */
/**
 * A 294 grant card exactly as 294 stores it (permission:false, purpose agent_tool_grant, closed by the owner answer with
 * its submission), linked to the asking execution the way Store.createCollaborationToolRequest links it.
 */
export function answeredToolGrantCard(store: Store, db: Database, ownerConv: string, activationId: string) {
	const decision = store.createDecision({ ownerConv, scope: `conv:${ownerConv}`, sourceSessionPath: null, sourceRequestId: `agent-tool:${crypto.randomUUID()}`,
		method: "confirm", permission: false, required: true, payload: { purpose: "agent_tool_grant" }, bindingState: "closed" });
	db.query("INSERT INTO decision_purposes (decision_id, purpose) VALUES (?, 'agent_tool_grant')").run(decision.id);
	store.linkAgentDecision(decision.id, activationId);
	db.query(`UPDATE decisions SET status = 'closed', reason = 'tool_grant_allowed', revision = revision + 1, submission_id = ?, submission_revision = ?,
		submission_mode = 'answer', answer = ? WHERE id = ?`).run(crypto.randomUUID(), decision.revision, JSON.stringify({ toolGrant: { choice: "allow", proposalDigest: "0".repeat(64) } }), decision.id);
	const answered = store.getDecision(decision.id);
	if (!answered) throw new TypeError("fixture_card_missing");
	return answered;
}

export function permissionWorld(Storage: typeof import("../../src/store.ts")) {
	const w = admissionWorld(Storage), item = w.enqueue("permission");
	const input = w.admit(item);
	w.store.consumeMainInput(input, w.entry(item.binding));
	const active = w.store.getAgentActivation(item.activation.id);
	if (!active?.binding) throw new TypeError("fixture_activation_missing");
	const answered = answeredToolGrantCard(w.store, w.db, "target", active.id);
	const outcome: CollaborationPermissionOutcome = { decisionId: answered.id, decisionRevision: answered.revision, outcome: "allowed",
		logicalOperationId: "operation", continuationId: "continuation", collaborationRequestId: item.request.id,
		blockedActivationId: active.id, originInputSeq: active.inputSeq, lifecycleEpoch: 1, authorityEpoch: 4, policyRevision: 2 };
	w.db.query("INSERT INTO admission_outcome VALUES (?,?)").run(answered.id, JSON.stringify(outcome));
	w.store.settleAgentActivation({ activationId: active.id, expectedRevision: active.revision, settlementId: "settlement", ownedInFlight: 0, reconciled: true }, item.binding);
	w.store.appendEvent("target", "turn.completed", { source: Storage.mainInputSource(JSON.parse(JSON.stringify(input.data))) });
	return { ...w, item, input, outcome };
}

/** Store contract fixture only: no document capability or native PDF release is claimed. */
export function artifactAdmissionWorld(Storage: typeof import("../../src/store.ts")) {
	const w = admissionWorld(Storage), item = w.enqueue("artifact");
	const input = w.admit(item);
	w.store.consumeMainInput(input, w.entry(item.binding));
	const running = w.store.getAgentRequest(item.request.id);
	if (!running) throw new TypeError("request_missing");
	const artifacts = w.store.prepareAgentResult({ requestId: running.id, expectedRevision: running.revision,
		files: [{ sha256: "a".repeat(64), bytes: 10, mediaType: "application/pdf", name: "result.pdf", sealedName: "sealed" }] }, item.binding);
	const active = w.store.getAgentActivation(item.activation.id);
	if (!active) throw new TypeError("activation_missing");
	w.store.settleAgentActivation({ activationId: active.id, expectedRevision: active.revision, settlementId: "settled", ownedInFlight: 0, reconciled: true }, item.binding);
	const preparing = w.store.getAgentRequest(running.id);
	if (!preparing) throw new TypeError("request_missing");
	const result = w.store.commitAgentResult({ requestId: running.id, expectedRevision: preparing.revision, toolCallId: "result",
		outcome: "completed", text: "DONE", artifacts: artifacts.map(a => a.id) }, item.binding, w.gate);
	const artifact = result.manifest[0];
	if (!artifact) throw new TypeError("artifact_missing");
	// The result notification is deliberately not consumed: this test exercises an explicit owner read.
	const journal = w.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: 0 },
		session_path: w.main.sessionPath, handoff: null, input_id: w.main.inputId });
	const reader = w.store.beginAgentArtifactRead({ requestId: running.id, artifactId: artifact.id, readOperationId: "read" }, w.main, w.gate);
	const hold = w.store.createArtifactSecurityHold({ readOperationId: reader.readId, originInputSeq: journal.seq,
		ownerPrincipalRef: "fixture-owner", readArguments: { requestId: running.id, artifactId: artifact.id, view: "text" },
		representation: { sha256: "b".repeat(64), revision: 1, view: "text", range: { start: 0, end: 10 },
			coverageDigest: "coverage", scanRevision: "scan" } }, w.main, w.gate);
	w.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
	const settled = w.store.settleArtifactRead(hold.id, { settlementId: "read-settled", ownedInFlight: 0, reconciled: true }, w.main);
	w.store.appendEvent("main", "turn.completed", {});
	const reviewed = w.store.reviewArtifactHold({ holdId: hold.id, expectedRevision: settled.revision, submissionId: crypto.randomUUID(),
		scopeDigest: hold.scopeDigest, choice: "allow", ownerPrincipalRef: "fixture-owner" }, w.main, w.gate);
	w.store.resumeArtifactRead({ holdId: hold.id, expectedRevision: reviewed.revision, resumeSubmissionId: crypto.randomUUID(),
		readOperationId: reader.readId, scopeDigest: hold.scopeDigest, ownerPrincipalRef: "fixture-owner" }, w.main, w.gate);
	const queued = w.store.nextArtifactReadInput("main");
	if (!queued) throw new TypeError("read_queue_missing");
	const fresh = { ...w.main, inputId: crypto.randomUUID(), activationId: null, readContinuationId: hold.continuation.id };
	return { ...w, hold: queued.hold, fresh, admission: { holdId: hold.id, expectedRevision: queued.hold.revision,
		previousBinding: w.main, wireMessage: "read-continuation" } };
}
