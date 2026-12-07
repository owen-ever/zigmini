import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openIsolatedEmptyStore } from "../fixtures/isolated-empty-store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for 294 item 4 (persistent tool grant ledger). They take the modules as a parameter so the
// mutation run can execute them against a mutated copy of src/.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-permissions.ts", anchor: "export function access(tx: Database, agentId: string): AgentAccessView {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "export function parseToolGrantAnswer(value: unknown): AgentToolGrantAnswer | null {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "export function approvedResources(scope: unknown): string[] | null {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "const resourcesJson = (scope: unknown): string | null => {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "answer(decisionId: string, decisionRevision: number, answer: AgentToolGrantAnswer, principal: OwnerPrincipal): AnswerResult {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "start(invocationId: string, executorGeneration: number, ack?: { readonly durableSessionId: string }):" },
	{ file: "src/agent/tool-permissions.ts", anchor: "private stopExecutions(where: string, ...values: string[]):" },
	{ file: "src/store.ts", anchor: "answerAgentToolDecision(id: string, request: AgentToolGrantAnswer, principal: OwnerPrincipal):" },
	{ file: "src/decisions.ts", anchor: "private answerToolGrant(id: string, input: unknown, principal: OwnerPrincipal | null): DecisionInfo {" },
];

export const MAIN = "/sessions/main.jsonl";
export const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:abc" } as const;
export const TOOL_KEY = { sourceKind: "builtin", ownerId: "omo", originalName: "read", registrationDigest: "d".repeat(64) } as const;

type Store = InstanceType<Modules["store"]["Store"]>;
type Service = InstanceType<Modules["decisions"]["DecisionService"]>;

export function world(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-agent-tool-permissions-"));
	const store: Store = openIsolatedEmptyStore(m.store.Store, dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN);
	store.createConversation("agent-conv", "agent");
	const service: Service = new m.decisions.DecisionService(store, {
		liveBinding: (decision) => decision.bindingState === "live" && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: () => true,
		dispatchWork: async () => {},
		dispatchMain: async () => {},
		reconcile: async () => {},
	}, () => {}, { onError: (error) => { throw error; } });
	let call = 0;
	const request = (over: Record<string, unknown> = {}) => store.createAgentToolRequest({
		agentId: "agent-a", convId: "agent-conv", originInputSeq: 1, originKind: "user", durableSessionId: "durable-1",
		logicalCallId: `call-${++call}`, sourceToolCallId: `tc-${call}`, toolKey: TOOL_KEY, operation: "read",
		args: { path: "notes/a.md" }, scope: { paths: ["notes/"] }, ...over,
	});
	const count = (table: string, where = "1") => (store as unknown as { db: { query(sql: string): { get(): { n: number } } } })
		.db.query(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get().n;
	const allow = (decisionId: string, digest: string, submissionId = crypto.randomUUID()) => ({
		expectedRevision: store.getDecision(decisionId)!.revision, submissionId, mode: "answer",
		response: { toolGrant: { choice: "allow", proposalDigest: digest } },
	});
	const db = () => (store as unknown as { db: import("bun:sqlite").Database }).db;
	return { store, service, request, count, allow, db, cleanup: () => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

export function withWorld(m: Modules, run: (t: ReturnType<typeof world>) => void): void;
export function withWorld(m: Modules, run: (t: ReturnType<typeof world>) => Promise<void>): Promise<void>;
export function withWorld(m: Modules, run: (t: ReturnType<typeof world>) => void | Promise<void>): void | Promise<void> {
	const t = world(m);
	let result: void | Promise<void>;
	try {
		result = run(t);
	} catch (error) {
		t.cleanup();
		throw error;
	}
	if (result instanceof Promise) return result.finally(t.cleanup);
	t.cleanup();
}

function code(m: Modules, run: () => unknown): string {
	try {
		run();
	} catch (error) {
		if (error instanceof m.store.DecisionStoreError || error instanceof m.tools.AgentToolPermissionError) return error.code;
		throw error;
	}
	return "no_error";
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "Q03/Q19: a plain confirm, value or free text answer to a tool card stays pending and creates no grant", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const before = t.store.getDecision(req.decisionId)!;
		for (const response of [{ confirmed: true }, { value: "yes" }, { answers: { q: { selected: ["Allow"] } } }]) {
			strictEqual(code(m, () => t.service.answer(req.decisionId, { expectedRevision: before.revision, submissionId: crypto.randomUUID(), mode: "answer", response })), "tool_grant_response_required");
		}
		strictEqual(code(m, () => t.store.claimDecision(req.decisionId, { expectedRevision: before.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { confirmed: true } })), "tool_grant_response_required");
		deepStrictEqual([t.store.getDecision(req.decisionId)!.status, t.store.getDecision(req.decisionId)!.revision], ["pending", before.revision]);
		deepStrictEqual([t.count("agent_tool_grants"), t.count("agent_tool_invocations")], [0, 0]);
	}) },
	{ name: "Q19: a structured grant without a verified owner (WS, legacy action, engine) is refused", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		strictEqual(code(m, () => t.service.answer(req.decisionId, t.allow(req.decisionId, req.proposalDigest))), "tool_grant_principal_required");
		strictEqual(t.store.getDecision(req.decisionId)!.status, "pending");
		strictEqual(t.count("agent_tool_grants"), 0);
	}) },
	{ name: "Q19: a forged proposal digest writes nothing", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const forged = t.allow(req.decisionId, "0".repeat(64)) as Parameters<Store["answerAgentToolDecision"]>[1];
		strictEqual(code(m, () => t.store.answerAgentToolDecision(req.decisionId, forged, OWNER)), "proposal_digest_mismatch");
		deepStrictEqual([t.store.getDecision(req.decisionId)!.status, t.store.toolPermissions.requestByDecision(req.decisionId)!.state], ["pending", "pending"]);
		deepStrictEqual([t.count("agent_tool_grants"), t.count("agent_tool_outcomes"), t.count("events", "type = 'decision.operation'")], [0, 0, 0]);
	}) },
	{ name: "allow stores answer, grant, policy revision and the ready execution together", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const before = t.store.getDecision(req.decisionId)!.revision;
		const out = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER);
		deepStrictEqual([out.fresh, out.result?.outcome, out.decision.status, out.decision.revision], [true, "allowed", "closed", before + 1]);
		strictEqual(t.store.toolPermissions.requestByDecision(req.decisionId)!.state, "granted");
		const grant = t.store.toolPermissions.grant(out.result!.grantId!)!;
		deepStrictEqual([grant.state, grant.operations, grant.authorityEpoch], ["active", ["read"], 1]);
		const invocation = t.store.toolPermissions.invocation(out.result!.invocationId!)!;
		deepStrictEqual([invocation.state, invocation.grantId, invocation.policyRevision], ["ready", grant.id, 1]);
		deepStrictEqual(m.tools.access(t.db(), "agent-a"), { agentId: "agent-a", lifecycleEpoch: 1, accessState: "open", authorityEpoch: 1, policyRevision: 1 });
		// Todo 30: a later allow of the same tool reuses the grant that already covers it, unchanged (same operations, same revision).
		const again = t.request();
		const second = t.store.answerAgentToolDecision(again.decisionId, t.allow(again.decisionId, again.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER);
		const reused = t.store.toolPermissions.grant(second.result!.grantId!)!;
		deepStrictEqual([second.result!.grantId, reused.operations, reused.revision], [grant.id, grant.operations, grant.revision]);
	}) },
	{ name: "a failure inside the answer transaction leaves no answer, grant or outcome", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		t.db().exec("CREATE TRIGGER fail_invocation BEFORE INSERT ON agent_tool_invocations BEGIN SELECT RAISE(ABORT, 'boom'); END");
		throws(() => t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER), /boom/);
		deepStrictEqual([t.store.getDecision(req.decisionId)!.status, t.store.toolPermissions.requestByDecision(req.decisionId)!.state], ["pending", "pending"]);
		deepStrictEqual([t.count("agent_tool_grants"), t.count("agent_tool_outcomes"), m.tools.access(t.db(), "agent-a").policyRevision], [0, 0, 0]);
	}) },
	{ name: "an unknown decision id is decision_not_found; an owner answer through the service returns the closed card", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const answer = t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1];
		strictEqual(code(m, () => t.store.answerAgentToolDecision("missing-decision", answer, OWNER)), "decision_not_found");
		const viaService = (t.service as unknown as { answerToolGrant(id: string, input: unknown, principal: typeof OWNER): { status: string; reason: string; allowedActions: unknown[] } })
			.answerToolGrant(req.decisionId, answer, OWNER);
		deepStrictEqual([viaService.status, viaService.reason, viaService.allowedActions], ["closed", "tool_grant_allowed", []]);
	}) },
	{ name: "start refuses an execution whose grant row is gone or suspended without a revision change", run: (m) => withWorld(m, (t) => {
		const granted = () => {
			const req = t.request();
			const out = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result!;
			t.store.toolPermissions.reserve(out.invocationId!, 1);
			return out;
		};
		const gone = granted();
		t.db().query("DELETE FROM agent_tool_grants WHERE id = ?").run(gone.grantId!);
		deepStrictEqual(t.store.toolPermissions.start(gone.invocationId!, 1), { state: "cancelled", reason: "grant_not_active" });
		const suspended = granted();
		t.db().query("UPDATE agent_tool_grants SET state = 'suspended' WHERE id = ?").run(suspended.grantId!);
		deepStrictEqual(t.store.toolPermissions.start(suspended.invocationId!, 1), { state: "cancelled", reason: "grant_not_active" });
	}) },
	{ name: "the tool grant parser accepts only the exact structured body", run: (m) => {
		const digest = "a".repeat(64);
		const valid = { expectedRevision: 2, submissionId: crypto.randomUUID(), mode: "answer", response: { toolGrant: { choice: "deny", proposalDigest: digest } } };
		deepStrictEqual(m.tools.parseToolGrantAnswer(valid), valid);
		deepStrictEqual(m.tools.parseToolGrantAnswer({ ...valid, response: { cancelled: true } })?.response, { cancelled: true });
		const bad: unknown[] = [
			{ ...valid, extra: 1 }, { ...valid, mode: "resume" }, { ...valid, expectedRevision: 0 }, { ...valid, expectedRevision: 1.5 },
			{ ...valid, expectedRevision: "2" }, { ...valid, submissionId: "not-a-uuid" },
			{ ...valid, response: { toolGrant: { choice: "maybe", proposalDigest: digest } } },
			{ ...valid, response: { toolGrant: { choice: "allow", proposalDigest: [digest] } } },
			{ ...valid, response: { toolGrant: { choice: "allow", proposalDigest: "a".repeat(63) } } },
			{ ...valid, response: { toolGrant: { choice: "allow", proposalDigest: digest, more: 1 } } },
			{ ...valid, response: { toolGrant: { choice: "allow", proposalDigest: digest }, confirmed: true } },
			{ ...valid, response: { cancelled: true, confirmed: true } }, { ...valid, response: { confirmed: true } }, null,
		];
		for (const body of bad) strictEqual(m.tools.parseToolGrantAnswer(body), null, JSON.stringify(body));
	} },
	{ name: "the migration answer parser accepts only the exact structured body", run: (m) => {
		const digest = "b".repeat(64);
		const valid = { expectedRevision: 3, submissionId: crypto.randomUUID(), mode: "answer", response: { toolMigration: { proposalDigest: digest, items: { web: "deny" } } } };
		deepStrictEqual(m.tools.parseToolGrantAnswer(valid), valid);
		for (const toolMigration of [{ proposalDigest: digest, items: { web: "deny" }, more: 1 }, { proposalDigest: digest, items: ["web"] },
			{ proposalDigest: digest }, { proposalDigest: "b".repeat(63), items: {} }, { proposalDigest: 7, items: {} }]) {
			strictEqual(m.tools.parseToolGrantAnswer({ ...valid, response: { toolMigration } }), null, JSON.stringify(toolMigration));
		}
		strictEqual(m.tools.parseToolGrantAnswer({ ...valid, response: { ...valid.response, cancelled: true } }), null);
	} },
	{ name: "Q09: after the lifecycle moved an allow is refused but a deny is still recorded without a grant", run: (m) => withWorld(m, (t) => {
		const a = t.request();
		const d = t.request();
		t.db().exec("CREATE TABLE IF NOT EXISTS agent_lifecycle (agent_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL); INSERT OR REPLACE INTO agent_lifecycle (agent_id, epoch) VALUES ('agent-a', 2)");
		strictEqual(code(m, () => t.store.answerAgentToolDecision(a.decisionId, t.allow(a.decisionId, a.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER)), "lifecycle_epoch_mismatch");
		const deny = { ...t.allow(d.decisionId, d.proposalDigest), response: { toolGrant: { choice: "deny", proposalDigest: d.proposalDigest } } };
		strictEqual(t.store.answerAgentToolDecision(d.decisionId, deny as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result?.outcome, "denied");
		strictEqual(t.count("agent_tool_grants"), 0);
	}) },
	{ name: "Q04: the same submission returns the same receipt; another body under it is a conflict", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const answer = t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1];
		t.store.answerAgentToolDecision(req.decisionId, answer, OWNER);
		strictEqual(t.store.answerAgentToolDecision(req.decisionId, answer, OWNER).fresh, false);
		strictEqual(code(m, () => t.store.answerAgentToolDecision(req.decisionId, { ...answer, response: { cancelled: true } }, OWNER)), "submission_conflict");
		deepStrictEqual([t.count("agent_tool_grants"), t.count("agent_tool_invocations")], [1, 1]);
	}) },
	{ name: "Q03/Q04: deny makes no grant, the same call is not asked again, and changed args conflict", run: (m) => withWorld(m, (t) => {
		const req = t.request({ logicalCallId: "fixed" });
		const deny = { ...t.allow(req.decisionId, req.proposalDigest), response: { toolGrant: { choice: "deny", proposalDigest: req.proposalDigest } } };
		strictEqual(t.store.answerAgentToolDecision(req.decisionId, deny as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result?.outcome, "denied");
		deepStrictEqual([t.count("agent_tool_grants"), t.count("agent_tool_invocations")], [0, 0]);
		const again = t.request({ logicalCallId: "fixed" });
		deepStrictEqual([again.id, again.state, t.count("agent_tool_requests")], [req.id, "denied", 1]);
		strictEqual(code(m, () => t.request({ logicalCallId: "fixed", args: { path: "notes/b.md" } })), "args_conflict");
	}) },
	{ name: "Q06: revoke before start runs nothing; start before revoke is reported as running", run: (m) => withWorld(m, (t) => {
		const granted = () => {
			const req = t.request();
			return t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result!;
		};
		const first = granted();
		t.store.toolPermissions.reserve(first.invocationId!, 1);
		const grant = t.store.toolPermissions.grant(first.grantId!)!;
		const revoked = t.store.toolPermissions.revokeGrant("agent-a", grant.id, { operationId: crypto.randomUUID(), expectedRevision: grant.revision }, OWNER);
		deepStrictEqual([revoked.cancelled, revoked.running], [[first.invocationId], []]);
		deepStrictEqual(t.store.toolPermissions.start(first.invocationId!, 1), { state: "cancelled", reason: "cancelled" });
		const second = granted();
		t.store.toolPermissions.reserve(second.invocationId!, 1);
		deepStrictEqual(t.store.toolPermissions.start(second.invocationId!, 1), { state: "started" });
		const g2 = t.store.toolPermissions.grant(second.grantId!)!;
		const late = t.store.toolPermissions.revokeGrant("agent-a", g2.id, { operationId: crypto.randomUUID(), expectedRevision: g2.revision }, OWNER);
		deepStrictEqual([late.cancelled, late.running], [[], [second.invocationId]]);
		strictEqual(t.store.toolPermissions.invocation(second.invocationId!)!.state, "started");
	}) },
	{ name: "X9: a persistent revoke keeps access open; revoke-all blocks, raises the epoch and closes pending cards", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const out = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result!;
		const grant = t.store.toolPermissions.grant(out.grantId!)!;
		t.store.toolPermissions.revokeGrant("agent-a", grant.id, { operationId: crypto.randomUUID(), expectedRevision: grant.revision }, OWNER);
		const afterOne = m.tools.access(t.db(), "agent-a");
		deepStrictEqual([afterOne.accessState, afterOne.authorityEpoch], ["open", 1]);
		const pending = t.request();
		const all = t.store.toolPermissions.revokeAll("agent-a", { operationId: crypto.randomUUID(), expectedPolicyRevision: afterOne.policyRevision }, OWNER);
		deepStrictEqual([all.view.accessState, all.view.authorityEpoch, all.view.policyRevision], ["blocked", 2, afterOne.policyRevision + 1]);
		deepStrictEqual(all.closedDecisions, [pending.decisionId]);
		deepStrictEqual([t.store.getDecision(pending.decisionId)!.status, t.store.toolPermissions.requestByDecision(pending.decisionId)!.state], ["closed", "cancelled"]);
		strictEqual(code(m, () => t.request()), "agent_access_blocked");
	}) },
	{ name: "existing ordinary and native decisions keep their answer path and purpose", run: (m) => withWorld(m, (t) => {
		const plain = t.store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: MAIN, sourceRequestId: "ask-1",
			method: "confirm", payload: { title: "ok?" }, bindingState: "live" });
		const native = t.store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: MAIN, sourceRequestId: "perm-1",
			method: "confirm", permission: true, payload: { title: "run?" }, bindingState: "live" });
		deepStrictEqual([t.store.toolPermissions.purpose(plain.id), t.store.toolPermissions.purpose(native.id)], ["ordinary", "native_permission"]);
		const answered = t.service.answer(plain.id, { expectedRevision: plain.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { confirmed: true } });
		deepStrictEqual([answered.submissionMode, answered.answer], ["answer", { confirmed: true }]);
		ok(t.service.answer(native.id, { expectedRevision: native.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { confirmed: false } }).submissionId);
		deepStrictEqual(t.service.info(t.store.getDecision(plain.id)!).allowedActions, []);
	}) },
	{ name: "292 permissionOutcome returns only the stored owner outcome of a collaboration request", run: (m) => withWorld(m, (t) => {
		const user = t.request();
		t.store.answerAgentToolDecision(user.decisionId, t.allow(user.decisionId, user.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER);
		strictEqual(m.tools.permissionOutcome(t.db(), user.decisionId), null);
		const collab = t.request({ originKind: "agent_collaboration", collaborationRequestId: "req-1", activationId: "act-1", originInputSeq: 7 });
		const out = t.store.answerAgentToolDecision(collab.decisionId, { ...t.allow(collab.decisionId, collab.proposalDigest), response: { cancelled: true } } as Parameters<Store["answerAgentToolDecision"]>[1], OWNER);
		const outcome = m.tools.permissionOutcome(t.db(), collab.decisionId)!;
		deepStrictEqual({ ...outcome, continuationId: "x" }, {
			decisionId: collab.decisionId, decisionRevision: out.decision.revision, outcome: "cancelled", logicalOperationId: `request:${collab.id}`,
			continuationId: "x", collaborationRequestId: "req-1", blockedActivationId: "act-1", originInputSeq: 7, lifecycleEpoch: 1,
			authorityEpoch: 1, policyRevision: 1,
		});
		strictEqual(t.count("agent_tool_grants"), 1);
	}) },
	{ name: "a stale expected revision on a still-pending tool card is decision_conflict and writes no grant", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const stale = { ...(t.allow(req.decisionId, req.proposalDigest) as Record<string, unknown>), expectedRevision: t.store.getDecision(req.decisionId)!.revision + 1 };
		strictEqual(code(m, () => t.store.answerAgentToolDecision(req.decisionId, stale as Parameters<Store["answerAgentToolDecision"]>[1], OWNER)), "decision_conflict");
		strictEqual(t.store.getDecision(req.decisionId)!.status, "pending");
		strictEqual(t.count("agent_tool_grants"), 0);
	}) },
	{ name: "an answer on a migration card goes to the migration path, not the grant request path", run: (m) => withWorld(m, (t) => {
		const items = [{ id: "web", source: "agent", grants: [{ toolKey: TOOL_KEY, operations: ["read"], resources: [] }] }] as const;
		const card = t.store.createAgentToolMigration("agent-a", "agent-conv", items)!;
		const cancel = { expectedRevision: t.store.getDecision(card.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { cancelled: true } };
		strictEqual(t.store.answerAgentToolDecision(card.decisionId, cancel as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result?.outcome, "cancelled");
		strictEqual(t.store.toolPermissions.currentMigration("agent-a"), null);
		const req = t.request();
		const crossed = { expectedRevision: t.store.getDecision(req.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { toolMigration: { proposalDigest: req.proposalDigest, items: { web: "allow" } } } };
		strictEqual(code(m, () => t.store.answerAgentToolDecision(req.decisionId, crossed as unknown as Parameters<Store["answerAgentToolDecision"]>[1], OWNER)), "tool_request_invalid");
		deepStrictEqual([t.store.getDecision(req.decisionId)!.status, t.store.toolPermissions.requestByDecision(req.decisionId)!.state, t.count("agent_tool_grants")], ["pending", "pending", 0]);
	}) },
	{ name: "reserve, start and result repeated by the same executor generation return the same state, never a new transition", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const id = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result!.invocationId!;
		strictEqual(t.store.toolPermissions.reserve(id, 4).state, "reserved");
		strictEqual(t.store.toolPermissions.reserve(id, 4).state, "reserved");
		deepStrictEqual(t.store.toolPermissions.start(id, 4), { state: "started" });
		deepStrictEqual(t.store.toolPermissions.start(id, 4), { state: "started" });
		strictEqual(code(m, () => t.store.toolPermissions.start(id, 5)), "invocation_conflict");
		const first = t.store.toolPermissions.result(id, 4, { state: "succeeded", resultRef: "r" });
		deepStrictEqual(t.store.toolPermissions.result(id, 4, { state: "succeeded", resultRef: "r" }).continuationId, first.continuationId);
		strictEqual(t.count("agent_tool_continuations"), 1);
	}) },
	{ name: "ledger entry checks: unknown request or invocation, a second answer and an ordinary decision are refused with their codes", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const body = t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1];
		strictEqual(code(m, () => t.store.toolPermissions.answer("no-such-decision", 2, body, OWNER)), "tool_request_not_found");
		strictEqual(code(m, () => t.store.toolPermissions.start("no-such-invocation", 1)), "invocation_not_found");
		const id = t.store.answerAgentToolDecision(req.decisionId, body, OWNER).result!.invocationId!;
		strictEqual(code(m, () => t.store.toolPermissions.answer(req.decisionId, 3, body, OWNER)), "tool_request_conflict");
		t.store.toolPermissions.reserve(id, 4);
		strictEqual(code(m, () => t.store.toolPermissions.start(id, 5)), "invocation_conflict");
		strictEqual(t.store.toolPermissions.invocation(id)!.state, "reserved");
		const ordinary = t.store.createDecision({ ownerConv: "agent-conv", scope: "conv:agent-conv", sourceSessionPath: null, sourceRequestId: "ordinary-1",
			method: "confirm", permission: false, required: true, payload: { title: "x" }, bindingState: "closed" });
		strictEqual(code(m, () => t.store.answerAgentToolDecision(ordinary.id, { ...body, expectedRevision: ordinary.revision } as typeof body, OWNER)), "invalid_decision_answer");
	}) },
	{ name: "revoke-all closes a pending card: an answer with its current revision is decision_conflict; a later allow reopens access", run: (m) => withWorld(m, (t) => {
		const closed = t.request();
		t.store.toolPermissions.revokeAll("agent-a", { operationId: crypto.randomUUID(), expectedPolicyRevision: 0 }, OWNER);
		strictEqual(t.store.toolPermissions.policyGrants("agent-a").view.accessState, "blocked");
		const current = t.store.getDecision(closed.decisionId)!;
		strictEqual(code(m, () => t.store.answerAgentToolDecision(closed.decisionId, { ...(t.allow(closed.decisionId, closed.proposalDigest) as object),
			expectedRevision: current.revision } as Parameters<Store["answerAgentToolDecision"]>[1], OWNER)), "decision_conflict");
		// The re-allow card is created while open (as the owner's re-allow path does), then answered while blocked.
		t.db().query("UPDATE agent_permission_epochs SET access_state = 'open' WHERE agent_id = 'agent-a'").run();
		const fresh = t.request();
		t.db().query("UPDATE agent_permission_epochs SET access_state = 'blocked' WHERE agent_id = 'agent-a'").run();
		t.store.answerAgentToolDecision(fresh.decisionId, t.allow(fresh.decisionId, fresh.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER);
		strictEqual(t.store.toolPermissions.policyGrants("agent-a").view.accessState, "open");
	}) },
	{ name: "an owner tool answer publishes the closed card to clients", run: (m) => withWorld(m, async (t) => {
		const published: { decision: { id: string; status: string } }[] = [];
		const service = new m.decisions.DecisionService(t.store, { liveBinding: () => undefined, sendLive: () => true, dispatchWork: async () => {},
			dispatchMain: async () => {}, reconcile: async () => {} }, (data) => { published.push(data as never); }, { onError: (error) => { throw error; } });
		try {
			service.useToolPrincipal(() => OWNER);
			const req = t.request();
			service.refresh();
			published.length = 0;
			const response = await service.handleHttp(new Request(`http://127.0.0.1:8700/api/decisions/${req.decisionId}/answer`, { method: "POST", body: JSON.stringify(t.allow(req.decisionId, req.proposalDigest)) }));
			strictEqual(response.status, 200);
			ok(published.some((data) => data.decision.id === req.decisionId && data.decision.status === "closed"));
		} finally { service.stop(); }
	}) },
	{ name: "resources: allow stores the exact approved resources (sorted, unique) and policyGrants returns them", run: (m) => withWorld(m, (t) => {
		const req = t.request({ scope: { resources: ["path:/w/b", "path:/w/a", "path:/w/b"] } });
		const out = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result!;
		deepStrictEqual(t.store.toolPermissions.grant(out.grantId!)!.resources, ["path:/w/a", "path:/w/b"]);
		deepStrictEqual(t.store.toolPermissions.policyGrants("agent-a").grants.map((g) => g.resources), [["path:/w/a", "path:/w/b"]]);
		const other = t.request({ scope: { resources: ["origin:https://example.com"] } });
		const second = t.store.answerAgentToolDecision(other.decisionId, t.allow(other.decisionId, other.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result!;
		ok(second.grantId !== out.grantId, "another resource set is another grant, never a widened one");
		deepStrictEqual(t.store.toolPermissions.grant(out.grantId!)!.resources, ["path:/w/a", "path:/w/b"]);
	}) },
	{ name: "resources: a scope without resources stores a legacy null; a malformed list is refused before any write", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const out = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result!;
		strictEqual(t.store.toolPermissions.grant(out.grantId!)!.resources, null);
		const before = [t.count("agent_tool_requests"), t.count("decisions")];
		for (const resources of ["path:/w", [], [1], [""], ["path:/w\0x"], ["path:/w", null]]) {
			strictEqual(code(m, () => t.request({ scope: { resources } })), "tool_request_invalid", JSON.stringify(resources));
		}
		deepStrictEqual([t.count("agent_tool_requests"), t.count("decisions")], before);
		deepStrictEqual(m.tools.approvedResources(null), null);
		deepStrictEqual(m.tools.approvedResources({ resources: ["b", "a"] }), ["a", "b"]);
	}) },
	{ name: "resources: an upgraded ledger keeps existing grants without resources (no widening) and new grants store theirs", run: (m) => withWorld(m, (t) => {
		const old = t.request({ scope: { resources: ["path:/w"] } });
		const first = t.store.answerAgentToolDecision(old.decisionId, t.allow(old.decisionId, old.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result!;
		t.db().exec("ALTER TABLE agent_tool_grants DROP COLUMN resources_json");
		t.store.toolPermissions.migrate();
		t.store.toolPermissions.migrate();
		strictEqual(t.store.toolPermissions.grant(first.grantId!)!.resources, null);
		const fresh = t.request({ scope: { resources: ["path:/v"] } });
		const next = t.store.answerAgentToolDecision(fresh.decisionId, t.allow(fresh.decisionId, fresh.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result!;
		deepStrictEqual(t.store.toolPermissions.grant(next.grantId!)!.resources, ["path:/v"]);
	}) },
	{ name: "294 item 5: start with an ACK requirement needs the persisted ACK of the current revision for that session", run: (m) => withWorld(m, (t) => {
		const req = t.request();
		const id = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<Store["answerAgentToolDecision"]>[1], OWNER).result!.invocationId!;
		t.store.toolPermissions.reserve(id, 1);
		strictEqual(code(m, () => t.store.toolPermissions.start(id, 1, { durableSessionId: "durable-1" })), "policy_conflict");
		t.store.toolPermissions.ackPolicy("durable-1", "agent-a", 1);
		strictEqual(code(m, () => t.store.toolPermissions.start(id, 1, { durableSessionId: "durable-2" })), "policy_conflict");
		deepStrictEqual(t.store.toolPermissions.start(id, 1, { durableSessionId: "durable-1" }), { state: "started" });
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), decisions: await import(join(src, "decisions.ts")),
	tools: await import(join(src, "agent/tool-permissions.ts")),
});
