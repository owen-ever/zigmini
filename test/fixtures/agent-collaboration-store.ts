import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import type { Store } from "../../src/store.ts";
import type { CollaborationBinding, CollaborationGate } from "../../src/agent/collaboration-types.ts";
import { removeOwnedTemp } from "./owned-temp.ts";

export function world(Storage: typeof import("../../src/store.ts")) {
	const dir = mkdtempSync(join(tmpdir(), "collaboration-store-"));
	const store = new Storage.Store(dir);
	const db = new Database(join(dir, "gateway.sqlite"));
	const connections = new Set<Store>([store]);
	db.exec("CREATE TABLE fixture_policy (source TEXT, target TEXT, allowed INTEGER, PRIMARY KEY(source,target))");
	db.exec("CREATE TABLE fixture_exports (grant_id TEXT PRIMARY KEY, revision INTEGER, revoked INTEGER, digest TEXT)");
	const gate: CollaborationGate = {
		mode: "standalone",
		assertAccess(tx, source, target) {
			const row = tx.query<{ allowed: number }, [string, string]>(
				"SELECT allowed FROM fixture_policy WHERE source = ? AND target = ?").get(source.convId, target.convId);
			if (row?.allowed !== 1) throw new Error("fixture_policy_denied");
		},
		assertSelectedExportEligible(tx, receipt) {
			const row = tx.query<{ revision: number; revoked: number; digest: string }, [string]>("SELECT revision,revoked,digest FROM fixture_exports WHERE grant_id=?").get(receipt.sourceGrantId);
			if (!tx.inTransaction || !row || row.revoked !== 0 || row.revision !== receipt.sourceGrantRevision || row.digest !== receipt.originalSha256) throw new Error("fixture_export_ineligible");
		},
	};
	function actor(id: string): CollaborationBinding {
		const agentId = id === "main" ? null : id;
		store.createConversation(id, id, agentId ?? undefined);
		store.setThread(id, `session:${id}`);
		const lifecycleEpoch = agentId === null ? 1 : store.ensureAgentLifecycle(agentId);
		const binding: CollaborationBinding = {
			convId: id, agentId, lifecycleEpoch, inputId: `owner:${id}`, activationId: null,
			sessionPath: `session:${id}`, durableSessionId: `durable:${id}`, gatewayGeneration: "generation:1",
			definitionSha: "definition:1", ownerInputRevision: 1,
		};
		store.recordAgentBinding(binding);
		return binding;
	}
	const main = actor("main");
	const actors = ["A", "B", "C", "D", "E", "F", "G"].map(actor);
	for (const source of [main, ...actors]) for (const target of actors) {
		db.query("INSERT INTO fixture_policy VALUES (?, ?, 1)").run(source.convId, target.convId);
	}
	return {
		dir, store, db, gate, main, actors, actor,
		reopen() { const next = new Storage.Store(dir); connections.add(next); return next; },
		close() {
			for (const connection of connections) connection.close();
			db.close();
			console.log("T2_DB_CLOSED", JSON.stringify({ dir, connections: connections.size }));
			// Bug 469: the world removes its own folder; a plain `bun test` has no run temp folder that removes it.
			removeOwnedTemp(dir);
		},
	};
}

export const request = (toolCallId = "call:1", targetAgentId = "A") => ({
	toolCallId, targetAgentId, kind: "question" as const, text: "Question", files: [],
});

export function consume(w: ReturnType<typeof world>, requestId: string): CollaborationBinding {
	const queued = w.store.agentActivations(requestId).find(a => a.direction === "request");
	const saved = queued ? w.store.agentBinding(queued.targetConv) : null;
	const request = w.store.getAgentRequest(requestId);
	if (!queued || !saved || !request) throw new TypeError("fixture_activation_missing");
	const binding = { ...saved, activationId: queued.id, inputId: queued.inputId };
	w.store.recordAgentBinding(binding);
	const claimed = w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: request.revision }, binding, w.gate);
	w.store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, binding);
	return binding;
}

export function settle(w: ReturnType<typeof world>, binding: CollaborationBinding): void {
	const activation = binding.activationId === null ? null : w.store.getAgentActivation(binding.activationId);
	if (!activation) throw new TypeError("fixture_activation_missing");
	w.store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: `settled:${activation.id}`, ownedInFlight: 0, reconciled: true }, binding);
}

export function finish(w: ReturnType<typeof world>, binding: CollaborationBinding) {
	settle(w, binding);
	const activation = binding.activationId === null ? null : w.store.getAgentActivation(binding.activationId);
	const req = activation ? w.store.getAgentRequest(activation.requestId) : null;
	if (!req) throw new TypeError("fixture_request_missing");
	return w.store.commitAgentResult({ requestId: req.id, expectedRevision: req.revision, toolCallId: `result:${req.id}`, outcome: "completed", text: "DONE", artifacts: [] }, binding, w.gate);
}
