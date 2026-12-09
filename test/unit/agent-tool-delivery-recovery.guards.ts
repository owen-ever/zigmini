import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Host from "../../src/agent/tool-delivery.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { T03_INPUT, withHeldInspection } from "../fixtures/agent-isolation-t03-held.ts";

// Mutation guards for the 294 delivery fixes (plan C5): a reservation of a dead executor generation that never started is
// taken over exactly once, a cancelled row wins over a racing delivery, and revoke/revoke-all publish the policy event.
// The modules are parameters so the mutation run can execute them against a mutated copy of src/ and host/omo-bridge.

export interface SrcModules {
	readonly store: typeof import("../../src/store.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
}
export type Modules = typeof Host & { readonly src: SrcModules };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-permissions.ts", anchor: "\treserve(invocationId: string, executorGeneration: number): AgentToolInvocation {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\treadyInvocations(convId: string): string[] {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "// A revoke that committed first wins over every other check", lines: 2 },
	{ file: "src/agent/tool-permissions.ts", anchor: "const result = deps.ledger.revokeAll(agentId,", lines: 3 },
	{ file: "src/agent/tool-permissions.ts", anchor: "const result = deps.ledger.revokeGrant(agentId,", lines: 3 },
	{ file: "src/agent/tool-delivery.ts", anchor: "// A revoke between the engine ACK and its record", lines: 3 },
];

export async function load(src: string, root: string): Promise<Modules> {
	const host = await import(join(src, "agent/tool-delivery.ts"));
	return { ...host, src: { store: await import(join(src, "store.ts")), tools: await import(join(src, "agent/tool-permissions.ts")) } };
}

export const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:abc" } as const;
const KEY = { sourceKind: "builtin", ownerId: "omo", originalName: "edit", registrationDigest: "d".repeat(64) } as const;
export const ORIGIN = "http://127.0.0.1:8700";

type Store = InstanceType<SrcModules["store"]["Store"]>;

/** A temp Store that can be closed and reopened on the same database (a gateway restart: a new process). */
export function world(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-agent-tool-recovery-"));
	let store: Store = new m.src.store.Store(dir);
	store.createConversation("agent-conv", "agent");
	let n = 0;
	const allow = (agentId = "agent-a") => {
		const req = store.createAgentToolRequest({ agentId, convId: "agent-conv", originInputSeq: 1, originKind: "user", originClientInputId: T03_INPUT, durableSessionId: "durable-1",
			logicalCallId: `call-${++n}`, sourceToolCallId: `tc-${n}`, toolKey: KEY, operation: "edit", args: { n }, scope: { n } });
		const out = store.answerAgentToolDecision(req.decisionId, { expectedRevision: store.getDecision(req.decisionId)!.revision, submissionId: crypto.randomUUID(),
			mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: req.proposalDigest } } } as never, OWNER).result!;
		return { invocationId: out.invocationId!, grantId: out.grantId! };
	};
	const revoke = (grantId: string) => store.toolPermissions.revokeGrant("agent-a", grantId,
		{ operationId: crypto.randomUUID(), expectedRevision: store.toolPermissions.grant(grantId)!.revision }, OWNER);
	const restart = () => { store.close(); store = new m.src.store.Store(dir); };
	const code = (run: () => unknown): string => {
		try { run(); } catch (error) { if (error instanceof m.src.tools.AgentToolPermissionError) return error.code; throw error; }
		return "no_error";
	};
	return { get store() { return store; }, allow, revoke, restart, code, close: () => { store.close(); rmSync(dir, { recursive: true, force: true }); } };
}
export type World = ReturnType<typeof world>;

export async function withWorld(m: Modules, run: (t: World) => void | Promise<void>): Promise<void> {
	const t = world(m);
	try { await run(t); } finally { t.close(); }
}

/** Engine command function the production deliverer receives; counts each command type and deduplicates continuations. */
export const engine = (calls: string[], continued = new Set<unknown>()) => async (type: string, params: Record<string, unknown>) => {
	calls.push(type);
	if (type === "zgw.agent_tool_policy") return { revision: (params.policy as { revision: number }).revision };
	if (type === "zgw.agent_tool_execute") return { executed: true, state: "succeeded", result: { content: [] } };
	if (type === "zgw.agent_tool_resume") {
		const fresh = !continued.has(params.continuationId);
		continued.add(params.continuationId);
		return { accepted: fresh, duplicate: !fresh };
	}
	return {};
};

export async function ownerClient(m: Modules) {
	const clients = new m.src.tools.AgentToolClients({ webOrigins: [ORIGIN], generation: "gen-1", currentDevice: () => null, deviceRevision: () => "r" });
	const issued = clients.issue(webRequest(m, "/api/agent-tool-client"), { trusted: true, device: null });
	const cookie = issued.headers.get("set-cookie")!.split(";")[0]!;
	const { pageNonce } = await issued.json() as { pageNonce: string };
	return { clients, auth: { cookie, [m.src.tools.AGENT_TOOL_NONCE_HEADER]: pageNonce, "x-zigmini-features": "agent-tool-permissions-v1" } };
}
export function webRequest(m: Modules, path: string, headers: Record<string, string> = {}, init: RequestInit = {}) {
	return new Request(`${ORIGIN}${path}`, { method: "POST", ...init, headers: { host: "127.0.0.1:8700", origin: ORIGIN, [m.src.tools.AGENT_TOOL_CLIENT_HEADER]: "1", ...headers } });
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "C5: a reservation of a generation that is not live in this gateway process and never started is taken over once by the new generation", run: (m) => withWorld(m, (t) => {
		const { invocationId } = t.allow();
		t.store.toolPermissions.reserve(invocationId, 5);
		t.restart();
		deepStrictEqual(t.store.toolPermissions.readyInvocations("agent-conv"), [invocationId]);
		const taken = t.store.toolPermissions.reserve(invocationId, 6);
		deepStrictEqual([taken.state, taken.executorGeneration], ["reserved", 6]);
		deepStrictEqual(t.store.toolPermissions.readyInvocations("agent-conv"), []);
		// The dead generation is fenced out of the start CAS; a third generation cannot take it from the live one.
		strictEqual(t.code(() => t.store.toolPermissions.start(invocationId, 5)), "invocation_conflict");
		strictEqual(t.code(() => t.store.toolPermissions.reserve(invocationId, 7)), "invocation_conflict");
		deepStrictEqual(t.store.toolPermissions.start(invocationId, 6), { state: "started" });
	}) },
	{ name: "C5: a reservation of a generation live in this process is never taken over and is not offered as ready", run: (m) => withWorld(m, (t) => {
		const { invocationId } = t.allow();
		const ready = t.allow().invocationId;
		t.store.toolPermissions.reserve(invocationId, 5);
		strictEqual(t.store.toolPermissions.reserve(invocationId, 5).state, "reserved");
		strictEqual(t.code(() => t.store.toolPermissions.reserve(invocationId, 6)), "invocation_conflict");
		deepStrictEqual(t.store.toolPermissions.readyInvocations("agent-conv"), [ready]);
		const row = t.store.toolPermissions.invocation(invocationId)!;
		deepStrictEqual([row.state, row.executorGeneration], ["reserved", 5]);
		for (const generation of [0, -1, 1.5]) strictEqual(t.code(() => t.store.toolPermissions.reserve(ready, generation)), "invocation_conflict");
		strictEqual(t.store.toolPermissions.invocation(ready)!.state, "ready");
		strictEqual(t.code(() => t.store.toolPermissions.reserve("missing", 5)), "invocation_not_found");
	}) },
	{ name: "C5: the dead generation that re-reserves its own row after the restart (a reconnecting session) is live again and keeps it", run: (m) => withWorld(m, (t) => {
		const { invocationId } = t.allow();
		t.store.toolPermissions.reserve(invocationId, 5);
		t.restart();
		strictEqual(t.store.toolPermissions.reserve(invocationId, 5).executorGeneration, 5);
		deepStrictEqual(t.store.toolPermissions.readyInvocations("agent-conv"), []);
		strictEqual(t.code(() => t.store.toolPermissions.reserve(invocationId, 6)), "invocation_conflict");
		deepStrictEqual(t.store.toolPermissions.start(invocationId, 5), { state: "started" });
	}) },
	{ name: "C5: a started row of a dead generation is never taken over or offered again (outcome unknown, no re-run)", run: (m) => withWorld(m, (t) => {
		const { invocationId } = t.allow();
		t.store.toolPermissions.reserve(invocationId, 5);
		t.store.toolPermissions.start(invocationId, 5);
		t.restart();
		strictEqual(t.code(() => t.store.toolPermissions.reserve(invocationId, 6)), "invocation_conflict");
		deepStrictEqual(t.store.toolPermissions.readyInvocations("agent-conv"), []);
		const row = t.store.toolPermissions.invocation(invocationId)!;
		deepStrictEqual([row.state, row.executorGeneration], ["started", 5]);
	}) },
	{ name: "C5: the production deliverer of a new generation recovers a dead reservation exactly once", run: (m) => withWorld(m, async (t) => {
		const { invocationId } = t.allow();
		t.store.toolPermissions.reserve(invocationId, 5);
		t.restart();
		const calls: string[] = [];
		const command = engine(calls);
		const deliverer = m.createAgentToolDeliverer({ ledger: t.store.toolPermissions, engine: () => withHeldInspection(command, () => t.store), generation: 6 });
		const first = await deliverer.deliverReady("agent-conv");
		deepStrictEqual(first.map((outcome) => outcome.state), ["resumed"]);
		deepStrictEqual(await deliverer.deliverReady("agent-conv"), []);
		strictEqual((await deliverer.deliver(invocationId)).state, "duplicate");
		deepStrictEqual(calls.filter((type) => type === "zgw.agent_tool_execute"), ["zgw.agent_tool_execute"]);
		strictEqual(t.store.toolPermissions.invocation(invocationId)!.state, "succeeded");
	}) },
	{ name: "a revoke after the reserve wins over a stale session ACK: start returns cancelled, never policy_conflict", run: (m) => withWorld(m, (t) => {
		const { invocationId, grantId } = t.allow();
		t.store.toolPermissions.ackPolicy("durable-1", "agent-a", t.store.toolPermissions.policyGrants("agent-a").view.policyRevision);
		t.store.toolPermissions.reserve(invocationId, 2);
		t.revoke(grantId);
		deepStrictEqual(t.store.toolPermissions.start(invocationId, 2, { durableSessionId: "durable-1" }), { state: "cancelled", reason: "cancelled" });
		strictEqual(t.store.toolPermissions.invocation(invocationId)!.state, "cancelled");
	}) },
	{ name: "a revoke before the reserve: reserve leaves the cancelled row as it is and start reports cancelled", run: (m) => withWorld(m, (t) => {
		const { invocationId, grantId } = t.allow();
		t.revoke(grantId);
		const row = t.store.toolPermissions.reserve(invocationId, 2);
		deepStrictEqual([row.state, row.executorGeneration], ["cancelled", 0]);
		deepStrictEqual(t.store.toolPermissions.start(invocationId, 2, { durableSessionId: "durable-1" }), { state: "cancelled", reason: "cancelled" });
		t.restart();
		deepStrictEqual(t.store.toolPermissions.readyInvocations("agent-conv"), []);
		strictEqual(t.store.toolPermissions.reserve(invocationId, 3).state, "cancelled");
	}) },
	{ name: "the production deliverer returns cancelled when a revoke lands between the engine ACK and its record; other ACK errors propagate", run: (m) => withWorld(m, async (t) => {
		const { invocationId, grantId } = t.allow();
		const calls: string[] = [];
		const racing = async (type: string, params: Record<string, unknown>) => {
			const out = await engine(calls)(type, params);
			if (type === "zgw.agent_tool_policy") t.revoke(grantId);
			return out;
		};
		const deliverer = m.createAgentToolDeliverer({ ledger: t.store.toolPermissions, engine: () => withHeldInspection(racing, () => t.store), generation: 2 });
		deepStrictEqual(await deliverer.deliver(invocationId), { state: "cancelled", reason: "cancelled" });
		strictEqual(calls.includes("zgw.agent_tool_execute"), false);
		const second = t.allow();
		const stale = async (type: string, params: Record<string, unknown>) => type === "zgw.agent_tool_policy"
			? (t.store.toolPermissions.revokeGrant("agent-a", t.allow().grantId, { operationId: crypto.randomUUID(), expectedRevision: 1 }, OWNER), engine(calls)(type, params))
			: engine(calls)(type, params);
		let error = "resolved";
		try { await m.createAgentToolDeliverer({ ledger: t.store.toolPermissions, engine: () => withHeldInspection(stale, () => t.store), generation: 2 }).deliver(second.invocationId); }
		catch (caught) { error = caught instanceof m.src.tools.AgentToolPermissionError ? caught.code : String(caught); }
		strictEqual(error, "policy_conflict");
		strictEqual(t.store.toolPermissions.invocation(second.invocationId)!.state, "ready");
	}) },
	{ name: "revoke and revoke-all publish agent.tool_permissions.updated once after success; a refused revoke publishes nothing", run: (m) => withWorld(m, async (t) => {
		const { clients, auth } = await ownerClient(m);
		const events: unknown[] = [];
		const handle = (req: Request) => m.src.tools.agentToolHttp(req, { trusted: true, device: null }, {
			ledger: t.store.toolPermissions, clients, changed: () => {}, policyChanged: (data) => events.push(data) });
		const { grantId } = t.allow();
		const send = (path: string, body: unknown) => handle(webRequest(m, `/api/agents/agent-a/tool-permissions/${path}`, auth, { body: JSON.stringify(body) }));
		const stale = await send(`${grantId}/revoke`, { operationId: crypto.randomUUID(), expectedRevision: 9 });
		deepStrictEqual([stale.status, events], [409, []]);
		const revoked = await send(`${grantId}/revoke`, { operationId: crypto.randomUUID(), expectedRevision: 1 });
		strictEqual(revoked.status, 200);
		const { policyRevision } = await revoked.json() as { policyRevision: number };
		deepStrictEqual(events, [{ agentId: "agent-a", policyRevision, authorityEpoch: 1, accessState: "open" }]);
		const all = await send("revoke-all", { operationId: crypto.randomUUID(), expectedPolicyRevision: policyRevision });
		strictEqual(all.status, 200);
		const { view } = await all.json() as { view: { policyRevision: number; authorityEpoch: number } };
		deepStrictEqual(events.slice(1), [{ agentId: "agent-a", policyRevision: view.policyRevision, authorityEpoch: view.authorityEpoch, accessState: "blocked" }]);
		const refused = await send("revoke-all", { operationId: crypto.randomUUID(), expectedPolicyRevision: policyRevision });
		deepStrictEqual([refused.status, events.length], [409, 2]);
	}) },
];
