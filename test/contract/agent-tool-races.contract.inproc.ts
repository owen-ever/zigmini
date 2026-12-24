/**
 * 294 item 14: grant / execute / resume / revoke / restart races on the real patched engine.
 *
 * The production deliverer (createAgentToolDeliverer) drives a real engine clone and a real Store. Controllable barriers
 * stop one delivery at an exact step; "crash" kills that gateway delivery there, then the Store is reopened and the
 * engine restarted from its transcript, and a new gateway generation redelivers. Counts come from the engine transcript
 * (started/result/resume entries), the work files the tool really changed, and the ledger rows.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { closeSync, constants, existsSync, openSync, readFileSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enginePolicy, type ProductionDelivery } from "../../src/agent/tool-delivery.ts";
import type { InvocationState } from "../../src/agent/tool-permissions.ts";
import { BARRIER_POINTS, FixtureCrash, OWNER, bounded, object, startAgentToolEngine, type AgentToolEngine, type BarrierPoint, type Json } from "../fixtures/agent-tool-engine.ts";

const AGENT = "agent-b";
const CONV = "agent-conv";
let h: AgentToolEngine;
const evidence: Json[] = [];

const toolKey = (tool: string) => ({ sourceKind: "builtin", ownerId: "omo", originalName: tool, registrationDigest: "d".repeat(64) }) as const;
const editArgs = (file: string) => ({ path: file, edits: [{ oldText: "seed", newText: "seed-run" }] });
const seed = (file: string) => writeFileSync(join(h.work, file), "seed\n");
/** Real executions of the edit tool on a file: each run appends "-run" to "seed". */
const runs = (file: string) => (readFileSync(join(h.work, file), "utf8").match(/-run/g) ?? []).length;
const codeOf = (error: unknown) => String((error as { code?: unknown })?.code ?? (error instanceof Error ? error.message : error));
async function settle(promise: Promise<ProductionDelivery>): Promise<Json> {
	try { return { ...(await promise) }; } catch (error) { return { rejected: error instanceof FixtureCrash ? `crash:${error.point}` : codeOf(error) }; }
}
const counts = async (operationId: string) => ({
	started: await h.countFor("agent_tool_started", operationId),
	results: await h.countFor("agent_tool_result", operationId),
	resumes: await h.countFor("agent_tool_resume", operationId),
});
const pendingResults = async (operationId: string) => (await h.toolResults()).filter((entry: Json) =>
	JSON.stringify(entry.content ?? "").includes(`\\"operationId\\":\\"${operationId}\\"`)).length;

const resultText = (entry: Json) => String(object((object(entry).content as unknown[])[0]).text);
function pendingOf(entry: Json): Json {
	const text = resultText(entry);
	try { return object(JSON.parse(text)); } catch { throw new Error(`not_a_pending_result:${text.slice(0, 300)}`); }
}
/** The model calls `tool` with no grant pushed: the engine holds it once; the gateway records the request card. */
async function held(label: string, tool: string, args: Json, agentId = AGENT, push = true) {
	if (push) await h.ok("zgw.agent_tool_policy", { policy: { revision: Math.max(h.store.toolPermissions.policyGrants(agentId).view.policyRevision, 1), grants: [] } });
	const before = (await h.toolResults()).length;
	await h.turn(`run ${label}: CALL ${tool} ${JSON.stringify(args)}`, `input-${label}`);
	const results = (await h.toolResults()).slice(before);
	if (results.length !== 1) throw new Error(`held_call_results:${results.length}:${h.modelInputs.slice(-3).join(" | ")}`);
	const pending = pendingOf(results[0]);
	expect(pending.state).toBe("permission_pending");
	const operationId = String(pending.operationId);
	// Agent isolation todo 3: the Hub's card is signed for the native tool call and bound to the input of the call's turn.
	const toolCallId = String(object(object((await h.entries("agent_tool_operation")).find((entry: Json) => object(entry.data).operationId === operationId)).data).toolCallId);
	const request = h.store.createAgentToolRequest({ agentId, convId: CONV, originInputSeq: 1, originKind: "user", originClientInputId: `input-${label}`, durableSessionId: h.sessionId(),
		logicalCallId: operationId, sourceToolCallId: toolCallId, toolKey: toolKey(tool), operation: tool, args, scope: { paths: [label] } });
	return { operationId, request, toolCallId };
}
function allow(request: { decisionId: string; proposalDigest: string }, submissionId: string = crypto.randomUUID()) {
	const answered = h.store.answerAgentToolDecision(request.decisionId, { expectedRevision: h.store.getDecision(request.decisionId)!.revision,
		submissionId, mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	return { invocationId: answered.result!.invocationId!, grantId: answered.result!.grantId! };
}
function revoke(agentId: string, grantId: string) {
	const grant = h.store.toolPermissions.grant(grantId)!;
	return h.store.toolPermissions.revokeGrant(agentId, grantId, { operationId: crypto.randomUUID(), expectedRevision: grant.revision }, OWNER);
}
const state = (invocationId: string) => h.store.toolPermissions.invocation(invocationId)?.state;
const pushCurrentPolicy = (agentId: string) => {
	const { view, grants } = h.store.toolPermissions.policyGrants(agentId);
	return h.ok("zgw.agent_tool_policy", { policy: enginePolicy(view, grants) });
};

beforeAll(async () => {
	h = await startAgentToolEngine("agent-tool-races-");
	h.store.createConversation(CONV, "agent");
}, 180_000);

afterAll(async () => {
	await h?.dispose({ file: "races.json", body: { test: "test/contract/agent-tool-races.contract.test.ts",
		barrierPoints: BARRIER_POINTS, crash: "throw at the barrier, close and reopen the Store, restart the engine from its transcript, redeliver with a new generation",
		scenarios: evidence } });
}, 60_000);

test("Q01/Q03: an ungranted call does no I/O; deny, cancel and free-text answers grant nothing, run nothing and do not re-ask", async () => {
	seed("q01.txt");
	const grantsBefore = h.store.toolPermissions["grants"](AGENT).length;
	const { operationId, request, toolCallId } = await held("q01.txt", "edit", editArgs("q01.txt"));
	expect(runs("q01.txt")).toBe(0);
	expect(h.store.getDecision(request.decisionId)!.status).toBe("pending");
	// The engine's own fence refuses the held operation while no grant is applied.
	expect(await h.ok("zgw.agent_tool_execute", { operationId })).toMatchObject({ executed: false, state: "not_granted" });
	// Free text or a generic confirm is never a grant; the card stays pending.
	const freeText: string[] = [];
	for (const response of [{ confirmed: true }, { value: "yes, allow it" }]) {
		try {
			h.store.claimDecision(request.decisionId, { expectedRevision: h.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer", response } as never);
			freeText.push("accepted");
		} catch (error) { freeText.push(codeOf(error)); }
	}
	expect(freeText).toEqual(["tool_grant_response_required", "tool_grant_response_required"]);
	expect(h.store.getDecision(request.decisionId)!.status).toBe("pending");
	const denied = h.store.answerAgentToolDecision(request.decisionId, { expectedRevision: h.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
		mode: "answer", response: { toolGrant: { choice: "deny", proposalDigest: request.proposalDigest } } }, OWNER);
	expect(denied.result).toMatchObject({ outcome: "denied", grantId: null, invocationId: null });
	// The same logical call returns the same card instead of asking again.
	const again = h.store.createAgentToolRequest({ agentId: AGENT, convId: CONV, originInputSeq: 1, originKind: "user", originClientInputId: "input-q01.txt", durableSessionId: h.sessionId(),
		logicalCallId: operationId, sourceToolCallId: toolCallId, toolKey: toolKey("edit"), operation: "edit", args: editArgs("q01.txt"), scope: { paths: ["q01.txt"] } });
	expect(again.decisionId).toBe(request.decisionId);
	seed("q03.txt");
	const second = await held("q03.txt", "edit", editArgs("q03.txt"));
	const cancelled = h.store.answerAgentToolDecision(second.request.decisionId, { expectedRevision: h.store.getDecision(second.request.decisionId)!.revision,
		submissionId: crypto.randomUUID(), mode: "answer", response: { cancelled: true } } as never, OWNER);
	expect(cancelled.result).toMatchObject({ outcome: "cancelled", grantId: null, invocationId: null });
	expect(h.store.toolPermissions["grants"](AGENT)).toHaveLength(grantsBefore);
	expect([runs("q01.txt"), runs("q03.txt")]).toEqual([0, 0]);
	expect(await counts(operationId)).toEqual({ started: 0, results: 0, resumes: 0 });
	evidence.push({ id: "Q01/Q03", operationId, targetIo: 0, freeText, denied: denied.result, cancelled: cancelled.result, reaskSameCard: true,
		grantsAdded: h.store.toolPermissions["grants"](AGENT).length - grantsBefore, engineCounts: await counts(operationId) });
}, 180_000);

test("Q04: a resent answer reuses its receipt, a changed one is 409; concurrent deliveries run the call exactly once", async () => {
	seed("q04.txt");
	const { operationId, request } = await held("q04.txt", "edit", editArgs("q04.txt"));
	const submissionId = crypto.randomUUID();
	const answer = { expectedRevision: h.store.getDecision(request.decisionId)!.revision, submissionId, mode: "answer" as const,
		response: { toolGrant: { choice: "allow" as const, proposalDigest: request.proposalDigest } } };
	const first = h.store.answerAgentToolDecision(request.decisionId, answer, OWNER);
	const resent = h.store.answerAgentToolDecision(request.decisionId, answer, OWNER);
	let changed = "accepted";
	try { h.store.answerAgentToolDecision(request.decisionId, { ...answer, response: { toolGrant: { choice: "deny", proposalDigest: request.proposalDigest } } }, OWNER); }
	catch (error) { changed = codeOf(error); }
	expect(resent).toMatchObject({ fresh: false, result: null });
	expect(changed).toBe("submission_conflict");
	const invocationId = first.result!.invocationId!;
	expect(h.store.toolPermissions.invocationByRequest(request.id)!.id).toBe(invocationId);
	const finalsBefore = (await h.finals()).length;
	const executeBefore = h.engineCalls["zgw.agent_tool_execute"] ?? 0;
	// Gateway A is stopped after its reserve; a second call on A and a second gateway generation B race it.
	const gate = h.barriers.arm("before_start");
	const a = h.deliverer();
	const deliveryA = settle(a.deliver(invocationId));
	await gate.reached;
	const sameProcess = await settle(a.deliver(invocationId));
	const otherGeneration = await settle(h.deliverer().deliver(invocationId));
	gate.release();
	const winner = await bounded(deliveryA, "q04:delivery");
	expect(sameProcess).toEqual({ state: "in_flight" });
	expect(otherGeneration).toEqual({ rejected: "invocation_conflict" });
	expect(winner).toMatchObject({ state: "resumed" });
	expect(runs("q04.txt")).toBe(1);
	expect(await counts(operationId)).toEqual({ started: 1, results: 1, resumes: 1 });
	expect((h.engineCalls["zgw.agent_tool_execute"] ?? 0) - executeBefore).toBe(1);
	expect((await h.finals()).length - finalsBefore).toBe(1);
	evidence.push({ id: "Q04", operationId, resentReceipt: { fresh: resent.fresh }, changedPayload: changed, sameProcess, otherGeneration, winner,
		toolRuns: runs("q04.txt"), engineCounts: await counts(operationId), executeCommands: (h.engineCalls["zgw.agent_tool_execute"] ?? 0) - executeBefore, finalsAdded: 1 });
}, 180_000);

/**
 * Crash at each barrier, then restart both sides; the new gateway generation recovers only through the production session
 * open trigger (deliverReady), never a hand-made deliver(). Expected per point: before the reserve the call runs once; a
 * reserve left by the dead generation never started, so the new generation takes it over and runs it exactly once (C5:
 * start is a separate durable transition); between start and the stored result the outcome is unknown, marked
 * outcome_unknown and shown once on the needs_review surface, never re-sent; after the stored result only the queued
 * continuation is delivered, once, and then persisted as continued so the next session open delivers nothing.
 */
type Expect = { recovered: Json[]; runs: number; engine: { started: number; results: number; resumes: number }; finals: number; ledger: InvocationState;
	executeCommands: number; review: string | null };
const RESUMED = [{ state: "resumed" }];
const UNKNOWN = [{ state: "outcome_unknown", reason: "started_without_result" }];
const EXPECTED: Record<BarrierPoint, Expect> = {
	policy_acked: { recovered: RESUMED, runs: 1, engine: { started: 1, results: 1, resumes: 1 }, finals: 1, ledger: "succeeded", executeCommands: 1, review: null },
	before_reserve: { recovered: RESUMED, runs: 1, engine: { started: 1, results: 1, resumes: 1 }, finals: 1, ledger: "succeeded", executeCommands: 1, review: null },
	before_start: { recovered: RESUMED, runs: 1, engine: { started: 1, results: 1, resumes: 1 }, finals: 1, ledger: "succeeded", executeCommands: 1, review: null },
	after_start: { recovered: UNKNOWN, runs: 0, engine: { started: 0, results: 0, resumes: 0 }, finals: 0, ledger: "outcome_unknown", executeCommands: 0, review: "started_without_result" },
	// A throw around the engine execute reads to the crashed delivery as a lost execute answer: it is reviewed right there.
	before_execute: { recovered: [], runs: 0, engine: { started: 0, results: 0, resumes: 0 }, finals: 0, ledger: "outcome_unknown", executeCommands: 1, review: "execute_response_lost" },
	after_execute: { recovered: [], runs: 1, engine: { started: 1, results: 1, resumes: 0 }, finals: 0, ledger: "outcome_unknown", executeCommands: 1, review: "execute_response_lost" },
	before_result: { recovered: UNKNOWN, runs: 1, engine: { started: 1, results: 1, resumes: 0 }, finals: 0, ledger: "outcome_unknown", executeCommands: 1, review: "started_without_result" },
	after_result: { recovered: RESUMED, runs: 1, engine: { started: 1, results: 1, resumes: 1 }, finals: 1, ledger: "succeeded", executeCommands: 1, review: null },
	before_resume: { recovered: RESUMED, runs: 1, engine: { started: 1, results: 1, resumes: 1 }, finals: 1, ledger: "succeeded", executeCommands: 1, review: null },
	after_resume: { recovered: [{ state: "duplicate" }], runs: 1, engine: { started: 1, results: 1, resumes: 1 }, finals: 1, ledger: "succeeded", executeCommands: 1, review: null },
};
const continuationState = (invocationId: string) => (h.store as unknown as { db: import("bun:sqlite").Database }).db
	.query<{ state: string }, [string]>("SELECT state FROM agent_tool_continuations WHERE invocation_id = ?").get(invocationId)?.state ?? null;

test.each([...BARRIER_POINTS])("Q05/Q07/Q08 crash at %s: after the restart the session open trigger alone recovers it; execution, result and resume each happen at most once; an unknown outcome is reviewed, never retried", async (point) => {
	const file = `crash-${point}.txt`;
	seed(file);
	const { operationId, request } = await held(file, "edit", editArgs(file));
	const { invocationId } = allow(request);
	const finalsBefore = (await h.finals()).length;
	const executeBefore = h.engineCalls["zgw.agent_tool_execute"] ?? 0;
	const gate = h.barriers.arm(point);
	const crashed = settle(h.deliverer().deliver(invocationId));
	await gate.reached;
	gate.crash();
	const lostResponse = point === "before_execute" || point === "after_execute";
	expect(await bounded(crashed, `crash:${point}`)).toEqual(lostResponse ? { state: "outcome_unknown", reason: "execute_response_lost" } : { rejected: `crash:${point}` });
	const atCrash = { ledger: state(invocationId), runs: runs(file), engine: await counts(operationId), continuation: continuationState(invocationId) };
	h.restartGateway();
	await h.restartEngine();
	// The production trigger of a new gateway process: the conversation's session opens (Hub.bindAgentTools -> deliverReady).
	const recovered = h.deliverer();
	const first = (await bounded(recovered.deliverReady(CONV), `recover:${point}`)).map((outcome) => ({ ...outcome }));
	const expected = EXPECTED[point];
	expect(first).toMatchObject(expected.recovered);
	expect(first).toHaveLength(expected.recovered.length);
	// The next session open (or a second gateway restart) delivers nothing again.
	const second = await bounded(h.deliverer().deliverReady(CONV), `again:${point}`);
	expect(second).toEqual([]);
	expect(runs(file)).toBe(expected.runs);
	expect(await counts(operationId)).toEqual(expected.engine);
	expect((await h.finals()).length - finalsBefore).toBe(expected.finals);
	expect(state(invocationId)).toBe(expected.ledger);
	expect((h.engineCalls["zgw.agent_tool_execute"] ?? 0) - executeBefore).toBe(expected.executeCommands);
	expect(await pendingResults(operationId)).toBe(1);
	expect(h.store.toolPermissions.readyInvocations(CONV)).not.toContain(invocationId);
	expect(continuationState(invocationId)).toBe(expected.ledger === "succeeded" ? "continued" : null);
	const review = h.store.getDecisionBySource({ scope: `conv:${CONV}`, sourceSessionPath: null, sourceRequestId: `agent-tool-outcome:${invocationId}` });
	expect(review === null ? null : { status: review.status, reason: (review.payload as { reason?: unknown }).reason, invocationId: (review.payload as { invocationId?: unknown }).invocationId })
		.toEqual(expected.review === null ? null : { status: "needs_review", reason: expected.review, invocationId });
	evidence.push({ id: `crash:${point}`, operationId, atCrash, trigger: "deliverReady (session open) of a new generation", recovered: first, secondOpen: second,
		toolRuns: runs(file), engineCounts: await counts(operationId), executeCommands: (h.engineCalls["zgw.agent_tool_execute"] ?? 0) - executeBefore,
		finalsAdded: (await h.finals()).length - finalsBefore, ledger: state(invocationId), continuation: continuationState(invocationId),
		review: review && { status: review.status, reason: (review.payload as { reason?: unknown }).reason }, originalToolCallResults: await pendingResults(operationId) });
}, 180_000);

test("Q06: a revoke or revoke-all that commits before the start CAS gives zero runs and the delivery reports cancelled", async () => {
	const outcomes: Json[] = [];
	for (const [label, point, agentId, act] of [
		["revoke@policy_acked", "policy_acked", AGENT, (grantId: string) => revoke(AGENT, grantId)],
		["revoke@before_reserve", "before_reserve", AGENT, (grantId: string) => revoke(AGENT, grantId)],
		["revoke@before_start", "before_start", AGENT, (grantId: string) => revoke(AGENT, grantId)],
		["revoke_all@before_start", "before_start", "agent-revoke-all", () => h.store.toolPermissions.revokeAll("agent-revoke-all",
			{ operationId: crypto.randomUUID(), expectedPolicyRevision: h.store.toolPermissions.policyGrants("agent-revoke-all").view.policyRevision }, OWNER)],
	] as const) {
		const file = `q06-${label.replace(/[@_]/g, "-")}.txt`;
		seed(file);
		const { operationId, request } = await held(file, "edit", editArgs(file), agentId);
		const { invocationId, grantId } = allow(request);
		const executeBefore = h.engineCalls["zgw.agent_tool_execute"] ?? 0;
		const gate = h.barriers.arm(point);
		const delivery = settle(h.deliverer().deliver(invocationId));
		await gate.reached;
		const revoked = act(grantId);
		gate.release();
		const outcome = await bounded(delivery, `q06:${label}`);
		expect(revoked.cancelled).toEqual([invocationId]);
		expect(revoked.running).toEqual([]);
		// The cancelled row wins over the stale session ACK and the lost reserve: the delivery returns cancelled, never a 409.
		expect(outcome).toEqual({ state: "cancelled", reason: "cancelled" });
		expect(state(invocationId)).toBe("cancelled");
		expect(runs(file)).toBe(0);
		expect(await counts(operationId)).toEqual({ started: 0, results: 0, resumes: 0 });
		expect((h.engineCalls["zgw.agent_tool_execute"] ?? 0) - executeBefore).toBe(0);
		outcomes.push({ label, operationId, outcome, cancelled: revoked.cancelled.length, running: revoked.running.length, toolRuns: runs(file), engineCounts: await counts(operationId) });
	}
	evidence.push({ id: "Q06-revoke-before-start", outcomes });
}, 300_000);

test("Q06/Q12: a revoke after the start CAS reports the call running and does not cut it; later starts are refused", async () => {
	const fifo = join(h.work, "q06-gate.fifo");
	const made = Bun.spawnSync(["mkfifo", fifo]);
	expect(made.exitCode).toBe(0);
	// Held open read-write by the test, so the tool's `read` opens at once and blocks only until the test writes.
	const writer = openSync(fifo, constants.O_RDWR);
	const args = { command: "echo started > q06-started.flag; read line < q06-gate.fifo; echo ran >> q06-runs.txt" };
	try {
		const { operationId, request } = await held("q06-running", "bash", args);
		const { invocationId, grantId } = allow(request);
		const startedFlag = Promise.withResolvers<void>();
		const watcher = watch(h.work, (_event, name) => { if (name === "q06-started.flag") startedFlag.resolve(); });
		const finalsBefore = (await h.finals()).length;
		let delivery: Promise<Json>;
		try {
			delivery = settle(h.deliverer().deliver(invocationId));
			if (existsSync(join(h.work, "q06-started.flag"))) startedFlag.resolve();
			await bounded(startedFlag.promise, "q06:tool_started");
		} finally { watcher.close(); }
		expect(state(invocationId)).toBe("started");
		const revoked = revoke(AGENT, grantId);
		expect(revoked.running).toEqual([invocationId]);
		expect(revoked.cancelled).toEqual([]);
		// The engine applies the revoked policy while the call is still running.
		await pushCurrentPolicy(AGENT);
		expect(existsSync(join(h.work, "q06-runs.txt"))).toBe(false);
		writeFileSync(writer, "go\n");
		const outcome = await bounded(delivery, "q06:running_delivery");
		expect(outcome).toMatchObject({ state: "resumed" });
		expect(readFileSync(join(h.work, "q06-runs.txt"), "utf8")).toBe("ran\n");
		expect(state(invocationId)).toBe("succeeded");
		expect(await counts(operationId)).toEqual({ started: 1, results: 1, resumes: 1 });
		expect((await h.finals()).length - finalsBefore).toBe(1);
		// The next call of the same tool is held again, and raw RPC bash meets the same authority.
		const before = (await h.toolResults()).length;
		await h.turn(`after revoke: CALL bash ${JSON.stringify({ command: "echo after >> q06-after.txt" })}`, "input-q06-after");
		const after = pendingOf((await h.toolResults()).slice(before)[0]);
		expect(after.state).toBe("permission_pending");
		expect(existsSync(join(h.work, "q06-after.txt"))).toBe(false);
		const raw = await h.rpc("bash", { command: "echo raw > q12-rpc.txt" });
		expect(raw.success).toBe(false);
		expect(String(raw.error)).toContain("agent_tool_denied");
		expect(existsSync(join(h.work, "q12-rpc.txt"))).toBe(false);
		evidence.push({ id: "Q06-revoke-after-start", operationId, revokeRunning: revoked.running.length, revokeCancelled: revoked.cancelled.length, outcome,
			toolRuns: readFileSync(join(h.work, "q06-runs.txt"), "utf8").trim().split("\n").length, engineCounts: await counts(operationId), finalsAdded: 1,
			nextCall: after.state, rawRpcBash: String(raw.error).slice(0, 80) });
	} finally { closeSync(writer); }
}, 180_000);

test("Q02: after one grant a second call in the same scope runs directly: one grant, two real results, no second card", async () => {
	seed("q02.txt");
	const { operationId, request } = await held("q02.txt", "edit", editArgs("q02.txt"));
	const { invocationId } = allow(request);
	expect(await settle(h.deliverer().deliver(invocationId))).toMatchObject({ state: "resumed" });
	const grants = h.store.toolPermissions["grants"](AGENT).filter((grant) => grant.state === "active").length;
	const cards = h.store.toolPermissions.list(AGENT, null).pending.length;
	await pushCurrentPolicy(AGENT);
	const before = (await h.toolResults()).length;
	await h.turn(`again: CALL edit ${JSON.stringify(editArgs("q02.txt"))}`, "input-q02-again");
	const direct = resultText((await h.toolResults()).slice(before)[0]);
	expect(direct).not.toContain("permission_pending");
	expect(runs("q02.txt")).toBe(2);
	expect(h.store.toolPermissions["grants"](AGENT).filter((grant) => grant.state === "active")).toHaveLength(grants);
	expect(h.store.toolPermissions.list(AGENT, null).pending).toHaveLength(cards);
	expect(await pendingResults(operationId)).toBe(1);
	expect(await counts(operationId)).toEqual({ started: 1, results: 1, resumes: 1 });
	evidence.push({ id: "Q02", operationId, activeGrants: grants, realResults: runs("q02.txt"), secondCards: 0, originalToolCallResults: await pendingResults(operationId) });
}, 180_000);

test("Q09: a restore racing the start CAS cancels the call; the old lifecycle's grant never returns and a clone has none", async () => {
	// 292 owns agent_lifecycle; until it lands on this branch the fixture creates the table exactly as 292 does.
	const db = (h.store as unknown as { db: import("bun:sqlite").Database }).db;
	db.run("CREATE TABLE IF NOT EXISTS agent_lifecycle (agent_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL)");
	db.run("INSERT OR IGNORE INTO agent_lifecycle (agent_id, epoch) VALUES ('agent-q09', 1)");
	seed("q09.txt");
	const { operationId, request } = await held("q09.txt", "edit", editArgs("q09.txt"), "agent-q09");
	const { invocationId } = allow(request);
	const gate = h.barriers.arm("before_start");
	const delivery = settle(h.deliverer().deliver(invocationId));
	await gate.reached;
	db.run("UPDATE agent_lifecycle SET epoch = epoch + 1 WHERE agent_id = 'agent-q09'");
	gate.release();
	const outcome = await bounded(delivery, "q09:delivery");
	expect(outcome).toEqual({ state: "cancelled", reason: "lifecycle_epoch_mismatch" });
	expect(runs("q09.txt")).toBe(0);
	expect(await counts(operationId)).toEqual({ started: 0, results: 0, resumes: 0 });
	const restored = h.store.toolPermissions.policyGrants("agent-q09");
	expect(enginePolicy(restored.view, restored.grants).grants).toEqual([]);
	const clone = h.store.toolPermissions.policyGrants("agent-q09-clone");
	expect(clone.grants).toEqual([]);
	expect(h.store.toolPermissions["grants"](AGENT).some((grant) => grant.state === "active")).toBe(true);
	evidence.push({ id: "Q09", operationId, outcome, toolRuns: 0, restoredUsableGrants: 0, cloneGrants: clone.grants.length, otherAgentUnaffected: true });
}, 180_000);

test("coverage map: scenarios proven by the sibling contract files", () => {
	evidence.push({ id: "coverage", here: ["Q01", "Q02", "Q03", "Q04", "Q05", "Q06", "Q07", "Q08", "Q09", "Q12 (raw RPC bash after revoke)"],
		siblings: {
			"Q05/Q07/Q08 single-pass + collaboration": "test/contract/agent-tool-resume.contract.test.ts",
			"Q10/Q12 executeTool, nested, Cursor bridge, MCP fence": "test/contract/agent-tool-engine.contract.test.ts",
			"Q11 bash/eval confinement": "test/contract/agent-tool-isolation.contract.test.ts",
			"Q18/Q20 migration at idle boundary": "test/contract/agent-tool-migration.contract.test.ts",
			"Q19 origin/principal checks": "test/unit (decision answer guards), test/contract/decision-routing.contract.test.ts",
		} });
	expect(evidence.filter((item) => String(item.id).startsWith("crash:"))).toHaveLength(BARRIER_POINTS.length);
});
