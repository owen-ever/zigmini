/**
 * 294 item 3 and agent isolation todo 6: the registered-agent tool authority inside the real OMO engine, on the real registered path.
 *
 * One shared fixture (test/fixtures/agent-tool-engine.ts): the E1 clone with only the candidate patches, launched the way the
 * production bridge launches the engine (its gateway extensions, agent-control included, never --no-extensions), a local scripted
 * HTTP model and a fixture gateway (the real AgentToolBindings and AgentToolInternalApi over a real Store). The installed engine is
 * only read. Every provider send must reach the fixture endpoint; any other network call, a changed installed engine or an owned
 * process left at teardown fails the run. No paid or subscription model is called.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { engineSource, FixtureCrash, fixtureRootPrefix, OWNER, object, startAgentToolEngine, type AgentToolEngine, type Json } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { GUARDS, load } from "../unit/agent-isolation-t06.guards.ts";
import { engineExports } from "../fixtures/engine-exports.ts";

const REPO = new URL("../../", import.meta.url).pathname;
const PROBE = { path: "counter.txt", edits: [{ oldText: "seed", newText: "seed-run" }] };
const UNTOUCHED = "seed\n";
const EDITED = "seed-run\n";
const STEP_TIMEOUT = 30_000;
const AGENT = "agent-t06";
const CONV = "conv-t06";

let h: AgentToolEngine;
const evidence: Json[] = [];
let inputs = 0;
const crashed = (error: unknown) => (error instanceof FixtureCrash ? `crash:${error.point}` : String(error));

afterAll(() => { console.log(`AGENT_ISOLATION_T06_EVIDENCE ${JSON.stringify(evidence)}`); });

// First in the file, before any engine opens here: the first open applies this process's production-home sandbox, and a
// sandboxed process cannot apply another profile, so the profile guard's child would be refused after it.
describe("T06 guards, before this process applies its home guard", () => {
	test("T06 guards: the clone's pre-copy refusals, the capability check, the network guard, the failed-start teardown, the receipt, the home guard and the publication release", async () => {
		const modules = await load(join(REPO, "src"), REPO);
		for (const guard of GUARDS) await guard.run(modules);
		evidence.push({ id: "QA-T06-guards", guards: GUARDS.map((guard) => guard.name) });
	}, 120_000);
});

describe("registered path: the shared candidate engine with the production bridge extensions", () => {
	const native = () => join(h.engine, "node_modules/@code-yeongyu/senpi/dist");
	const codemode = () => join(h.engine, "node_modules/@code-yeongyu/senpi-codemode/src");
	const counter = () => readFileSync(join(h.work, "counter.txt"), "utf8");
	const shared: { operationId?: string } = {};
	const agent = () => h.registeredAgent();
	const made = (path: string) => existsSync(join(agent().knowledge, path));
	const finalsWith = async (text: string) => (await h.finals()).filter((final: string) => final.includes(text));
	/** Real executions of agent-control's zgw_agent_history_search for `query`: the history requests the fixture gateway answered. */
	const searches = (query: string) => agent().gatewayCalls.filter((call) => call.path === "/internal/agent-history" && JSON.stringify(call.body).includes(query)).length;

	/**
	 * One owner turn whose model answer calls `tool`; returns that call's tool result text. The owner message is recorded as the Hub
	 * records it before the RPC write (message.user, then main.input with the native input id the prompt carries), so a card the
	 * call makes maps to this owner input (BC10, Store.inputSeqOf).
	 */
	async function callTool(tool: string, args: Json): Promise<string> {
		const inputId = `t06-input-${++inputs}`;
		const seq = h.store.appendEvent(CONV, "message.user", { text: `${tool} ${JSON.stringify(args)}` }).seq;
		h.store.appendEvent(CONV, "main.input", { origin: "user", input_ref: { message_seq: seq }, session_path: h.manager.getSessionFile(), handoff: null,
			input_id: inputId, wire_message: inputId, native_identity: true });
		const before = (await h.toolResults()).length;
		await h.turn(`CALL ${tool} ${JSON.stringify(args)}`, inputId);
		const results = (await h.toolResults()).slice(before);
		expect(results).toHaveLength(1);
		return String(object((object(results[0]).content as unknown[])[0]).text);
	}
	/** Like callTool, but every text part of the tool result (an attachment read returns its details, then the released content). */
	async function callToolText(tool: string, args: Json): Promise<string> {
		const before = (await h.toolResults()).length;
		await h.turn(`CALL ${tool} ${JSON.stringify(args)}`, `t06-input-${++inputs}`);
		const results = (await h.toolResults()).slice(before);
		expect(results).toHaveLength(1);
		return (object(results[0]).content as unknown[]).map(object).map((part) => String(part.text ?? "")).join("\n");
	}
	/** Provider requests after index `from` whose input carries `text` (what the model would have seen). */
	const sentToModel = (from: number, text: string) => h.providerRequests.slice(from).filter((request) => request.input.includes(text)).length;
	const writeTurn = (path: string) => callTool("write", { path, content: "effect" });
	/**
	 * A fresh managed open of the agent with no grant: the owner first revokes what an earlier case allowed (so its call is held
	 * again), then the Hub's open_session context and Hub.bindAgentTools (bind, first push).
	 */
	async function managedOpen() {
		for (const grant of h.store.toolPermissions["grants"](AGENT).filter((row) => row.state === "active")) {
			h.store.toolPermissions.revokeGrant(AGENT, grant.id, { operationId: randomUUID(), expectedRevision: grant.revision }, OWNER);
		}
		await h.restartEngine({ fresh: true, sessionContext: agent().context });
		const open = await agent().bindOpen();
		expect(open.pushed.state).toBe("applied");
		return open;
	}
	/**
	 * The model's ungranted zgw_agent_history_search (agent-control's own tool), held by the engine and sent by agent-control as one
	 * card; then the owner allows it. (A held read, write or edit gets no card on this path: see the T06 evidence, bug candidate.)
	 */
	async function heldAndAllowed(query: string) {
		const card = h.waitForGateway((call) => call.path === "/internal/agent-tools/request", `card:${query}`);
		try {
			const pending = JSON.parse(await callTool("zgw_agent_history_search", { query })) as { state: string; operationId: string };
			expect(pending.state).toBe("permission_pending");
			const answer = await card.promise;
			expect(answer.status).toBe(200);
			const decisionId = String(object(answer.body).decisionId);
			const record = h.store.toolPermissions.requestByDecision(decisionId)!;
			const answered = h.store.answerAgentToolDecision(decisionId, { expectedRevision: h.store.getDecision(decisionId)!.revision, submissionId: randomUUID(),
				mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }, OWNER);
			return { invocationId: answered.result!.invocationId!, operationId: pending.operationId };
		} finally { card.cancel(); }
	}

	beforeAll(async () => {
		h = await startAgentToolEngine("agent-tool-engine-", { registered: { agentId: AGENT, convId: CONV } });
		writeFileSync(join(h.work, "counter.txt"), UNTOUCHED);
		h.store.createConversation(CONV, "agent", AGENT);
		h.store.toolPermissions.startManaged(AGENT);
	}, 180_000);

	afterAll(async () => {
		if (h && !h.disposed) await h.dispose({ file: "t06-registered-path.json", body: { evidence } });
	}, 60_000);

	test("Q12: an ungranted direct call under the full-access preset is held once and never runs", async () => {
		// Given: the host pushed an empty policy to an unmanaged session; the native preset alone would allow edit.
		expect(await h.ok("zgw.agent_tool_policy", { policy: { revision: 1, grants: [] } })).toEqual({ revision: 1, grants: 0, missing: "hold" });
		// When: the model's first answer calls edit directly.
		await h.turn(`CALL edit ${JSON.stringify(PROBE)}`, "input-probe-1");
		// Then: the call ended with one pending result, the command never ran, one operation is stored.
		const results = await h.toolResults();
		expect(results).toHaveLength(1);
		const pending = JSON.parse(String(object((object(results[0]).content as unknown[])[0]).text));
		expect(pending.state).toBe("permission_pending");
		expect(typeof pending.operationId).toBe("string");
		expect(counter()).toBe(UNTOUCHED);
		expect(await h.entries("agent_tool_operation")).toHaveLength(1);
		expect((await h.assistantTexts()).at(-1)).toContain("permission_pending");
		shared.operationId = pending.operationId;
	}, 60_000);

	test("Q05: after consent and two restarts the stored call runs once and the original work continues once", async () => {
		const operationId = shared.operationId;
		if (!operationId) throw new Error("held_operation_missing");
		// Given: no grant yet, so the host cannot execute the stored operation.
		expect(await h.ok("zgw.agent_tool_execute", { operationId })).toMatchObject({ executed: false, state: "not_granted" });
		expect(counter()).toBe(UNTOUCHED);
		// When: the grant is applied, the engine restarts, and the host re-applies the latest policy.
		await h.ok("zgw.agent_tool_policy", { policy: { revision: 2, grants: [{ toolName: "edit" }] } });
		await h.restartEngine();
		await h.ok("zgw.agent_tool_policy", { policy: { revision: 2, grants: [{ toolName: "edit" }] } });
		const first = await h.ok("zgw.agent_tool_execute", { operationId });
		const again = await h.ok("zgw.agent_tool_execute", { operationId });
		// Then: the real tool ran exactly once and the second request returned the stored result.
		expect(first).toMatchObject({ executed: true, state: "succeeded" });
		expect(again).toMatchObject({ executed: false, state: "succeeded" });
		expect(counter()).toBe(EDITED);
		// When: another restart, then the same continuation is delivered twice.
		await h.restartEngine();
		await h.ok("zgw.agent_tool_policy", { policy: { revision: 2, grants: [{ toolName: "edit" }] } });
		const pendingBefore = (await h.toolResults()).length;
		expect(await h.command("zgw.agent_tool_resume", { operationId, continuationId: "continuation-1" })).toEqual({ accepted: true, duplicate: false });
		const duplicate = await h.ok("zgw.agent_tool_resume", { operationId, continuationId: "continuation-1" });
		// Then: one continuation, the original call's real output reached the model, no second run.
		expect(duplicate).toMatchObject({ accepted: false, duplicate: true });
		expect(await h.entries("agent_tool_resume")).toHaveLength(1);
		expect(await h.entries("agent_tool_result")).toHaveLength(1);
		const finals = await h.finals();
		expect(finals).toHaveLength(1);
		expect(finals[0]).toContain("counter.txt");
		expect(finals[0]).not.toContain("permission_pending");
		expect(await h.toolResults()).toHaveLength(pendingBefore);
		expect(await h.entries("agent_tool_operation")).toHaveLength(1);
		expect(counter()).toBe(EDITED);
	}, 120_000);

	test("Q10/Q12: executeTool, nested calls, the Cursor bridge and raw RPC bash meet the same authority", async () => {
		// Given: a refusing policy while the native full-access preset stays active.
		await h.ok("zgw.agent_tool_policy", { policy: { revision: 3, grants: [], missing: "deny" } });
		const live = h.session;
		// When/Then: ctx.executeTool (codemode and extensions) is blocked by the authority.
		await expect(live.executeTool("edit", PROBE)).rejects.toThrow("agent_tool_denied");
		// Nested ctx.executeTool from inside a running tool call.
		const nested = await live._executeNestedToolCall("parent-call", "edit", PROBE, {});
		expect(JSON.stringify(nested)).toContain("agent_tool_denied");
		// Cursor exec bridge: wired preflight blocks; a missing preflight fails closed.
		const { createCursorExecBridge } = await engineExports(native(), "createCursorExecBridge");
		const run = new AbortController();
		// E2 (5.1.79): the bridge runs the call on the session's prepared host, so it takes the same execution scope and batch store
		// options the engine's own wiring passes (core/cursor-exec-bridge-session.js).
		const bridgeOptions = { getAbortSignal: () => run.signal, emitEvent: async () => {},
			getTool: (name: string) => live.agent.state.tools.find((tool: { name: string }) => tool.name === name),
			getExecutionScope: () => live.agent.getExecutionScope?.() ?? live.agent.executionScope,
			openBatchStore: () => live.agent.batchStoreFactory() };
		const wired = createCursorExecBridge({ ...bridgeOptions, preflightToolCall: (event: Json) =>
			live.preflightToolCall({ id: event.toolCallId, name: event.toolName }, event.input, { waitForEventQueue: false }) });
		expect(JSON.stringify(await wired.piEdit({ toolCallId: "cursor-1", args: PROBE }))).toContain("agent_tool_denied");
		const bare = createCursorExecBridge(bridgeOptions);
		expect(JSON.stringify(await bare.piEdit({ toolCallId: "cursor-2", args: PROBE }))).toContain("preflight is unavailable");
		// Raw RPC bash from the host channel.
		const raw = await h.rpc("bash", { command: "printf rpc > rpc.txt" });
		expect(raw.success).toBe(false);
		expect(String(raw.error)).toContain("agent_tool_denied");
		expect(existsSync(join(h.work, "rpc.txt"))).toBe(false);
		expect(counter()).toBe(EDITED);
	}, 60_000);

	test("Q10: MCP dispatch checks the inner proxy identity and its fence re-checks before dispatch", async () => {
		const { authorizeToolDispatch } = await engineExports(native(), "authorizeToolDispatch");
		const live = h.session;
		const ctx = { cwd: h.work, agentDir: join(h.temp, "agent"), sessionManager: live.sessionManager, hasUI: false };
		const call = { toolName: "mcp_fixture_echo", toolCallId: "mcp-1", input: { text: "hi" },
			identity: { owner: "mcp:fixture", operation: "echo", metadata: "fixture-v1" } };
		// Given: no grant for the inner MCP operation.
		await h.ok("zgw.agent_tool_policy", { policy: { revision: 4, grants: [], missing: "deny" } });
		await expect(authorizeToolDispatch(live.sessionManager, call, ctx, undefined)).rejects.toThrow("agent_tool_denied");
		// A grant for a different inner operation behind the same exposed name does not match.
		await h.ok("zgw.agent_tool_policy", { policy: { revision: 5, grants: [{ toolName: "mcp_fixture_echo", owner: "mcp:fixture", operation: "delete" }] } });
		await expect(authorizeToolDispatch(live.sessionManager, call, ctx, undefined)).rejects.toThrow("agent_tool_denied");
		// When: the exact inner identity is granted, the native preset allows, and a fence is returned.
		await h.ok("zgw.agent_tool_policy", { policy: { revision: 6, grants: [{ toolName: "mcp_fixture_echo", owner: "mcp:fixture", operation: "echo" }] } });
		const fence = await authorizeToolDispatch(live.sessionManager, call, ctx, undefined);
		expect(fence()).toBe(true);
		// Then: revoking before dispatch closes the same fence.
		await h.ok("zgw.agent_tool_policy", { policy: { revision: 7, grants: [], missing: "deny" } });
		expect(fence()).toBe(false);
	}, 60_000);

	test("Q11: a governed eval is forced into the QuickJS isolate and its tool proxy meets the authority", async () => {
		const { enforceAgentIsolation, agentAuthorityGoverns } = await import(`${codemode()}/tool/eval-tool.ts`);
		const { sandboxCellExecutor } = await import(`${codemode()}/kernels/sandbox/sandbox-cell.ts`);
		const live = h.session;
		const governed = { sessionManager: live.sessionManager };
		// Given: the authority governs this session but not an unrelated one.
		expect(agentAuthorityGoverns(governed)).toBe(true);
		expect(agentAuthorityGoverns({ sessionManager: {} })).toBe(false);
		// When/Then: the model cannot turn the isolate off or switch language.
		expect(enforceAgentIsolation({ language: "js", code: "1", isolate: false }, governed)).toMatchObject({ isolate: true });
		expect(() => enforceAgentIsolation({ language: "py", code: "1" }, governed)).toThrow("agent_eval_language_unavailable");
		expect(enforceAgentIsolation({ language: "py", code: "1" }, { sessionManager: {} })).toEqual({ language: "py", code: "1" });
		// The QuickJS cell has no process/require, and its tools proxy goes through the session's executeTool.
		const output: string[] = [];
		const cell = sandboxCellExecutor(
			`print(typeof process, typeof require); try { await tools.edit(${JSON.stringify(PROBE)}); print("ran"); } catch (error) { print(String(error.message ?? error)); }`,
			{ sandbox: { enabled: true, memoryMb: 64, timeoutSeconds: 30 },
				executeTool: (name: string, args: unknown, options: Json) => live.executeTool(name, args, options),
				toolNames: () => ["edit"] });
		const result = await cell({ signal: AbortSignal.timeout(STEP_TIMEOUT), emit: (frame: Json) => output.push(String(frame.data ?? "")) });
		expect(result.ok).toBe(true);
		expect(output.join("")).toContain("undefined undefined");
		expect(output.join("")).toContain("agent_tool_denied");
		expect(output.join("").split("\n")).not.toContain("ran");
		expect(counter()).toBe(EDITED);
	}, 60_000);

	test("T06-H: candidate clone -> patch -> hash -> registered RPC session with agent-control -> scripted held tool, one execution and one continuation", async () => {
		// Given: the Hub's managed open of the agent: open_session context, bind, first push (agent-control applies the exposure itself).
		const open = await managedOpen();
		expect(open.pushed).toEqual({ state: "applied", revision: 0 });
		expect(h.session.hasExternalPermissionAuthority()).toBe(true);
		expect(agent().extensionAnswers.filter((answer) => answer.name === "zgw.agent_tool_tools").at(-1)?.answer).toEqual({ revision: 0, applied: true });
		const sends = h.providerRequests.length;
		// When: the model calls agent-control's history search without a grant; the engine holds it and agent-control sends one signed card.
		const { invocationId, operationId } = await heldAndAllowed("t06-h-probe");
		// Then: the model was offered agent-control's own tools (a --no-extensions session never has them), and nothing ran yet.
		expect(h.providerRequests[sends]!.tools).toEqual(expect.arrayContaining(["write", "zgw_agent_history_search", "zgw_aside", "zgw_tool_request", "zgw_tool_catalog"]));
		expect(searches("t06-h-probe")).toBe(0);
		// When: the production deliverer runs the allowed invocation (policy install, record, activate, exposure, reserve, start, execute, resume).
		const outcome = await h.deliverer(() => true, open.binding).deliver(invocationId);
		// Then: one real execution (one history request to the gateway), one stored result, one continuation that answers with that result.
		expect(outcome.state).toBe("resumed");
		expect(searches("t06-h-probe")).toBe(1);
		expect([await h.countFor("agent_tool_started", operationId), await h.countFor("agent_tool_result", operationId), await h.countFor("agent_tool_resume", operationId)]).toEqual([1, 1, 1]);
		expect(await finalsWith("t06-h-probe")).toHaveLength(1);
		expect(h.store.toolPermissions.invocation(invocationId)?.state).toBe("succeeded");
		expect(agent().extensionAnswers.filter((answer) => answer.name === "zgw.agent_tool_tools").at(-1)?.answer).toEqual({ revision: 1, applied: true });
		// Every provider send of the run reached the fixture endpoint through the guarded fetch, and nothing else left the process.
		expect(h.allowedCalls.filter((url) => url.endsWith("/v1/responses"))).toHaveLength(h.providerRequests.length);
		expect(h.external).toEqual([]);
		evidence.push({ id: "QA-T06-H", launch: h.launch, engine: h.engineSummary, pushed: open.pushed, outcome: outcome.state, executions: 1, started: 1, results: 1, resumes: 1,
			finals: 1, providerSends: h.providerRequests.length, external: 0, engineCalls: { ...h.engineCalls }, gatewayCalls: agent().gatewayCalls.map((call) => `${call.path}:${call.status}`) });
	}, 180_000);

	test("T06-F initial authority: a gateway crash between the managed open and its first policy leaves the session pending-deny (I/O 0, nothing exposed); the next open applies", async () => {
		// Given: a fresh managed open; the crash comes before its first policy reaches the engine.
		await h.restartEngine({ fresh: true, sessionContext: agent().context });
		const gate = h.barriers.arm("initial_authority");
		const first = agent().bindOpen().then(() => "applied", crashed);
		await gate.reached;
		gate.crash();
		expect(await first).toBe("crash:initial_authority");
		const exposures = agent().extensionAnswers.filter((answer) => answer.name === "zgw.agent_tool_tools").length;
		// Then: the model's write is refused before any policy, nothing is written and nothing is exposed.
		expect(await writeTurn("outputs/f-initial.txt")).toContain("agent_authority_pending");
		expect(made("outputs/f-initial.txt")).toBe(false);
		expect(agent().extensionAnswers.filter((answer) => answer.name === "zgw.agent_tool_tools")).toHaveLength(exposures);
		// When: the next open of the gateway binds and pushes again.
		const next = await agent().bindOpen();
		// Then: its first policy applies, and an ungranted write is now held for consent instead of refused.
		expect(next.pushed.state).toBe("applied");
		expect(JSON.parse(await writeTurn("outputs/f-initial-2.txt")).state).toBe("permission_pending");
		expect(made("outputs/f-initial-2.txt")).toBe(false);
		evidence.push({ id: "QA-T06-F/initial-authority", crash: "initial_authority", pendingDenyWriteIo: 0, exposuresAfterCrash: 0, nextOpen: next.pushed.state });
	}, 180_000);

	test("T06-F resume admission: a gateway crash after the engine admitted the continuation never runs the tool again; the redelivery is a duplicate and the work answers once", async () => {
		const open = await managedOpen();
		const { invocationId, operationId } = await heldAndAllowed("t06-f-admission");
		const gate = h.barriers.arm("resume_admission");
		const continued = h.waitFor((event) => event.type === "agent_end", "f-admission:continuation");
		try {
			const first = h.deliverer(() => true, open.binding).deliver(invocationId).then((value) => value.state, crashed);
			await gate.reached;
			gate.crash();
			expect(await first).toBe("crash:resume_admission");
			// The admitted continuation still finishes in the engine.
			await continued.promise;
			await h.idle();
		} finally { continued.cancel(); }
		expect(h.store.toolPermissions.invocation(invocationId)?.state).toBe("succeeded");
		// When: a restarted gateway (a new generation) delivers again.
		const again = await h.deliverer(() => true, open.binding).deliver(invocationId);
		// Then: the engine reports the continuation it already admitted; nothing ran twice and the work answered once.
		expect(again.state).toBe("duplicate");
		expect([await h.countFor("agent_tool_started", operationId), await h.countFor("agent_tool_result", operationId), await h.countFor("agent_tool_resume", operationId)]).toEqual([1, 1, 1]);
		expect(await finalsWith("t06-f-admission")).toHaveLength(1);
		expect(searches("t06-f-admission")).toBe(1);
		evidence.push({ id: "QA-T06-F/resume-admission", crash: "resume_admission", redelivery: again.state, started: 1, results: 1, resumes: 1, finals: 1, executions: 1 });
	}, 180_000);

	test("T06-F provider send: a failed final provider send of the continuation never re-runs the tool; a redelivery is a duplicate", async () => {
		const open = await managedOpen();
		const { invocationId, operationId } = await heldAndAllowed("t06-f-provider");
		const sends = h.providerRequests.length;
		const gate = h.barriers.arm("provider_send");
		const delivery = h.deliverer(() => true, open.binding).deliver(invocationId);
		await gate.reached;
		gate.crash();
		const outcome = await delivery;
		// Then: the tool ran once and its result is stored; the crashed send was the only provider request (no retry, no fallback).
		expect(searches("t06-f-provider")).toBe(1);
		expect(h.store.toolPermissions.invocation(invocationId)?.state).toBe("succeeded");
		expect(h.providerRequests.length).toBe(sends + 1);
		expect(await finalsWith("t06-f-provider")).toHaveLength(0);
		const again = await h.deliverer(() => true, open.binding).deliver(invocationId);
		expect(again.state).toBe("duplicate");
		expect([await h.countFor("agent_tool_started", operationId), await h.countFor("agent_tool_result", operationId), await h.countFor("agent_tool_resume", operationId)]).toEqual([1, 1, 1]);
		expect(searches("t06-f-provider")).toBe(1);
		expect(h.external).toEqual([]);
		evidence.push({ id: "QA-T06-F/provider-send", crash: "provider_send", outcome: outcome.state, redelivery: again.state, providerSendsForContinuation: 1, finals: 0, started: 1, executions: 1 });
	}, 180_000);

	test("T06-F release: a crash while the session is released leaves that session current; the next release runs session_shutdown and frees the knowledge lock", async () => {
		await managedOpen();
		const lock = join(agent().knowledge, ".lock");
		const holder = () => (JSON.parse(readFileSync(lock, "utf8")) as { sessionId: string }).sessionId;
		const before = h.sessionId();
		expect(holder()).toBe(before);
		const gate = h.barriers.arm("before_release");
		const restarting = h.restartEngine({ fresh: true, sessionContext: agent().context }).then(() => "restarted", crashed);
		await gate.reached;
		gate.crash();
		expect(await restarting).toBe("crash:before_release");
		// Then: the session that was not released is still the current one and still holds its lock.
		expect(h.sessionId()).toBe(before);
		expect(holder()).toBe(before);
		// When: the release runs to the end, the old session's lock is released and the new session claims it.
		await h.restartEngine({ fresh: true, sessionContext: agent().context });
		expect(h.sessionId()).not.toBe(before);
		expect(holder()).toBe(h.sessionId());
		evidence.push({ id: "QA-T06-F/release", crash: "before_release", sessionKept: true, lockReleasedOnNextRelease: true });
	}, 180_000);

	test("T06-A provider: a provider send that a redirect would take off the fixture endpoint is refused and recorded; the run fails unless a test owns it", async () => {
		const sends = h.providerRequests.length;
		await h.turn("REDIRECT_EXTERNAL", `t06-redirect-${++inputs}`);
		expect(h.providerRequests.length).toBe(sends + 1);
		expect(h.external).toEqual([{ url: "http://127.0.0.1:1/v1/responses", reason: "redirect" }]);
		// This test owns the attempt; any external attempt still listed at teardown fails the whole run.
		h.external.length = 0;
		evidence.push({ id: "QA-T06-A/provider-redirect", caught: "redirect", forwarded: 0 });
	}, 120_000);

	test("T06-A gateway: agent-control's real permission tool aimed at the production gateway is refused by the fixture and recorded; without a gateway URL it calls none", async () => {
		await managedOpen();
		const fixtureGateway = process.env.ZGW_WORK_URL;
		let text: string, missing: string;
		try {
			// Bug 756: the fixture's temp home has no default gateway, so nothing is sent and there is nothing to refuse.
			delete process.env.ZGW_WORK_URL;
			missing = await callTool("zgw_tool_catalog", {});
			expect(h.external).toEqual([]);
			process.env.ZGW_WORK_URL = "http://127.0.0.1:8700";
			text = await callTool("zgw_tool_catalog", {});
		} finally { process.env.ZGW_WORK_URL = fixtureGateway; }
		expect(missing).toContain("gateway_address_missing");
		expect(text).toContain("fixture_external_network_forbidden");
		// Every call of that turn that would have reached the production gateway (the turn's profile and agent name reads, then the
		// tool's policy read) was refused before a connection and recorded.
		const caught = h.external.map((call) => call.url);
		expect(h.external.every((call) => call.reason === "host" && call.url.startsWith("http://127.0.0.1:8700/"))).toBe(true);
		expect(caught).toContain("http://127.0.0.1:8700/internal/agent-tools/policy");
		h.external.length = 0;
		evidence.push({ id: "QA-T06-A/production-gateway", caught, forwarded: 0 });
	}, 120_000);

	test("T06-A abort: a turn aborted while its provider send is held leaves no effect, no tool result and no pending waiter; the session keeps working", async () => {
		await managedOpen();
		const results = (await h.toolResults()).length;
		const gate = h.barriers.arm("provider_send");
		const ended = h.waitFor((event) => event.type === "agent_end", "abort:agent_end");
		try {
			h.store.appendEvent(CONV, "message.user", { text: "abort probe" });
			await h.ok("prompt", { message: `CALL write ${JSON.stringify({ path: "outputs/a-abort.txt", content: "effect" })}`, clientInputId: `t06-input-${++inputs}` });
			await gate.reached;
			await h.ok("abort");
			gate.release();
			await ended.promise;
			await h.idle();
		} finally { ended.cancel(); }
		expect(await h.toolResults()).toHaveLength(results);
		expect(made("outputs/a-abort.txt")).toBe(false);
		expect(h.waiters()).toBe(0);
		expect(JSON.parse(await writeTurn("outputs/a-after-abort.txt")).state).toBe("permission_pending");
		evidence.push({ id: "QA-T06-A/abort", writeIo: 0, toolResults: 0, waiters: 0, nextTurn: "permission_pending" });
	}, 120_000);

	test("T06-A production home: a test process whose engine expands ~ to the operator's home (Bun's os.homedir ignores HOME) is killed by the kernel at that read; nothing is read, and its reaper leaves no root and no process", async () => {
		// Given: a second registered fixture in its own process, started by this guarded process (so it inherits the guard).
		const prefix = `t06-home-${randomUUID().slice(0, 8)}-`;
		const child = Bun.spawn([process.execPath, join(REPO, "test/fixtures/agent-tool-engine-home.child.ts"), prefix], { cwd: REPO, env: h.savedEnv,
			stdout: "pipe", stderr: "pipe", timeout: 150_000, killSignal: "SIGTERM" });
		// When: its model asks the engine to read ~/.zigmini (the reaper keeps the pipes open until it has finished).
		const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
		await child.exited;
		process.stdout.write(out);
		process.stderr.write(err);
		// Then: the kernel killed the child at the read (SIGKILL; the spawn limit would have sent SIGTERM); the turn never returned.
		expect(child.signalCode).toBe("SIGKILL");
		expect(out).toContain("AGENT_TOOL_HOME_CHILD_TURN");
		expect(out).not.toContain("AGENT_TOOL_HOME_CHILD_SURVIVED");
		// And: its reaper stopped what the child owned and removed its root.
		const reaped = out.split("\n").find((line) => line.startsWith("AGENT_TOOL_FIXTURE_REAPED "));
		expect(JSON.parse(reaped?.slice("AGENT_TOOL_FIXTURE_REAPED ".length) ?? "null")).toMatchObject({ roots: 1, trashed: 1 });
		expect(readdirSync(tmpdir()).filter((name) => name.startsWith(fixtureRootPrefix(prefix)))).toEqual([]);
		evidence.push({ id: "QA-T06-A/production-home", read: "~/.zigmini", child: child.signalCode, reaped: JSON.parse(reaped!.slice("AGENT_TOOL_FIXTURE_REAPED ".length)), rootsLeft: 0 });
	}, 180_000);

	test("T06-F publication release: a gateway crash at the final release of an attachment's bytes (BC11) publishes nothing to the model; the next read releases them once", async () => {
		// Given: an attachment the owner sent to this agent, served by the real attachment routes; an agent session bound for reads.
		const files = agent().attachments;
		const shared = await files.share("t06-release.txt", "T06_RELEASE_SENTINEL");
		await h.restartEngine({ fresh: true, sessionContext: files.context });
		await files.bind();
		const read = { attachmentId: shared.attachmentId, view: "text" };
		const sends = h.providerRequests.length;
		// When: the gateway crashes after the service read and authorized the bytes, at the release itself.
		const gate = h.barriers.arm("publication_release");
		const crashing = callToolText("zgw_attachment_read", read);
		await gate.reached;
		gate.crash();
		const crashed = await crashing;
		// Then: the tool failed, nothing of the file reached the tool result or any provider request.
		expect(crashed).toContain("fixture_gateway_crash");
		expect(crashed).not.toContain("T06_RELEASE_SENTINEL");
		expect(sentToModel(sends, "T06_RELEASE_SENTINEL")).toBe(0);
		expect(files.releases).toEqual([500]);
		// When: the next read runs without a crash, the abandoned read left no lease behind and the bytes are released once.
		const released = await callToolText("zgw_attachment_read", read);
		expect(released).toContain("T06_RELEASE_SENTINEL");
		expect(files.releases).toEqual([500, 200]);
		expect(sentToModel(sends, "T06_RELEASE_SENTINEL")).toBe(1);
		evidence.push({ id: "QA-T06-F/publication-release", crash: "publication_release", releases: [...files.releases], sentToModelAfterCrash: 0, sentToModelAfterRelease: 1 });
	}, 180_000);

	test("T06-A publication release: an owner revoke that lands while the final release is held wins; the bytes never reach the model (BC11 re-check at release)", async () => {
		const files = agent().attachments;
		const shared = await files.share("t06-revoke.txt", "T06_REVOKE_SENTINEL");
		await h.restartEngine({ fresh: true, sessionContext: files.context });
		await files.bind();
		const before = files.releases.length;
		const sends = h.providerRequests.length;
		const gate = h.barriers.arm("publication_release");
		const reading = callToolText("zgw_attachment_read", { attachmentId: shared.attachmentId, view: "text" });
		await gate.reached;
		// When: the owner revokes the grant while the release is held, then the release goes on.
		expect(await files.revoke(shared)).toBe(200);
		gate.release();
		const text = await reading;
		// Then: the release re-checked the grant and refused; the model never got the file.
		expect(text).toContain("attachment_revoked");
		expect(text).not.toContain("T06_REVOKE_SENTINEL");
		expect(files.releases.slice(before)).toEqual([410]);
		expect(sentToModel(sends, "T06_REVOKE_SENTINEL")).toBe(0);
		evidence.push({ id: "QA-T06-A/publication-release-revoke", held: "publication_release", revoke: 200, release: 410, sentToModel: 0 });
	}, 180_000);

	test("T06-A cleanup: a crash at the start of teardown still stops every owned resource; the receipt is all zero and the failure is reported, not swallowed", async () => {
		const temp = h.temp;
		const env = h.savedEnv, cwd = h.savedCwd, realFetch = h.savedFetch;
		const gate = h.barriers.arm("before_cleanup");
		const disposing = h.dispose({ file: "t06-registered-path.json", body: { evidence } }).then(() => "disposed", crashed);
		await gate.reached;
		gate.crash();
		expect(await disposing).toBe("crash:before_cleanup");
		expect(h.disposed).toBe(true);
		expect(h.receipt).toEqual({ servers: 0, processes: 0, external: 0, engineChanged: 0, temp: 0 });
		expect(existsSync(temp)).toBe(false);
		expect([globalThis.fetch === realFetch, process.cwd() === cwd, JSON.stringify({ ...process.env }) === JSON.stringify(env)]).toEqual([true, true, true]);
		evidence.push({ id: "QA-T06-A/cleanup-crash", crash: "before_cleanup", receipt: h.receipt });
	}, 120_000);
});

describe("T06-F: a bad candidate engine is refused before any session and leaves no temp root", () => {
	let scratch = "";
	const locked: string[] = [];
	beforeAll(() => { scratch = realpathSync(mkdtempSync(join(tmpdir(), "t06-scratch-"))); });
	afterAll(() => {
		for (const file of locked) chmodSync(file, 0o644);
		if (scratch) removeOwnedTemp(scratch);
	});
	/** An APFS clone (a plain copy elsewhere) of the engine inside this file's scratch folder; the installed engine is only read. */
	function sourceCopy(name: string): string {
		const dest = join(scratch, name);
		const copy = Bun.spawnSync(process.platform === "darwin" ? ["cp", "-cR", engineSource(), dest] : ["cp", "-R", engineSource(), dest]);
		if (copy.exitCode !== 0) throw new Error(`scratch_copy_failed:${copy.stderr.toString()}`);
		return dest;
	}
	/** A real file of the scratch copy (never a link that could lead back into the installed engine). */
	function scratchFile(path: string): string {
		if (!lstatSync(path).isFile() || !realpathSync(path).startsWith(`${scratch}/`)) throw new Error("scratch_file_outside");
		return path;
	}
	async function refused(label: string, options: Parameters<typeof startAgentToolEngine>[1]) {
		const prefix = `t06-${label}-${randomUUID().slice(0, 8)}-`;
		const env = JSON.stringify({ ...process.env }), cwd = process.cwd(), realFetch = globalThis.fetch;
		// A failed teardown after the refusal is an AggregateError: its causes are part of the outcome, so a mismatch names them.
		const outcome = await startAgentToolEngine(prefix, options).then(async (started) => { await started.dispose(null); return "started"; },
			(error: unknown) => (error instanceof AggregateError ? [error.message, ...error.errors.map(String)].join(" | ") : error instanceof Error ? error.message : String(error)));
		return { outcome, left: readdirSync(tmpdir()).filter((name) => name.startsWith(fixtureRootPrefix(prefix))).length,
			restored: JSON.stringify({ ...process.env }) === env && process.cwd() === cwd && globalThis.fetch === realFetch };
	}

	test("T06-F source: an engine that is not the pinned artifact any more is refused before the clone; no temp root is left", async () => {
		const source = sourceCopy("tampered");
		const file = scratchFile(join(source, "engine.json"));
		writeFileSync(file, `${readFileSync(file, "utf8")}\n// t06 tampered\n`);
		expect(await refused("hash", { source })).toEqual({ outcome: "contract_engine_not_the_pinned_artifact", left: 0, restored: true });
		evidence.push({ id: "QA-T06-F/other-source", refused: "contract_engine_not_the_pinned_artifact", tempLeft: 0 });
	}, 120_000);

	/** The same start in its own process: a refusal found after the first engine open (test/fixtures/agent-tool-engine-refusal.child.ts). */
	async function refusedInChild(label: string, options: Parameters<typeof startAgentToolEngine>[1]) {
		const child = Bun.spawn([process.execPath, join(REPO, "test/fixtures/agent-tool-engine-refusal.child.ts"),
			JSON.stringify({ prefix: `t06-${label}-${randomUUID().slice(0, 8)}-`, options })], { cwd: REPO, env: process.env, stdout: "pipe", stderr: "pipe",
			timeout: 150_000, killSignal: "SIGKILL" });
		const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		process.stdout.write(out);
		process.stderr.write(err);
		const line = out.split("\n").find((text) => text.startsWith("AGENT_TOOL_REFUSAL "));
		if (code !== 0 || !line) throw new Error(`refusal_child_failed:${code}`);
		return JSON.parse(line.slice("AGENT_TOOL_REFUSAL ".length)) as { outcome: string; left: number; restored: boolean };
	}

	/** A copy of the artifact engine whose host does not name the binding capability; its receipt still matches. */
	function withoutCapability(): string {
		const source = sourceCopy("no-capability");
		const dist = join(source, "node_modules/@code-yeongyu/senpi/dist/bundle/chunks");
		const named = [...new Bun.Glob("*.js").scanSync({ cwd: dist })].map((name) => scratchFile(join(dist, name))).filter((file) => readFileSync(file, "utf8").includes("agent_tool_authority_binding"));
		if (named.length === 0) throw new Error("scratch_capability_missing");
		for (const file of named) writeFileSync(file, readFileSync(file, "utf8").replaceAll("agent_tool_authority_binding", "fixture_other_capability"));
		return source;
	}

	test("T06-F capability: an engine without the managed binding capability is refused after its first open; no temp root is left", async () => {
		const options = { source: withoutCapability() };
		// A second engine in this process is refused by the fixture itself (its extension importer is process-wide).
		expect(await refused("reuse", options)).toEqual({ outcome: "fixture_engine_process_reused", left: 0, restored: true });
		expect(await refusedInChild("capability", options)).toEqual({ outcome: "fixture_engine_capability_missing:agent_tool_authority_binding", left: 0, restored: true });
		evidence.push({ id: "QA-T06-F/unsupported-capability", refused: "fixture_engine_capability_missing:agent_tool_authority_binding", tempLeft: 0 });
	}, 180_000);

	test("T06-F copy: a clone that fails part way is refused as engine_clone_failed and its partial copy goes with the temp root", async () => {
		const source = sourceCopy("unreadable");
		// An unreadable file outside the manifest: the hash checks pass, the copy cannot read it (the tree itself stays listable).
		const file = join(source, "t06-unreadable.txt");
		writeFileSync(file, "x");
		chmodSync(file, 0o000);
		locked.push(file);
		const result = await refused("copy", { source });
		expect(result).toEqual({ outcome: expect.stringMatching(/^engine_clone_failed:/), left: 0, restored: true });
		evidence.push({ id: "QA-T06-F/copy-failure", refused: "engine_clone_failed", tempLeft: 0 });
	}, 120_000);

});
