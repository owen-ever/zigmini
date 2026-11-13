import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { OWNER, withWorld as ledgerWorld } from "./agent-tool-permissions.guards.ts";

// Mutation guards for the 294 grant scope edit (plan C3 edit route, C5 narrowing, C8 widening through the inbox). The
// modules are parameters so the mutation run can execute them against a mutated copy of src/.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-permissions.ts", anchor: "export function classifyGrantEdit(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "export function parseGrantEdit(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\teditGrant(agentId: string, grantId: string, input: GrantEditInput," },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tprivate applyGrantScope(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tprivate answerEdit(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tanswerToolDecision(decisionId: string," },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tprivate supersedeEdits(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tansweredEditPolicy(decisionId: string): PolicyUpdatedData | null {" },
	{ file: "src/store.ts", anchor: "editAgentToolGrant(agentId: string, grantId: string, input: GrantEditInput, principal: OwnerPrincipal): GrantEditResult {" },
];

type World = Parameters<Parameters<typeof ledgerWorld>[1]>[0];
type Store = World["store"];
type Answer = Parameters<Store["answerAgentToolDecision"]>[1];

export const ORIGIN = "http://127.0.0.1:8700";
export const SCOPE = { kind: "files", paths: ["docs/", "notes/"] } as const;
/** A wider scope than SCOPE: a permission is per tool, so an edit widens through the scope only (the operations never change). */
export const WIDE = { kind: "files", paths: ["docs/", "notes/", "src/"] } as const;

const asLedger = (m: Modules) => ({ store: m.store, decisions: m.decisions, tools: m.tools });

export function withWorld(m: Modules, run: (t: World) => void): void;
export function withWorld(m: Modules, run: (t: World) => Promise<void>): Promise<void>;
export function withWorld(m: Modules, run: (t: World) => void | Promise<void>): void | Promise<void> {
	return ledgerWorld(asLedger(m), run as (t: World) => void);
}

export function code(m: Modules, run: () => unknown): string {
	try {
		run();
	} catch (error) {
		if (error instanceof m.store.DecisionStoreError || error instanceof m.tools.AgentToolPermissionError) return error.code;
		throw error;
	}
	return "no_error";
}

/** One owner-allowed request: the active grant (revision 1) and its ready execution. */
export function granted(t: World, scope: unknown = SCOPE, operation = "read") {
	const req = t.request({ scope, operation });
	const out = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Answer, OWNER).result!;
	return { grantId: out.grantId!, invocationId: out.invocationId!, decisionId: req.decisionId };
}

export function edit(t: World, grantId: string, operations: string[], scope: unknown, over: { operationId?: string; expectedRevision?: number } = {}) {
	return t.store.editAgentToolGrant("agent-a", grantId, {
		operationId: over.operationId ?? crypto.randomUUID(), expectedRevision: over.expectedRevision ?? t.store.toolPermissions.grant(grantId)!.revision,
		operations, scope: scope as Record<string, unknown>,
	}, OWNER);
}

export function answer(t: World, decisionId: string, digest: string, choice: "allow" | "deny" = "allow"): Answer {
	return { expectedRevision: t.store.getDecision(decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
		response: { toolGrant: { choice, proposalDigest: digest } } } as Answer;
}

const policyRevision = (m: Modules, t: World) => m.tools.access(t.db(), "agent-a").policyRevision;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the server classifies: added operation or value, dropped key and changed single value widen; removals and new keys narrow", run: (m) => {
		const before = { operations: ["read", "write"], scope: { paths: ["a/", "b/"], depth: 2 } };
		const kind = (operations: string[], scope: unknown) => m.tools.classifyGrantEdit(before, { operations, scope });
		strictEqual(kind(["read", "write"], { paths: ["a/", "b/"], depth: 2 }), "same");
		strictEqual(kind(["read"], { paths: ["a/", "b/"], depth: 2 }), "narrow");
		strictEqual(kind(["read", "write"], { paths: ["a/"], depth: 2 }), "narrow");
		strictEqual(kind(["read", "write"], { paths: ["a/", "b/"], depth: 2, host: "x" }), "narrow");
		strictEqual(kind(["read", "write", "delete"], { paths: ["a/", "b/"], depth: 2 }), "widen");
		strictEqual(kind(["read", "write"], { paths: ["a/", "b/", "c/"], depth: 2 }), "widen");
		strictEqual(kind(["read", "write"], { paths: ["a/", "b/"] }), "widen");
		strictEqual(kind(["read", "write"], { paths: ["a/", "b/"], depth: 3 }), "widen");
		strictEqual(kind(["read"], { paths: ["a/", "c/"], depth: 2 }), "widen", "a mixed edit is a widening");
		strictEqual(m.tools.classifyGrantEdit({ operations: ["read"], scope: null }, { operations: ["read"], scope: {} }), "same");
	} },
	{ name: "the edit body: exact keys, UUID operation id, positive revision, non-empty string operations and an object scope", run: (m) => {
		const good = { operationId: crypto.randomUUID(), expectedRevision: 1, operations: ["write", "read", "read"], scope: { paths: ["a/"] } };
		deepStrictEqual(m.tools.parseGrantEdit(good), { ...good, operations: ["read", "write"] });
		const bad: unknown[] = [null, [], { ...good, extra: 1 }, { ...good, operationId: "x" }, { ...good, expectedRevision: 0 }, { ...good, expectedRevision: 1.5 },
			{ ...good, expectedRevision: "1" }, { ...good, operations: [] }, { ...good, operations: [""] }, { ...good, operations: [1] }, { ...good, operations: "read" },
			{ ...good, scope: null }, { ...good, scope: [] }, { operationId: good.operationId, expectedRevision: 1, operations: ["read"] }];
		for (const value of bad) strictEqual(code(m, () => m.tools.parseGrantEdit(value)), "tool_request_invalid", JSON.stringify(value));
	} },
	{ name: "narrowing applies at once in one transaction: grant revision +1, new scope and resources, policy revision bump, no inbox card", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t, { ...SCOPE, resources: ["path:/w/a", "path:/w/b"] });
		const policy = policyRevision(m, t);
		const decisions = t.count("decisions");
		const out = edit(t, grantId, ["read"], { ...SCOPE, paths: ["notes/"], resources: ["path:/w/a"] });
		strictEqual(out.status, 200);
		const body = out.body as { grant: { id: string; revision: number }; policyRevision: number };
		deepStrictEqual([body.grant.id, body.grant.revision, body.policyRevision], [grantId, 2, policy + 1]);
		deepStrictEqual(t.store.toolPermissions.grant(grantId)!.scope, { ...SCOPE, paths: ["notes/"], resources: ["path:/w/a"] });
		deepStrictEqual(t.store.toolPermissions.grant(grantId)!.resources, ["path:/w/a"]);
		deepStrictEqual([policyRevision(m, t), t.count("decisions")], [policy + 1, decisions]);
	}) },
	{ name: "widening creates an agent_tool_grant inbox card and leaves the old grant valid and unchanged", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t);
		const policy = policyRevision(m, t);
		const out = edit(t, grantId, ["read", "write"], WIDE);
		strictEqual(out.status, 202);
		const body = out.body as { decisionId: string; proposalDigest: string; oldGrant: { id: string; revision: number } };
		ok(/^[0-9a-f]{64}$/.test(body.proposalDigest));
		deepStrictEqual([body.oldGrant.id, body.oldGrant.revision], [grantId, 1]);
		strictEqual(t.store.toolPermissions.purpose(body.decisionId), "agent_tool_grant");
		const decision = t.store.getDecision(body.decisionId)!;
		const payload = decision.payload as { purpose: string; proposalDigest: string; agentId: string; operation: string; scope: unknown };
		deepStrictEqual([decision.status, payload.purpose, payload.proposalDigest, payload.agentId, payload.scope], ["pending", "agent_tool_grant", body.proposalDigest, "agent-a", WIDE]);
		deepStrictEqual([decision.ownerConv, decision.permission, decision.required, decision.bindingState], ["agent-conv", false, true, "closed"]);
		const grant = t.store.toolPermissions.grant(grantId)!;
		deepStrictEqual([grant.state, grant.revision, grant.operations], ["active", 1, ["read"]]);
		strictEqual(policyRevision(m, t), policy);
		strictEqual(t.service.info(decision).allowedActions.includes("answer"), true);
	}) },
	{ name: "an allow of the widening replaces the grant atomically with the stored scope and resources", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t, { ...SCOPE, resources: ["path:/w/a"] });
		const wider = { ...SCOPE, paths: ["docs/", "notes/", "src/"], resources: ["path:/w/a", "path:/w/b"] };
		const body = edit(t, grantId, ["read", "write"], wider).body as { decisionId: string; proposalDigest: string };
		const policy = policyRevision(m, t);
		const out = t.store.answerAgentToolDecision(body.decisionId, answer(t, body.decisionId, body.proposalDigest), OWNER);
		deepStrictEqual([out.result?.outcome, out.result?.grantId, out.result?.invocationId, out.decision.status], ["allowed", grantId, null, "closed"]);
		const grant = t.store.toolPermissions.grant(grantId)!;
		deepStrictEqual([grant.revision, grant.operations, grant.scope, grant.resources], [2, ["read"], wider, ["path:/w/a", "path:/w/b"]]);
		strictEqual(policyRevision(m, t), policy + 1);
		strictEqual(t.store.toolPermissions.answeredEditPolicy(body.decisionId)?.policyRevision, policy + 1);
	}) },
	{ name: "a deny or cancel of the widening changes nothing; a forged digest is refused", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t);
		const first = edit(t, grantId, ["read", "write"], WIDE).body as { decisionId: string; proposalDigest: string };
		strictEqual(code(m, () => t.store.answerAgentToolDecision(first.decisionId, answer(t, first.decisionId, "0".repeat(64)), OWNER)), "proposal_digest_mismatch");
		const migration = { ...answer(t, first.decisionId, first.proposalDigest), response: { toolMigration: { proposalDigest: first.proposalDigest, items: {} } } } as Answer;
		strictEqual(code(m, () => t.store.answerAgentToolDecision(first.decisionId, migration, OWNER)), "tool_request_invalid");
		strictEqual(t.store.toolPermissions.answeredEditPolicy(first.decisionId), null, "a refused answer leaves the edit pending");
		strictEqual(t.store.getDecision(first.decisionId)!.status, "pending");
		const policy = policyRevision(m, t);
		strictEqual(t.store.answerAgentToolDecision(first.decisionId, answer(t, first.decisionId, first.proposalDigest, "deny"), OWNER).result?.outcome, "denied");
		const grant = t.store.toolPermissions.grant(grantId)!;
		deepStrictEqual([grant.revision, grant.operations, grant.state, policyRevision(m, t)], [1, ["read"], "active", policy]);
		strictEqual(t.store.toolPermissions.answeredEditPolicy(first.decisionId)?.policyRevision, policy);
		const second = edit(t, grantId, ["read", "write"], WIDE).body as { decisionId: string };
		const cancel = { expectedRevision: t.store.getDecision(second.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { cancelled: true } } as Answer;
		strictEqual(t.store.answerAgentToolDecision(second.decisionId, cancel, OWNER).result?.outcome, "cancelled");
		deepStrictEqual([t.store.toolPermissions.grant(grantId)!.revision, policyRevision(m, t)], [1, policy]);
		strictEqual(t.store.toolPermissions.answeredEditPolicy(granted(t, { other: ["x"] }).decisionId), null, "an ordinary request card is not an edit");
	}) },
	{ name: "opaque scope keys must stay as they are; a malformed resource list is refused; nothing is written", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t, { ...SCOPE, targetId: "tab-1", host: "example.com" });
		const before = [t.count("decisions"), t.count("agent_tool_operations"), policyRevision(m, t)];
		for (const scope of [{ ...SCOPE, targetId: "tab-2", host: "example.com" }, { ...SCOPE, host: "example.com" },
			{ ...SCOPE, targetId: "tab-1", host: "example.com", account: "x" }, { ...SCOPE, kind: "browser_target", targetId: "tab-1", host: "example.com" },
			{ ...SCOPE, targetId: "tab-1", host: "example.com", resources: [] }]) {
			strictEqual(code(m, () => edit(t, grantId, ["read"], scope)), "tool_request_invalid", JSON.stringify(scope));
		}
		deepStrictEqual([t.count("decisions"), t.count("agent_tool_operations"), policyRevision(m, t)], before);
		strictEqual(t.store.toolPermissions.grant(grantId)!.revision, 1);
		strictEqual(edit(t, grantId, ["read"], { ...SCOPE, paths: ["docs/"], targetId: "tab-1", host: "example.com" }).status, 200);
	}) },
	{ name: "conflicts: stale revision or revoked grant is grant_conflict, another agent's grant is grant_not_found, blocked access is 409 agent_access_blocked", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t);
		strictEqual(code(m, () => edit(t, grantId, ["read"], { paths: ["docs/"] }, { expectedRevision: 2 })), "grant_conflict");
		strictEqual(code(m, () => edit(t, "missing", ["read"], SCOPE, { expectedRevision: 1 })), "grant_not_found");
		t.db().query("UPDATE agent_tool_grants SET agent_id = 'agent-b' WHERE id = ?").run(grantId);
		strictEqual(code(m, () => edit(t, grantId, ["read"], SCOPE, { expectedRevision: 1 })), "grant_not_found");
		t.db().query("UPDATE agent_tool_grants SET agent_id = 'agent-a' WHERE id = ?").run(grantId);
		t.store.toolPermissions.revokeGrant("agent-a", grantId, { operationId: crypto.randomUUID(), expectedRevision: 1 }, OWNER);
		strictEqual(code(m, () => edit(t, grantId, ["read"], SCOPE, { expectedRevision: 2 })), "grant_conflict");
		const other = granted(t, { paths: ["x/"] });
		t.store.toolPermissions.revokeAll("agent-a", { operationId: crypto.randomUUID(), expectedPolicyRevision: policyRevision(m, t) }, OWNER);
		let status = 0;
		try { edit(t, other.grantId, ["read"], { paths: ["x/"] }, { expectedRevision: 2 }); }
		catch (error) { if (error instanceof m.tools.AgentToolPermissionError) status = error.status; strictEqual((error as Error).message, "agent_access_blocked"); }
		strictEqual(status, 409);
	}) },
	{ name: "a grant from an older authority epoch or lifecycle is policy_conflict", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t);
		t.db().query("UPDATE agent_permission_epochs SET authority_epoch = 2 WHERE agent_id = 'agent-a'").run();
		strictEqual(code(m, () => edit(t, grantId, ["read"], { ...SCOPE, paths: ["docs/"] })), "policy_conflict");
		t.db().query("UPDATE agent_permission_epochs SET authority_epoch = 1 WHERE agent_id = 'agent-a'").run();
		t.db().exec("CREATE TABLE IF NOT EXISTS agent_lifecycle (agent_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL); INSERT OR REPLACE INTO agent_lifecycle (agent_id, epoch) VALUES ('agent-a', 2)");
		strictEqual(code(m, () => edit(t, grantId, ["read"], { ...SCOPE, paths: ["docs/"] })), "policy_conflict");
		strictEqual(t.store.toolPermissions.grant(grantId)!.revision, 1);
	}) },
	{ name: "the same operation id and payload replays the same response; another payload is operation_conflict", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t);
		const operationId = crypto.randomUUID();
		const first = edit(t, grantId, ["read", "write"], WIDE, { operationId, expectedRevision: 1 });
		const again = edit(t, grantId, ["write", "read"], WIDE, { operationId, expectedRevision: 1 });
		deepStrictEqual(again, first);
		strictEqual(t.count("decision_purposes"), 2);
		strictEqual(code(m, () => edit(t, grantId, ["read"], { paths: ["docs/"] }, { operationId, expectedRevision: 1 })), "operation_conflict");
		const narrow = crypto.randomUUID();
		const n1 = edit(t, grantId, ["read"], { ...SCOPE, paths: ["docs/"] }, { operationId: narrow, expectedRevision: 1 });
		deepStrictEqual(edit(t, grantId, ["read"], { ...SCOPE, paths: ["docs/"] }, { operationId: narrow, expectedRevision: 1 }), n1);
		strictEqual(t.store.toolPermissions.grant(grantId)!.revision, 2);
	}) },
	{ name: "narrowing cancels out-of-scope unstarted executions, keeps in-scope ones bound to the new revision and never cuts running ones", run: (m) => withWorld(m, (t) => {
		const first = granted(t);
		const widen = edit(t, first.grantId, ["read", "write"], WIDE).body as { decisionId: string; proposalDigest: string };
		t.store.answerAgentToolDecision(widen.decisionId, answer(t, widen.decisionId, widen.proposalDigest), OWNER);
		strictEqual(t.store.toolPermissions.invocation(first.invocationId)!.grantRevision, 2, "the widening keeps an in-scope ready execution usable");
		const second = granted(t, WIDE);
		strictEqual(second.grantId, first.grantId);
		t.store.toolPermissions.reserve(second.invocationId, 1);
		strictEqual(t.store.toolPermissions.start(second.invocationId, 1).state, "started");
		const kept = edit(t, first.grantId, ["read"], SCOPE).body as { grant: { revision: number }; cancelled: string[]; running: string[]; policyRevision: number };
		deepStrictEqual([kept.cancelled, kept.running], [[], [second.invocationId]]);
		const ready = t.store.toolPermissions.invocation(first.invocationId)!;
		deepStrictEqual([ready.state, ready.grantRevision, ready.policyRevision], ["ready", kept.grant.revision, kept.policyRevision]);
		const cut = edit(t, first.grantId, ["read"], { ...SCOPE, paths: ["notes/"] }).body as { cancelled: string[]; running: string[] };
		deepStrictEqual([cut.cancelled, cut.running], [[first.invocationId], [second.invocationId]]);
		deepStrictEqual([t.store.toolPermissions.invocation(first.invocationId)!.state, t.store.toolPermissions.invocation(second.invocationId)!.state], ["cancelled", "started"]);
	}) },
	{ name: "a narrowing, a second widening or a revoke supersedes the pending widening card; its allow then changes nothing", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t);
		const pending = edit(t, grantId, ["read", "write"], WIDE).body as { decisionId: string; proposalDigest: string };
		edit(t, grantId, ["read"], { ...SCOPE, paths: ["docs/"] });
		deepStrictEqual([t.store.getDecision(pending.decisionId)!.status, t.store.getDecision(pending.decisionId)!.reason], ["closed", "agent_tool_edit_superseded"]);
		strictEqual(code(m, () => t.store.toolPermissions.answerToolDecision(pending.decisionId, 9, answer(t, pending.decisionId, pending.proposalDigest), OWNER)), "tool_request_conflict");
		strictEqual(t.store.toolPermissions.grant(grantId)!.operations.length, 1);
		const a = edit(t, grantId, ["read", "write"], { ...SCOPE, paths: ["docs/", "x/"] }).body as { decisionId: string };
		const b = edit(t, grantId, ["read", "write"], { ...SCOPE, paths: ["docs/", "src/"] }).body as { decisionId: string };
		deepStrictEqual([t.store.getDecision(a.decisionId)!.status, t.store.getDecision(b.decisionId)!.status], ["closed", "pending"]);
		t.store.toolPermissions.revokeGrant("agent-a", grantId, { operationId: crypto.randomUUID(), expectedRevision: 2 }, OWNER);
		strictEqual(t.store.getDecision(b.decisionId)!.status, "closed");
		const other = granted(t, { paths: ["y/"] });
		const c = edit(t, other.grantId, ["read", "write"], { paths: ["y/", "z/"] }).body as { decisionId: string };
		const all = t.store.toolPermissions.revokeAll("agent-a", { operationId: crypto.randomUUID(), expectedPolicyRevision: policyRevision(m, t) }, OWNER);
		ok(all.closedDecisions.includes(c.decisionId));
		strictEqual(t.store.getDecision(c.decisionId)!.status, "closed");
	}) },
	{ name: "an allow after the grant, access, authority epoch or lifecycle changed outside the card is grant_conflict and changes nothing", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t);
		const pending = edit(t, grantId, ["read", "write"], WIDE).body as { decisionId: string; proposalDigest: string };
		const allow = () => code(m, () => t.store.answerAgentToolDecision(pending.decisionId, answer(t, pending.decisionId, pending.proposalDigest), OWNER));
		const outside: [string, string][] = [
			["UPDATE agent_tool_grants SET revision = 5 WHERE id = ?", "UPDATE agent_tool_grants SET revision = 1 WHERE id = ?"],
			["UPDATE agent_tool_grants SET state = 'suspended' WHERE id = ?", "UPDATE agent_tool_grants SET state = 'active' WHERE id = ?"],
			["UPDATE agent_permission_epochs SET access_state = 'blocked' WHERE agent_id = 'agent-a' AND ? IS NOT NULL", "UPDATE agent_permission_epochs SET access_state = 'open' WHERE agent_id = 'agent-a' AND ? IS NOT NULL"],
			["UPDATE agent_permission_epochs SET authority_epoch = 2 WHERE agent_id = 'agent-a' AND ? IS NOT NULL", "UPDATE agent_permission_epochs SET authority_epoch = 1 WHERE agent_id = 'agent-a' AND ? IS NOT NULL"],
		];
		for (const [change, restore] of outside) {
			t.db().query(change).run(grantId);
			strictEqual(allow(), "grant_conflict", change);
			t.db().query(restore).run(grantId);
		}
		t.db().exec("CREATE TABLE IF NOT EXISTS agent_lifecycle (agent_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL); INSERT OR REPLACE INTO agent_lifecycle (agent_id, epoch) VALUES ('agent-a', 2)");
		strictEqual(allow(), "grant_conflict", "lifecycle");
		deepStrictEqual([t.store.toolPermissions.grant(grantId)!.revision, t.store.toolPermissions.grant(grantId)!.operations, t.store.getDecision(pending.decisionId)!.status], [1, ["read"], "pending"]);
	}) },
	{ name: "tool unit: an edit never adds or drops operations; a scope-only change applies and a grant of a known tool keeps all of them", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t);
		strictEqual(edit(t, grantId, ["read", "write", "delete"], SCOPE).status, 200, "added operations alone are no widening");
		deepStrictEqual([t.store.toolPermissions.grant(grantId)!.revision, t.store.toolPermissions.grant(grantId)!.operations], [1, ["read"]]);
		const aside = t.store.toolPermissions.ownerGrant("agent-a", { operationId: crypto.randomUUID(), toolName: "zgw_aside", operations: ["read"] }, OWNER).grant;
		const all = [...aside.operations];
		strictEqual(all.length, 8);
		const out = t.store.editAgentToolGrant("agent-a", aside.id, { operationId: crypto.randomUUID(), expectedRevision: aside.revision, operations: ["read"], scope: { note: "x" } }, OWNER);
		strictEqual(out.status, 200, "a new key narrows");
		deepStrictEqual([t.store.toolPermissions.grant(aside.id)!.operations, t.store.toolPermissions.grant(aside.id)!.scope], [all, { note: "x" }]);
	}) },
	{ name: "an edit with no change returns the grant without a new revision", run: (m) => withWorld(m, (t) => {
		const { grantId } = granted(t);
		const policy = policyRevision(m, t);
		const out = edit(t, grantId, ["read"], SCOPE);
		deepStrictEqual([out.status, (out.body as { grant: { revision: number } }).grant.revision, (out.body as { policyRevision: number }).policyRevision], [200, 1, policy]);
		deepStrictEqual([t.store.toolPermissions.grant(grantId)!.revision, policyRevision(m, t)], [1, policy]);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), decisions: await import(join(src, "decisions.ts")),
	tools: await import(join(src, "agent/tool-permissions.ts")),
});
