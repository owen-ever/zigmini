import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for agent isolation todo 26 (server side): the owner's pre-grant list is the seven agent tools plus
// thread_close and thread_archive (operator decision 2026-12-04, "(나) 두 도구만 추가"); js_kernel_guard and the browser tools
// without an enforcing adapter stay out of it; the 51st grant is on the second page and can be revoked; a cursor of another
// policy revision or agent is refused; revoke-all works with no grant; a card answered after revoke-all grants nothing.
// The modules are parameters so the mutation run can execute them against a mutated copy of src/.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
	readonly catalog: typeof import("../../src/agent/tool-catalog.ts");
	readonly delivery: typeof import("../../src/agent/tool-delivery.ts");
	readonly hub: typeof import("../../src/hub.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-catalog.ts", anchor: "adapterReady: adapterReadyOf(row), bootstrap: row.bootstrap, requestable:", lines: 2 },
	// The signature spans two lines and its first line balances its own braces, so the span is explicit (the whole function).
	{ file: "src/agent/tool-catalog.ts", anchor: "export function agentToolKey(", lines: 9 },
	{ file: "src/agent/tool-permissions.ts", anchor: "export function catalogState(" },
	{ file: "src/hub.ts", anchor: "export function menuSkillNames(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "const known = agentToolKey(input.toolName, OWNER_GRANT_TOOLS);", lines: 2 },
];

export const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:t26" } as const;
const AGENT = "agent-t26";
const SEVEN = ["zgw_aside", "web_search", "webfetch", "read", "write", "edit", "zgw_agent_history_search"];
const NINE = [...SEVEN, "thread_close", "thread_archive"];
const KEPT_OUT = ["js_kernel_guard", "computer", "omo_browser_bridge", "omo_desktop_toolkit", "thread_create", "bash"];

type Store = InstanceType<Modules["store"]["Store"]>;

function world(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-t26-"));
	const store: Store = new m.store.Store(dir);
	store.createConversation("conv-t26", "agent");
	let n = 0;
	/** A held call's card for `edit` with its own scope (one grant per answered card). */
	const card = (agentId = AGENT) => store.createAgentToolRequest({ agentId, convId: "conv-t26", originInputSeq: 1, originKind: "user", durableSessionId: "durable-t26",
		logicalCallId: `call-${++n}`, sourceToolCallId: `tc-${n}`, toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: "edit", registrationDigest: "d".repeat(64) },
		operation: "edit", args: { n }, scope: { n } });
	const allow = (request: { decisionId: string; proposalDigest: string }) => store.answerAgentToolDecision(request.decisionId, { expectedRevision: store.getDecision(request.decisionId)!.revision,
		submissionId: crypto.randomUUID(), mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } } as never, OWNER);
	const code = (run: () => unknown): string => {
		try { run(); } catch (error) { if (error instanceof m.tools.AgentToolPermissionError) return error.code; return `other:${(error as Error).message}`; }
		return "no_error";
	};
	const grantTool = (toolName: string, operations: readonly string[]) =>
		store.toolPermissions.ownerGrant(AGENT, { operationId: crypto.randomUUID(), toolName, operations }, OWNER);
	return { store, card, allow, code, grantTool, close: () => { store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

async function withWorld(m: Modules, run: (t: ReturnType<typeof world>) => void | Promise<void>): Promise<void> {
	const t = world(m);
	try { await run(t); } finally { t.close(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the owner pre-grant list is the seven agent tools plus thread_close and thread_archive, each with a plain label", run: (m) => {
		deepStrictEqual(m.catalog.OWNER_GRANT_TOOLS.map((row) => row.name), NINE);
		ok(m.catalog.OWNER_GRANT_TOOLS.every((row) => row.label.length > 0 && row.about.length > 0 && !row.label.includes("_")));
		// The agent's own request list does not change with this decision.
		deepStrictEqual(m.catalog.AGENT_TOOLS.map((row) => row.name), SEVEN);
	} },
	{ name: "the owner key of a thread tool is its engine name key with the one catalog operation; tools outside the list have none", run: (m) => {
		const legacy = (name: string) => ({ toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: name, registrationDigest: "legacy:unbound" }, operations: ["control_owned"] });
		deepStrictEqual([m.catalog.agentToolKey("thread_close", m.catalog.OWNER_GRANT_TOOLS), m.catalog.agentToolKey("thread_archive", m.catalog.OWNER_GRANT_TOOLS)],
			[legacy("thread_close"), legacy("thread_archive")]);
		deepStrictEqual(KEPT_OUT.map((name) => m.catalog.agentToolKey(name, m.catalog.OWNER_GRANT_TOOLS)), KEPT_OUT.map(() => null));
		// The default list stays the agent's: zgw_tool_request cannot name a thread tool.
		deepStrictEqual([m.catalog.agentToolKey("thread_close"), m.catalog.agentToolKey("webfetch")?.operations], [null, ["fetch"]]);
	} },
	{ name: "the contract marks exactly the nine tools owner-grantable and the catalog state follows it", run: (m) => {
		const contract = m.catalog.toolContract();
		deepStrictEqual(contract.filter((row) => row.ownerGrantable).map((row) => row.name).sort(), [...NINE].sort());
		deepStrictEqual(contract.filter((row) => row.requestable).map((row) => row.name).sort(), [...SEVEN].sort());
		const state = (name: string) => m.tools.catalogState(contract.find((row) => row.name === name && row.sourceKind !== "mcp")!);
		deepStrictEqual(["thread_close", "thread_archive", "read", "js_kernel_guard", "computer", "thread_create", "thread_bind", "zgw_tool_catalog"].map(state),
			["addable", "addable", "addable", "blocked", "blocked", "not_offered", "unsupported", "baseline"]);
	} },
	{ name: "the owner adds thread_close and thread_archive; the grants reach the engine policy; js_kernel_guard and computer are refused", run: (m) => withWorld(m, (t) => {
		t.store.toolPermissions.startManaged(AGENT);
		const listed = t.store.toolPermissions.catalog(AGENT);
		deepStrictEqual(listed.tools.map((row) => [row.toolName, row.operations]), NINE.map((name) => [name, name.startsWith("thread_") ? ["control_owned"] : m.catalog.agentToolKey(name)!.operations]));
		const close = t.grantTool("thread_close", ["control_owned"]);
		t.grantTool("thread_archive", ["control_owned"]);
		deepStrictEqual([close.grant.toolKey, close.grant.operations, close.grant.state], [{ sourceKind: "builtin", ownerId: "engine", originalName: "thread_close", registrationDigest: "legacy:unbound" },
			["control_owned"], "active"]);
		deepStrictEqual(t.store.toolPermissions.catalog(AGENT).tools.filter((row) => row.granted.length > 0).map((row) => row.toolName), ["thread_close", "thread_archive"]);
		const { view, grants, mode } = t.store.toolPermissions.policyGrants(AGENT);
		deepStrictEqual(m.delivery.enginePolicy(view, grants, mode).grants.map((grant) => grant.toolName).sort(), ["thread_archive", "thread_close"]);
		deepStrictEqual(["js_kernel_guard", "computer", "omo_desktop_toolkit"].map((name) => t.code(() => t.grantTool(name, ["execute"]))), ["tool_not_found", "tool_not_found", "tool_not_found"]);
		strictEqual(t.code(() => t.grantTool("thread_close", ["execute"])), "tool_request_invalid");
		deepStrictEqual(t.store.toolPermissions["grants"](AGENT).map((grant) => grant.toolKey.originalName).sort(), ["thread_archive", "thread_close"]);
	}) },
	{ name: "51 grants: the 51st is on the second page and its revoke works; a cursor of an older revision or another agent is refused", run: (m) => withWorld(m, (t) => {
		for (let i = 0; i < 51; i += 1) t.allow(t.card());
		const first = t.store.toolPermissions.list(AGENT, null);
		ok(first.nextCursor !== null);
		const second = t.store.toolPermissions.list(AGENT, first.nextCursor);
		deepStrictEqual([first.items.length, second.items.length, second.nextCursor], [50, 1, null]);
		const last = second.items[0]!;
		ok(!first.items.some((grant) => grant.id === last.id));
		strictEqual(t.code(() => t.store.toolPermissions.list("agent-other", first.nextCursor)), "cursor_invalid");
		t.store.toolPermissions.revokeGrant(AGENT, last.id, { operationId: crypto.randomUUID(), expectedRevision: last.revision }, OWNER);
		strictEqual(t.code(() => t.store.toolPermissions.list(AGENT, first.nextCursor)), "cursor_stale");
		const again = t.store.toolPermissions.list(AGENT, null);
		deepStrictEqual([again.items.length, again.nextCursor, again.items.some((grant) => grant.id === last.id)], [50, null, false]);
	}) },
	{ name: "revoke-all blocks an agent with no grant and with only a pending card; a card answered after it grants nothing", run: (m) => withWorld(m, (t) => {
		const ledger = t.store.toolPermissions;
		const empty = ledger.list(AGENT, null);
		deepStrictEqual([empty.items.length, empty.pending.length, empty.policy.accessState], [0, 0, "open"]);
		ledger.revokeAll(AGENT, { operationId: crypto.randomUUID(), expectedPolicyRevision: empty.policy.policyRevision }, OWNER);
		strictEqual(ledger.list(AGENT, null).policy.accessState, "blocked");
		// Re-opened by the owner's add (the recovery the editor names), then a pending card only.
		t.grantTool("read", ["read", "list"]);
		const old = t.card();
		const pendingOnly = ledger.list(AGENT, null);
		ledger.revokeAll(AGENT, { operationId: crypto.randomUUID(), expectedPolicyRevision: pendingOnly.policy.policyRevision }, OWNER);
		const blocked = ledger.list(AGENT, null);
		deepStrictEqual([blocked.policy.accessState, blocked.items.length, blocked.pending.length], ["blocked", 0, 0]);
		const late = t.code(() => t.allow(old));
		ok(late !== "no_error");
		deepStrictEqual([ledger.list(AGENT, null).policy.accessState, ledger["grants"](AGENT).filter((grant) => grant.state === "active").length], ["blocked", 0]);
		// A revoke-all sent with the revision before a concurrent change is refused, not applied twice.
		strictEqual(t.code(() => ledger.revokeAll(AGENT, { operationId: crypto.randomUUID(), expectedPolicyRevision: pendingOnly.policy.policyRevision }, OWNER)), "policy_conflict");
	}) },
	{ name: "the / menu skills of an applied report are the ready and missing_resource ones, for every skill state (attempt 3, F2)", run: (m) => {
		// Every SkillState of host/omo-bridge/agent-control.ts.
		const states = ["ready", "missing_resource", "changed", "rebound", "unavailable", "untrusted", "over_cap", "pending"];
		const report = (state: "applied" | "not_ready" | "unknown") => ({ state, appliedSha: null, manifest: null, items: states.map((skill) => ({ name: `s-${skill}`, state: skill })) });
		deepStrictEqual(m.hub.menuSkillNames(report("applied")), ["s-ready", "s-missing_resource"]);
		deepStrictEqual([m.hub.menuSkillNames(report("not_ready")), m.hub.menuSkillNames(report("unknown"))], [[], []]);
	} },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), tools: await import(join(src, "agent/tool-permissions.ts")),
	catalog: await import(join(src, "agent/tool-catalog.ts")), delivery: await import(join(src, "agent/tool-delivery.ts")),
	hub: await import(join(src, "hub.ts")),
});
