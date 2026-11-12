import { expect } from "bun:test";
import { admissionWorld, permissionWorld, artifactAdmissionWorld } from "./agent-collaboration-admission-world.ts";
import type { MainInputSource } from "../../src/store.ts";

type Storage = typeof import("../../src/store.ts");
const sources: readonly MainInputSource[] = [
	{ origin: "agent_tool_permission", input_ref: { activation_id: "continuation", decisionId: "decision", decisionRevision: 3,
		outcome: "allowed", logicalOperationId: "operation", continuationId: "continuation", collaborationRequestId: "request",
		blockedActivationId: "blocked", originInputSeq: 1, lifecycleEpoch: 1, authorityEpoch: 4, policyRevision: 2 } },
	{ origin: "collaboration_artifact_read", input_ref: { holdId: "hold", readOperationId: "read", continuationId: "continuation", reviewedScopeDigest: "scope" } },
];
export const SOURCE_GUARDS = [
	{
		name: "artifact admission binds one read-only native identity without an owner message",
		run(Storage: Storage) {
			// Given: a stored reviewed read with exact prior settlement; no external document provider is invoked.
			const w = artifactAdmissionWorld(Storage);
			try {
				// When: the shared Store admission claims the sole permitted fresh binding.
				const input = w.store.admitArtifactRead(w.admission, w.fresh, w.gate);
				// Then: the journal and real ledger receipt retain the read source and exact arguments.
				expect(w.store.mainTurn("main")?.source).toEqual({ origin: "collaboration_artifact_read",
					input_ref: { holdId: w.hold.id, readOperationId: w.hold.readOperationId,
						continuationId: w.hold.continuation.id, reviewedScopeDigest: w.hold.scopeDigest } });
				w.store.consumeMainInput(input, w.entry(w.fresh));
				expect(w.store.mainConsumedSource("main")?.origin).toBe("collaboration_artifact_read");
				expect(w.store.agentBinding("main")?.readContinuationId).toBe(w.hold.continuation.id);
				expect(w.store.artifactSecurityHold(w.hold.id)?.readArguments).toEqual(w.hold.readArguments);
				expect(w.store.lastSeq("main", "message.user")).toBe(0);
				expect(() => w.store.admitArtifactRead(w.admission, w.fresh, w.gate)).toThrow("artifact_resume_conflict");
			} finally { w.close(); }
		},
	},
	{
		name: "artifact admission rejects an unapproved binding transition",
		run(Storage: Storage) {
			// Given: the same persisted read and proposed continuation.
			const w = artifactAdmissionWorld(Storage);
			try {
				// When: the candidate silently changes the native generation as well as its input.
				expect(() => w.store.admitArtifactRead(w.admission, { ...w.fresh, gatewayGeneration: "other" }, w.gate)).toThrow("artifact_review_stale");
				// Then: no target binding or new journal was allocated.
				expect(w.store.artifactSecurityHold(w.hold.id)?.continuation.targetBinding).toBeNull();
				expect(w.store.agentBinding("main")).toEqual(w.main);
			} finally { w.close(); }
		},
	},
	...sources.map(source => ({
		name: `typed ${source.origin} ACK is not owner input or consumption`,
		run(Storage: Storage) {
			// Given: a journal source, not an owner message or permission producer.
			const w = admissionWorld(Storage);
			try {
				const input = w.store.appendEvent("target", "main.input", { ...source, session_path: "session:target",
					handoff: null, input_id: "exact", native_identity: true, wire_message: "literal" });
				// When: the transport acknowledges only that input.
				w.store.ackMainInput(input);
				// Then: typed provenance survives but no authority or consumption is invented.
				expect(w.store.mainTurn("target")?.source).toEqual(source);
				expect(w.store.mainConsumedSource("target")).toBeNull();
				expect(w.store.mainInputConsumed(input)).toBe(false);
				expect(w.store.lastSeq("target", "message.user")).toBe(0);
			} finally { w.close(); }
		},
	})),
	...(["denied", "cancelled"] as const).map(outcome => ({
		name: `permission ${outcome} continues the operation without terminating its request`,
		run(Storage: Storage) {
			// Given: a provider's stored typed denial/cancellation, not a generic owner answer.
			const w = permissionWorld(Storage);
			try {
				const result = { ...w.outcome, outcome };
				w.db.query("UPDATE admission_outcome SET data=? WHERE id=?").run(JSON.stringify(result), result.decisionId);
				// When: the sole dispatcher allocates its exact continuation.
				const activation = w.store.dispatchCollaborationPermission(result, w.item.binding, w.gate);
				// Then: the original collaboration is not automatically terminal.
				expect(activation.direction).toBe("owner_answer");
				expect(w.store.getAgentRequest(w.item.request.id)?.state).toBe("waiting_owner");
				expect(w.store.getEvent(activation.inputSeq)?.data).toEqual({ origin: "agent_tool_permission", outcome: result });
			} finally { w.close(); }
		},
	})),
	{
		name: "definitely rejected head preserves independent FIFO work",
		run(Storage: Storage) {
			// Given: two queued requests.
			const w = admissionWorld(Storage);
			try {
				const first = w.enqueue("first"), second = w.enqueue("second");
				// When: the first is definitively denied before native dispatch.
				w.store.rejectQueuedAgentInput(first.activation.id, "target_forbidden");
				// Then: the independent next request remains eligible, without replaying the denied request.
				expect(w.store.nextAgentInput("target")?.activation.id).toBe(second.activation.id);
				expect(w.store.getAgentActivation(first.activation.id)?.state).toBe("rejected");
			} finally { w.close(); }
		},
	},
] satisfies readonly { readonly name: string; readonly run: (module: Storage) => void }[];
