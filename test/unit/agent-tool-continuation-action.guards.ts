import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash, createSecretKey, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import type * as Delivery from "../../src/agent/tool-delivery.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for the 294 gate blockers B1 (a stored result whose continuation was not delivered before a restart is
// delivered exactly once when the session opens; an unprovable outcome becomes one needs_review card) and B2 (a click/fill
// on a granted target needs one agent_tool_action card; the owner's allow issues a one-shot ledger ticket that the start
// transaction consumes). The modules are parameters so the mutation run executes them against a mutated copy.

export interface SrcModules {
	readonly store: typeof import("../../src/store.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly targets: typeof import("../../src/agent/aside-targets.ts");
	readonly aside: typeof import("../../host/omo-bridge/agent-aside.ts");
	readonly managed: typeof import("../../src/agent/managed-call.ts");
	readonly asideTool: typeof import("../../host/omo-bridge/agent-aside-tool.ts");
	readonly asideRoutes: typeof import("../../src/agent/aside-target-routes.ts");
}
export type Modules = typeof Delivery & { readonly src: SrcModules };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-permissions.ts", anchor: "\treadyInvocations(convId: string): string[] {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tstaleStarted(convId: string): string[] {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tcontinued(continuationId: string): boolean {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tmarkOutcomeUnknown(invocationId: string): boolean {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tactionGrant(agentId: string, toolKey: unknown, operation: string)" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tprivate issueActionTicket(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tactionCarry(invocationId: string)" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tprivate consumeActionTicket(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "if (outcome === \"allowed\" && this.purpose(decisionId) === \"agent_tool_action\") {", lines: 2 },
	{ file: "src/agent/tool-permissions.ts", anchor: "if (reason || !this.consumeActionTicket(invocationId, current)) {", lines: 3 },
	{ file: "src/agent/tool-permissions.ts", anchor: "operation: input.operation, scope: input.scope ?? null, argsDigest, ...(purpose ===", lines: 1 },
	{ file: "src/agent/tool-permissions.ts", anchor: "this.db.query(\"INSERT INTO decision_purposes (decision_id, purpose) VALUES (?, ?)\")", lines: 2 },
	{ file: "src/store.ts", anchor: "\tcreateAgentToolAction(input: AgentToolRequestInput)" },
	{ file: "src/store.ts", anchor: "\treviewAgentToolOutcome(invocationId: string, reason: string)" },
	{ file: "src/agent/tool-delivery.ts", anchor: "\t\t\tconst outcome = await deliverOnce(invocationId, target, command);", lines: 5 },
	{ file: "src/agent/tool-delivery.ts", anchor: "\t\tconst action = deps.action?.(invocationId) ?? null;", lines: 2 },
	{ file: "src/agent/tool-delivery.ts", anchor: "...(action ? { beforeExecute: () => carry(action) } : {}),", lines: 1 },
	{ file: "src/agent/tool-delivery.ts", anchor: "if (action) await carry({ args: action.args, ticket: null })", lines: 1 },
	{ file: "src/agent/tool-delivery.ts", anchor: "\tconst deliverReady = async (convId: string)" },
	{ file: "src/agent/tool-delivery.ts", anchor: "await ports.beforeExecute?.();", lines: 1 },
	{ file: "src/hub.ts", anchor: "export function agentToolActionScope(" },
	{ file: "src/hub.ts", anchor: "case \"/internal/agent-tools/action\": {", lines: 13 },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprepareAction(ctx: AsideContext, input: unknown)" },
	{ file: "src/hub.ts", anchor: "export function agentSessionPreset(" },
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export function asideCallDecision(" },
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export function heldAsideScope(" },
	{ file: "src/agent/aside-target-routes.ts", anchor: "if (record(call.scope) && call.scope.kind === \"owned_target\") return null;", lines: 1 },
	{ file: "src/hub.ts", anchor: "permissionPreset: agentSessionPreset(this.options.permissionPreset,", lines: 1 },
];

export async function load(src: string, root: string): Promise<Modules> {
	const delivery = await import(join(src, "agent/tool-delivery.ts"));
	return { ...delivery, src: { store: await import(join(src, "store.ts")), tools: await import(join(src, "agent/tool-permissions.ts")),
		hub: await import(join(src, "hub.ts")), targets: await import(join(src, "agent/aside-targets.ts")),
		aside: await import(join(root, "host/omo-bridge/agent-aside.ts")), managed: await import(join(src, "agent/managed-call.ts")),
		asideTool: await import(join(root, "host/omo-bridge/agent-aside-tool.ts")), asideRoutes: await import(join(src, "agent/aside-target-routes.ts")) } };
}

const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:abc" } as const;
const EDIT = { sourceKind: "builtin", ownerId: "omo", originalName: "edit", registrationDigest: "d".repeat(64) } as const;
const ASIDE = { sourceKind: "extension", ownerId: "zigmini", originalName: "zgw_aside", registrationDigest: "a".repeat(64) } as const;
const CONV = "agent-conv";
const CLICK = { operation: "click", targetHandle: "ash_1", snapshotRevision: "rev-1", ref: "e0" };
const FILL = { operation: "fill", targetHandle: "ash_1", snapshotRevision: "rev-1", ref: "e1", text: "hello there" };
const SCOPE = { targetHandle: "ash_1", targetLabel: "https://example.com", element: "button \"Post\"" };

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
		durableSessionId: "durable-1", logicalCallId: `call-${++n}`, sourceToolCallId: `tc-${n}`, toolKey: EDIT, operation: "edit", args: { n }, scope: { n }, ...over });
	const allow = (over: Record<string, unknown> = {}) => {
		const req = request(over);
		return answer(req.decisionId, req.proposalDigest).invocationId!;
	};
	/** An Aside grant naming the given catalog operation (the tool grant an action needs first). */
	const asideGrant = (operation: string) => {
		const req = request({ toolKey: ASIDE, operation, args: { operation }, scope: { operation } });
		const out = answer(req.decisionId, req.proposalDigest);
		return out.grantId!;
	};
	const action = (args: Record<string, unknown> = CLICK, scope: Record<string, unknown> = SCOPE, call = `act-${++n}`) => store.createAgentToolAction({
		agentId: "agent-a", convId: CONV, originInputSeq: 1, originKind: "user", durableSessionId: "durable-1", logicalCallId: `agent-action:${call}`,
		sourceToolCallId: call, toolKey: ASIDE, operation: String(args.operation), args, scope });
	/** Runs an execution to a stored result in generation `gen` (reserve, start, result), as a delivery that then crashed. */
	const stored = (id: string, gen = 5) => {
		store.toolPermissions.reserve(id, gen);
		store.toolPermissions.start(id, gen);
		return store.toolPermissions.result(id, gen, { state: "succeeded", resultRef: "sha256:r" }).continuationId;
	};
	const restart = () => { store.close(); store = new m.src.store.Store(dir); };
	const db = () => (store as unknown as { db: Database }).db;
	const continuation = (id: string) => db().query<{ state: string }, [string]>("SELECT state FROM agent_tool_continuations WHERE invocation_id = ?").get(id)?.state ?? null;
	const ticket = (id: string) => db().query<{ id: string; state: string; invocation_id: string | null; args_digest: string; authority_epoch: number }, [string]>(
		"SELECT t.id, t.state, t.invocation_id, t.args_digest, t.authority_epoch FROM agent_tool_action_tickets t JOIN agent_tool_invocations i ON i.action_ticket_id = t.id WHERE i.id = ?").get(id) ?? null;
	const code = (run: () => unknown): string => {
		try { run(); } catch (error) { if (error instanceof m.src.tools.AgentToolPermissionError) return error.code; throw error; }
		return "no_error";
	};
	const review = (id: string) => store.getDecisionBySource({ scope: `conv:${CONV}`, sourceSessionPath: null, sourceRequestId: `agent-tool-outcome:${id}` });
	return { get store() { return store; }, request, allow, answer, asideGrant, action, stored, restart, db, continuation, ticket, code, review,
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
		const name = type === "extension_request" ? `${type}:${String(params.name)}:${(params.data as { ticket?: unknown } | undefined)?.ticket === null ? "clear" : "set"}` : type;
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
const deliverer = (m: Modules, t: World, command: ReturnType<typeof engine>, generation = 9) => m.createAgentToolDeliverer({
	ledger: t.store.toolPermissions, engine: () => command, generation,
	action: (id) => t.store.toolPermissions.actionCarry(id),
	review: (id, reason) => { t.store.reviewAgentToolOutcome(id, reason); },
});

/** One borrowed target with a read snapshot of two elements, behind a fake one-shot CLI runner (no process). */
async function adapterWithSnapshot(m: Modules, permissions: readonly string[] = ["browser.aside.read", "browser.aside.control"]) {
	const registry = new m.src.targets.AsideTargetRegistry();
	const target = registry.designate({ host: "local", account: "acct-1", targetId: "T1", url: "https://example.com/a", agentId: "agent-a", incarnation: 1,
		selectionSeq: 1, gatewayOrigins: [] });
	if ("refused" in target) throw new Error("designate_failed");
	const runs: string[] = [];
	const seen = { targetId: "T1", url: "https://example.com/a" };
	const doc = { title: "A", text: "hi", textLength: 2, frames: 0, items: [{ ref: "e0", tag: "button", role: "", name: "Post" }, { ref: "e1", tag: "textarea", role: "textbox", name: "Reply" }] };
	const adapter = new m.src.aside.AsideAdapter({ registry, tickets: new m.src.targets.ActionTickets(), host: "local", gatewayOrigins: [],
		confirmedAccount: async () => "acct-1", authorize: (permission) => permissions.includes(permission), bin: "/fake/aside", exists: () => true,
		run: async (_bin, argv) => { runs.push(String(argv.at(-1)).includes("A.limit") ? "read" : "other"); return { code: 0, stdout: `${m.src.aside.RESULT_PREFIX}${JSON.stringify({ pre: seen, doc, post: seen })}\n` }; } });
	const read = await adapter.invoke({ agentId: "agent-a", incarnation: 1 }, { operation: "read", targetHandle: target.handle }) as { snapshotRevision?: string };
	return { adapter, handle: target.handle, revision: String(read.snapshotRevision), runs };
}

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
	{ name: "B2/C8: an action card needs an active grant naming the operation; it records one agent_tool_action card with the element and value; the same call returns it", run: (m) => withWorld(m, (t) => {
		strictEqual(t.code(() => t.action()), "grant_conflict");
		strictEqual((t.db().query<{ n: number }, []>("SELECT COUNT(*) AS n FROM agent_tool_requests WHERE operation = 'click'").get())!.n, 0);
		t.asideGrant("fill");
		strictEqual(t.code(() => t.action()), "grant_conflict");
		t.asideGrant("click");
		const card = t.action(CLICK, SCOPE, "call-a");
		strictEqual(t.store.toolPermissions.purpose(card.decisionId), "agent_tool_action");
		const decision = t.store.getDecision(card.decisionId)!;
		deepStrictEqual([decision.status, decision.reason, decision.method, decision.permission, decision.required], ["pending", "agent_tool_action", "confirm", false, true]);
		const payload = decision.payload as Record<string, unknown>;
		deepStrictEqual([payload.purpose, payload.operation, payload.scope, payload.proposalDigest], ["agent_tool_action", "click", SCOPE, card.proposalDigest]);
		strictEqual(t.action(CLICK, SCOPE, "call-a").decisionId, card.decisionId);
		strictEqual(t.code(() => t.action({ ...CLICK, ref: "e9" }, SCOPE, "call-a")), "args_conflict");
		// The digest binds the purpose: the same call as a grant request has another digest.
		const grantShape = t.store.toolPermissions.proposal({ agentId: "agent-a", convId: CONV, originInputSeq: 1, originKind: "user", durableSessionId: "durable-1",
			logicalCallId: "agent-action:call-a", sourceToolCallId: "call-a", toolKey: ASIDE, operation: "click", args: CLICK, scope: SCOPE });
		const digest = (extra: Record<string, unknown>) => createHash("sha256").update(m.src.tools.canonicalJson({ agentId: "agent-a", incarnation: 1, authorityEpoch: 1,
			toolKey: ASIDE, operation: "click", scope: SCOPE, argsDigest: card.argsDigest, ...extra })).digest("hex");
		strictEqual(card.proposalDigest, digest({ purpose: "agent_tool_action" }));
		strictEqual(grantShape.proposalDigest, digest({}));
		strictEqual(grantShape.payload.purpose, "agent_tool_grant");
		// A blocked agent has no usable grant for an action, whatever rows remain.
		t.db().query("UPDATE agent_permission_epochs SET access_state = 'blocked' WHERE agent_id = 'agent-a'").run();
		strictEqual(t.store.toolPermissions.actionGrant("agent-a", ASIDE, "click"), null);
		t.db().query("UPDATE agent_permission_epochs SET access_state = 'open' WHERE agent_id = 'agent-a'").run();
		strictEqual(t.store.toolPermissions.actionGrant("agent-a", ASIDE, "click")?.operations.includes("click"), true);
	}) },
	{ name: "B2/C8: allow issues one unused ticket bound to the args and target and one ready execution naming it; no grant or policy change; deny issues nothing", run: (m) => withWorld(m, (t) => {
		const grantId = t.asideGrant("fill");
		const FILL_SCOPE = { ...SCOPE, value: "hello there" };
		const grants = t.store.toolPermissions.grants("agent-a").length;
		const revision = t.store.toolPermissions.policyGrants("agent-a").view.policyRevision;
		const denied = t.action(FILL, FILL_SCOPE);
		deepStrictEqual(t.answer(denied.decisionId, denied.proposalDigest, "deny"), { outcome: "denied", grantId: null, invocationId: null });
		strictEqual(t.db().query<{ n: number }, []>("SELECT COUNT(*) AS n FROM agent_tool_action_tickets").get()!.n, 0);
		const card = t.action(FILL, FILL_SCOPE);
		const out = t.answer(card.decisionId, card.proposalDigest);
		deepStrictEqual([out.outcome, out.grantId], ["allowed", grantId]);
		const id = out.invocationId!;
		const ticket = t.ticket(id)!;
		deepStrictEqual([ticket.state, ticket.invocation_id, ticket.args_digest, ticket.authority_epoch], ["unused", null, card.argsDigest, 1]);
		ok(ticket.id.startsWith("act_"));
		const row = t.store.toolPermissions.invocation(id)!;
		deepStrictEqual([row.state, row.grantId, row.grantRevision, row.policyRevision], ["ready", grantId, 1, revision]);
		strictEqual(t.store.toolPermissions.grants("agent-a").length, grants);
		strictEqual(t.store.toolPermissions.policyGrants("agent-a").view.policyRevision, revision);
		deepStrictEqual(t.store.toolPermissions.actionCarry(id), { args: FILL, ticket: ticket.id });
		strictEqual(t.store.toolPermissions.actionCarry(t.allow()), null);
		strictEqual(t.store.toolPermissions.actionCarry("missing"), null);
		ok(t.store.toolPermissions.deliveryTarget(id)!.operationId.startsWith("agent-action:act-"));
		// The grant was revoked after the card and before the answer: the allow fails and records nothing.
		const late = t.action(FILL, FILL_SCOPE);
		t.store.toolPermissions.revokeGrant("agent-a", grantId, { operationId: crypto.randomUUID(), expectedRevision: t.store.toolPermissions.grant(grantId)!.revision }, OWNER);
		strictEqual(t.code(() => t.answer(late.decisionId, late.proposalDigest)), "grant_conflict");
		strictEqual(t.store.getDecision(late.decisionId)!.status, "pending");
		strictEqual(t.db().query<{ n: number }, []>("SELECT COUNT(*) AS n FROM agent_tool_action_tickets").get()!.n, 1);
		strictEqual(t.code(() => t.action(FILL, FILL_SCOPE)), "grant_conflict");
	}) },
	{ name: "B2/C8: the start transaction consumes the ticket once; a used or foreign ticket refuses the start with action_ticket_required and nothing starts", run: (m) => withWorld(m, (t) => {
		t.asideGrant("click");
		const card = t.action();
		const id = t.answer(card.decisionId, card.proposalDigest).invocationId!;
		t.store.toolPermissions.reserve(id, 3);
		deepStrictEqual(t.store.toolPermissions.start(id, 3), { state: "started" });
		const ticket = t.ticket(id)!;
		deepStrictEqual([ticket.state, ticket.invocation_id], ["consumed", id]);
		// The same start again (same generation) is the same execution, not a second use.
		deepStrictEqual(t.store.toolPermissions.start(id, 3), { state: "started" });
		strictEqual(t.ticket(id)!.state, "consumed");
		for (const tamper of ["UPDATE agent_tool_action_tickets SET state = 'consumed' WHERE id = ?", "UPDATE agent_tool_action_tickets SET authority_epoch = 7 WHERE id = ?",
			"UPDATE agent_tool_action_tickets SET agent_id = 'agent-z' WHERE id = ?", "UPDATE agent_tool_action_tickets SET incarnation = 4 WHERE id = ?",
			"UPDATE agent_tool_action_tickets SET state = 'revoked' WHERE id = ?"]) {
			const next = t.action();
			const other = t.answer(next.decisionId, next.proposalDigest).invocationId!;
			t.db().query(tamper).run(t.ticket(other)!.id);
			t.store.toolPermissions.reserve(other, 3);
			deepStrictEqual(t.store.toolPermissions.start(other, 3), { state: "cancelled", reason: "action_ticket_required" });
			strictEqual(t.store.toolPermissions.invocation(other)!.state, "cancelled");
		}
		// An ordinary execution has no ticket and starts as before.
		const plain = t.allow();
		t.store.toolPermissions.reserve(plain, 3);
		deepStrictEqual(t.store.toolPermissions.start(plain, 3), { state: "started" });
	}) },
	{ name: "B2/C8: the deliverer carries the action to the session only after the start consumed the ticket and clears it after; a refused start carries nothing", run: (m) => withWorld(m, async (t) => {
		t.asideGrant("click");
		const card = t.action();
		const id = t.answer(card.decisionId, card.proposalDigest).invocationId!;
		const log: string[] = [];
		strictEqual((await deliverer(m, t, engine(log)).deliver(id)).state, "resumed");
		const carried = log.filter((name) => name.startsWith("extension_request:zgw.aside_action"));
		deepStrictEqual(carried, ["extension_request:zgw.aside_action:set", "extension_request:zgw.aside_action:clear"]);
		ok(log.indexOf("extension_request:zgw.aside_action:set") < log.indexOf("zgw.agent_tool_execute"));
		ok(log.indexOf("extension_request:zgw.aside_action:clear") > log.indexOf("zgw.agent_tool_execute"));
		strictEqual(t.ticket(id)!.state, "consumed");
		const next = t.action();
		const refused = t.answer(next.decisionId, next.proposalDigest).invocationId!;
		t.db().query("UPDATE agent_tool_action_tickets SET state = 'consumed' WHERE id = ?").run(t.ticket(refused)!.id);
		const second: string[] = [];
		deepStrictEqual(await deliverer(m, t, engine(second)).deliver(refused), { state: "cancelled", reason: "action_ticket_required" });
		deepStrictEqual(second.filter((name) => name.startsWith("extension_request:zgw.aside_action") || name === "zgw.agent_tool_execute"),
			["extension_request:zgw.aside_action:clear"]);
		// An ordinary execution carries no action.
		const plain: string[] = [];
		await deliverer(m, t, engine(plain)).deliver(t.allow());
		strictEqual(plain.some((name) => name.startsWith("extension_request:zgw.aside_action")), false);
	}) },
	{ name: "B2/C8: the internal action route builds the card scope from the session's prepared call and refuses anything malformed", run: (m) => {
		const scope = m.src.hub.agentToolActionScope;
		const element = { tag: "button", role: "", name: "Post" };
		deepStrictEqual(scope({ operation: "click", args: CLICK, target: { origin: "https://example.com", kind: "borrowed" }, element }),
			{ operation: "click", args: CLICK, scope: { kind: "browser_target", targetHandle: "ash_1", targetLabel: "https://example.com", element: "button \"Post\"" } });
		deepStrictEqual(scope({ operation: "fill", args: FILL, target: { origin: "https://example.com", kind: "owned" }, element: { tag: "textarea", role: "textbox", name: "" } }).scope,
			{ kind: "owned_target", targetHandle: "ash_1", targetLabel: "https://example.com", element: "textarea [textbox]", value: "hello there" });
		const bad = [
			{ operation: "click", args: CLICK, target: { origin: "o" }, element },
			{ operation: "click", args: CLICK, target: { origin: "o", kind: "owned_target" }, element },
			{ operation: "read", args: { ...CLICK, operation: "read" }, target: { origin: "o", kind: "owned" }, element },
			{ operation: "click", args: FILL, target: { origin: "o", kind: "owned" }, element },
			{ operation: "click", args: { ...CLICK, targetHandle: "" }, target: { origin: "o", kind: "owned" }, element },
			{ operation: "click", args: CLICK, target: { origin: "", kind: "owned" }, element },
			{ operation: "click", args: CLICK, target: { origin: "o".repeat(2049), kind: "owned" }, element },
			{ operation: "click", args: CLICK, target: null, element },
			{ operation: "click", args: CLICK, target: { origin: "o", kind: "owned" }, element: { ...element, name: "n".repeat(201) } },
			{ operation: "click", args: CLICK, target: { origin: "o", kind: "owned" }, element: { ...element, role: 1 } },
			{ operation: "click", args: CLICK, target: { origin: "o", kind: "owned" }, element: [] },
			{ operation: "click", args: { ...CLICK, text: "x" }, target: { origin: "o", kind: "owned" }, element },
			{ operation: "fill", args: { ...FILL, text: "" }, target: { origin: "o", kind: "owned" }, element },
			{ operation: "click", args: [], target: { origin: "o", kind: "owned" }, element },
			{ operation: "click", args: null, target: { origin: "o", kind: "owned" }, element },
			{ operation: "click", args: CLICK, target: { origin: "o", kind: "owned" }, element: null },
		];
		for (const input of bad) {
			let code = "accepted";
			try { scope(input as Record<string, unknown>); } catch (error) { code = (error as { code?: string }).code ?? "other"; }
			strictEqual(code, "tool_request_invalid", JSON.stringify(input).slice(0, 120));
		}
		strictEqual(scope({ operation: "click", args: CLICK, target: { origin: "o".repeat(2048), kind: "owned" }, element: { ...element, name: "n".repeat(200) } }).scope.targetLabel!.length, 2048);
	} },
	{ name: "C7/C8 live: an action on the agent's own work tab is never looked up in the gateway registry; an action on a borrowed tab still needs the gateway-bound handle", run: (m) => {
		const registry = new m.src.targets.AsideTargetRegistry();
		const element = { tag: "button", role: "", name: "Post" };
		const call = (kind: string) => ({ agentId: "agent-a", incarnation: 1, toolName: "zgw_aside", operation: "click", args: CLICK,
			scope: m.src.hub.agentToolActionScope({ operation: "click", args: CLICK, target: { origin: "https://example.com", kind }, element }).scope });
		strictEqual(m.src.asideRoutes.sessionAsideTarget(call("owned"), registry), null);
		deepStrictEqual(m.src.asideRoutes.sessionAsideTarget(call("borrowed"), registry), { unavailable: "unknown_target" });
		const bound = registry.designate({ host: "local", account: "u0", targetId: "T1", url: "https://example.com/a", agentId: "agent-a", incarnation: 1, selectionSeq: 1, gatewayOrigins: [] });
		if ("refused" in bound) throw new Error("designate_failed");
		const args = { ...CLICK, targetHandle: bound.handle };
		const carried = m.src.asideRoutes.sessionAsideTarget({ ...call("borrowed"), args, scope: m.src.hub.agentToolActionScope({ operation: "click", args,
			target: { origin: "https://example.com", kind: "borrowed" }, element }).scope }, registry);
		strictEqual(carried !== null && "target" in carried ? carried.target.handle : null, bound.handle);
	} },
	{ name: "B2/C8: the session prepares a click/fill without running it and names the exact element; a stale, framed, unauthorized or non-action call is refused", run: async (m) => {
		const { adapter, handle, revision, runs } = await adapterWithSnapshot(m);
		const ctx = { agentId: "agent-a", incarnation: 1 };
		const before = runs.length;
		deepStrictEqual(adapter.prepareAction(ctx, { operation: "click", targetHandle: handle, snapshotRevision: revision, ref: "e0" }),
			{ ok: true, target: { handle, origin: "https://example.com", kind: "borrowed" }, element: { tag: "button", role: "", name: "Post" } });
		deepStrictEqual(adapter.prepareAction(ctx, { operation: "fill", targetHandle: handle, snapshotRevision: revision, ref: "e1", text: "x" }),
			{ ok: true, target: { handle, origin: "https://example.com", kind: "borrowed" }, element: { tag: "textarea", role: "textbox", name: "Reply" } });
		strictEqual(runs.length, before);
		const refused = (input: Record<string, unknown>, c = ctx) => adapter.prepareAction(c, input);
		const no = (refusal: string, targetHandle?: string) => (targetHandle ? { ok: false, refused: refusal, targetHandle } : { ok: false, refused: refusal });
		deepStrictEqual(refused({ operation: "click", targetHandle: handle, snapshotRevision: "other", ref: "e0" }), no("stale_ref", handle));
		deepStrictEqual(refused({ operation: "click", targetHandle: handle, snapshotRevision: revision, ref: "e7" }), no("stale_ref", handle));
		deepStrictEqual(refused({ operation: "click", targetHandle: handle, snapshotRevision: revision, ref: "f1e0" }), no("excluded_frame", handle));
		deepStrictEqual(refused({ operation: "click", targetHandle: handle, snapshotRevision: revision, ref: "x0" }), no("stale_ref", handle));
		deepStrictEqual(refused({ operation: "read", targetHandle: handle }), no("invalid_input"));
		deepStrictEqual(refused({ operation: "click", targetHandle: handle, snapshotRevision: revision, ref: "e0", code: "x" }), no("invalid_input"));
		deepStrictEqual(refused({ operation: "click", targetHandle: "ash_missing", snapshotRevision: revision, ref: "e0" }), no("unknown_target", "ash_missing"));
		deepStrictEqual(refused({ operation: "click", targetHandle: handle, snapshotRevision: revision, ref: "e0" }, { agentId: "agent-b", incarnation: 1 }), no("unknown_target", handle));
		const readOnly = await adapterWithSnapshot(m, ["browser.aside.read"]);
		deepStrictEqual(readOnly.adapter.prepareAction(ctx, { operation: "click", targetHandle: readOnly.handle, snapshotRevision: readOnly.revision, ref: "e0" }),
			no("permission_denied", readOnly.handle));
		// Preparing keeps the snapshot: the confirmed run still finds it (and needs its ticket).
		strictEqual((await adapter.invoke(ctx, { operation: "click", targetHandle: handle, snapshotRevision: revision, ref: "e0" }) as { refused?: string }).refused, "action_ticket_required");
	} },
	{ name: "B2/C8: the signed internal action route records one card for the session's call under agent-action:<toolCallId>, from the trusted input, and refuses a call without a tool key or original input", run: (m) => withWorld(m, async (t) => {
		t.asideGrant("click");
		const userSeq = t.store.appendEvent(CONV, "message.user", { text: "click it" }).seq;
		const bindings = new m.src.hub.AgentToolBindings();
		const issued = bindings.bind({ role: "agent", agentId: "agent-a", convId: CONV, convEpoch: 1, lifecycleEpoch: 1, sessionPath: "/sessions/a.jsonl", durableSessionId: "durable-1" }, () => true);
		let changed = 0;
		const api = new m.src.hub.AgentToolInternalApi({ store: t.store, resolver: bindings.resolver, omoToken: "t".repeat(32), changed: () => { changed++; }, policy: m.enginePolicy });
		const send = async (body: unknown, toolCallId: string) => {
			const path = "/internal/agent-tools/action";
			const bytes = new TextEncoder().encode(JSON.stringify(body));
			const identity = { ...issued.identity, inputId: "input-1", toolCallId, logicalCallId: `agent-tool:${toolCallId}`, activationId: null };
			const content = { nonce: randomBytes(32).toString("hex"), bodySha256: m.src.managed.managedCallBodyDigest(bytes) };
			const mac = m.src.managed.managedCallSignature({ identity, secret: createSecretKey(Buffer.from(issued.secret, "hex")) },
				{ method: "POST", route: path, operation: "agent_tool.action", body: bytes }, content);
			const response = await api.handle(new Request(`http://127.0.0.1:8700${path}`, { method: "POST", body: bytes, headers: { authorization: `Bearer ${"t".repeat(32)}`,
				"x-zigmini-managed-call": Buffer.from(JSON.stringify({ version: 1, identity, ...content, mac })).toString("base64") } }), true);
			return { status: response.status, body: await response.json() as Record<string, unknown> };
		};
		const body = { operation: "click", toolKey: ASIDE, args: CLICK, target: { origin: "https://example.com", kind: "owned" }, element: { tag: "button", role: "", name: "Post" } };
		for (const bad of [{ ...body, toolKey: null }, { ...body, toolKey: "zgw_aside" }, { ...body, toolKey: undefined }]) {
			deepStrictEqual(await send(bad, "call_bad"), { status: 400, body: { error: "tool_request_invalid" } });
		}
		strictEqual(changed, 0);
		const out = await send(body, "call_x");
		strictEqual(out.status, 200);
		deepStrictEqual([out.body.state, typeof out.body.requestId, typeof out.body.decisionId], ["action_confirmation_pending", "string", "string"]);
		strictEqual(changed, 1);
		const row = t.db().query<{ logical_call_id: string; origin_input_seq: number; operation: string; decision_id: string; id: string }, []>(
			"SELECT logical_call_id, origin_input_seq, operation, decision_id, id FROM agent_tool_requests WHERE logical_call_id LIKE 'agent-action:%'").get()!;
		deepStrictEqual([row.logical_call_id, row.origin_input_seq, row.operation, row.decision_id, row.id], ["agent-action:call_x", userSeq, "click", out.body.decisionId, out.body.requestId]);
		strictEqual(t.store.toolPermissions.purpose(row.decision_id), "agent_tool_action");
		// A conversation with no accepted user message has no original input to bind: nothing is recorded.
		const empty = world(m);
		try {
			empty.asideGrant("click");
			const emptyBindings = new m.src.hub.AgentToolBindings();
			const emptyIssued = emptyBindings.bind({ role: "agent", agentId: "agent-a", convId: CONV, convEpoch: 1, lifecycleEpoch: 1, sessionPath: "/s.jsonl", durableSessionId: "d" }, () => true);
			const emptyApi = new m.src.hub.AgentToolInternalApi({ store: empty.store, resolver: emptyBindings.resolver, omoToken: "t".repeat(32), changed: () => { changed++; }, policy: m.enginePolicy });
			const bytes = new TextEncoder().encode(JSON.stringify(body));
			const identity = { ...emptyIssued.identity, inputId: "input-1", toolCallId: "call_y", logicalCallId: "agent-tool:call_y", activationId: null };
			const content = { nonce: randomBytes(32).toString("hex"), bodySha256: m.src.managed.managedCallBodyDigest(bytes) };
			const mac = m.src.managed.managedCallSignature({ identity, secret: createSecretKey(Buffer.from(emptyIssued.secret, "hex")) },
				{ method: "POST", route: "/internal/agent-tools/action", operation: "agent_tool.action", body: bytes }, content);
			const response = await emptyApi.handle(new Request("http://127.0.0.1:8700/internal/agent-tools/action", { method: "POST", body: bytes, headers: { authorization: `Bearer ${"t".repeat(32)}`,
				"x-zigmini-managed-call": Buffer.from(JSON.stringify({ version: 1, identity, ...content, mac })).toString("base64") } }), true);
			strictEqual(response.status, 400);
			strictEqual(empty.db().query<{ n: number }, []>("SELECT COUNT(*) AS n FROM agent_tool_requests WHERE logical_call_id LIKE 'agent-action:%'").get()!.n, 0);
			strictEqual(changed, 1);
		} finally { empty.close(); }
	}) },
	{ name: "B1 live: a managed agent session opens full-access so an owner-allowed call is not asked again; main, work and legacy agents keep the gateway preset", run: (m) => {
		deepStrictEqual(["read-only", "ask", "full-access"].map((preset) => m.src.hub.agentSessionPreset(preset, "managed")), ["full-access", "full-access", "full-access"]);
		deepStrictEqual(["read-only", "ask"].map((preset) => m.src.hub.agentSessionPreset(preset, "legacy")), ["read-only", "ask"]);
		deepStrictEqual(["read-only", "ask"].map((preset) => m.src.hub.agentSessionPreset(preset, null)), ["read-only", "ask"]);
	} },
	{ name: "C1/C7: a zgw_aside operation the grant names runs, one it does not name is held for a new card, a blocked policy or unknown operation is refused", run: (m) => {
		const decide = m.src.asideTool.asideCallDecision;
		const policy = (operations: string[], missing = "hold") => ({ revision: 2, grants: [{ toolName: "zgw_aside", resources: [] }], missing, operations: { zgw_aside: operations } });
		deepStrictEqual(["open_owned", "read", "screenshot", "navigate_owned", "click", "fill", "close_owned"].map((op) => decide(policy(["open_owned", "view"]), op)),
			["run", "hold", "run", "hold", "hold", "hold", "hold"]);
		deepStrictEqual([decide(policy(["read"]), "read"), decide(policy(["read"]), "evaluate"), decide(policy(["read"]), 7), decide(policy(["read"]), "toString")], ["run", "refuse", "refuse", "refuse"]);
		deepStrictEqual([decide(policy([], "deny"), "read"), decide(policy(["read"], "deny"), "read"), decide(policy([], "other"), "read")], ["refuse", "run", "refuse"]);
		deepStrictEqual([decide(null, "read"), decide({ operations: { zgw_aside: "read" }, missing: "hold" }, "read"), decide({ missing: "hold" }, "read")], ["refuse", "hold", "hold"]);
	} },
	{ name: "C7: a held call on a tab this session knows names it on the card: an owned work tab as the session's own target, a designated tab by its gateway handle", run: (m) => {
		const scope = m.src.asideTool.heldAsideScope;
		deepStrictEqual(scope({ handle: "ash_o", kind: "owned", origin: "https://example.com" }), { kind: "owned_target", targetHandle: "ash_o", targetLabel: "https://example.com" });
		deepStrictEqual(scope({ handle: "ash_b", kind: "borrowed", origin: "https://www.threads.net" }), { kind: "browser_target", targetHandle: "ash_b", targetLabel: "https://www.threads.net" });
		strictEqual(scope(null), null);
	} },
	{ name: "C7/D4: the gateway never carries a session-owned target to the session; an owner-designated tab is still carried", run: (m) => {
		const registry = new m.src.targets.AsideTargetRegistry();
		const target = registry.designate({ host: "local", account: "u0", targetId: "T1", url: "https://example.com/a", agentId: "agent-a", incarnation: 1, selectionSeq: 1, gatewayOrigins: [] });
		if ("refused" in target) throw new Error("designate_failed");
		const call = (scope: unknown) => ({ agentId: "agent-a", incarnation: 1, toolName: "zgw_aside", operation: "read", args: { operation: "read", targetHandle: target.handle }, scope });
		strictEqual(m.src.asideRoutes.sessionAsideTarget(call({ kind: "owned_target", targetHandle: target.handle }), registry), null);
		const carried = m.src.asideRoutes.sessionAsideTarget(call({ kind: "browser_target", targetHandle: target.handle }), registry);
		strictEqual(carried !== null && "target" in carried ? carried.target.handle : null, target.handle);
		strictEqual(m.src.asideRoutes.sessionAsideTarget(call(null), registry), null);
	} },
];
