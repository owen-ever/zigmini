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
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { manifestOf, verifyHashes } from "../../src/engine/install.ts";
import { Store } from "../../src/store.ts";
import { AgentToolBindings, AgentToolInternalApi } from "../../src/hub.ts";
import { createAgentToolDeliverer, engineCommands, enginePolicy, pushSessionPolicy } from "../../src/agent/tool-delivery.ts";
import { AsideCandidates, asideTargetHttp, bridgeTabPort, sessionAsideTarget } from "../../src/agent/aside-target-routes.ts";
import { AsideTargetRegistry } from "../../src/agent/aside-targets.ts";
import { definition as agentDefinition } from "../fixtures/agent-control.ts";
import { startHarness } from "./harness.ts";

const REPO = new URL("../../", import.meta.url).pathname;
const PATCHES = join(REPO, "host/omo-check/patches");
const PATCH = "omo-5.1.51-agent-tool-authority.patch";
const SOURCE = process.env.AGENT_TOOL_ENGINE_SOURCE ?? join(homedir(), ".zigmini/omo/5.1.51-zgw.4");
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const AGENT = "aside-agent";
const CONV = "aside-conv";

function buildCandidate(temp: string): string {
	const manifest = manifestOf("5.1.51", PATCHES);
	if (!manifest) throw new Error("manifest_missing");
	const root = join(temp, "engine");
	const copy = Bun.spawnSync(["cp", "-cR", SOURCE, root]);
	if (copy.exitCode !== 0) throw new Error(`engine_clone_failed:${copy.stderr.toString()}`);
	if (manifest.patches.includes(PATCH)) {
		const base = join(root, manifest.patchRoot);
		for (const [path, text] of applyPatch(readFileSync(join(PATCHES, PATCH), "utf8"), (path) => readFileSync(join(base, path), "utf8"))) writeFileSync(join(base, path), text);
	}
	verifyHashes(root, manifest, "patchedSha256");
	return root;
}

test("D1/D2: a fresh agent session lists zgw_aside, holds the ungranted call as one decision, and after allow runs it once and answers once", async () => {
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
			promptSurface: "app", permissionPreset: "full-access", retain_on_disconnect: true, context: { zgw_conv: CONV, zgw_role: "agent", zgw_agent: AGENT } });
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
		// When: the owner allows; the production deliverer runs the stored call.
		const record = store.toolPermissions.requestByDecision(rows[0]!.decision_id)!;
		const answered = store.answerAgentToolDecision(rows[0]!.decision_id, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }, OWNER);
		const invocationId = answered.result!.invocationId!;
		const deliverer = createAgentToolDeliverer({ ledger: store.toolPermissions, engine: () => command, generation: 7 });
		const resumeTurn = h.events.length;
		const resumed = since(resumeTurn, "continuation settled", (e) => e.type === "agent_settled");
		const outcome = await deliverer.deliver(invocationId);
		await resumed;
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
			writeFileSync(join(out, "aside-hold-contract.json"), `${JSON.stringify({ test: "test/contract/agent-tool-aside-hold.contract.test.ts",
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
