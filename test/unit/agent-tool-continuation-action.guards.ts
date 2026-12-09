import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash, createSecretKey, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import type * as Delivery from "../../src/agent/tool-delivery.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { T03_INPUT, withHeldInspection } from "../fixtures/agent-isolation-t03-held.ts";

// Mutation guards for the 294 gate blocker B1 (a stored result whose continuation was not delivered before a restart is
// delivered exactly once when the session opens; an unprovable outcome becomes one needs_review card) and for tool-unit
// permissions (work 72f919fe: a grant holds the whole tool, a start normalizes stored grants and closes the old one-shot
// action cards). The modules are parameters so the mutation run executes them against a mutated copy.

export interface SrcModules {
	readonly store: typeof import("../../src/store.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly catalog: typeof import("../../src/agent/tool-catalog.ts");
}
export type Modules = typeof Delivery & { readonly src: SrcModules };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-permissions.ts", anchor: "\treadyInvocations(convId: string): string[] {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tstaleStarted(convId: string): string[] {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tcontinued(continuationId: string): boolean {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tmarkOutcomeUnknown(invocationId: string): boolean {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tprivate normalizeToolUnit(): void {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "export function grantOperations(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "const operations = JSON.stringify(grantOperations(JSON.parse(row.tool_key_json) as ToolKey, [row.operation]));", lines: 13 },
	{ file: "src/store.ts", anchor: "\treviewAgentToolOutcome(invocationId: string, reason: string)" },
	{ file: "src/agent/tool-delivery.ts", anchor: "\t\t\tconst outcome = await deliverOnce(invocationId, target, command);", lines: 5 },
	{ file: "src/agent/tool-delivery.ts", anchor: "\tconst deliverReady = async (convId: string)" },
	{ file: "src/hub.ts", anchor: "export function agentSessionPreset(" },
	{ file: "src/hub.ts", anchor: "permissionPreset: agentSessionPreset(this.options.permissionPreset,", lines: 1 },
];

export async function load(src: string, root: string): Promise<Modules> {
	const delivery = await import(join(src, "agent/tool-delivery.ts"));
	return { ...delivery, src: { store: await import(join(src, "store.ts")), tools: await import(join(src, "agent/tool-permissions.ts")),
		hub: await import(join(src, "hub.ts")), catalog: await import(join(src, "agent/tool-catalog.ts")) } };
}

const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:abc" } as const;
const EDIT = { sourceKind: "builtin", ownerId: "omo", originalName: "edit", registrationDigest: "d".repeat(64) } as const;
/** zgw_aside under an older registration digest (before its schema gained list_tabs). */
const OLD_ASIDE = { sourceKind: "gateway", ownerId: "gateway", originalName: "zgw_aside", registrationDigest: "a".repeat(64) } as const;
const ASIDE_ALL = ["click", "close", "fill", "list", "navigate", "open_owned", "read", "view"];
const CONV = "agent-conv";

type Store = InstanceType<SrcModules["store"]["Store"]>;

/** A temp Store that can be closed and reopened on the same database (a gateway restart: a new process). */
function world(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-agent-tool-continuation-"));
	let store: Store = new m.src.store.Store(dir);
	store.createConversation(CONV, "agent");
	let n = 0;
	const answer = (decisionId: string, digest: string, choice: "allow" | "deny" = "allow") => store.answerAgentToolDecision(decisionId, {
		expectedRevision: store.getDecision(decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
		response: { toolGrant: { choice, proposalDigest: digest } } } as never, OWNER).result!;
	const request = (over: Record<string, unknown> = {}) => store.createAgentToolRequest({ agentId: "agent-a", convId: CONV, originInputSeq: 1, originKind: "user",
		originClientInputId: T03_INPUT, durableSessionId: "durable-1", logicalCallId: `call-${++n}`, sourceToolCallId: `tc-${n}`, toolKey: EDIT, operation: "edit", args: { n }, scope: { n }, ...over });
	const allow = (over: Record<string, unknown> = {}) => {
		const req = request(over);
		return answer(req.decisionId, req.proposalDigest).invocationId!;
	};
	/** Runs an execution to a stored result in generation `gen` (reserve, start, result), as a delivery that then crashed. */
	const stored = (id: string, gen = 5) => {
		store.toolPermissions.reserve(id, gen);
		store.toolPermissions.start(id, gen);
		return store.toolPermissions.result(id, gen, { state: "succeeded", resultRef: "sha256:r" }).continuationId;
	};
	const restart = () => { store.close(); store = new m.src.store.Store(dir); };
	const db = () => (store as unknown as { db: Database }).db;
	const continuation = (id: string) => db().query<{ state: string }, [string]>("SELECT state FROM agent_tool_continuations WHERE invocation_id = ?").get(id)?.state ?? null;
	const code = (run: () => unknown): string => {
		try { run(); } catch (error) { if (error instanceof m.src.tools.AgentToolPermissionError) return error.code; throw error; }
		return "no_error";
	};
	const review = (id: string) => store.getDecisionBySource({ scope: `conv:${CONV}`, sourceSessionPath: null, sourceRequestId: `agent-tool-outcome:${id}` });
	return { get store() { return store; }, request, allow, answer, stored, restart, db, continuation, code, review,
		close: () => { store.close(); rmSync(dir, { recursive: true, force: true }); } };
}
type World = ReturnType<typeof world>;
async function withWorld(m: Modules, run: (t: World) => void | Promise<void>): Promise<void> {
	const t = world(m);
	try { await run(t); } finally { t.close(); }
}

/** Engine command function the production deliverer receives; logs each command and deduplicates continuations. */
function engine(log: string[], options: { accepted?: Set<unknown>; resumeThrows?: boolean; executeThrows?: boolean } = {}) {
	const accepted = options.accepted ?? new Set<unknown>();
	return async (type: string, params: Record<string, unknown>) => {
		const name = type === "extension_request" ? `${type}:${String(params.name)}` : type;
		log.push(name);
		if (type === "zgw.agent_tool_policy") return { revision: (params.policy as { revision: number }).revision };
		if (type === "zgw.agent_tool_execute") {
			if (options.executeThrows) throw new Error("transport_closed");
			return { executed: true, state: "succeeded", result: { content: [] } };
		}
		if (type === "zgw.agent_tool_resume") {
			if (options.resumeThrows) throw new Error("engine_gone");
			const fresh = !accepted.has(params.continuationId);
			accepted.add(params.continuationId);
			return fresh ? { disposition: "accepted" } : { accepted: false, duplicate: true };
		}
		return {};
	};
}
// Agent isolation todo 3: the engine also answers the held call's inspection (the card's call from the card's native input).
const deliverer = (m: Modules, t: World, command: ReturnType<typeof engine>, generation = 9) => m.createAgentToolDeliverer({
	ledger: t.store.toolPermissions, engine: () => withHeldInspection(command, () => t.store), generation,
	review: (id, reason) => { t.store.reviewAgentToolOutcome(id, reason); },
});

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "B1: after a restart a stored result whose continuation is queued is offered once on session open, resumed once, persisted continued; the next open offers nothing", run: (m) => withWorld(m, async (t) => {
		const id = t.allow();
		const continuationId = t.stored(id);
		strictEqual(t.continuation(id), "queued");
		// Still in the process that stored it (its generation is live): a queued continuation is owed a delivery too, while a
		// reservation of that live generation is not (it is being delivered); after the restart that reservation is offered.
		const reserved = t.allow();
		t.store.toolPermissions.reserve(reserved, 5);
		deepStrictEqual(t.store.toolPermissions.readyInvocations(CONV), [id]);
		t.restart();
		deepStrictEqual(t.store.toolPermissions.readyInvocations(CONV), [id, reserved]);
		t.store.toolPermissions.revokeGrant("agent-a", t.store.toolPermissions.invocation(reserved)!.grantId!, { operationId: crypto.randomUUID(), expectedRevision: 1 }, OWNER);
		const log: string[] = [];
		const first = await deliverer(m, t, engine(log)).deliverReady(CONV);
		deepStrictEqual(first, [{ state: "resumed", continuationId }]);
		strictEqual(t.continuation(id), "continued");
		deepStrictEqual(log, ["zgw.agent_tool_resume"]);
		deepStrictEqual(t.store.toolPermissions.readyInvocations(CONV), []);
		t.restart();
		deepStrictEqual(await deliverer(m, t, engine(log), 10).deliverReady(CONV), []);
		deepStrictEqual(log, ["zgw.agent_tool_resume"]);
		strictEqual(t.store.toolPermissions.invocation(id)!.state, "succeeded");
	}) },
	{ name: "B1: a continuation the engine accepted before the crash answers duplicate and is persisted continued, never resumed twice", run: (m) => withWorld(m, async (t) => {
		const id = t.allow();
		const continuationId = t.stored(id);
		t.restart();
		const log: string[] = [];
		deepStrictEqual(await deliverer(m, t, engine(log, { accepted: new Set([continuationId]) })).deliverReady(CONV), [{ state: "duplicate", continuationId }]);
		strictEqual(t.continuation(id), "continued");
		strictEqual(t.store.toolPermissions.continued(continuationId), false);
		deepStrictEqual(t.store.toolPermissions.readyInvocations(CONV), []);
	}) },
	{ name: "B1: a resume that fails keeps the continuation queued and offered again; a failed result is delivered too; collaboration results are never offered", run: (m) => withWorld(m, async (t) => {
		const id = t.allow();
		t.stored(id);
		const failed = t.allow();
		t.store.toolPermissions.reserve(failed, 5);
		t.store.toolPermissions.start(failed, 5);
		t.store.toolPermissions.result(failed, 5, { state: "failed", resultRef: "sha256:f" });
		const unknown = t.allow();
		t.store.toolPermissions.reserve(unknown, 5);
		t.store.toolPermissions.start(unknown, 5);
		t.store.toolPermissions.result(unknown, 5, { state: "outcome_unknown", resultRef: "sha256:u" });
		const collab = t.allow({ originKind: "agent_collaboration", collaborationRequestId: "c-1", activationId: "a-1" });
		t.stored(collab);
		t.restart();
		deepStrictEqual(t.store.toolPermissions.readyInvocations(CONV), [id, failed]);
		let error = "resolved";
		try { await deliverer(m, t, engine([], { resumeThrows: true })).deliver(id); } catch (caught) { error = String((caught as Error).message); }
		strictEqual(error, "engine_gone");
		strictEqual(t.continuation(id), "queued");
		deepStrictEqual(t.store.toolPermissions.readyInvocations(CONV), [id, failed]);
		deepStrictEqual((await deliverer(m, t, engine([])).deliverReady(CONV)).map((outcome) => outcome.state), ["resumed", "resumed"]);
		deepStrictEqual([t.continuation(id), t.continuation(failed), t.continuation(collab)], ["continued", "continued", "queued"]);
		deepStrictEqual(t.store.toolPermissions.readyInvocations("other-conv"), []);
	}) },
	{ name: "B1/C5: a start a dead generation left without a result is reviewed once on session open: needs_review card, outcome_unknown, nothing executed", run: (m) => withWorld(m, async (t) => {
		const id = t.allow();
		t.store.toolPermissions.reserve(id, 5);
		t.store.toolPermissions.start(id, 5);
		// A started row of the generation live in this process is still running, not unknown.
		deepStrictEqual(t.store.toolPermissions.staleStarted(CONV), []);
		t.restart();
		deepStrictEqual(t.store.toolPermissions.staleStarted(CONV), [id]);
		deepStrictEqual(t.store.toolPermissions.staleStarted("other-conv"), []);
		const log: string[] = [];
		deepStrictEqual(await deliverer(m, t, engine(log)).deliverReady(CONV), [{ state: "outcome_unknown", reason: "started_without_result" }]);
		deepStrictEqual(log, []);
		strictEqual(t.store.toolPermissions.invocation(id)!.state, "outcome_unknown");
		const card = t.review(id)!;
		deepStrictEqual([card.status, card.ownerConv, card.method, card.permission, card.required], ["needs_review", CONV, "confirm", false, true]);
		strictEqual(t.store.toolPermissions.purpose(card.id), "ordinary");
		const payload = card.payload as Record<string, unknown>;
		deepStrictEqual([payload.kind, payload.invocationId, payload.operation, payload.state, payload.reason, payload.operationId, payload.agentId],
			["agent_tool_outcome_unknown", id, "edit", "outcome_unknown", "started_without_result", "call-1", "agent-a"]);
		strictEqual(payload.title, "Tool result unknown: Edit files in the knowledge folder edit");
		deepStrictEqual(await deliverer(m, t, engine(log), 10).deliverReady(CONV), []);
		strictEqual(t.store.reviewAgentToolOutcome(id, "other_reason")!.id, card.id);
		strictEqual(t.store.listDecisions().decisions.filter((d) => d.sourceRequestId === `agent-tool-outcome:${id}`).length, 1);
		strictEqual(t.store.reviewAgentToolOutcome("missing", "x"), null);
	}) },
	{ name: "B1/C5: a lost execute answer in a live delivery goes to review right away and is never executed again", run: (m) => withWorld(m, async (t) => {
		const id = t.allow();
		const log: string[] = [];
		deepStrictEqual(await deliverer(m, t, engine(log, { executeThrows: true }), 4).deliver(id), { state: "outcome_unknown", reason: "execute_response_lost" });
		strictEqual(t.store.toolPermissions.invocation(id)!.state, "outcome_unknown");
		strictEqual((t.review(id)!.payload as { reason: string }).reason, "execute_response_lost");
		strictEqual(t.store.toolPermissions.markOutcomeUnknown(id), false);
		deepStrictEqual(await deliverer(m, t, engine(log), 5).deliverReady(CONV), []);
		strictEqual(log.filter((type) => type === "zgw.agent_tool_execute").length, 1);
		strictEqual((await deliverer(m, t, engine(log), 6).deliver(id)).state, "not_deliverable");
	}) },
	{ name: "B1 live: a managed agent session opens full-access so an owner-allowed call is not asked again; main, work and legacy agents keep the gateway preset", run: (m) => {
		deepStrictEqual(["read-only", "ask", "full-access"].map((preset) => m.src.hub.agentSessionPreset(preset, "managed")), ["full-access", "full-access", "full-access"]);
		deepStrictEqual(["read-only", "ask"].map((preset) => m.src.hub.agentSessionPreset(preset, "legacy")), ["read-only", "ask"]);
		deepStrictEqual(["read-only", "ask"].map((preset) => m.src.hub.agentSessionPreset(preset, null)), ["read-only", "ask"]);
	} },
	{ name: "tool unit: an allow grants every operation of a catalogued tool; a later card of the same tool reuses that grant; an unknown tool keeps its operation", run: (m) => withWorld(m, (t) => {
		const aside = m.src.catalog.agentToolKey("zgw_aside")!.toolKey;
		const first = t.request({ toolKey: aside, operation: "read", args: { operation: "read" }, scope: null });
		const out = t.answer(first.decisionId, first.proposalDigest);
		deepStrictEqual(t.store.toolPermissions.grant(out.grantId!)!.operations, ASIDE_ALL);
		const second = t.request({ toolKey: aside, operation: "click", args: { operation: "click" }, scope: null });
		const again = t.answer(second.decisionId, second.proposalDigest);
		deepStrictEqual([again.grantId, t.store.toolPermissions.grant(out.grantId!)!.revision], [out.grantId, 1]);
		const edit = t.request();
		deepStrictEqual(t.store.toolPermissions.grant(t.answer(edit.decisionId, edit.proposalDigest).grantId!)!.operations, ["edit"]);
		deepStrictEqual(m.src.tools.grantOperations(aside, ["read"]), ASIDE_ALL);
		deepStrictEqual(m.src.tools.grantOperations(EDIT, ["edit", "edit"]), ["edit"]);
		deepStrictEqual(m.src.tools.grantOperations({ sourceKind: "builtin", ownerId: "engine", originalName: "read", registrationDigest: "x" }, ["read"]), ["list", "read"]);
	}) },
	{ name: "tool unit: a start widens every stored grant of a catalogued tool to the whole tool and moves zgw_aside to its current key, once; others stay", run: (m) => withWorld(m, (t) => {
		const now = new Date().toISOString();
		const insert = (id: string, toolKey: object, operations: string[], state = "active") => t.db().query(`INSERT INTO agent_tool_grants (id, agent_id, incarnation,
			authority_epoch, tool_key_json, operations_json, scope_json, origin_decision_id, origin_submission_id, state, revision, created_at, updated_at, resources_json)
			VALUES (?, 'agent-a', 1, 1, ?, ?, 'null', 'd', 's', ?, 1, ?, ?, NULL)`).run(id, m.src.tools.canonicalJson(toolKey), JSON.stringify(operations), state, now, now);
		insert("g-aside", OLD_ASIDE, ["click"]);
		insert("g-read", { sourceKind: "builtin", ownerId: "engine", originalName: "read", registrationDigest: "legacy:unbound" }, ["read"]);
		insert("g-edit", EDIT, ["edit"]);
		insert("g-revoked", OLD_ASIDE, ["read"], "revoked");
		insert("g-suspended", { sourceKind: "builtin", ownerId: "engine", originalName: "read", registrationDigest: "legacy:unbound" }, ["list"], "suspended");
		// Another gateway tool (same source and owner as zgw_aside, other name) keeps its own key.
		const history = { sourceKind: "gateway", ownerId: "gateway", originalName: "zgw_agent_history_search", registrationDigest: "h".repeat(64) };
		insert("g-history", history, ["search"]);
		t.restart();
		const row = (id: string) => t.store.toolPermissions.grant(id)!;
		deepStrictEqual([row("g-aside").toolKey, row("g-aside").operations, row("g-aside").revision], [m.src.catalog.agentToolKey("zgw_aside")!.toolKey, ASIDE_ALL, 2]);
		deepStrictEqual([row("g-read").operations, row("g-read").revision, row("g-suspended").operations, row("g-suspended").revision], [["list", "read"], 2, ["list", "read"], 2]);
		deepStrictEqual([row("g-edit").operations, row("g-edit").revision, row("g-revoked").toolKey, row("g-revoked").operations, row("g-revoked").revision],
			[["edit"], 1, OLD_ASIDE, ["read"], 1]);
		t.restart();
		deepStrictEqual([row("g-history").toolKey, row("g-history").operations, row("g-history").revision], [history, ["search"], 1]);
		t.restart();
		deepStrictEqual(["g-aside", "g-read", "g-edit", "g-revoked", "g-suspended", "g-history"].map((id) => row(id).revision), [2, 2, 1, 1, 2, 1]);
	}) },
	{ name: "tool unit: a start closes every pending one-shot action card as superseded; answered action cards and pending grant cards stay", run: (m) => withWorld(m, (t) => {
		const pending = t.request();
		const answered = t.request();
		t.answer(answered.decisionId, answered.proposalDigest);
		const grantCard = t.request();
		for (const id of [pending.decisionId, answered.decisionId]) t.db().query("UPDATE decision_purposes SET purpose = 'agent_tool_action' WHERE decision_id = ?").run(id);
		const before = t.store.getDecision(pending.decisionId)!.revision;
		t.restart();
		const state = (id: string) => t.db().query<{ state: string }, [string]>("SELECT state FROM agent_tool_requests WHERE decision_id = ?").get(id)!.state;
		const closed = t.store.getDecision(pending.decisionId)!;
		deepStrictEqual([state(pending.decisionId), closed.status, closed.reason, closed.bindingState, closed.revision], ["superseded", "closed", "tool_action_superseded", "closed", before + 1]);
		deepStrictEqual([state(answered.decisionId), t.store.getDecision(answered.decisionId)!.reason], ["granted", "tool_grant_allowed"]);
		deepStrictEqual([state(grantCard.decisionId), t.store.getDecision(grantCard.decisionId)!.status], ["pending", "pending"]);
		t.restart();
		strictEqual(t.store.getDecision(pending.decisionId)!.revision, before + 1);
	}) },
];
