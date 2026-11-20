/**
 * Agent isolation todo 2 (plan agent-isolation-review-20261114): the managed session's first refusal and the policy receiving
 * boundary inside the real engine.
 *
 * The engine is the shared E1 clone (test/fixtures/agent-tool-engine.ts: the installed revision-8 build's hashes verified first,
 * then only the test-only candidate patches). The Hub's trusted open_session context `zgw_tool_binding` creates the session
 * managed; policies go through the production bound engine command (src/agent/tool-delivery.ts boundEngineCommand): install,
 * the Hub's record of the install ACK, then activate (BC2). Model answers come from the fixture's local scripted HTTP server; no
 * paid or subscription model is called. Effects are counted on the work folder the real write tool changes.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { bindingContext, boundEngineCommand, engineCommands, enginePolicy, pushSessionPolicy, withSessionBaseline, type EngineBinding, type EnginePolicy, type ProductionDelivery } from "../../src/agent/tool-delivery.ts";
import { verifyHashes, type PatchManifest } from "../../src/engine/install.ts";
import { BASELINE_MANIFEST, CANDIDATE_MANIFEST, FixtureCrash, OWNER, object, startAgentToolEngine, type AgentToolEngine, type Json } from "../fixtures/agent-tool-engine.ts";
import { ENGINE_GUARDS, load } from "../unit/agent-isolation-t02.guards.ts";

const AGENT = "agent-b";
const CONV = "conv-b";
const REPO = new URL("../../", import.meta.url).pathname;
const CONTEXT = { zgw_role: "agent", zgw_agent: AGENT, zgw_conv: CONV, zgw_tool_binding: bindingContext({ role: "agent", agentId: AGENT, convId: CONV }) };
let h: AgentToolEngine;
const evidence: Json[] = [];
let inputs = 0;

const binding = (change: Partial<EngineBinding> = {}): EngineBinding => ({ role: "agent", agentId: AGENT, convId: CONV, convEpoch: 1, lifecycleEpoch: 1,
	durableSessionId: h.sessionId(), sessionIncarnation: "inc-1", gatewayGeneration: "gen-1", ...change });
const allowWrite = (revision: number): EnginePolicy => ({ revision, grants: [{ toolName: "write", resources: [] }], missing: "hold" });
const deny = (revision: number): EnginePolicy => ({ revision, grants: [], missing: "deny" });
type Open = { readonly rebind?: boolean; readonly sequence?: number };
/** The production engine port of a managed session (Hub.bindAgentTools with rebind and its sequence, Hub.agentToolEngine without). */
const port = (bound: EngineBinding, open: Open = {}) => engineCommands(boundEngineCommand(h.command, bound, open));
/** Install only: the engine's install ACK through the production bound command. */
const install = (policy: EnginePolicy, bound: EngineBinding, open: Open = {}) => port(bound, open).policy(policy);
/** Install, then the trusted activate of exactly that install ACK. */
async function apply(policy: EnginePolicy, bound: EngineBinding, open: Open = {}) {
	const ack = await port(bound, open).policy(policy);
	expect(ack).toMatchObject({ revision: policy.revision, phase: expect.stringMatching(/^(installed|active)$/) });
	return port(bound).activate!(ack);
}
/** The raw engine answer to one command (the error code when it refuses). */
async function raw(type: string, params: Json): Promise<string | Json> {
	const event = await h.rpc(type, params);
	return event.success === true ? object(event.data) : String(event.error);
}
const made = (file: string) => existsSync(join(h.work, file));
/** One model turn that calls the real write tool; returns the tool result text. */
async function write(file: string): Promise<string> {
	const before = h.toolResults().length;
	await h.turn(`CALL write ${JSON.stringify({ path: file, content: "effect" })}`, `t02-input-${++inputs}`);
	const results = h.toolResults().slice(before);
	expect(results).toHaveLength(1);
	return String(object((object(results[0]).content as unknown[])[0]).text);
}

beforeAll(async () => {
	h = await startAgentToolEngine("agent-tool-authority-boundary-");
	h.store.createConversation(CONV, "agent");
}, 180_000);

afterAll(async () => {
	console.log(`AGENT_ISOLATION_T02_EVIDENCE ${JSON.stringify(evidence)}`);
	await h?.dispose(null);
}, 60_000);

test("T02-A main/work: a session the host opens without the managed binding keeps its native permission (full-access runs write)", async () => {
	expect(h.session.hasExternalPermissionAuthority()).toBe(false);
	const text = await write("main.txt");
	expect([made("main.txt"), text]).toEqual([true, expect.not.stringContaining("agent_tool_denied")]);
	evidence.push({ id: "QA-T02-A/main-native", authority: false, writeIo: 1 });
}, 120_000);

test("T02-H: E1 hashes first; a managed session refuses every effect before its policy; an install ACK keeps it closed; the trusted activate opens the granted tool; a re-sent policy is idempotent", async () => {
	const baseline = JSON.parse(readFileSync(BASELINE_MANIFEST, "utf8")) as PatchManifest;
	const candidate = JSON.parse(readFileSync(CANDIDATE_MANIFEST, "utf8")) as PatchManifest;
	const changed = new Set(candidate.files.map((file) => file.path));
	verifyHashes(h.engine, { ...baseline, files: baseline.files.filter((file) => !changed.has(file.path)) }, "patchedSha256");
	verifyHashes(h.engine, candidate, "patchedSha256");
	// Given: the Hub opens the agent's session with its trusted binding context; the native preset is full-access.
	await h.restartEngine({ fresh: true, sessionContext: CONTEXT });
	// Then: before any policy every effect path refuses: a model call, ctx.executeTool and raw RPC bash.
	const prePolicy = await write("pre.txt");
	expect([made("pre.txt"), prePolicy]).toEqual([false, expect.stringContaining("agent_authority_pending")]);
	expect(h.session.hasExternalPermissionAuthority()).toBe(true);
	await expect(h.session.executeTool("write", { path: "pre-exec.txt", content: "x" })).rejects.toThrow("agent_tool_denied");
	const bash = await h.rpc("bash", { command: "printf rpc > pre-rpc.txt" });
	expect([bash.success, String(bash.error)]).toEqual([false, expect.stringContaining("agent_tool_denied")]);
	// When: the Hub's first push of this open installs the policy; the install ACK names its digest and binding.
	const installed = await install(allowWrite(1), binding(), { rebind: true, sequence: 2 });
	expect(installed).toMatchObject({ revision: 1, phase: "installed" });
	// Then: the install ACK alone opens nothing.
	expect(await write("h-installed.txt")).toContain("agent_authority_pending");
	// When: the Hub activates exactly that install, the granted write runs once.
	expect(await port(binding()).activate!(installed)).toMatchObject({ revision: 1, phase: "active", digest: installed.digest });
	expect(await write("h.txt")).not.toContain("agent_tool_denied");
	expect([made("pre.txt"), made("pre-exec.txt"), made("pre-rpc.txt"), made("h-installed.txt"), made("h.txt")]).toEqual([false, false, false, false, true]);
	// The same policy again (a refresh racing a delivery) is one idempotent install and activate, not a conflict, and keeps it open.
	expect(await install(allowWrite(1), binding())).toMatchObject({ revision: 1, phase: "active", duplicate: true });
	expect(await raw("zgw.agent_tool_activate", { binding: binding(), revision: 1, digest: installed.digest })).toMatchObject({ revision: 1, phase: "active", duplicate: true });
	expect(await write("h-again.txt")).not.toContain("agent_tool_denied");
	evidence.push({ id: "QA-T02-H", baselineFiles: baseline.files.length - changed.size, candidateFiles: candidate.files.length, prePolicyIo: 0, installOnlyIo: 0,
		grantedWriteIo: 2, idempotentAck: true });
}, 120_000);

test("T02-F: rev3 deny then a delayed rev2 allow: rev2 is refused and rev3 stays (write I/O 0); the same revision with other content is a conflict", async () => {
	expect(await apply(deny(3), binding())).toMatchObject({ revision: 3, phase: "active" });
	expect(await raw("zgw.agent_tool_policy", { policy: withSessionBaseline(allowWrite(2)), binding: binding() })).toContain("agent_policy_revision_stale");
	await expect(install(allowWrite(2), binding())).rejects.toThrow("agent_policy_revision_stale");
	expect(await raw("zgw.agent_tool_policy", { policy: withSessionBaseline(allowWrite(3)), binding: binding() })).toContain("agent_policy_revision_conflict");
	expect(await write("f-rev.txt")).toContain("agent_tool_denied");
	expect(made("f-rev.txt")).toBe(false);
	evidence.push({ id: "QA-T02-F/rev3-then-rev2", staleRefused: true, conflictRefused: true, writeIo: 0 });
}, 120_000);

test("T02-A: another durable session, another open without rebind, no binding and another agent's binding are refused; rev3 stays", async () => {
	const policy = withSessionBaseline(allowWrite(4));
	const refusals = {
		otherSession: await raw("zgw.agent_tool_policy", { policy, binding: binding({ durableSessionId: "another-durable-session" }) }),
		otherOpen: await raw("zgw.agent_tool_policy", { policy, binding: binding({ sessionIncarnation: "inc-2" }) }),
		otherEpoch: await raw("zgw.agent_tool_policy", { policy, binding: binding({ lifecycleEpoch: 2 }) }),
		otherGeneration: await raw("zgw.agent_tool_policy", { policy, binding: binding({ gatewayGeneration: "gen-2" }) }),
		noBinding: await raw("zgw.agent_tool_policy", { policy }),
		otherAgent: await raw("zgw.agent_tool_policy", { policy, binding: binding({ agentId: "agent-x" }), rebind: true, bindSequence: 9 }),
		otherConversation: await raw("zgw.agent_tool_policy", { policy, binding: binding({ convId: "conv-x" }), rebind: true, bindSequence: 9 }),
		mainRole: await raw("zgw.agent_tool_policy", { policy, binding: binding({ role: "main" }), rebind: true, bindSequence: 9 }),
		activateOtherOpen: await raw("zgw.agent_tool_activate", { binding: binding({ sessionIncarnation: "inc-2" }), revision: 3, digest: "x" }),
	};
	expect(refusals).toEqual({ otherSession: expect.stringContaining("agent_policy_session_mismatch"), otherOpen: expect.stringContaining("agent_policy_binding_mismatch"),
		otherEpoch: expect.stringContaining("agent_policy_binding_mismatch"), otherGeneration: expect.stringContaining("agent_policy_binding_mismatch"),
		noBinding: expect.stringContaining("agent_policy_binding_required"), otherAgent: expect.stringContaining("agent_policy_binding_mismatch"),
		otherConversation: expect.stringContaining("agent_policy_binding_mismatch"), mainRole: expect.stringContaining("agent_policy_binding_mismatch"),
		activateOtherOpen: expect.stringContaining("agent_policy_activate_mismatch") });
	expect(await write("a-binding.txt")).toContain("agent_tool_denied");
	expect(made("a-binding.txt")).toBe(false);
	evidence.push({ id: "QA-T02-A/binding", refusals: Object.keys(refusals), writeIo: 0 });
}, 120_000);

test("T02-F stale rebind: after rev3 deny an older open's rebind (no sequence, a lower or equal sequence, a lower epoch) is refused and writes nothing; a newer open stays closed until activated; the replaced open never returns", async () => {
	const older = binding({ sessionIncarnation: "inc-0-older-open" });
	const allow = withSessionBaseline(allowWrite(2));
	const stale = {
		noSequence: await raw("zgw.agent_tool_policy", { policy: allow, binding: older, rebind: true }),
		lowerSequence: await raw("zgw.agent_tool_policy", { policy: allow, binding: older, rebind: true, bindSequence: 1 }),
		equalSequence: await raw("zgw.agent_tool_policy", { policy: allow, binding: older, rebind: true, bindSequence: 2 }),
		lowerEpoch: await raw("zgw.agent_tool_policy", { policy: allow, binding: binding({ sessionIncarnation: "inc-x", lifecycleEpoch: 0 }), rebind: true, bindSequence: 9 }),
	};
	expect(stale).toEqual({ noSequence: expect.stringContaining("agent_policy_binding_stale"), lowerSequence: expect.stringContaining("agent_policy_binding_stale"),
		equalSequence: expect.stringContaining("agent_policy_binding_stale"), lowerEpoch: expect.stringContaining("agent_policy_binding_stale") });
	expect(await write("stale-rebind.txt")).toContain("agent_tool_denied");
	expect(made("stale-rebind.txt")).toBe(false);
	// A newer open of the same gateway (a larger sequence) replaces the binding; its install leaves the session closed until activate.
	const newer = binding({ sessionIncarnation: "inc-2" });
	const installed = await install(allowWrite(0), newer, { rebind: true, sequence: 3 });
	expect(installed).toMatchObject({ revision: 0, phase: "installed" });
	expect(await write("newer-installed.txt")).toContain("agent_authority_pending");
	expect(await port(newer).activate!(installed)).toMatchObject({ revision: 0, phase: "active" });
	expect(await write("newer-active.txt")).not.toContain("agent_tool_denied");
	// The replaced open (inc-1) is retired: it can neither push nor rebind again, whatever sequence it names.
	expect(await raw("zgw.agent_tool_policy", { policy: allow, binding: binding() })).toContain("agent_policy_binding_stale");
	expect(await raw("zgw.agent_tool_policy", { policy: allow, binding: binding(), rebind: true, bindSequence: 99 })).toContain("agent_policy_binding_stale");
	expect([made("stale-rebind.txt"), made("newer-installed.txt"), made("newer-active.txt")]).toEqual([false, false, true]);
	evidence.push({ id: "QA-T02-F/stale-rebind", refusals: Object.keys(stale), staleWriteIo: 0, newerInstallIo: 0, newerActiveIo: 1, retiredRebindRefused: true });
}, 120_000);

test("T02-F: a failed first policy RPC and every mismatched activate leave a new managed session closed (write I/O 0)", async () => {
	await h.restartEngine({ fresh: true, sessionContext: CONTEXT });
	const open = binding({ sessionIncarnation: "inc-5" });
	expect(await raw("zgw.agent_tool_policy", { policy: { revision: -1, grants: [] }, binding: open, rebind: true, bindSequence: 1 })).toContain("agent_policy_revision_invalid");
	await expect(install(allowWrite(1), binding({ durableSessionId: "not-this-session" }), { rebind: true, sequence: 1 })).rejects.toThrow("agent_policy_session_mismatch");
	expect(await raw("zgw.agent_tool_activate", { binding: open, revision: 1, digest: "x" })).toContain("agent_policy_not_installed");
	const installed = object(await install(allowWrite(1), open, { rebind: true, sequence: 1 }));
	const activations = {
		otherDigest: await raw("zgw.agent_tool_activate", { binding: open, revision: 1, digest: "0".repeat(64) }),
		otherRevision: await raw("zgw.agent_tool_activate", { binding: open, revision: 2, digest: installed.digest }),
		otherBinding: await raw("zgw.agent_tool_activate", { binding: binding({ sessionIncarnation: "inc-6" }), revision: 1, digest: installed.digest }),
		noBinding: await raw("zgw.agent_tool_activate", { revision: 1, digest: installed.digest }),
	};
	expect(activations).toEqual({ otherDigest: expect.stringContaining("agent_policy_activate_mismatch"), otherRevision: expect.stringContaining("agent_policy_activate_mismatch"),
		otherBinding: expect.stringContaining("agent_policy_activate_mismatch"), noBinding: expect.stringContaining("agent_policy_binding_required") });
	expect(await write("f-first.txt")).toContain("agent_authority_pending");
	expect(made("f-first.txt")).toBe(false);
	evidence.push({ id: "QA-T02-F/first-policy-failure", activateRefusals: Object.keys(activations), writeIo: 0 });
}, 120_000);

test("T02-A: an engine restart whose host passes no context stays managed (pending-deny); an unbound policy cannot release it; only this agent's rebind and activate open it", async () => {
	await h.restartEngine({ sessionContext: null });
	expect(h.session.hasExternalPermissionAuthority()).toBe(true);
	expect(await write("a-reopen.txt")).toContain("agent_authority_pending");
	expect(await raw("zgw.agent_tool_policy", { policy: { revision: 9, grants: [{ toolName: "write" }] } })).toContain("agent_policy_binding_required");
	expect(made("a-reopen.txt")).toBe(false);
	await apply(allowWrite(1), binding({ sessionIncarnation: "inc-3" }), { rebind: true, sequence: 1 });
	await write("a-rebound.txt");
	expect(made("a-rebound.txt")).toBe(true);
	evidence.push({ id: "QA-T02-A/reopen-without-context", pendingAfterReopen: true, unboundRefused: true, reboundWriteIo: 1 });
}, 120_000);

test("T02-F ACK lost: an install whose ACK never reaches the Hub, or whose activate never comes, keeps every model write at I/O 0; the Hub's stored install then activate runs the held call once", async () => {
	h.store.toolPermissions.startManaged(AGENT);
	const open = binding({ sessionIncarnation: "inc-7" });
	const ledger = h.store.toolPermissions;
	// The open's push is the production Hub.bindAgentTools call; the store's first state is revision 0 and the engine applies revision 0.
	expect(await pushSessionPolicy({ ledger, engine: engineCommands(boundEngineCommand(h.command, open, { rebind: true, sequence: 2 })) },
		{ agentId: AGENT, durableSessionId: h.sessionId() })).toEqual({ state: "applied", revision: 0 });
	expect([ledger.appliedRevision(h.sessionId(), AGENT), ledger.sessionPolicyAck(h.sessionId(), AGENT)?.state]).toEqual([0, "applied"]);
	// Given: the model's write is held (no grant), the owner allows it, so one execution is ready.
	const pending = JSON.parse(await write("f-ack.txt"));
	expect(pending.state).toBe("permission_pending");
	const args = { path: "f-ack.txt", content: "effect" };
	// Agent isolation todo 3: the Hub's card is signed for the native tool call and bound to the input of the call's turn.
	const toolCallId = String(object(object(h.entries("agent_tool_operation").find((entry: Json) => object(entry.data).operationId === pending.operationId)).data).toolCallId);
	const request = h.store.createAgentToolRequest({ agentId: AGENT, convId: CONV, originInputSeq: 1, originKind: "user", originClientInputId: `t02-input-${inputs}`,
		durableSessionId: h.sessionId(), logicalCallId: pending.operationId, sourceToolCallId: toolCallId, toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: "write", registrationDigest: "d".repeat(64) },
		operation: "write", args, scope: { paths: ["f-ack.txt"] } });
	const answered = h.store.answerAgentToolDecision(request.decisionId, { expectedRevision: h.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
		mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	const invocationId = answered.result!.invocationId!;
	expect(ledger.policyGrants(AGENT).view.policyRevision).toBe(1);
	const crashAt = async (point: "policy_acked" | "before_activate") => {
		const lost = h.barriers.arm(point);
		const first = h.deliverer(() => true, open).deliver(invocationId);
		await lost.reached;
		lost.crash();
		return first.then((value: ProductionDelivery) => ({ ...value }), (error: unknown) => ({ rejected: error instanceof FixtureCrash ? `crash:${error.point}` : String(error) }));
	};
	const probe = async (tag: string) => ({ sameArgs: await write("f-ack.txt"), other: await write(`probe-other-${tag}.txt`) });
	// When: the engine installs revision 1 but its ACK never reaches the gateway (crash at policy_acked).
	expect(await crashAt("policy_acked")).toEqual({ rejected: "crash:policy_acked" });
	// Then: the model's own writes, the same call and another path, run nothing; nothing is reserved, started or recorded.
	const afterLost = await probe("lost");
	expect(afterLost).toEqual({ sameArgs: expect.stringContaining("agent_authority_pending"), other: expect.stringContaining("agent_authority_pending") });
	expect([made("f-ack.txt"), made("probe-other-lost.txt"), ledger.invocation(invocationId)?.state, h.countFor("agent_tool_started", pending.operationId),
		ledger.appliedRevision(h.sessionId(), AGENT)]).toEqual([false, false, "ready", 0, 0]);
	// When: the next delivery's install ACK is stored, but the activate never comes (crash before activate).
	expect(await crashAt("before_activate")).toEqual({ rejected: "crash:before_activate" });
	const stored = ledger.sessionPolicyAck(h.sessionId(), AGENT);
	expect([stored?.state, stored?.revision, ledger.appliedRevision(h.sessionId(), AGENT)]).toEqual(["installed", 1, null]);
	const afterInstall = await probe("installed");
	expect(afterInstall).toEqual({ sameArgs: expect.stringContaining("agent_authority_pending"), other: expect.stringContaining("agent_authority_pending") });
	expect([made("f-ack.txt"), made("probe-other-installed.txt"), ledger.invocation(invocationId)?.state, h.countFor("agent_tool_started", pending.operationId)]).toEqual([false, false, "ready", 0]);
	// When: the next delivery re-sends the same revision and content: an idempotent install, its record, the activate, then the start.
	const again = await h.deliverer(() => true, open).deliver(invocationId);
	expect(again.state).toBe("resumed");
	expect([made("f-ack.txt"), h.countFor("agent_tool_started", pending.operationId), h.countFor("agent_tool_result", pending.operationId),
		ledger.appliedRevision(h.sessionId(), AGENT), ledger.sessionPolicyAck(h.sessionId(), AGENT)?.state]).toEqual([true, 1, 1, 1, "applied"]);
	expect((await h.deliverer(() => true, open).deliver(invocationId)).state).not.toBe("resumed");
	expect(h.countFor("agent_tool_started", pending.operationId)).toBe(1);
	// The store's revisions 0 and 1 are two engine revisions: a late revision-0 push is stale, never a second content of revision 1.
	const { view, grants } = ledger.policyGrants(AGENT);
	expect(await raw("zgw.agent_tool_policy", { policy: withSessionBaseline(enginePolicy({ ...view, policyRevision: 0 }, grants, "managed")), binding: open })).toContain("agent_policy_revision_stale");
	evidence.push({ id: "QA-T02-F/ack-lost", lostProbeIo: 0, installedProbeIo: 0, redelivery: again.state, started: 1, writeIo: 1, engineCalls: { ...h.engineCalls } });
}, 180_000);

test("T02 engine guards: the t02 patch's pending authority, binding check, fence and activation on the E1 dispatch.js", async () => {
	const modules = await load(join(REPO, "src"), REPO);
	for (const guard of ENGINE_GUARDS) await guard.run(modules);
	evidence.push({ id: "QA-T02-engine-guards", guards: ENGINE_GUARDS.length });
}, 60_000);
