import type { Store } from "../store.ts";
import type { AgentFileStore } from "./files.ts";
import { mergeAgentDefinition } from "./definition.ts";
import { CollaborationStoreError, type AgentRequest, type CollaborationGate, type CollaborationPermissionOutcome } from "./collaboration-types.ts";

export type CollaborationAuthority =
	| { readonly mode: "standalone" }
	| { readonly mode: "authority"; readonly provider?: Extract<CollaborationGate, { mode: "authority" }> };

/** One policy seam for HTTP admission and subsequent Hub dispatch; it never owns authority or sessions. */
export class CollaborationAdmission {
	constructor(private readonly store: Store, private readonly files: AgentFileStore,
		private readonly authority: CollaborationAuthority = { mode: "standalone" },
		/** The 293 attachment eligibility that every stage and seal of an attachment source re-checks inside the Store transaction. */
		private readonly exports?: Pick<CollaborationGate, "assertSelectedExportEligible">) {}

	gate(request?: AgentRequest): CollaborationGate {
		const authority = this.authority;
		if (authority.mode === "authority" && !authority.provider) throw new CollaborationStoreError("authority_adapter_required", 503);
		const provider = authority.mode === "authority" ? authority.provider : undefined;
		return { ...(provider ?? { mode: "standalone" }), ...(this.exports ? { assertSelectedExportEligible: this.exports.assertSelectedExportEligible } : {}), assertAccess: (tx, source, target) => {
			provider?.assertAccess(tx, source, target);
			const sender = request ? request.requesterAgent : source.agentId;
			const recipient = request?.targetAgent ?? target.agentId;
			if (sender !== null) {
				const fields = mergeAgentDefinition(this.files.read(sender), this.files.readDefaults()).fields;
				const collaboration = fields.collaboration;
				if (typeof collaboration !== "object" || collaboration === null || !("targets" in collaboration) ||
					!Array.isArray(collaboration.targets) || !collaboration.targets.includes(recipient)) throw new CollaborationStoreError("target_forbidden");
				if (request && this.store.ensureAgentLifecycle(sender) !== request.requesterLifecycleEpoch) throw new CollaborationStoreError("lifecycle_conflict");
				if (request && provider) {
					const access = provider.access(tx, sender);
					if (access.accessState !== "open") throw new CollaborationStoreError("agent_access_blocked", 403);
					if (access.authorityEpoch !== request.requesterAuthorityEpoch) throw new CollaborationStoreError("authority_epoch_mismatch");
				}
			}
			return undefined;
		} };
	}

	permission(outcome: CollaborationPermissionOutcome) {
		const gate = this.gate();
		if (gate.mode !== "authority") throw new CollaborationStoreError("authority_adapter_required", 503);
		// 292 N6: the answer continues the asking execution, identified by its own stored binding, never by whatever input
		// (an owner turn or an independent request) the conversation bound since.
		const binding = this.store.getAgentActivation(outcome.blockedActivationId)?.binding;
		if (!binding) throw new CollaborationStoreError("permission_outcome_conflict");
		// Q1 (operator decision): a deny or cancel of a parked request's card ends that request; it is never resumed.
		if (outcome.outcome !== "allowed" && this.store.agentInputOvertaken(binding)) {
			this.store.endParkedPermission(outcome, binding, gate);
			return null;
		}
		return this.store.dispatchCollaborationPermission(outcome, binding, gate);
	}

	/** Todo 23 (Q2): the owner-answered stage's continuation, through the same dispatcher and gate. */
	stage(transferId: string) {
		return this.store.dispatchCollaborationStage(transferId, this.gate());
	}
}
