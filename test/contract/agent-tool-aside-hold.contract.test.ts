/**
 * 294 D1/D2: a fresh managed agent session offers zgw_aside, an ungranted call is held as one inbox decision (never
 * agent_tool_not_allowed), and after the owner's allow the stored call runs once and the original work answers once.
 *
 * Real bridge and real pinned engine (APFS clone with the agent-tool-authority patch) with host/omo-bridge/agent-control.ts
 * loaded as an extension; the gateway side is a real Store, AgentToolBindings and AgentToolInternalApi behind a local HTTP
 * server, plus the production pushSessionPolicy and deliverer. The model is a local scripted HTTP server
 * (test/fixtures/agent-tool-aside-model.ts). Every wait is an exact event with a bounded timeout.
 */
import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { DecisionService } from "../../src/decisions.ts";
import { AgentToolBindings, AgentToolInternalApi, agentSessionPreset } from "../../src/hub.ts";
import { createAgentToolDeliverer, engineCommands, enginePolicy, pushSessionPolicy } from "../../src/agent/tool-delivery.ts";
import { AsideCandidates, asideTargetHttp, bridgeTabPort, sessionAsideTarget } from "../../src/agent/aside-target-routes.ts";
import { AsideTargetRegistry } from "../../src/agent/aside-targets.ts";
import { heldToolRequest } from "../../src/agent/tool-catalog.ts";
import { ASIDE_PARAMETERS } from "../../host/omo-bridge/agent-aside-tool.ts";
import { definition as agentDefinition } from "../fixtures/agent-control.ts";
import { startHarness } from "./harness.ts";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";

const REPO = new URL("../../", import.meta.url).pathname;
const SOURCE = process.env.AGENT_TOOL_ENGINE_SOURCE ?? join(homedir(), ".zigmini/omo/5.1.51-zgw.4");
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const AGENT = "aside-agent";
const CONV = "aside-conv";

const buildCandidate = (temp: string): string => buildEngineClone(temp);

// The gateway's own default preset (src/config.ts) is read-only; an install sets full-access (src/cli/setup.ts). The session
// opens with the Hub's production choice (agentSessionPreset), and the owner allow must deliver the held call under both
// gateway presets while the agent session is live and its held turn has finished.
for (const preset of ["full-access", "read-only"] as const) test(`D1/D2 (${preset}): a fresh agent session lists zgw_aside, holds the ungranted call as one decision, and after the owner's allow through the answer route runs it once and answers once`, async () => {
	const temp = mkdtempSync(join(tmpdir(), "agent-tool-aside-hold-"));
	const store = new Store(join(temp, "store"));
	const bindings = new AgentToolBindings();
	let api: AgentToolInternalApi | null = null;
	const requests: number[] = [];
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/api/profile") return Response.json({ nickname: "N", agentName: "A" });
		if (AgentToolInternalApi.route(path)) {
			if (!api) return new Response("not ready", { status: 503 });
			const response = await api.handle(request, true);
			if (path === "/internal/agent-tools/request") requests.push(response.status);
			return response;
		}
		if (path === `/internal/agent/${AGENT}`) return Response.json(agentDefinition());
		return new Response("not found", { status: 404 });
	} });
	const evidence: Record<string, unknown> = {};
	const h = await startHarness({ workUrl: `http://127.0.0.1:${gateway.port}`, omoBin: join(buildCandidate(temp), "node_modules/.bin/omo"),
		modelFixture: join(REPO, "test/fixtures/agent-tool-aside-model.ts"), extensions: [join(REPO, "host/omo-bridge/agent-control.ts")] });
	try {
		api = new AgentToolInternalApi({ store, resolver: bindings.resolver, omoToken: h.token, changed: () => {}, policy: enginePolicy });
		// Given: a new (managed, zero-grant) agent whose conversation has one accepted user message.
		store.createConversation(CONV, "agent", AGENT);
		store.toolPermissions.startManaged(AGENT);
		store.appendEvent(CONV, "message.user", { text: "ASIDE_PROBE" });
		const knowledge = join(h.home, "agents", AGENT, "knowledge");
		mkdirSync(join(knowledge, "source"), { recursive: true });
		const sessionPath = join(h.sessionDir, "aside-hold.jsonl");
		const opened = await h.omo.command<{ sessionId: string; state: { sessionId: string } }>("open_session", { sessionPath, cwd: knowledge, kind: "interactive",
			promptSurface: "app", permissionPreset: agentSessionPreset(preset, store.toolPermissions.mode(AGENT)), retain_on_disconnect: true, context: { zgw_conv: CONV, zgw_role: "agent", zgw_agent: AGENT } });
		const sessionId = opened.sessionId;
		const command = (type: string, params: Record<string, unknown>) => h.omo.command(type, { ...params, sessionId });
		const since = (from: number, label: string, pred: (e: OmoEvent) => boolean) =>
			h.waitForEvent(label, (e) => h.events.indexOf(e) >= from && e.sessionId === sessionId && pred(e), 90_000);
		// When: the Hub binds the session and pushes the policy (production Hub.bindAgentTools steps).
		const issued = bindings.bind({ role: "agent", agentId: AGENT, convId: CONV, convEpoch: 1, lifecycleEpoch: store.toolPermissions.policyGrants(AGENT).view.lifecycleEpoch,
			sessionPath, durableSessionId: opened.state.sessionId }, () => true);
		await command("extension_request", { name: "zgw.agent_tool_bind", data: { secret: issued.secret, identity: issued.identity } });
		const pushed = await pushSessionPolicy({ ledger: store.toolPermissions, engine: engineCommands(command) }, { agentId: AGENT, durableSessionId: opened.state.sessionId });
		expect(pushed.state).toBe("applied");
		// And: the model calls zgw_aside without any grant.
		const firstTurn = h.events.length;
		const settled = since(firstTurn, "held turn settled", (e) => e.type === "agent_settled");
		await command("prompt", { message: "ASIDE_PROBE open example.com" });
		await settled;
		const log = () => h.fakeModelRequests() as unknown as { kind: string; tools: string[]; last: string }[];
		// Then (a): the session offered zgw_aside to the model.
		expect(log()[0]?.tools).toContain("zgw_aside");
		// Then (b): the call was held, never refused as not allowed, and exactly one inbox decision exists.
		const ends = h.events.filter((e, i) => i >= firstTurn && e.sessionId === sessionId && e.type === "tool_execution_end");
		expect(ends).toHaveLength(1);
		expect(JSON.stringify(ends[0])).toContain("permission_pending");
		expect(JSON.stringify(ends[0])).not.toContain("agent_tool_not_allowed");
		expect(requests).toEqual([200]);
		const db = (store as unknown as { db: import("bun:sqlite").Database }).db;
		const rows = db.query<{ decision_id: string; logical_call_id: string; operation: string }, []>("SELECT decision_id, logical_call_id, operation FROM agent_tool_requests").all();
		expect(rows).toHaveLength(1);
		expect(rows[0]!.logical_call_id).toBe("agent-op:call_aside_1");
		expect(rows[0]!.operation).toBe("open_owned");
		const decision = store.getDecision(rows[0]!.decision_id)!;
		expect(decision.status).toBe("pending");
		expect(log().filter((r) => r.kind === "final")).toHaveLength(0);
		// When: the held turn has finished and the agent session stays live and idle, the owner allows through the real answer
		// route (POST /api/decisions/:id/answer); the production listener (src/main.ts useToolGranted) starts the delivery with
		// the production deliverer options. Nothing here calls deliver() by hand.
		const record = store.toolPermissions.requestByDecision(rows[0]!.decision_id)!;
		const registry = new AsideTargetRegistry();
		const deliverer = createAgentToolDeliverer({ ledger: store.toolPermissions, engine: () => command, generation: 7,
			target: (id) => sessionAsideTarget(store.asideTargets.boundCall(id), registry), action: (id) => store.toolPermissions.actionCarry(id),
			review: (id, reason) => { store.reviewAgentToolOutcome(id, reason); } });
		const service = new DecisionService(store, { liveBinding: () => undefined, sendLive: () => true, dispatchWork: async () => {}, dispatchMain: async () => {},
			reconcile: async () => {} }, () => {}, { onError: (error) => { throw error; } });
		const deliveries: Promise<unknown>[] = [];
		service.useToolPrincipal(() => OWNER);
		service.useToolGranted((id) => { deliveries.push(deliverer.deliver(id)); });
		const resumeTurn = h.events.length;
		const resumed = since(resumeTurn, "continuation settled", (e) => e.type === "agent_settled");
		// A failure below must stay this test's: the pending waiter's own timeout never surfaces in a later test.
		resumed.catch(() => undefined);
		const allowed = await service.handleHttp(new Request(`http://127.0.0.1:8700/api/decisions/${rows[0]!.decision_id}/answer`, { method: "POST",
			body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }) }));
		expect(allowed.status).toBe(200);
		expect(deliveries).toHaveLength(1);
		const invocationId = store.toolPermissions.invocationByRequest(record.id)!.id;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const outcome = await Promise.race([deliveries[0] as Promise<Awaited<ReturnType<typeof deliverer.deliver>>>,
			new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`delivery_not_settled_after_allow:${preset}`)), 60_000); })])
			.finally(() => clearTimeout(timer));
		await resumed;
		service.stop();
		// The first delivery of a real engine continuation is reported as resumed (C4), never as a duplicate.
		expect(outcome).toEqual({ state: "resumed", continuationId: expect.any(String) });
		// Then (c): the real adapter ran exactly once (no Aside CLI in the fixture home, so it reports the account as unclear)
		// and the original work answered once with that result.
		const entries = readFileSync(sessionPath, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { type: string; customType?: string });
		expect(entries.filter((e) => e.type === "custom" && e.customType === "agent_tool_started")).toHaveLength(1);
		expect(entries.filter((e) => e.type === "custom" && e.customType === "agent_tool_resume")).toHaveLength(1);
		expect(store.toolPermissions.invocation(invocationId)!.state).toBe("succeeded");
		const finals = log().filter((r) => r.kind === "final");
		expect(finals).toHaveLength(1);
		expect(finals[0]!.last).toContain("target_identity_unclear");
		// And: delivering again never runs the call again.
		const repeat = await deliverer.deliver(invocationId);
		// Only a true repeat of the same continuation is a duplicate.
		expect(repeat).toEqual({ state: "duplicate", continuationId: outcome.state === "resumed" ? outcome.continuationId : "" });
		const again = readFileSync(sessionPath, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { type: string; customType?: string });
		expect(again.filter((e) => e.type === "custom" && e.customType === "agent_tool_started")).toHaveLength(1);
		Object.assign(evidence, { pushed, toolsOffered: log()[0]?.tools, heldResult: "permission_pending", requestStatuses: requests, decisions: rows.length,
			logicalCallId: rows[0]!.logical_call_id, outcome, repeat, toolRuns: 1, finals: finals.length, finalResult: finals[0]!.last.slice(0, 300) });
	} finally {
		await h.stop();
		await gateway.stop(true);
		store.close();
		const out = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR;
		if (out) {
			mkdirSync(out, { recursive: true });
			writeFileSync(join(out, preset === "full-access" ? "aside-hold-contract.json" : `aside-hold-contract-${preset}.json`), `${JSON.stringify({ test: "test/contract/agent-tool-aside-hold.contract.test.ts",
				engine: `${SOURCE.replace(homedir(), "~")} (APFS clone, agent-tool-authority patch applied)`, model: "local scripted HTTP fixture (no paid or subscription model)", evidence }, null, 2)}\n`);
		}
		renameSync(temp, join(homedir(), ".Trash", `${basename(temp)}-${crypto.randomUUID()}`));
	}
}, 300_000);

test("D4/C1: the bridge lists tabs for the picker, the gateway binds one, and the granted read runs on that tab; a zero-grant managed agent gets no write instruction", async () => {
	const temp = mkdtempSync(join(tmpdir(), "agent-tool-aside-bind-"));
	const store = new Store(join(temp, "store"));
	const bindings = new AgentToolBindings();
	let api: AgentToolInternalApi | null = null;
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/api/profile") return Response.json({ nickname: "N", agentName: "A" });
		if (AgentToolInternalApi.route(path)) return api ? api.handle(request, true) : new Response("not ready", { status: 503 });
		if (path === `/internal/agent/${AGENT}`) return Response.json(agentDefinition());
		return new Response("not found", { status: 404 });
	} });
	const evidence: Record<string, unknown> = {};
	const h = await startHarness({ workUrl: `http://127.0.0.1:${gateway.port}`, omoBin: join(buildCandidate(temp), "node_modules/.bin/omo"),
		modelFixture: join(REPO, "test/fixtures/agent-tool-aside-model.ts"), extensions: [join(REPO, "host/omo-bridge/agent-control.ts")] });
	try {
		api = new AgentToolInternalApi({ store, resolver: bindings.resolver, omoToken: h.token, changed: () => {}, policy: enginePolicy });
		// Given: a fake official CLI in the bridge and engine home (~/.local/bin/aside): one open tab under account u0.
		const bin = join(dirname(h.home), "home", ".local", "bin");
		mkdirSync(bin, { recursive: true });
		const status = join(bin, "status.txt");
		writeFileSync(status, "* u0  fixture  signed in  profiles: Profile 0\n");
		writeFileSync(join(bin, "aside"), `#!/bin/sh\nif [ "$1 $2" = "account status" ]; then cat "${status}"; exit 0; fi\n` +
			`if [ "$1" = "repl" ]; then echo 'ZGW_ASIDE_TABS [{"targetId":"T1","url":"https://example.com/a?q=1","title":"Example A"}]'; exit 0; fi\nexit 9\n`);
		chmodSync(join(bin, "aside"), 0o755);
		store.createConversation(CONV, "agent", AGENT);
		store.toolPermissions.startManaged(AGENT);
		store.appendEvent(CONV, "message.user", { text: "ASIDE_READ" });
		const knowledge = join(h.home, "agents", AGENT, "knowledge");
		mkdirSync(join(knowledge, "source"), { recursive: true });
		const sessionPath = join(h.sessionDir, "aside-bind.jsonl");
		const opened = await h.omo.command<{ sessionId: string; state: { sessionId: string } }>("open_session", { sessionPath, cwd: knowledge, kind: "interactive",
			promptSurface: "app", permissionPreset: "full-access", retain_on_disconnect: true, context: { zgw_conv: CONV, zgw_role: "agent", zgw_agent: AGENT } });
		const sessionId = opened.sessionId;
		const command = (type: string, params: Record<string, unknown>) => h.omo.command(type, { ...params, sessionId });
		const since = (from: number, label: string, pred: (e: OmoEvent) => boolean) =>
			h.waitForEvent(label, (e) => h.events.indexOf(e) >= from && e.sessionId === sessionId && pred(e), 90_000);
		const issued = bindings.bind({ role: "agent", agentId: AGENT, convId: CONV, convEpoch: 1, lifecycleEpoch: store.toolPermissions.policyGrants(AGENT).view.lifecycleEpoch,
			sessionPath, durableSessionId: opened.state.sessionId }, () => true);
		await command("extension_request", { name: "zgw.agent_tool_bind", data: { secret: issued.secret, identity: issued.identity } });
		expect((await pushSessionPolicy({ ledger: store.toolPermissions, engine: engineCommands(command) }, { agentId: AGENT, durableSessionId: opened.state.sessionId })).state).toBe("applied");
		// When: the model asks to read a tab without naming one; the call is held.
		const first = h.events.length;
		const settled = since(first, "held read settled", (e) => e.type === "agent_settled");
		await command("prompt", { message: "ASIDE_READ the page I have open" });
		await settled;
		const log = () => h.fakeModelRequests() as unknown as { kind: string; daily: boolean; systemSeen: boolean; last: string }[];
		// Then (C1): the zero-grant managed agent's system prompt carried the role but no daily-note write instruction.
		expect(log()[0]?.systemSeen).toBe(true);
		expect(log()[0]?.daily).toBe(false);
		const db = (store as unknown as { db: import("bun:sqlite").Database }).db;
		const rows = db.query<{ decision_id: string; args_json: string }, []>("SELECT decision_id, args_json FROM agent_tool_requests").all();
		expect(rows).toHaveLength(1);
		const decisionId = rows[0]!.decision_id;
		// When: the owner opens the picker; the gateway asks the real bridge, which runs the CLI listing.
		const registry = new AsideTargetRegistry();
		const deps = { clients: { principal: () => OWNER }, decisions: store.asideTargets, registry, candidates: new AsideCandidates(), host: "local",
			gatewayOrigins: [`http://127.0.0.1:${gateway.port}`], view: (decision: unknown) => decision, changed: () => {},
			tabs: bridgeTabPort((type, params) => h.omo.command(type, params)) };
		const ctx = { trusted: true, device: null };
		const listed = await asideTargetHttp(new Request(`http://127.0.0.1:8700/api/decisions/${decisionId}/aside-targets`), ctx, deps);
		expect(listed.status).toBe(200);
		const { candidates } = await listed.json() as { candidates: { id: string; url: string; title: string }[] };
		expect(candidates.map((c) => [c.url, c.title])).toEqual([["https://example.com/a", "Example A"]]);
		const bound = await asideTargetHttp(new Request(`http://127.0.0.1:8700/api/decisions/${decisionId}/aside-target`, { method: "POST",
			body: JSON.stringify({ candidateId: candidates[0]!.id, expectedRevision: store.getDecision(decisionId)!.revision }) }), ctx, deps);
		expect(bound.status).toBe(200);
		// And: the owner allows the re-proposed card; the CLI account is no longer confirmable when the call runs.
		const record = store.toolPermissions.requestByDecision(decisionId)!;
		const answered = store.answerAgentToolDecision(decisionId, { expectedRevision: store.getDecision(decisionId)!.revision, submissionId: crypto.randomUUID(),
			mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }, OWNER);
		writeFileSync(status, "");
		const deliverer = createAgentToolDeliverer({ ledger: store.toolPermissions, engine: () => command, generation: 9,
			target: (invocationId) => sessionAsideTarget(store.asideTargets.boundCall(invocationId), registry) });
		const resumeTurn = h.events.length;
		const resumed = since(resumeTurn, "bound read settled", (e) => e.type === "agent_settled");
		const outcome = await deliverer.deliver(answered.result!.invocationId!);
		await resumed;
		// Then (D4): the session adapter got the owner-bound handle (not invalid_input: no handle; not unknown_target: not adopted)
		// and reached the account check on that exact tab, which it refuses as account_changed. The stored args never changed.
		expect(outcome.state).toBe("resumed");
		const finals = log().filter((r) => r.kind === "final");
		expect(finals).toHaveLength(1);
		expect(finals[0]!.last).toContain("account_changed");
		expect(finals[0]!.last).not.toContain("invalid_input");
		expect(finals[0]!.last).not.toContain("unknown_target");
		expect(db.query<{ args_json: string }, []>("SELECT args_json FROM agent_tool_requests").get()!.args_json).toBe(rows[0]!.args_json);
		expect(JSON.parse(rows[0]!.args_json)).toEqual({ operation: "read" });
		Object.assign(evidence, { c1DailyInstruction: log()[0]?.daily, candidates: candidates.length, bindStatus: bound.status, outcome,
			finalResult: finals[0]!.last.slice(0, 400), argsUnchanged: true });
	} finally {
		await h.stop();
		await gateway.stop(true);
		store.close();
		const out = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR;
		if (out) {
			mkdirSync(out, { recursive: true });
			writeFileSync(join(out, "aside-bind-contract.json"), `${JSON.stringify({ test: "test/contract/agent-tool-aside-hold.contract.test.ts (D4/C1)",
				engine: `${SOURCE.replace(homedir(), "~")} (APFS clone, agent-tool-authority patch applied)`, model: "local scripted HTTP fixture (no paid or subscription model)",
				aside: "fake CLI script in the fixture home (no real browser)", evidence }, null, 2)}\n`);
		}
		renameSync(temp, join(homedir(), ".Trash", `${basename(temp)}-${crypto.randomUUID()}`));
	}
}, 300_000);

/** A fake official CLI (`aside account status` and a persistent `aside repl`): one work tab whose first element is a button; clicks are logged. */
function fakeAsideCli(bin: string): string {
	mkdirSync(bin, { recursive: true });
	const clicks = join(bin, "clicks.log");
	const reads = join(bin, "reads.log");
	writeFileSync(join(bin, "repl.ts"), `import { appendFileSync } from "node:fs";
const [cmd, sub] = process.argv.slice(2);
if (cmd === "account" && sub === "status") { console.log("* u0  fixture  signed in  profiles: Profile 0"); process.exit(0); }
if (cmd !== "repl") process.exit(9);
const tabs = new Map();
for await (const line of console) {
	const b64 = /Buffer\\.from\\("([^"]+)", "base64"\\)/.exec(line)?.[1];
	if (!b64) continue;
	const code = Buffer.from(b64, "base64").toString("utf8");
	const seq = /"ZGW_ASIDE_END " \\+ (\\d+)/.exec(code)?.[1];
	const A = JSON.parse(/const A = (.*);\\n/.exec(code)?.[1] ?? "{}");
	const seen = { targetId: A.targetId ?? null, url: tabs.get(A.targetId) ?? "" };
	let out = {};
	if (code.includes("await openTab(A.url)")) { tabs.set("T9", A.url); out = { opened: { targetId: "T9", url: A.url } }; }
	else if (code.includes("el.click()")) { appendFileSync(${JSON.stringify(clicks)}, JSON.stringify({ targetId: A.targetId, index: A.index }) + "\\n"); out = { pre: seen, acted: true, post: seen }; }
	else if (code.includes("mainDocument(p, A.limit)")) { appendFileSync(${JSON.stringify(reads)}, JSON.stringify({ targetId: A.targetId }) + "\\n"); out = { pre: seen, post: seen, doc: { title: "Fixture", text: "hello", textLength: 5, frames: 0,
		items: [{ ref: "e0", tag: "button", role: "", name: "Post" }] } }; }
	else if (code.includes("closeTab(p)")) { tabs.delete(A.targetId); out = { pre: seen, closed: true }; }
	console.log("ZGW_ASIDE_RESULT " + JSON.stringify(out));
	console.log("ZGW_ASIDE_END " + seq);
}
`);
	writeFileSync(join(bin, "aside"), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, "repl.ts")}" "$@"\n`);
	chmodSync(join(bin, "aside"), 0o755);
	return clicks;
}

// "ledger": the allow is answered in the store and delivered by hand. "answer-route" (294 item 15 live defect): the owner allows
// through POST /api/decisions/:id/answer and the production listener delivers with the src/main.ts deliverer options, including
// the gateway target registry, which never holds the agent's own work tab.
for (const wiring of ["ledger", "answer-route"] as const) test(`C8 (${wiring}): a click on a granted owned tab opens one agent_tool_action card; the owner's allow issues a ledger ticket the start consumes; the click runs once and the work continues once`, async () => {
	const temp = mkdtempSync(join(tmpdir(), "agent-tool-aside-act-"));
	const store = new Store(join(temp, "store"));
	const bindings = new AgentToolBindings();
	let api: AgentToolInternalApi | null = null;
	const actionStatuses: number[] = [];
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/api/profile") return Response.json({ nickname: "N", agentName: "A" });
		if (AgentToolInternalApi.route(path)) {
			if (!api) return new Response("not ready", { status: 503 });
			const response = await api.handle(request, true);
			if (path === "/internal/agent-tools/action") actionStatuses.push(response.status);
			return response;
		}
		if (path === `/internal/agent/${AGENT}`) return Response.json(agentDefinition());
		return new Response("not found", { status: 404 });
	} });
	const evidence: Record<string, unknown> = {};
	const h = await startHarness({ workUrl: `http://127.0.0.1:${gateway.port}`, omoBin: join(buildCandidate(temp), "node_modules/.bin/omo"),
		modelFixture: join(REPO, "test/fixtures/agent-tool-aside-model.ts"), extensions: [join(REPO, "host/omo-bridge/agent-control.ts")] });
	try {
		api = new AgentToolInternalApi({ store, resolver: bindings.resolver, omoToken: h.token, changed: () => {}, policy: enginePolicy });
		const clicks = fakeAsideCli(join(dirname(h.home), "home", ".local", "bin"));
		const clickCount = () => { try { return readFileSync(clicks, "utf8").trim().split("\n").filter(Boolean).length; } catch { return 0; } };
		// Given: a managed agent that already holds Aside grants for open_owned, read and click (the tool grants C7 needs first).
		store.createConversation(CONV, "agent", AGENT);
		store.toolPermissions.startManaged(AGENT);
		store.appendEvent(CONV, "message.user", { text: "ASIDE_ACT" });
		for (const operation of ["open_owned", "read", "click"]) {
			const { toolKey, operation: catalog } = heldToolRequest({ name: "zgw_aside", parameters: ASIDE_PARAMETERS, sourceKind: "extension" }, { operation });
			const req = store.createAgentToolRequest({ agentId: AGENT, convId: CONV, originInputSeq: 1, originKind: "user", durableSessionId: "seed", logicalCallId: `seed-${operation}`,
				sourceToolCallId: `seed-${operation}`, toolKey, operation: catalog, args: { operation }, scope: null });
			store.answerAgentToolDecision(req.decisionId, { expectedRevision: store.getDecision(req.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: req.proposalDigest } } }, OWNER);
		}
		const knowledge = join(h.home, "agents", AGENT, "knowledge");
		mkdirSync(join(knowledge, "source"), { recursive: true });
		const sessionPath = join(h.sessionDir, "aside-act.jsonl");
		const opened = await h.omo.command<{ sessionId: string; state: { sessionId: string } }>("open_session", { sessionPath, cwd: knowledge, kind: "interactive",
			promptSurface: "app", permissionPreset: "full-access", retain_on_disconnect: true, context: { zgw_conv: CONV, zgw_role: "agent", zgw_agent: AGENT } });
		const sessionId = opened.sessionId;
		const command = (type: string, params: Record<string, unknown>) => h.omo.command(type, { ...params, sessionId });
		const since = (from: number, label: string, pred: (e: OmoEvent) => boolean) =>
			h.waitForEvent(label, (e) => h.events.indexOf(e) >= from && e.sessionId === sessionId && pred(e), 90_000);
		const issued = bindings.bind({ role: "agent", agentId: AGENT, convId: CONV, convEpoch: 1, lifecycleEpoch: store.toolPermissions.policyGrants(AGENT).view.lifecycleEpoch,
			sessionPath, durableSessionId: opened.state.sessionId }, () => true);
		await command("extension_request", { name: "zgw.agent_tool_bind", data: { secret: issued.secret, identity: issued.identity } });
		expect((await pushSessionPolicy({ ledger: store.toolPermissions, engine: engineCommands(command) }, { agentId: AGENT, durableSessionId: opened.state.sessionId })).state).toBe("applied");
		// When: the model opens a work tab, reads it and clicks its button.
		const first = h.events.length;
		const settled = since(first, "act turn settled", (e) => e.type === "agent_settled");
		await command("prompt", { message: "ASIDE_ACT click the post button" });
		await settled;
		const log = () => h.fakeModelRequests() as unknown as { kind: string; last: string }[];
		const ends = h.events.filter((e, i) => i >= first && e.sessionId === sessionId && e.type === "tool_execution_end");
		// Then: open and read ran; the click did not run but opened exactly one agent_tool_action card naming the element.
		expect(ends).toHaveLength(3);
		expect(JSON.stringify(ends[2])).toContain("action_confirmation_pending");
		expect(clickCount()).toBe(0);
		expect(actionStatuses).toEqual([200]);
		const db = (store as unknown as { db: import("bun:sqlite").Database }).db;
		const rows = db.query<{ decision_id: string; logical_call_id: string; operation: string; scope_json: string }, []>(
			"SELECT decision_id, logical_call_id, operation, scope_json FROM agent_tool_requests WHERE logical_call_id LIKE 'agent-action:%'").all();
		expect(rows).toHaveLength(1);
		expect(rows[0]!.logical_call_id).toBe("agent-action:call_act_3");
		expect(rows[0]!.operation).toBe("click");
		expect(store.toolPermissions.purpose(rows[0]!.decision_id)).toBe("agent_tool_action");
		const decision = store.getDecision(rows[0]!.decision_id)!;
		expect(decision.status).toBe("pending");
		expect((decision.payload as { scope: Record<string, unknown> }).scope).toMatchObject({ targetLabel: "https://example.com", element: "button \"Post\"" });
		const record = store.toolPermissions.requestByDecision(rows[0]!.decision_id)!;
		// When: the owner allows the action; the production deliverer runs the recorded operation.
		const registry = new AsideTargetRegistry();
		const deliverer = createAgentToolDeliverer({ ledger: store.toolPermissions, engine: () => command, generation: 11,
			...(wiring === "answer-route" ? { target: (id: string) => sessionAsideTarget(store.asideTargets.boundCall(id), registry) } : {}),
			action: (id) => store.toolPermissions.actionCarry(id), review: (id, reason) => { store.reviewAgentToolOutcome(id, reason); } });
		const resumeTurn = h.events.length;
		const resumed = since(resumeTurn, "action continuation settled", (e) => e.type === "agent_settled");
		resumed.catch(() => undefined);
		let invocationId: string;
		let outcome: Awaited<ReturnType<typeof deliverer.deliver>>;
		const ticketOf = () => db.query<{ state: string; invocation_id: string | null }, [string]>(
			"SELECT t.state, t.invocation_id FROM agent_tool_action_tickets t JOIN agent_tool_invocations i ON i.action_ticket_id = t.id WHERE i.id = ?").get(invocationId);
		if (wiring === "ledger") {
			const answered = store.answerAgentToolDecision(rows[0]!.decision_id, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }, OWNER);
			invocationId = answered.result!.invocationId!;
			expect(ticketOf()).toEqual({ state: "unused", invocation_id: null });
			outcome = await deliverer.deliver(invocationId);
		} else {
			const service = new DecisionService(store, { liveBinding: () => undefined, sendLive: () => true, dispatchWork: async () => {}, dispatchMain: async () => {},
				reconcile: async () => {} }, () => {}, { onError: (error) => { throw error; } });
			const deliveries: Promise<Awaited<ReturnType<typeof deliverer.deliver>>>[] = [];
			service.useToolPrincipal(() => OWNER);
			service.useToolGranted((id) => { deliveries.push(deliverer.deliver(id)); });
			const allowed = await service.handleHttp(new Request(`http://127.0.0.1:8700/api/decisions/${rows[0]!.decision_id}/answer`, { method: "POST",
				body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer",
					response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }) }));
			expect(allowed.status).toBe(200);
			expect(deliveries).toHaveLength(1);
			invocationId = store.toolPermissions.invocationByRequest(record.id)!.id;
			outcome = await deliveries[0]!;
			service.stop();
		}
		await resumed;
		// Then: the start consumed the ticket, the click ran exactly once on the work tab, and the original work answered once.
		expect(outcome).toEqual({ state: "resumed", continuationId: expect.any(String) });
		expect(ticketOf()).toEqual({ state: "consumed", invocation_id: invocationId });
		expect(clickCount()).toBe(1);
		expect(store.toolPermissions.invocation(invocationId)!.state).toBe("succeeded");
		const finals = log().filter((r) => r.kind === "final");
		expect(finals).toHaveLength(1);
		expect(finals[0]!.last).toContain("acted");
		// And: delivering again, or the engine asked to execute the operation again, never clicks again.
		const repeat = await deliverer.deliver(invocationId);
		expect(repeat.state).toBe("duplicate");
		expect(await command("zgw.agent_tool_execute", { operationId: "agent-action:call_act_3" })).toMatchObject({ executed: false });
		expect(clickCount()).toBe(1);
		const entries = readFileSync(sessionPath, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { type: string; customType?: string; data?: { operationId?: string } });
		expect(entries.filter((e) => e.customType === "agent_tool_started" && e.data?.operationId === "agent-action:call_act_3")).toHaveLength(1);
		expect(store.toolPermissions.readyInvocations(CONV).includes(invocationId)).toBe(false);
		Object.assign(evidence, { cardScope: (decision.payload as { scope: unknown }).scope, actionStatuses, clicksBeforeAllow: 0, outcome, ticket: ticketOf(), clicks: clickCount(),
			repeat: repeat.state, finals: finals.length, finalResult: finals[0]!.last.slice(0, 300) });
	} finally {
		await h.stop();
		await gateway.stop(true);
		store.close();
		const out = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR;
		if (out) {
			mkdirSync(out, { recursive: true });
			writeFileSync(join(out, wiring === "ledger" ? "aside-action-contract.json" : "aside-action-answer-route-contract.json"), `${JSON.stringify({ test: `test/contract/agent-tool-aside-hold.contract.test.ts (C8 action, ${wiring})`,
				engine: `${SOURCE.replace(homedir(), "~")} (APFS clone, agent-tool-authority patch applied)`, model: "local scripted HTTP fixture (no paid or subscription model)",
				aside: "fake CLI script in the fixture home (no real browser)", evidence }, null, 2)}\n`);
		}
		renameSync(temp, join(homedir(), ".Trash", `${basename(temp)}-${crypto.randomUUID()}`));
	}
}, 300_000);

test("C1/C7: with only open_owned granted, the agent's read of its work tab is held as one new card (not refused); after the owner's allow it runs once and the work continues once", async () => {
	const temp = mkdtempSync(join(tmpdir(), "agent-tool-aside-grow-"));
	const store = new Store(join(temp, "store"));
	const bindings = new AgentToolBindings();
	let api: AgentToolInternalApi | null = null;
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/api/profile") return Response.json({ nickname: "N", agentName: "A" });
		if (AgentToolInternalApi.route(path)) return api ? api.handle(request, true) : new Response("not ready", { status: 503 });
		if (path === `/internal/agent/${AGENT}`) return Response.json(agentDefinition());
		return new Response("not found", { status: 404 });
	} });
	const evidence: Record<string, unknown> = {};
	const h = await startHarness({ workUrl: `http://127.0.0.1:${gateway.port}`, omoBin: join(buildCandidate(temp), "node_modules/.bin/omo"),
		modelFixture: join(REPO, "test/fixtures/agent-tool-aside-model.ts"), extensions: [join(REPO, "host/omo-bridge/agent-control.ts")] });
	try {
		api = new AgentToolInternalApi({ store, resolver: bindings.resolver, omoToken: h.token, changed: () => {}, policy: enginePolicy });
		const bin = join(dirname(h.home), "home", ".local", "bin");
		fakeAsideCli(bin);
		const reads = () => { try { return readFileSync(join(bin, "reads.log"), "utf8").trim().split("\n").filter(Boolean).length; } catch { return 0; } };
		store.createConversation(CONV, "agent", AGENT);
		store.toolPermissions.startManaged(AGENT);
		store.appendEvent(CONV, "message.user", { text: "ASIDE_GROW" });
		const knowledge = join(h.home, "agents", AGENT, "knowledge");
		mkdirSync(join(knowledge, "source"), { recursive: true });
		const sessionPath = join(h.sessionDir, "aside-grow.jsonl");
		const opened = await h.omo.command<{ sessionId: string; state: { sessionId: string } }>("open_session", { sessionPath, cwd: knowledge, kind: "interactive",
			promptSurface: "app", permissionPreset: agentSessionPreset("read-only", store.toolPermissions.mode(AGENT)), retain_on_disconnect: true,
			context: { zgw_conv: CONV, zgw_role: "agent", zgw_agent: AGENT } });
		const sessionId = opened.sessionId;
		const command = (type: string, params: Record<string, unknown>) => h.omo.command(type, { ...params, sessionId });
		const since = (from: number, label: string, pred: (e: OmoEvent) => boolean) =>
			h.waitForEvent(label, (e) => h.events.indexOf(e) >= from && e.sessionId === sessionId && pred(e), 90_000);
		const issued = bindings.bind({ role: "agent", agentId: AGENT, convId: CONV, convEpoch: 1, lifecycleEpoch: store.toolPermissions.policyGrants(AGENT).view.lifecycleEpoch,
			sessionPath, durableSessionId: opened.state.sessionId }, () => true);
		await command("extension_request", { name: "zgw.agent_tool_bind", data: { secret: issued.secret, identity: issued.identity } });
		expect((await pushSessionPolicy({ ledger: store.toolPermissions, engine: engineCommands(command) }, { agentId: AGENT, durableSessionId: opened.state.sessionId })).state).toBe("applied");
		// The production listener and deliverer behind the real answer route (src/main.ts).
		const registry = new AsideTargetRegistry();
		const deliverer = createAgentToolDeliverer({ ledger: store.toolPermissions, engine: () => command, generation: 21,
			target: (id) => sessionAsideTarget(store.asideTargets.boundCall(id), registry), action: (id) => store.toolPermissions.actionCarry(id),
			review: (id, reason) => { store.reviewAgentToolOutcome(id, reason); } });
		const service = new DecisionService(store, { liveBinding: () => undefined, sendLive: () => true, dispatchWork: async () => {}, dispatchMain: async () => {},
			reconcile: async () => {} }, () => {}, { onError: (error) => { throw error; } });
		const deliveries: Promise<unknown>[] = [];
		service.useToolPrincipal(() => OWNER);
		service.useToolGranted((id) => { deliveries.push(deliverer.deliver(id)); });
		const db = (store as unknown as { db: import("bun:sqlite").Database }).db;
		const cards = () => db.query<{ decision_id: string; operation: string; logical_call_id: string; scope_json: string }, []>(
			"SELECT decision_id, operation, logical_call_id, scope_json FROM agent_tool_requests ORDER BY rowid").all();
		const allow = async (decisionId: string) => {
			const record = store.toolPermissions.requestByDecision(decisionId)!;
			const before = deliveries.length;
			const response = await service.handleHttp(new Request(`http://127.0.0.1:8700/api/decisions/${decisionId}/answer`, { method: "POST",
				body: JSON.stringify({ expectedRevision: store.getDecision(decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
					response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }) }));
			expect(response.status).toBe(200);
			expect(deliveries).toHaveLength(before + 1);
			return deliveries[before] as Promise<{ state: string }>;
		};
		const log = () => h.fakeModelRequests() as unknown as { kind: string; last: string }[];
		// Given: the ungranted open_owned is held by the engine as the first card.
		const first = h.events.length;
		const held = since(first, "grow turn settled", (e) => e.type === "agent_settled");
		await command("prompt", { message: "ASIDE_GROW open a work tab and read it" });
		await held;
		expect(cards().map((row) => [row.operation, row.logical_call_id])).toEqual([["open_owned", "agent-op:call_grow_1"]]);
		// When: the owner allows it; the tab opens and the agent then reads it, which the open_owned grant does not name.
		const afterOpen = h.events.length;
		const readHeld = since(afterOpen, "read call settled", (e) => e.type === "agent_settled");
		expect((await allow(cards()[0]!.decision_id)).state).toBe("resumed");
		await readHeld;
		// Then: the read is held as exactly one new card naming the session's own work tab; nothing was read and nothing refused.
		const rows = cards();
		expect(rows.map((row) => [row.operation, row.logical_call_id])).toEqual([["open_owned", "agent-op:call_grow_1"], ["read", "agent-op:call_grow_2"]]);
		expect(JSON.parse(rows[1]!.scope_json)).toMatchObject({ kind: "owned_target", targetLabel: "https://example.com" });
		expect(store.getDecision(rows[1]!.decision_id)!.status).toBe("pending");
		expect(reads()).toBe(0);
		const pendingEnds = h.events.filter((e, i) => i >= afterOpen && e.sessionId === sessionId && e.type === "tool_execution_end");
		expect(JSON.stringify(pendingEnds)).toContain("permission_pending");
		expect(JSON.stringify(pendingEnds)).not.toContain("permission_denied");
		// When: the owner allows the read.
		const afterRead = h.events.length;
		const done = since(afterRead, "read continuation settled", (e) => e.type === "agent_settled");
		const outcome = await allow(rows[1]!.decision_id);
		await done;
		// Then: the read ran exactly once on the work tab and the work answered once with its snapshot.
		expect(outcome.state).toBe("resumed");
		expect(reads()).toBe(1);
		const finals = log().filter((r) => r.kind === "final");
		expect(finals).toHaveLength(1);
		expect(finals[0]!.last).toContain("snapshotRevision");
		expect(store.toolPermissions.grants(AGENT).filter((grant) => grant.state === "active").map((grant) => grant.operations)).toEqual([["open_owned"], ["read"]]);
		expect(cards()).toHaveLength(2);
		const entries = readFileSync(sessionPath, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { customType?: string; data?: { operationId?: string } });
		expect(entries.filter((e) => e.customType === "agent_tool_started" && e.data?.operationId === "agent-op:call_grow_2")).toHaveLength(1);
		service.stop();
		Object.assign(evidence, { cards: rows.map((row) => ({ operation: row.operation, logicalCallId: row.logical_call_id, scope: JSON.parse(row.scope_json) })),
			readsBeforeAllow: 0, outcome, reads: reads(), finals: finals.length, finalResult: finals[0]!.last.slice(0, 300) });
	} finally {
		await h.stop();
		await gateway.stop(true);
		store.close();
		const out = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR;
		if (out) {
			mkdirSync(out, { recursive: true });
			writeFileSync(join(out, "aside-grow-contract.json"), `${JSON.stringify({ test: "test/contract/agent-tool-aside-hold.contract.test.ts (C1/C7 grow)",
				engine: `${SOURCE.replace(homedir(), "~")} (APFS clone, manifest patches applied)`, model: "local scripted HTTP fixture (no paid or subscription model)",
				aside: "fake CLI script in the fixture home (no real browser)", evidence }, null, 2)}\n`);
		}
		renameSync(temp, join(homedir(), ".Trash", `${basename(temp)}-${crypto.randomUUID()}`));
	}
}, 300_000);
