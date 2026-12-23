import { expect } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { admissionWorld, permissionWorld } from "../fixtures/agent-collaboration-admission-world.ts";
import { CollaborationAdmission } from "../../src/agent/collaboration-admission.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { SOURCE_GUARDS } from "../fixtures/agent-collaboration-admission-sources.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

type Storage = typeof import("../../src/store.ts");
export const GUARDS: readonly { readonly name: string; readonly run: (module: Storage) => void }[] = [
	...SOURCE_GUARDS,
	{
		name: "authored source remains delegated through turn and consumption",
		run(Storage) {
			// Given: one delegated input, with no owner message to borrow.
			const dir = mkdtempSync(join(tmpdir(), "admission-store-"));
			const store = new Storage.Store(dir);
			try {
				store.createConversation("target", "Target");
				const source = { origin: "agent_collaboration", input_ref: {
					request_id: "request", activation_id: "activation", direction: "request", message_seq: 1,
				} } as const;
				const input = store.appendEvent("target", "main.input", { ...source,
					session_path: "session", handoff: null, input_id: "exact", native_identity: true, wire_message: "literal" });
				// When: the common journal interprets a peer-only turn.
				const turn = store.mainTurn("target");
				// Then: the source is never an invented owner.
				expect(turn?.source).toEqual(source);
				expect(store.mainUserInput("target", "session", "literal", "another")).toBeNull();
				expect(store.mainUserInput("target", "session", "literal", "exact")?.seq).toBe(input.seq);
			} finally { store.close(); removeOwnedTemp(dir); }
		},
	},
	{
		name: "FIFO rejects a later activation without changing its journal",
		run(Storage) {
			// Given: two independently accepted equal-text requests.
			const w = admissionWorld(Storage);
			try {
				const first = w.enqueue("first"), second = w.enqueue("second");
				// When: a caller attempts to skip the first eligible input.
				expect(() => w.admit(second)).toThrow("activation_revision_conflict");
				// Then: neither an input journal nor a claim was created.
				expect(w.store.nextAgentInput("target")?.activation.id).toBe(first.activation.id);
				expect(w.store.lastSeq("target", "main.input")).toBe(0);
			} finally { w.close(); }
		},
	},
	{
		name: "cancelled head leaves the next eligible request runnable",
		run(Storage) {
			// Given: queued requests, with the first cancelled through its owner binding.
			const w = admissionWorld(Storage);
			try {
				const first = w.enqueue("first"), second = w.enqueue("second");
				w.store.cancelAgentRequest({ requestId: first.request.id, expectedRevision: first.request.revision, reason: "fixture" }, w.main);
				// When: the shared queue selects its next input.
				const next = w.store.nextAgentInput("target");
				// Then: cancellation does not discard the independent request.
				expect(next?.activation.id).toBe(second.activation.id);
				expect(w.admit(second).type).toBe("main.input");
			} finally { w.close(); }
		},
	},
	{
		name: "binding CAS rejects an observed generation replacement",
		run(Storage) {
			// Given: the candidate captured the old binding before native provisioning.
			const w = admissionWorld(Storage);
			try {
				const item = w.enqueue("first");
				w.store.recordAgentBinding({ ...w.target, gatewayGeneration: "generation:2" });
				// When: the old candidate attempts its atomic journal claim.
				expect(() => w.admit(item)).toThrow("binding_conflict");
				// Then: the newer binding and definitely queued state survive.
				expect(w.store.agentBinding("target")?.gatewayGeneration).toBe("generation:2");
				expect(w.store.getAgentActivation(item.activation.id)?.state).toBe("queued");
			} finally { w.close(); }
		},
	},
	{
		name: "owner admission wins before peer claim",
		run(Storage) {
			// Given: a peer candidate followed by durable owner acceptance.
			const w = admissionWorld(Storage);
			try {
				const item = w.enqueue("first");
				w.store.acceptMainUser("target", { text: "Owner priority" });
				// When: the peer attempts to claim the conversation.
				expect(() => w.admit(item)).toThrow("conversation_busy");
				// Then: no peer input crossed the write boundary.
				expect(w.store.lastSeq("target", "main.input")).toBe(0);
				expect(w.store.getAgentActivation(item.activation.id)?.state).toBe("queued");
			} finally { w.close(); }
		},
	},
	{
		name: "stale request revision cannot allocate an input",
		run(Storage) {
			// Given: a real queued activation and a stale request revision.
			const w = admissionWorld(Storage);
			try {
				const item = w.enqueue("first");
				// When: the compare-and-set supplies the wrong expected revision.
				expect(() => w.store.admitAgentInput({ ...item.input, requestRevision: 0 }, item.binding, w.gate)).toThrow("activation_revision_conflict");
				// Then: no binding or journal was changed.
				expect(w.store.agentBinding("target")).toEqual(w.target);
				expect(w.store.lastSeq("target", "main.input")).toBe(0);
			} finally { w.close(); }
		},
	},
	{
		name: "equal text with another native input cannot prove consumption",
		run(Storage) {
			// Given: one admitted peer and an equal-text entry with another clientInputId.
			const w = admissionWorld(Storage);
			try {
				const item = w.enqueue("first"), input = w.admit(item);
				const other = w.entry(item.binding, "different-input");
				// When: that entry is presented as consumption of the admitted input.
				expect(() => w.store.consumeMainInput(input, other)).toThrow("consumption_evidence_required");
				// Then: neither shared consumption nor activation consumption was recorded.
				expect(w.store.mainInputConsumed(input)).toBe(false);
				expect(w.store.getAgentActivation(item.activation.id)?.state).toBe("attempted");
			} finally { w.close(); }
		},
	},
	{
		name: "consumption requires the actual persisted native entry",
		run(Storage) {
			// Given: exact client identity but an entry ID not stored in the ledger.
			const w = admissionWorld(Storage);
			try {
				const item = w.enqueue("first"), input = w.admit(item), native = w.entry(item.binding);
				// When: a fabricated entry reference is substituted.
				expect(() => w.store.consumeMainInput(input, { ...native, entry: { ...native.entry, entryId: "invented-entry" } })).toThrow("consumption_evidence_required");
				// Then: ACK and consumption remain separate.
				expect(w.store.mainInputConsumed(input)).toBe(false);
			} finally { w.close(); }
		},
	},
	{
		name: "consumed before ACK retains exact journal source and monotonic evidence",
		run(Storage) {
			// Given: a real queued/claimed Store activation and its native ledger row.
			const w = admissionWorld(Storage);
			try {
				const item = w.enqueue("first"), input = w.admit(item), native = w.entry(item.binding);
				w.store.consumeMainInput(input, native);
				const consumed = w.store.getAgentActivation(item.activation.id);
				if (!consumed) throw new TypeError("activation_missing");
				// When: the earlier prompt acknowledgement arrives late.
				w.store.recordAgentActivationEvidence({ activationId: consumed.id, expectedRevision: 2, state: "acknowledged" }, item.binding);
				w.store.ackMainInput(input);
				// Then: actual identity, entry and source persist once; ACK cannot roll them back.
				expect(w.store.getAgentActivation(consumed.id)).toEqual(consumed);
				expect(consumed.inputSeq).toBe(input.seq);
				expect(consumed.consumedEntry).toBe(native.entry.entryId);
				expect(w.store.mainConsumedSource("target")?.origin).toBe("agent_collaboration");
				expect(w.store.eventsAfter("target", input.seq, -1).filter(e => e.type === "main.input.consumed")).toHaveLength(1);
			} finally { w.close(); }
		},
	},
	{
		name: "a second peer cannot claim an unquiesced conversation",
		run(Storage) {
			// Given: the first input is consumed, but no native settlement was proved.
			const w = admissionWorld(Storage);
			try {
				const first = w.enqueue("first"), second = w.enqueue("second"), input = w.admit(first);
				w.store.consumeMainInput(input, w.entry(first.binding));
				// When: a second claim attempts to use the still active conversation.
				expect(() => w.store.admitAgentInput({ ...second.input, previousBinding: first.binding }, second.binding, w.gate)).toThrow("conversation_busy");
				// Then: the second input remains queued.
				expect(w.store.getAgentActivation(second.activation.id)?.state).toBe("queued");
			} finally { w.close(); }
		},
	},
	{
		name: "owner replacement interrupts only the bound collaboration request",
		run(Storage) {
			// Given: one consumed peer and a second independent queued peer.
			const w = admissionWorld(Storage);
			try {
				const first = w.enqueue("first"), second = w.enqueue("second"), input = w.admit(first);
				w.store.consumeMainInput(input, w.entry(first.binding));
				const owner = w.store.acceptMainUser("target", { text: "Owner replacement" });
				// When: the actual owner binding supersedes the collaboration binding.
				w.store.recordAgentBinding({ ...w.target, inputId: "new-owner", ownerInputRevision: owner.seq });
				// Then: old capabilities cannot complete that request or affect the other root.
				expect(w.store.getAgentRequest(first.request.id)?.state).toBe("interrupted");
				expect(w.store.getAgentRequest(second.request.id)?.state).toBe("queued");
			} finally { w.close(); }
		},
	},
	{
		name: "permission dispatcher allocates one exact continuation",
		run(Storage) {
			// Given: Store-recorded owner decision, linked native input and typed provider outcome.
			const w = permissionWorld(Storage);
			try {
				// When: the dispatcher consumes the same outcome twice.
				const first = w.store.dispatchCollaborationPermission(w.outcome, w.item.binding, w.gate);
				const duplicate = w.store.dispatchCollaborationPermission(w.outcome, w.item.binding, w.gate);
				// Then: one activation owns the original operation, not a new request.
				expect(duplicate.id).toBe(first.id);
				expect(w.store.agentActivations(w.item.request.id)).toHaveLength(2);
				const request = w.store.getAgentRequest(w.item.request.id);
				if (!request) throw new TypeError("request_missing");
				const binding = { ...w.item.binding, activationId: first.id, inputId: first.inputId };
				const input = w.store.admitAgentInput({ activationId: first.id, activationRevision: first.revision,
					requestRevision: request.revision, previousBinding: w.item.binding, wireMessage: "permission", nativeIdentity: true }, binding, w.gate);
				expect(w.store.mainTurn("target")?.source).toEqual({ origin: "agent_tool_permission", input_ref: { ...w.outcome, activation_id: first.id } });
				expect(w.store.getEvent(input.seq)?.type).toBe("main.input");
			} finally { w.close(); }
		},
	},
	{
		name: "permission outcome rejects every changed provenance field",
		run(Storage) {
			// Given: a stored outcome from a SQLite provider.
			const w = permissionWorld(Storage);
			try {
				// When: any exact typed selector or authority revision changes.
				for (const [key, value] of Object.entries(w.outcome)) {
					const changed = { ...w.outcome, [key]: typeof value === "number" ? value + 1 : `${value}-other` };
					expect(() => w.store.dispatchCollaborationPermission(changed, w.item.binding, w.gate)).toThrow();
				}
				// Then: no forged continuation was allocated.
				expect(w.store.agentActivations(w.item.request.id)).toHaveLength(1);
			} finally { w.close(); }
		},
	},
	{
		name: "permission changed policy after queue cannot cross admission",
		run(Storage) {
			// Given: a queued continuation and a subsequently revised real provider row.
			const w = permissionWorld(Storage);
			try {
				const activation = w.store.dispatchCollaborationPermission(w.outcome, w.item.binding, w.gate);
				w.db.query("UPDATE admission_outcome SET data=? WHERE id=?").run(JSON.stringify({ ...w.outcome, policyRevision: 3 }), w.outcome.decisionId);
				const request = w.store.getAgentRequest(w.item.request.id);
				if (!request) throw new TypeError("request_missing");
				// When: the stale queued outcome reaches the final input CAS.
				expect(() => w.store.admitAgentInput({ activationId: activation.id, activationRevision: activation.revision,
					requestRevision: request.revision, previousBinding: w.item.binding, wireMessage: "permission", nativeIdentity: true },
				{ ...w.item.binding, activationId: activation.id, inputId: activation.inputId }, w.gate)).toThrow("permission_outcome_conflict");
				// Then: original input and binding remain the owner of the blocked operation.
				expect(w.store.agentBinding("target")).toEqual(w.item.binding);
				expect(w.store.getAgentActivation(activation.id)?.state).toBe("queued");
			} finally { w.close(); }
		},
	},
	{
		name: "combined capability absence cannot fall back to standalone",
		run(Storage) {
			// Given: combined mode explicitly requires the external 294 provider.
			const w = admissionWorld(Storage);
			try {
				const files = new AgentFileStore({ ZIGMINI_HOME: w.root });
				const combined = new CollaborationAdmission(w.store, files, { mode: "authority" });
				// When: the adapter is unavailable at admission.
				expect(() => combined.gate()).toThrow("authority_adapter_required");
				// Then: ordinary standalone mode remains a separate explicit policy.
				expect(new CollaborationAdmission(w.store, files).gate().mode).toBe("standalone");
			} finally { w.close(); }
		},
	},
];
