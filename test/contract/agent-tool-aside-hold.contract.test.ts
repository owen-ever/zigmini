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
import { heldToolRequest } from "../../src/agent/tool-catalog.ts";
import { ASIDE_PARAMETERS } from "../../host/omo-bridge/agent-aside-tool.ts";
import { definition as agentDefinition } from "../fixtures/agent-control.ts";
import { startHarness } from "./harness.ts";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";

const REPO = new URL("../../", import.meta.url).pathname;
const SOURCE = process.env.AGENT_TOOL_ENGINE_SOURCE ?? join(homedir(), ".zigmini/omo/5.1.51-zgw.8");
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
		ownerInput(store, "ASIDE_PROBE", "input-aside-probe");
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
		await command("prompt", { message: "ASIDE_PROBE open example.com", clientInputId: "input-aside-probe" });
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
		const deliverer = createAgentToolDeliverer({ ledger: store.toolPermissions, engine: () => command, generation: 7,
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
		// Tool unit: the one allow of an open_owned card gave the whole Aside tool (every operation).
		expect(store.toolPermissions.grants(AGENT).filter((grant) => grant.state === "active").map((grant) => grant.operations))
			.toEqual([["click", "close", "fill", "list", "navigate", "open_owned", "read", "view"]]);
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

/**
 * A fake official CLI (`aside account status` and a persistent `aside repl`). Open tabs start as `tabs`; a work tab the
 * agent opens is T9. Every tab's first element is a button; reads and clicks are logged.
 */
function fakeAsideCli(bin: string, tabs: Record<string, string> = {}): { clicks: string; reads: string } {
	mkdirSync(bin, { recursive: true });
	const clicks = join(bin, "clicks.log");
	const reads = join(bin, "reads.log");
	writeFileSync(join(bin, "repl.ts"), `import { appendFileSync } from "node:fs";
const [cmd, sub] = process.argv.slice(2);
if (cmd === "account" && sub === "status") { console.log("* u0  fixture  signed in  profiles: Profile 0"); process.exit(0); }
if (cmd !== "repl") process.exit(9);
const tabs = new Map(Object.entries(${JSON.stringify(tabs)}));
for await (const line of console) {
	const b64 = /Buffer\\.from\\("([^"]+)", "base64"\\)/.exec(line)?.[1];
	if (!b64) continue;
	const code = Buffer.from(b64, "base64").toString("utf8");
	const seq = /"ZGW_ASIDE_END " \\+ (\\d+)/.exec(code)?.[1];
	const A = JSON.parse(/const A = (.*);\\n/.exec(code)?.[1] ?? "{}");
	const seen = { targetId: A.targetId ?? null, url: tabs.get(A.targetId) ?? "" };
	let out = {};
	if (code.includes("done({ tabs:")) { out = { tabs: [...tabs].map(([targetId, url]) => ({ targetId, url, title: targetId === "T1" ? "Example A" : "Other" })) }; }
	else if (code.includes("await openTab(A.url)")) { tabs.set("T9", A.url); out = { opened: { targetId: "T9", url: A.url } }; }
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
	return { clicks, reads };
}

const lines = (path: string) => { try { return readFileSync(path, "utf8").trim().split("\n").filter(Boolean); } catch { return []; } };

/** One live managed agent session behind a real gateway API, with the fake CLI; the scenario runs inside. */
async function asideWorld(name: string, tabs: Record<string, string>, scenario: (w: {
	store: Store; command: (type: string, params: Record<string, unknown>) => Promise<unknown>; sessionId: string; sessionPath: string;
	since: (from: number, label: string, pred: (e: OmoEvent) => boolean) => Promise<OmoEvent>; events: () => OmoEvent[];
	log: () => { kind: string; last: string }[]; cli: { clicks: string; reads: string }; requests: string[]; evidence: Record<string, unknown>;
}) => Promise<void>, seed: (store: Store) => void): Promise<void> {
	const temp = mkdtempSync(join(tmpdir(), `agent-tool-aside-${name}-`));
	const store = new Store(join(temp, "store"));
	const bindings = new AgentToolBindings();
	let api: AgentToolInternalApi | null = null;
	const requests: string[] = [];
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/api/profile") return Response.json({ nickname: "N", agentName: "A" });
		if (AgentToolInternalApi.route(path)) {
			if (!api) return new Response("not ready", { status: 503 });
			requests.push(path);
			return api.handle(request, true);
		}
		if (path === `/internal/agent/${AGENT}`) return Response.json(agentDefinition());
		return new Response("not found", { status: 404 });
	} });
	const evidence: Record<string, unknown> = {};
	const h = await startHarness({ workUrl: `http://127.0.0.1:${gateway.port}`, omoBin: join(buildCandidate(temp), "node_modules/.bin/omo"),
		modelFixture: join(REPO, "test/fixtures/agent-tool-aside-model.ts"), extensions: [join(REPO, "host/omo-bridge/agent-control.ts")] });
	try {
		api = new AgentToolInternalApi({ store, resolver: bindings.resolver, omoToken: h.token, changed: () => {}, policy: enginePolicy });
		const cli = fakeAsideCli(join(dirname(h.home), "home", ".local", "bin"), tabs);
		store.createConversation(CONV, "agent", AGENT);
		store.toolPermissions.startManaged(AGENT);
		seed(store);
		const knowledge = join(h.home, "agents", AGENT, "knowledge");
		mkdirSync(join(knowledge, "source"), { recursive: true });
		const sessionPath = join(h.sessionDir, `aside-${name}.jsonl`);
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
		await scenario({ store, command, sessionId, sessionPath, since, events: () => h.events, log: () => h.fakeModelRequests() as unknown as { kind: string; last: string }[],
			cli, requests, evidence });
	} finally {
		await h.stop();
		await gateway.stop(true);
		store.close();
		const out = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR;
		if (out) {
			mkdirSync(out, { recursive: true });
			writeFileSync(join(out, `aside-${name}-contract.json`), `${JSON.stringify({ test: `test/contract/agent-tool-aside-hold.contract.test.ts (${name})`,
				engine: `${SOURCE.replace(homedir(), "~")} (APFS clone, manifest patches applied)`, model: "local scripted HTTP fixture (no paid or subscription model)",
				aside: "fake CLI script in the fixture home (no real browser)", evidence }, null, 2)}\n`);
		}
		renameSync(temp, join(homedir(), ".Trash", `${basename(temp)}-${crypto.randomUUID()}`));
	}
}

/** The owner allows one zgw_aside card of `operation` (seed), as an inbox allow would. */
function allowAsideCard(store: Store, operation: string): void {
	const { toolKey, operation: catalog } = heldToolRequest({ name: "zgw_aside", parameters: ASIDE_PARAMETERS, sourceKind: "extension" }, { operation });
	const req = store.createAgentToolRequest({ agentId: AGENT, convId: CONV, originInputSeq: 1, originKind: "user", durableSessionId: "seed", logicalCallId: `seed-${operation}`,
		sourceToolCallId: `seed-${operation}`, toolKey, operation: catalog, args: { operation }, scope: null });
	store.answerAgentToolDecision(req.decisionId, { expectedRevision: store.getDecision(req.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
		response: { toolGrant: { choice: "allow", proposalDigest: req.proposalDigest } } }, OWNER);
}

/**
 * An owner message as Hub.prompt records it before the RPC write (message.user, then main.input with its native input id). Agent
 * isolation todo 3: the bridge signs a card with the native input of the call's turn, and the Hub makes a card only for an owner input.
 */
function ownerInput(store: Store, text: string, inputId: string): void {
	const seq = store.appendEvent(CONV, "message.user", { text }).seq;
	store.appendEvent(CONV, "main.input", { origin: "user", input_ref: { message_seq: seq }, input_id: inputId, wire_message: text, native_identity: true });
}

const requestRows = (store: Store) => (store as unknown as { db: import("bun:sqlite").Database }).db
	.query<{ decision_id: string; operation: string; logical_call_id: string }, []>("SELECT decision_id, operation, logical_call_id FROM agent_tool_requests ORDER BY rowid").all();

// Reported defect (work 72f919fe): an agent that holds the Aside permission got an inbox card for every click. Before the fix
// the click ended action_confirmation_pending with no click; now the permission is the approval for every operation.
test("tool unit: with the Aside permission from one allowed card, open, read and click run in one turn; no card and no confirmation", async () => {
	await asideWorld("act", {}, async (w) => {
		w.store.appendEvent(CONV, "message.user", { text: "ASIDE_ACT" });
		const first = w.events().length;
		const settled = w.since(first, "act turn settled", (e) => e.type === "agent_settled");
		await w.command("prompt", { message: "ASIDE_ACT click the post button" });
		await settled;
		const ends = w.events().filter((e, i) => i >= first && e.sessionId === w.sessionId && e.type === "tool_execution_end");
		expect(ends).toHaveLength(3);
		expect(JSON.stringify(ends)).not.toContain("action_confirmation_pending");
		expect(JSON.stringify(ends)).not.toContain("permission_pending");
		expect(JSON.stringify(ends[2])).toContain("\"acted\":\"click\"");
		expect(lines(w.cli.clicks)).toEqual([JSON.stringify({ targetId: "T9", index: 0 })]);
		// Only the seed card exists; no request or action route was called during the turn.
		expect(requestRows(w.store).map((row) => row.logical_call_id)).toEqual(["seed-open_owned"]);
		expect(w.requests.filter((path) => path !== "/internal/agent-tools/policy" && path !== "/internal/agent-tools/policy-ack")).toEqual([]);
		Object.assign(w.evidence, { toolEnds: ends.length, clicks: lines(w.cli.clicks).length, cards: requestRows(w.store).length, finalModelTurn: w.log().at(-1)?.last.slice(0, 300) });
	}, (store) => allowAsideCard(store, "open_owned"));
}, 300_000);

test("tool unit: an agent without the permission gets one card for its first Aside call; after the allow its next operation runs without a second card", async () => {
	await asideWorld("grow", {}, async (w) => {
		ownerInput(w.store, "ASIDE_GROW", "input-aside-grow");
		const deliverer = createAgentToolDeliverer({ ledger: w.store.toolPermissions, engine: () => w.command, generation: 21,
			review: (id, reason) => { w.store.reviewAgentToolOutcome(id, reason); } });
		const service = new DecisionService(w.store, { liveBinding: () => undefined, sendLive: () => true, dispatchWork: async () => {}, dispatchMain: async () => {},
			reconcile: async () => {} }, () => {}, { onError: (error) => { throw error; } });
		const deliveries: Promise<{ state: string }>[] = [];
		service.useToolPrincipal(() => OWNER);
		service.useToolGranted((id) => { deliveries.push(deliverer.deliver(id) as Promise<{ state: string }>); });
		try {
			const first = w.events().length;
			const held = w.since(first, "grow turn settled", (e) => e.type === "agent_settled");
			await w.command("prompt", { message: "ASIDE_GROW open a work tab and read it", clientInputId: "input-aside-grow" });
			await held;
			expect(requestRows(w.store).map((row) => [row.operation, row.logical_call_id])).toEqual([["open_owned", "agent-op:call_grow_1"]]);
			const decisionId = requestRows(w.store)[0]!.decision_id;
			const record = w.store.toolPermissions.requestByDecision(decisionId)!;
			const afterOpen = w.events().length;
			const done = w.since(afterOpen, "grow continuation settled", (e) => e.type === "agent_settled");
			const response = await service.handleHttp(new Request(`http://127.0.0.1:8700/api/decisions/${decisionId}/answer`, { method: "POST",
				body: JSON.stringify({ expectedRevision: w.store.getDecision(decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
					response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }) }));
			expect(response.status).toBe(200);
			expect(deliveries).toHaveLength(1);
			expect((await deliveries[0]!).state).toBe("resumed");
			await done;
			// The read the open_owned card never named ran at once on the work tab: still one card, one read, one whole-tool grant.
			expect(requestRows(w.store)).toHaveLength(1);
			expect(lines(w.cli.reads)).toEqual([JSON.stringify({ targetId: "T9" })]);
			const ends = w.events().filter((e, i) => i >= afterOpen && e.sessionId === w.sessionId && e.type === "tool_execution_end");
			expect(JSON.stringify(ends)).not.toContain("permission_pending");
			expect(w.log().some((r) => r.last.includes("snapshotRevision"))).toBe(true);
			expect(w.store.toolPermissions.grants(AGENT).filter((grant) => grant.state === "active")).toHaveLength(1);
			Object.assign(w.evidence, { cards: requestRows(w.store).length, reads: lines(w.cli.reads).length, grants: w.store.toolPermissions.grants(AGENT).map((grant) => grant.operations) });
		} finally { service.stop(); }
	}, () => {});
}, 300_000);

test("tool unit: with the Aside permission the agent lists the open tabs itself (protected tabs never listed) and reads the one it picks; no owner picker or card", async () => {
	await asideWorld("list", { T1: "https://example.com/a?q=1", T2: "http://127.0.0.1:8700/" }, async (w) => {
		w.store.appendEvent(CONV, "message.user", { text: "ASIDE_LIST" });
		const first = w.events().length;
		const settled = w.since(first, "list turn settled", (e) => e.type === "agent_settled");
		await w.command("prompt", { message: "ASIDE_LIST read the page I have open" });
		await settled;
		const ends = w.events().filter((e, i) => i >= first && e.sessionId === w.sessionId && e.type === "tool_execution_end");
		expect(ends).toHaveLength(2);
		const listed = JSON.stringify(ends[0]);
		expect(listed).toContain("Example A");
		expect(listed).toContain("https://example.com/a");
		expect(listed).not.toContain("q=1");
		expect(listed).not.toContain("127.0.0.1");
		expect(lines(w.cli.reads)).toEqual([JSON.stringify({ targetId: "T1" })]);
		expect(JSON.stringify(ends[1])).toContain("snapshotRevision");
		expect(requestRows(w.store)).toHaveLength(0);
		Object.assign(w.evidence, { listed: listed.slice(0, 400), reads: lines(w.cli.reads), cards: 0 });
	}, (store) => { store.toolPermissions.ownerGrant(AGENT, { operationId: crypto.randomUUID(), toolName: "zgw_aside", operations: ["read"] }, OWNER); });
}, 300_000);
