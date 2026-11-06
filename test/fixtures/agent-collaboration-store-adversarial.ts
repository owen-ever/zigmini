import { strictEqual, deepStrictEqual, throws, ok } from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { world, request, consume } from "./agent-collaboration-store.ts";
import { heldRead, publication } from "./agent-collaboration-store-artifacts.ts";
import { MessageGuard, defaultChecker } from "../../src/security-check.ts";
import type * as Storage from "../../src/store.ts";
import type { Guard } from "./mutation.ts";

type Modules = { readonly storage: typeof Storage };
export const ADVERSARIAL_GUARDS: readonly Guard<Modules>[] = [
	{ name: "migration rollback preserves legacy data and original decision CHECK", run: ({ storage }) => {
		// Given an old database with a conflict at the last new index.
		const dir = mkdtempSync(join(tmpdir(), "collaboration-store-migration-"));
		const db = new Database(join(dir, "gateway.sqlite"));
		db.exec("CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT,conv TEXT NOT NULL,type TEXT NOT NULL,data TEXT NOT NULL,ts TEXT NOT NULL); INSERT INTO events VALUES(7,'main','message.final','{}','fixture'); CREATE TABLE agent_collaboration_operation(sentinel TEXT)");
		try {
			// When migration fails after its collaboration DDL and decision rebuild.
			throws(() => new storage.Store(dir));
			// Then collaboration tables roll back, old data and its legacy CHECK survive.
			deepStrictEqual(db.query("SELECT name FROM sqlite_master WHERE name IN ('agent_requests','agent_lifecycle','agent_results')").all(), []);
			strictEqual(db.query<{ sql: string }, []>("SELECT sql FROM sqlite_master WHERE name='decisions'").get()?.sql.includes("'collaboration_stage'"), false);
			strictEqual(db.query<{ n: number }, []>("SELECT count(*) n FROM events WHERE seq=7").get()?.n, 1);
			db.exec("DROP TABLE agent_collaboration_operation");
			const migrated = new storage.Store(dir);
			migrated.close();
			const reopened = new storage.Store(dir);
			try { strictEqual(reopened.getEvent(7)?.type, "message.final"); }
			finally { reopened.close(); }
		} finally { db.close(); console.log("T2_MIGRATION_DB_CLOSED", dir); }
	} },
	{ name: "artifact hold survives legacy MessageGuard restart without failed or unconfirmed mutation", run: ({ storage }) => {
		// Given a real persisted artifact hold in the existing security_holds ledger.
		const w = world(storage);
		try {
			const p = heldRead(w);
			const reopened = w.reopen();
			// When legacy message restart reconciliation runs.
			const guard = new MessageGuard(defaultChecker(), null, () => {}, { store: reopened });
			try {
				// Then legacy selectors exclude the artifact and its exact durable record is untouched.
				deepStrictEqual(reopened.artifactSecurityHold(p.hold.id), p.hold);
				strictEqual(guard.detail(p.hold.id), null);
				deepStrictEqual(reopened.securityHolds(), []);
			} finally { guard.stop(); }
		} finally { w.close(); }
	} },
	...(["deny", "cancel"] as const).map(choice => ({
		name: `J04 ${choice} remains terminal review without automatic new questions`,
		run: ({ storage }: Modules) => {
			// Given an artifact hold requiring exact review.
			const w = world(storage);
			try {
				const p = heldRead(w);
				const submission = crypto.randomUUID();
				// When the owner denies or cancels this read.
				const receipt = w.store.reviewArtifactHold({ holdId: p.hold.id, expectedRevision: p.hold.revision, submissionId: submission, scopeDigest: p.hold.scopeDigest, choice, ownerPrincipalRef: "owner:fixture" }, w.main, w.gate);
				// Then a late allow or resume cannot create a fresh continuation.
				throws(() => w.store.reviewArtifactHold({ holdId: p.hold.id, expectedRevision: receipt.revision, submissionId: crypto.randomUUID(), scopeDigest: p.hold.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, w.main, w.gate));
				throws(() => w.store.resumeArtifactRead({ holdId: p.hold.id, expectedRevision: receipt.revision, resumeSubmissionId: crypto.randomUUID(), readOperationId: p.hold.readOperationId, scopeDigest: p.hold.scopeDigest, ownerPrincipalRef: "owner:fixture" }, w.main, w.gate), { code: choice === "deny" ? "document_review_denied" : "document_review_cancelled" });
				strictEqual(w.store.artifactSecurityHold(p.hold.id)?.continuation.state, "unrequested");
			} finally { w.close(); }
		},
	})),
	{ name: "J05 revoke fences late helper release and preserves completed producer", run: ({ storage }) => {
		// Given an allowed held result read.
		const w = world(storage);
		try {
			const p = heldRead(w);
			const review = w.store.reviewArtifactHold({ holdId: p.hold.id, expectedRevision: 1, submissionId: crypto.randomUUID(), scopeDigest: p.hold.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, w.main, w.gate);
			// When grant revoke linearizes before the late helper's release claim.
			w.store.revokeAgentArtifactGrant({ requestId: p.requestId, artifactId: p.artifact.id, grantId: p.grant.grantId, expectedRevision: 1, operationId: crypto.randomUUID(), ownerPrincipalRef: "owner:fixture", granteeConv: "main" });
			// Then even cached exact bytes cannot be released under the old revision.
			throws(() => w.store.claimArtifactRelease({ holdId: p.hold.id, expectedRevision: review.revision, representation: p.representation }, w.main, w.gate));
			strictEqual(w.store.artifactSecurityHold(p.hold.id)?.continuation.state, "invalidated");
			strictEqual(w.store.getAgentRequest(p.requestId)?.state, "completed");
			deepStrictEqual(w.store.recentEvents("main").filter(e => e.type === "agent.collaboration.release"), []);
		} finally { w.close(); }
	} },
	{ name: "J05 live grant and readers prevent Trash while tombstone preserves identity", run: ({ storage }) => {
		// Given a published artifact and an active real Store reader lease.
		const w = world(storage);
		try {
			const p = publication(w);
			const reader = w.store.beginAgentArtifactRead({ requestId: p.requestId, artifactId: p.artifact.id, readOperationId: "read:trash" }, w.main, w.gate);
			throws(() => w.store.trashAgentArtifact(p.artifact.id));
			w.store.revokeAgentArtifactGrant({ requestId: p.requestId, artifactId: p.artifact.id, grantId: p.grant.grantId, expectedRevision: 1, operationId: crypto.randomUUID(), ownerPrincipalRef: "owner:fixture", granteeConv: "main" });
			// When the active reader still exists, then settles its helper and lease.
			throws(() => w.store.trashAgentArtifact(p.artifact.id));
			throws(() => w.store.settleAgentArtifactReader(reader.readId, { helperStopped: false, leaseReleased: true }), { code: "reader_not_settled" });
			throws(() => w.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: false }), { code: "reader_not_settled" });
			w.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
			w.store.trashAgentArtifact(p.artifact.id);
			// Then the tombstone keeps the original digest and rejects reads.
			strictEqual(w.store.agentArtifact(p.artifact.id)?.sha256, p.artifact.sha256);
			strictEqual(w.store.agentArtifact(p.artifact.id)?.state, "trashed");
		} finally { w.close(); }
	} },
	{ name: "J06 permission outcome consumes exact stored decision and continuation only once", run: ({ storage }) => {
		// Given an actual stored permission answer linked to a consumed collaboration input.
		const w = world(storage);
		try {
			const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
			const binding = consume(w, accepted.requestId); ok(binding.activationId);
			const activation = w.store.getAgentActivation(binding.activationId); ok(activation);
			const decision = w.store.createDecision({ ownerConv: "A", scope: "conv:A", sourceSessionPath: binding.sessionPath, sourceRequestId: "permission", method: "select", permission: true, bindingState: "live", payload: { options: ["Allow", "Deny"] } });
			w.store.linkAgentDecision(decision.id, activation.id);
			const submitted = w.store.submitDecision(decision.id, { expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow" }, liveBinding: { sourceSessionPath: binding.sessionPath, sourceRequestId: "permission" } });
			const answered = w.store.transitionDecision(decision.id, submitted.revision, { status: "delivered", reason: "permission_receipt" });
			const outcome = { decisionId: decision.id, decisionRevision: answered.revision, outcome: "allowed" as const, logicalOperationId: "operation:1", continuationId: "continuation:1", collaborationRequestId: accepted.requestId, blockedActivationId: activation.id, originInputSeq: activation.inputSeq, lifecycleEpoch: 1, authorityEpoch: 4, policyRevision: 2 };
			w.db.exec("CREATE TABLE fixture_permission_outcomes(decision_id TEXT PRIMARY KEY,data TEXT)");
			w.db.query("INSERT INTO fixture_permission_outcomes VALUES (?,?)").run(decision.id, JSON.stringify(outcome));
			const gate = { ...w.gate, mode: "authority" as const,
				permissionOutcome: (tx: Database, decisionId: string) => {
					const row = tx.query<{ data: string }, [string]>("SELECT data FROM fixture_permission_outcomes WHERE decision_id=?").get(decisionId);
					const stored: typeof outcome | null = row ? JSON.parse(row.data) : null;
					return stored;
				},
				access: (_tx: Database, agentId: string) => ({ agentId, convId: agentId, lifecycleEpoch: 1, accessState: "open" as const, authorityEpoch: 4, policyRevision: 2 }) };
			// When the real outcome is consumed twice.
			const first = w.store.acceptCollaborationPermissionOutcome(outcome, binding, gate);
			deepStrictEqual(w.store.acceptCollaborationPermissionOutcome(outcome, binding, gate), first);
			// Then changed correlation conflicts and only one non-owner input intent exists.
			throws(() => w.store.acceptCollaborationPermissionOutcome({ ...outcome, originInputSeq: 999 }, binding, gate));
			strictEqual(w.store.recentEvents("A").filter(e => e.type === "agent.collaboration.input" && typeof e.data === "object" && e.data !== null && "origin" in e.data && e.data.origin === "agent_tool_permission").length, 1);
		} finally { w.close(); }
	} },
];
