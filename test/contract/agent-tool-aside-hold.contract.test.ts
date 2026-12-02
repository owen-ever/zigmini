/**
 * 294 D1/D2: a fresh managed agent session offers zgw_aside, an ungranted call is held as one inbox decision (never
 * agent_tool_not_allowed), and after the owner's allow the stored call runs once and the original work answers once.
 *
 * Real bridge and real pinned engine (APFS clone of the contract engine, agent-tool-authority patch included) with host/omo-bridge/agent-control.ts
 * loaded as an extension; the gateway side is a real Store, AgentToolBindings and AgentToolInternalApi behind a local HTTP
 * server, plus the production pushSessionPolicy and deliverer. The model is a local scripted HTTP server
 * (test/fixtures/agent-tool-aside-model.ts). Every wait is an exact event with a bounded timeout.
 */
import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { DecisionService } from "../../src/decisions.ts";
import { AgentToolBindings, AgentToolInternalApi, agentSessionPreset } from "../../src/hub.ts";
import { createAgentToolDeliverer, engineCommands, enginePolicy, pushSessionPolicy } from "../../src/agent/tool-delivery.ts";
import { heldToolRequest } from "../../src/agent/tool-catalog.ts";
import { ASIDE_PARAMETERS } from "../../host/omo-bridge/agent-aside-tool.ts";
import { definition as agentDefinition } from "../fixtures/agent-control.ts";
import { startHarness } from "./harness.ts";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import type { SimTab } from "../fixtures/aside-browser-sim.ts";
import type { SimHookCall, SimMutation } from "../fixtures/aside-cli-fake.ts";

const REPO = new URL("../../", import.meta.url).pathname;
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
				engine: engineDescription(), model: "local scripted HTTP fixture (no paid or subscription model)", evidence }, null, 2)}\n`);
		}
		removeOwnedTemp(temp);
	}
}, 300_000);

/**
 * Agent isolation todo 20: the fake official CLI (test/fixtures/aside-cli-fake.ts) runs the adapter's real scripts on a simulated browser
 * and is steered by this control server: the open tabs, the confirmed account (which a test can hold), browser changes at exact hook
 * points and steps of the scripted model, and every page-side effect (DOM reads, clicks and fills, navigations, opened and closed tabs).
 */
interface AsideControl {
	readonly url: string;
	readonly events: { readonly dom: string[]; readonly actions: string[]; readonly navigations: string[]; readonly opened: string[]; readonly closed: string[] };
	account: string;
	/** When set, the next account request waits for it (then it is cleared). */
	holdAccount: (() => Promise<void>) | null;
	onHook: (call: SimHookCall) => SimMutation[];
	onStep: (tag: string, step: number) => void;
}

function asideControl(tabs: Record<string, SimTab>, openPage: Pick<SimTab, "title" | "text" | "items">): { control: AsideControl; stop: () => Promise<void> } {
	const control: AsideControl = { url: "", events: { dom: [], actions: [], navigations: [], opened: [], closed: [] }, account: "u0", holdAccount: null,
		onHook: () => [], onStep: () => {} };
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname === "/tabs") return Response.json({ tabs, openPage });
		if (url.pathname === "/account") {
			const hold = control.holdAccount;
			control.holdAccount = null;
			if (hold) await hold();
			return new Response(`* ${control.account}  fixture  signed in  profiles: Profile 0`);
		}
		if (url.pathname === "/hook") return Response.json(control.onHook(await request.json() as SimHookCall));
		if (url.pathname === "/step") {
			control.onStep(url.searchParams.get("tag") ?? "", Number(url.searchParams.get("k")));
			return new Response("ok");
		}
		if (url.pathname === "/events") {
			const delta = await request.json() as Record<keyof AsideControl["events"], string[]>;
			for (const key of Object.keys(control.events) as (keyof AsideControl["events"])[]) control.events[key].push(...delta[key]);
			return new Response("ok");
		}
		return new Response("not found", { status: 404 });
	} });
	(control as { url: string }).url = `http://127.0.0.1:${server.port}`;
	return { control, stop: () => server.stop(true) };
}

function fakeAsideCli(bin: string, control: string): void {
	mkdirSync(bin, { recursive: true });
	writeFileSync(join(bin, "aside"), `#!/bin/sh\nZGW_FAKE_ASIDE_CONTROL=${control} exec "${process.execPath}" "${join(REPO, "test/fixtures/aside-cli-fake.ts")}" "$@"\n`);
	chmodSync(join(bin, "aside"), 0o755);
}

/** A synthetic site page; every element is a main-document element. */
const sitePage = (url: string, items: SimTab["items"], text = "site body"): SimTab => ({ url, title: new URL(url).hostname, text, items, frames: 0 });

/** The result object a zgw_aside call answered (the tool's details, else its text). */
function resultOf(end: OmoEvent): Record<string, unknown> {
	const result = end.result as { details?: unknown; content?: { text?: unknown }[] } | undefined;
	if (result?.details && typeof result.details === "object") return result.details as Record<string, unknown>;
	try { return JSON.parse(String(result?.content?.[0]?.text)) as Record<string, unknown>; } catch { return { unreadable: JSON.stringify(end).slice(0, 300) }; }
}

interface AsideWorld {
	/** The bridge's runtime home (access.json lives here). */
	readonly home: string;
	store: Store; command: (type: string, params: Record<string, unknown>) => Promise<unknown>; sessionId: string; sessionPath: string;
	since: (from: number, label: string, pred: (e: OmoEvent) => boolean) => Promise<OmoEvent>; events: () => OmoEvent[];
	log: () => { kind: string; last: string }[]; aside: AsideControl; requests: string[]; evidence: Record<string, unknown>;
	/** One ASIDE_SEQ turn (test/fixtures/agent-tool-aside-model.ts): the zgw_aside results in call order once `until` (default: the turn settled). */
	seq: (tag: string, calls: readonly Record<string, string>[], until?: (e: OmoEvent) => boolean) => Promise<Record<string, unknown>[]>;
}

/** One live managed agent session behind a real gateway API, with the fake CLI; the scenario runs inside. */
async function asideWorld(name: string, tabs: Record<string, SimTab>, scenario: (w: AsideWorld) => Promise<void>, seed: (store: Store) => void,
	openPage: Pick<SimTab, "title" | "text" | "items"> = { title: "Fixture", text: "hello", items: [{ tag: "button", name: "Post" }] }): Promise<void> {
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
	const browser = asideControl(tabs, openPage);
	const evidence: Record<string, unknown> = {};
	const h = await startHarness({ workUrl: `http://127.0.0.1:${gateway.port}`, omoBin: join(buildCandidate(temp), "node_modules/.bin/omo"),
		modelFixture: join(REPO, "test/fixtures/agent-tool-aside-model.ts"), extensions: [join(REPO, "host/omo-bridge/agent-control.ts")] });
	try {
		api = new AgentToolInternalApi({ store, resolver: bindings.resolver, omoToken: h.token, changed: () => {}, policy: enginePolicy });
		fakeAsideCli(join(dirname(h.home), "home", ".local", "bin"), browser.control.url);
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
		const seq: AsideWorld["seq"] = async (tag, calls, until = (e) => e.type === "agent_settled") => {
			store.appendEvent(CONV, "message.user", { text: `ASIDE_SEQ ${tag}` });
			const from = h.events.length;
			const done = since(from, `${tag} turn`, until);
			await command("prompt", { message: `ASIDE_SEQ ${JSON.stringify({ tag, calls, control: browser.control.url })}` });
			await done;
			return h.events.filter((e, i) => i >= from && e.sessionId === sessionId && e.type === "tool_execution_end").map(resultOf);
		};
		await scenario({ store, command, sessionId, sessionPath, since, events: () => h.events, log: () => h.fakeModelRequests() as unknown as { kind: string; last: string }[],
			aside: browser.control, requests, evidence, seq, home: h.home });
	} finally {
		await h.stop();
		await gateway.stop(true);
		await browser.stop();
		store.close();
		const out = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR;
		if (out) {
			mkdirSync(out, { recursive: true });
			writeFileSync(join(out, `aside-${name}-contract.json`), `${JSON.stringify({ test: `test/contract/agent-tool-aside-hold.contract.test.ts (${name})`,
				engine: engineDescription(), model: "local scripted HTTP fixture (no paid or subscription model)",
				aside: "fake CLI running the adapter's scripts on a simulated browser (no real browser)", browser: browser.control.events, evidence }, null, 2)}\n`);
		}
		removeOwnedTemp(temp);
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
		expect(w.aside.events.actions).toEqual(["T100:0:click"]);
		// Only the seed card exists; no request or action route was called during the turn.
		expect(requestRows(w.store).map((row) => row.logical_call_id)).toEqual(["seed-open_owned"]);
		expect(w.requests.filter((path) => path !== "/internal/agent-tools/policy" && path !== "/internal/agent-tools/policy-ack")).toEqual([]);
		Object.assign(w.evidence, { toolEnds: ends.length, clicks: w.aside.events.actions.length, cards: requestRows(w.store).length, finalModelTurn: w.log().at(-1)?.last.slice(0, 300) });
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
			expect(w.aside.events.dom).toEqual(["T100"]);
			const ends = w.events().filter((e, i) => i >= afterOpen && e.sessionId === w.sessionId && e.type === "tool_execution_end");
			expect(JSON.stringify(ends)).not.toContain("permission_pending");
			expect(w.log().some((r) => r.last.includes("snapshotRevision"))).toBe(true);
			expect(w.store.toolPermissions.grants(AGENT).filter((grant) => grant.state === "active")).toHaveLength(1);
			Object.assign(w.evidence, { cards: requestRows(w.store).length, reads: w.aside.events.dom.length, grants: w.store.toolPermissions.grants(AGENT).map((grant) => grant.operations) });
		} finally { service.stop(); }
	}, () => {});
}, 300_000);

test("tool unit: with the Aside permission the agent lists the open tabs itself (protected tabs never listed) and reads the one it picks; no owner picker or card", async () => {
	await asideWorld("list", { T1: { ...sitePage("https://example.com/a?q=1", [{ tag: "button", name: "Post" }], "hello"), title: "Example A" },
		T2: { ...sitePage("http://127.0.0.1:8700/", []), title: "Other" } }, async (w) => {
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
		expect(w.aside.events.dom).toEqual(["T1"]);
		expect(JSON.stringify(ends[1])).toContain("snapshotRevision");
		expect(requestRows(w.store)).toHaveLength(0);
		Object.assign(w.evidence, { listed: listed.slice(0, 400), reads: w.aside.events.dom, cards: 0 });
	}, (store) => { store.toolPermissions.ownerGrant(AGENT, { operationId: crypto.randomUUID(), toolName: "zgw_aside", operations: ["read"] }, OWNER); });
}, 300_000);

// Agent isolation todo 20 (QA-T20-H/F/A): the Aside boundary on the real engine and bridge, with agent-control loaded as the production bridge
// loads it. The fake CLI runs the adapter's own scripts on a simulated browser; every page-side effect is counted there.
const grantAside = (store: Store) => { store.toolPermissions.ownerGrant(AGENT, { operationId: crypto.randomUUID(), toolName: "zgw_aside", operations: ["read"] }, OWNER); };
const sentinel = (host: string) => `page body marker of ${host}`;
const toolRoutes = (w: AsideWorld) => w.requests.filter((path) => path !== "/internal/agent-tools/policy" && path !== "/internal/agent-tools/policy-ack");
const onTab = (events: readonly string[], id: string) => events.filter((entry) => entry === id || entry.startsWith(`${id}:`));

test("T20 QA-T20-H: in one tab of a synthetic site the agent lists, reads and clicks, then opens and closes its own work tab; no extra card", async () => {
	await asideWorld("t20-h", { S1: sitePage("https://site.example/post/1", [{ tag: "a", name: "Next", href: "/post/2" }, { tag: "button", name: "Like" }]) }, async (w) => {
		const results = await w.seq("h", [{ operation: "list_tabs" }, { operation: "read", targetHandle: "$tab:site.example" },
			{ operation: "click", targetHandle: "$handle", snapshotRevision: "$rev", ref: "e1" },
			{ operation: "open_owned", url: "https://site.example/work" }, { operation: "close_owned", targetHandle: "$opened" }]);
		Object.assign(w.evidence, { results, browser: w.aside.events, cards: requestRows(w.store).length, toolRoutes: toolRoutes(w) });
		expect(results.map((result) => result.ok)).toEqual([true, true, true, true, true]);
		expect(results[2]).toMatchObject({ acted: "click" });
		expect(w.aside.events.actions).toEqual(["S1:1:click"]);
		expect(w.aside.events.opened).toHaveLength(1);
		expect(w.aside.events.closed).toEqual(w.aside.events.opened);
		expect(requestRows(w.store)).toHaveLength(0);
		expect(toolRoutes(w)).toEqual([]);
	}, grantAside);
}, 300_000);

/** One QA-T20 case: a fresh session, one ASIDE_SEQ turn, the results and the browser's page-side effects. */
async function t20Case(name: string, tabs: Record<string, SimTab>, calls: readonly Record<string, string>[], arrange: (w: AsideWorld) => void = () => {},
	act?: (w: AsideWorld, run: () => Promise<Record<string, unknown>[]>) => Promise<Record<string, unknown>[]>):
	Promise<{ results: Record<string, unknown>[]; browser: AsideControl["events"]; extra: Record<string, unknown> }> {
	let outcome: { results: Record<string, unknown>[]; browser: AsideControl["events"]; extra: Record<string, unknown> } | undefined;
	await asideWorld(`t20-${name}`, tabs, async (w) => {
		arrange(w);
		const run = () => w.seq(name, calls);
		const results = act ? await act(w, run) : await run();
		outcome = { results, browser: w.aside.events, extra: { ...w.evidence } };
		Object.assign(w.evidence, { results });
	}, grantAside);
	if (!outcome) throw new Error(`t20_case_without_outcome:${name}`);
	return outcome;
}

const listRead = (host: string): Record<string, string>[] => [{ operation: "list_tabs" }, { operation: "read", targetHandle: `$tab:${host}` }];
const clickLast = (ref: string): Record<string, string> => ({ operation: "click", targetHandle: "$handle", snapshotRevision: "$rev", ref });

test("T20 QA-T20-F: a same-origin login move, a changed href or form target, an account change, an ambiguous open and a Stop right before the click: no forbidden page access, no action", async () => {
	// F1: the tab moves to the login page of its own origin after the host checked it and before the second read's script.
	let reads = 0;
	const f1 = await t20Case("f1", { S1: sitePage("https://f1.example/post", [{ tag: "button", name: "Go" }], sentinel("f1")) },
		[...listRead("f1.example"), { operation: "read", targetHandle: "$handle" }],
		(w) => { w.aside.onHook = (call) => call.point === "beforeScript" && call.body === "read" && ++reads === 2
			? [{ op: "set", id: "S1", tab: { url: "https://f1.example/login?next=/post", text: sentinel("f1 login") } }] : []; });
	// F2/F3: the element keeps its tag, role and name but now leads elsewhere (href; form action).
	const f2 = await t20Case("f2", { S2: sitePage("https://f2.example/post", [{ tag: "a", name: "Next", href: "/post/2" }]) }, [...listRead("f2.example"), clickLast("e0")],
		(w) => { w.aside.onHook = (call) => call.point === "beforeScript" && call.body === "act"
			? [{ op: "set", id: "S2", tab: { items: [{ tag: "a", name: "Next", href: "https://elsewhere.example/x" }] } }] : []; });
	const f3 = await t20Case("f3", { S3: sitePage("https://f3.example/post", [{ tag: "button", name: "Send", form: { action: "/submit" } }]) }, [...listRead("f3.example"), clickLast("e0")],
		(w) => { w.aside.onHook = (call) => call.point === "beforeScript" && call.body === "act"
			? [{ op: "set", id: "S3", tab: { items: [{ tag: "button", name: "Send", form: { action: "https://elsewhere.example/collect" } }] } }] : []; });
	// F4: the confirmed account changes while the read script runs.
	const f4 = await t20Case("f4", { S4: sitePage("https://f4.example/post", [], sentinel("f4")) }, listRead("f4.example"),
		(w) => { w.aside.onHook = (call) => { if (call.point === "beforeScript" && call.body === "read") w.aside.account = "u1"; return []; }; });
	// F5: another tab at the same address appears while openTab() runs.
	const f5 = await t20Case("f5", {}, [{ operation: "open_owned", url: "https://f5.example/open" }],
		(w) => { w.aside.onHook = (call) => call.point === "duringOpen" ? [{ op: "add", id: "U1", tab: sitePage("https://f5.example/open", []) }] : []; });
	// F6: the owner's Stop arrives after the click passed its checks (its account read is held) and before its script is dispatched.
	const f6 = await t20Case("f6", { S6: sitePage("https://f6.example/post", [{ tag: "button", name: "Like" }]) }, [...listRead("f6.example"), clickLast("e0")],
		() => {}, async (w) => {
			let held!: () => void;
			const reached = new Promise<void>((resolve) => { held = resolve; });
			let release!: () => void;
			const released = new Promise<void>((resolve) => { release = resolve; });
			w.aside.onStep = (tag, step) => { if (tag === "f6" && step === 2) w.aside.holdAccount = async () => { held(); await released; }; };
			const scripts: string[] = [];
			w.aside.onHook = (call) => { if (call.point === "beforeScript" && call.body) scripts.push(call.body); return []; };
			w.evidence.scripts = scripts;
			w.store.appendEvent(CONV, "message.user", { text: "ASIDE_SEQ f6" });
			const from = w.events().length;
			const clickEnded = w.since(from, "f6 click ended", (e) => e.type === "tool_execution_end" && e.toolCallId === "call_f6_2");
			await w.command("prompt", { message: `ASIDE_SEQ ${JSON.stringify({ tag: "f6", calls: [...listRead("f6.example"), clickLast("e0")], control: w.aside.url })}` });
			await reached;
			const stopFrom = w.events().length;
			const stopped = w.command("interrupt", { background: "session" });
			// The engine's stop() aborts the running turn's signal in the same step that publishes the held lifecycle.
			await w.since(stopFrom, "f6 stop lifecycle", (e) => e.type === "session_lifecycle");
			release();
			// The engine answers a call its Stop aborted with its own result, so the tool's answer is not on this event; what reached the CLI is.
			w.evidence.clickEnd = JSON.stringify(await clickEnded).slice(0, 600);
			w.evidence.receipt = await stopped;
			return w.events().filter((e, i) => i >= from && e.sessionId === w.sessionId && e.type === "tool_execution_end").map(resultOf);
		});
	const onS = (events: readonly string[], id: string) => onTab(events, id);
	const evidence = { f1: { results: f1.results, domOnS1: onS(f1.browser.dom, "S1").length }, f2: { results: f2.results, browser: f2.browser }, f3: { results: f3.results, browser: f3.browser },
		f4: { results: f4.results, domOnS4: onS(f4.browser.dom, "S4").length }, f5: { results: f5.results, browser: f5.browser }, f6: { results: f6.results, browser: f6.browser, receipt: f6.extra.receipt, scripts: f6.extra.scripts, clickEnd: f6.extra.clickEnd } };
	writeT20Evidence("t20-f-summary", evidence);
	expect(f1.results[2]).toMatchObject({ ok: false, refused: "protected_target" });
	expect(JSON.stringify(f1.results)).not.toContain(sentinel("f1 login"));
	expect(onS(f1.browser.dom, "S1")).toHaveLength(1);
	for (const run of [f2, f3]) {
		expect(run.results[2]).toMatchObject({ ok: false, refused: "stale_ref" });
		expect([run.browser.actions, run.browser.navigations]).toEqual([[], []]);
	}
	expect(f4.results[1]).toMatchObject({ ok: false, refused: "account_changed" });
	expect(JSON.stringify(f4.results)).not.toContain(sentinel("f4"));
	expect(f5.results[0]).toEqual({ ok: false, refused: "target_identity_unclear" });
	expect(f5.browser.opened).toHaveLength(1);
	expect(f5.browser.closed).toEqual(f5.browser.opened);
	expect(f6.extra.scripts).toEqual(["list_tabs", "read"]);
	expect(f6.browser.actions).toEqual([]);
}, 600_000);

test("T20 QA-T20-A: encoded URLs, other loopback spellings, another tab's ref, a forged handle, frames and borrowed-tab navigation or close do not get through", async () => {
	const a1Tab = sitePage("https://a1.example/post", [{ tag: "a", name: "Settings", href: "http://127.0.0.1:8700/settings" }, { tag: "a", name: "Panel", href: "/post/2", target: "inner" },
		{ tag: "a", name: "Next", href: "/post/2" }]);
	const opens = await t20Case("a-open", {}, ["https://a1.example/%6Cogin", "https://a1.example/%256Cogin", "http://127.0.0.2:8700/", "http://[::ffff:127.0.0.1]:8700/", "http://localhost.:8700/"]
		.map((url) => ({ operation: "open_owned", url })));
	const listed = await t20Case("a-list", { S1: a1Tab, L1: sitePage("http://127.0.0.2:8700/admin", []), L2: sitePage("https://a1.example/%6Cogin", []),
		D1: sitePage("http://localhost:3000/dev", [], "dev server page") }, [{ operation: "list_tabs" }]);
	const refs = await t20Case("a-refs", { S1: a1Tab }, [...listRead("a1.example"),
		{ operation: "click", targetHandle: "$handle", snapshotRevision: "$rev", ref: "f1e0" }, clickLast("e0"), clickLast("e1"),
		{ operation: "navigate_owned", targetHandle: "$handle", url: "https://a1.example/next" }, { operation: "close_owned", targetHandle: "$handle" },
		{ operation: "read", targetHandle: "ash_00000000-0000-4000-8000-000000000000" }]);
	const other = await t20Case("a-other", { S1: a1Tab, S2: sitePage("https://a2.example/post", [{ tag: "button", name: "Other" }]) }, [{ operation: "list_tabs" },
		{ operation: "read", targetHandle: "$tab:a1.example" }, { operation: "read", targetHandle: "$tab:a2.example" },
		{ operation: "click", targetHandle: "$tab:a1.example", snapshotRevision: "$rev", ref: "e2" }]);
	// Operator decision 2026-12-01 (V20-1): a local development server on another loopback port is a target; the gateway ports stay protected.
	const dev = await t20Case("a-dev", { D1: sitePage("http://127.0.0.1:3000/dev", [], "dev server page") }, [{ operation: "list_tabs" }, { operation: "read", targetHandle: "$tab:3000" },
		{ operation: "open_owned", url: "http://127.0.0.1:3000/other" }, { operation: "open_owned", url: "http://127.0.0.1:8700/" },
		// Verifier V2-7: every gateway-owned port agent-control protects (app, speech, voice) and the gateway on https.
		{ operation: "open_owned", url: "http://127.0.0.1:8701/" }, { operation: "open_owned", url: "http://localhost:8787/" }, { operation: "open_owned", url: "http://127.0.0.1:23245/" },
		{ operation: "open_owned", url: "https://127.0.0.1:8700/" }]);
	writeT20Evidence("t20-a-summary", { opens, listed, refs, other, dev });
	expect(opens.results.map((result) => result.refused)).toEqual(Array(5).fill("protected_target"));
	expect(opens.browser.opened).toEqual([]);
	expect(((listed.results[0]?.tabs ?? []) as { url: string }[]).map((tab) => tab.url)).toEqual(["https://a1.example/post", "http://localhost:3000/dev"]);
	expect(refs.results.slice(2).map((result) => result.refused)).toEqual(["excluded_frame", "protected_target", "target_identity_unclear", "borrowed_target", "borrowed_target", "unknown_target"]);
	expect(other.results[3]).toMatchObject({ ok: false, refused: "stale_ref" });
	expect(dev.results.map((result) => result.ok === true ? "ok" : result.refused)).toEqual(["ok", "ok", "ok", "protected_target", "protected_target", "protected_target", "protected_target", "protected_target"]);
	expect(String(dev.results[1]?.text)).toContain("dev server page");
	for (const run of [refs, other]) expect([run.browser.actions, run.browser.navigations, run.browser.opened, run.browser.closed]).toEqual([[], [], [], []]);
}, 600_000);

function writeT20Evidence(name: string, value: unknown): void {
	const out = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR;
	if (!out) return;
	mkdirSync(out, { recursive: true });
	writeFileSync(join(out, `aside-${name}.json`), `${JSON.stringify(value, null, 2)}\n`);
}

// Verifier V2-1 (same inputs as its probe): the name a proxy puts in front of the gateway web port (the owner's domain, Tailscale Serve),
// as access.json names it, is protected for the agent on every scheme and port; the real agent-control and engine take it from the Host
// guard's own names.
for (const variant of ["owner-domain", "tailscale-serve"] as const) test(`V2-1 ${variant}: the name a proxy puts in front of the gateway web port is refused on every scheme and port; no page is read`, async () => {
	const tag = (...parts: string[]) => [...parts, crypto.randomUUID().slice(0, 6)].join("-");
	const domain = `${tag("gw")}.example.net`;
	const ts = `${tag("box")}.tail0.ts.net`;
	const access = variant === "owner-domain" ? { choice: "domain", url: `https://${domain}` } : { choice: "tailscale", url: `http://${ts}:8701` };
	const name = variant === "owner-domain" ? domain : ts;
	let results: Record<string, unknown>[] = [];
	await asideWorld(`v2-1-${variant}`, {}, async (w) => {
		writeFileSync(join(w.home, "access.json"), `${JSON.stringify(access)}\n`);
		results = await w.seq(`v2-1-${variant}`, [{ operation: "open_owned", url: `https://${name}/` }, { operation: "read", targetHandle: "$opened" },
			{ operation: "open_owned", url: `https://${name}:8443/` }, { operation: "open_owned", url: `http://${name}:8700/` }, { operation: "open_owned", url: `http://${name}:8701/` }]);
	}, grantAside, { title: "Gateway", text: "GATEWAY ADMIN MARKER", items: [{ tag: "button", name: "Create enrollment code" }] });
	writeT20Evidence(`v2-1-${variant}`, { variant, results: JSON.parse(JSON.stringify(results).replaceAll(name, "<name>")) });
	expect(results.map((result) => result.ok === true ? "ok" : result.refused)).toEqual(["protected_target", expect.any(String), "protected_target", "protected_target", "protected_target"]);
	expect(results[1]?.ok).not.toBe(true);
	expect(JSON.stringify(results)).not.toContain("GATEWAY ADMIN MARKER");
}, 300_000);
