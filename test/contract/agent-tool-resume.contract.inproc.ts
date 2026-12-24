/**
 * 294 item 5: a granted agent tool operation runs once and the original work continues once.
 *
 * Real pinned engine clone with the agent-tool-authority patch, a real gateway Store (temp folder) and the host delivery
 * path (src/agent/tool-delivery.ts). Model answers come from a local scripted HTTP server; no paid or
 * subscription model is called. Every wait is an exact RPC event with a bounded timeout.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Store } from "../../src/store.ts";
import { createAgentToolDeliverer, deliverGrantedOperation, type AgentToolEnginePort, type AgentToolLedgerPort } from "../../src/agent/tool-delivery.ts";
import { DecisionService } from "../../src/decisions.ts";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { engineExports } from "../fixtures/engine-exports.ts";

const REAL_HOME = homedir();
const MODEL = { id: "fixture-tools", provider: "openai", api: "openai-responses", input: ["text"],
	contextWindow: 200000, maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const PROBE = { path: "counter.txt", edits: [{ oldText: "seed", newText: "seed-run" }] };
const UNTOUCHED = "seed\n";
const EDITED = "seed-run\n";
const STEP_TIMEOUT = 30_000;

type Json = Record<string, unknown>;
function object(value: unknown): Json {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("fixture_object_required");
	return value as Json;
}

let temp = "";
let engine = "";
let native = "";
let codemode = "";
const events = new EventEmitter();
const requests: Json[] = [];
let server: ReturnType<typeof Bun.serve> | undefined;
let current: { manager: any; runtime: any; handler: any } | undefined;
let sequence = 0;
const savedEnv = { ...process.env };
const savedCwd = process.cwd();
const realFetch = globalThis.fetch;

/** Await the first matching RPC event; never a fixed sleep. */
function waitFor(predicate: (event: Json) => boolean, label: string) {
	const result = Promise.withResolvers<Json>();
	const timer = setTimeout(() => { events.off("rpc", onEvent); result.reject(new Error(`timeout:${label}`)); }, STEP_TIMEOUT);
	const onEvent = (event: Json) => {
		if (!predicate(event)) return;
		clearTimeout(timer);
		events.off("rpc", onEvent);
		result.resolve(event);
	};
	events.on("rpc", onEvent);
	return { promise: result.promise, cancel: () => { clearTimeout(timer); events.off("rpc", onEvent); } };
}

function scripted(body: Json): Response {
	const input = Array.isArray(body.input) ? body.input.map(object) : [];
	const last = input.at(-1) ?? {};
	const userText = (item: Json) => Array.isArray(item.content)
		? item.content.map(object).map((part) => String(part.text ?? "")).join("") : String(item.content ?? "");
	let item: Json;
	if (last.type === "function_call_output") {
		item = message(`WAITING:${String(last.output ?? "")}`);
	} else if (userText(last).includes("[agent_tool_permission]")) {
		const payload = JSON.parse(userText(last).slice(userText(last).indexOf("{")));
		item = message(`FINAL:${String(payload.result).trim()}`);
	} else {
		item = { type: "function_call", id: `fc_probe_${requests.length}`, call_id: `call_probe_${requests.length}`, name: "edit",
			arguments: JSON.stringify(PROBE), status: "completed" };
	}
	const frames = [
		{ type: "response.output_item.added", output_index: 0, item: item.type === "message" ? { ...item, content: [] } : { ...item, arguments: "" } },
		...(item.type === "function_call"
			? [{ type: "response.function_call_arguments.delta", item_id: item.id, output_index: 0, delta: item.arguments },
				{ type: "response.function_call_arguments.done", item_id: item.id, output_index: 0, arguments: item.arguments }]
			: []),
		{ type: "response.output_item.done", output_index: 0, item },
		{ type: "response.completed", response: { id: `resp_${requests.length}`, status: "completed", output: [item],
			usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
	];
	return new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}
function message(text: string): Json {
	return { type: "message", id: `msg_${requests.length}`, role: "assistant", status: "completed",
		content: [{ type: "output_text", text, annotations: [] }] };
}

const buildCandidate = (): string => buildEngineClone(temp);

async function open(sessionPath?: string) {
	const { ModelRuntime, AuthStorage, SessionManager, createAgentSessionRuntime, createCliRuntimeFactory, parseArgs, createRpcConnectionHandler } =
		await engineExports(native, "ModelRuntime", "AuthStorage", "SessionManager", "createAgentSessionRuntime", "createCliRuntimeFactory", "parseArgs", "createRpcConnectionHandler");
	const ai = join(engine, "node_modules/@earendil-works/pi-ai/dist");
	const catalog = await import(`${ai}/providers/all.js`);
	const adapter = await import(`${ai}/api/openai-responses.js`);
	const agentDir = join(temp, "agent");
	writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: {},
		disabledProviders: catalog.builtinProviders().map((provider: { id: string }) => provider.id).filter((id: string) => id !== "openai") }));
	const modelRuntime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({ openai: { type: "api_key", key: "fixture-local-only" } }),
		modelsPath: join(agentDir, "models.json"), agentDir, allowModelNetwork: false, refreshOnCreate: false, signal: AbortSignal.timeout(120_000) });
	const stream = (model: object, context: object, options: object) =>
		adapter.streamSimple(model, context, { ...options, apiKey: "fixture-local-only", maxRetries: 0, transport: "sse" });
	await modelRuntime.registerNativeProvider({ id: "openai", name: "Local scripted HTTP fixture",
		getModels: () => [{ ...MODEL, baseUrl: `http://127.0.0.1:${server?.port}/v1` }],
		auth: { apiKey: { resolve: async () => ({ auth: {}, source: "fixture" }) } }, stream, streamSimple: stream });
	// full-access is the native preset that allows everything; the agent authority must still decide.
	const parsed = parseArgs(["--mode", "rpc", "--no-extensions", "--no-skills", "--no-context-files",
		"--no-prompt-templates", "--no-themes", "--permission-preset=full-access"]);
	if (parsed.diagnostics.length) throw new Error("native_cli_arguments");
	const factory = createCliRuntimeFactory({ parsed, cwd: join(temp, "work"), agentDir, appMode: "rpc" }, { modelRuntime });
	const manager = sessionPath ? SessionManager.open(sessionPath) : SessionManager.create(join(temp, "work"), join(temp, "sessions"));
	const runtime = await createAgentSessionRuntime(factory, { cwd: join(temp, "work"), agentDir, sessionManager: manager,
		launchProfile: { cwd: join(temp, "work"), promptSurface: "app", autoTitle: false, retryFallback: { modelFallback: false, fallbackChains: {} } } });
	const handler = createRpcConnectionHandler(runtime, { writeRaw(chunk: string) {
		for (const line of chunk.split("\n").filter(Boolean)) events.emit("rpc", object(JSON.parse(line)));
	}, waitForBackpressure: async () => {} });
	await handler.ready;
	return { manager, runtime, handler };
}

async function rpc(type: string, params: Json = {}): Promise<Json> {
	if (!current) throw new Error("native_runtime_missing");
	const id = `agent-tool-${++sequence}`;
	const response = waitFor((event) => event.type === "response" && event.id === id, type);
	try {
		await current.handler.handleInputLine(JSON.stringify({ id, type, ...params }));
		return await response.promise;
	} finally { response.cancel(); }
}
async function ok(type: string, params: Json = {}): Promise<Json> {
	const event = await rpc(type, params);
	if (event.success !== true) throw new Error(`native_rpc:${type}:${String(event.error)}`);
	return event.data === undefined ? {} : object(event.data);
}
async function turn(type: string, params: Json): Promise<Json> {
	const end = waitFor((event) => event.type === "agent_end", `${type}:agent_end`);
	try {
		const response = await ok(type, params);
		await end.promise;
		await Promise.all(current?.handler.pendingPrompts() ?? []);
		return response;
	} finally { end.cancel(); }
}
async function restart(): Promise<void> {
	const path = current?.manager.getSessionFile();
	if (typeof path !== "string") throw new Error("native_transcript_missing");
	await current?.handler.dispose();
	current = await open(path);
	await ok("set_model", { provider: "openai", modelId: MODEL.id });
}
const session = () => current?.runtime.session;
const counter = () => readFileSync(join(temp, "work/counter.txt"), "utf8");
// Session reads are promises since OMO 5.1.188; awaiting them is right for older engines too.
const entries = async (customType: string) => (await current?.manager.getEntries() ?? []).filter((entry: Json) => entry.type === "custom" && entry.customType === customType);
const assistantTexts = async (): Promise<string[]> => ((await current?.manager.buildSessionContext())?.messages ?? [])
	.filter((entry: Json) => entry.role === "assistant")
	.map((entry: Json) => (Array.isArray(entry.content) ? entry.content : []).map(object).map((part) => String(part.text ?? "")).join(""));
const toolResults = async () => ((await current?.manager.buildSessionContext())?.messages ?? []).filter((entry: Json) => entry.role === "toolResult");

const TOOL_KEY = { sourceKind: "builtin", ownerId: "omo", originalName: "edit", registrationDigest: "d".repeat(64) } as const;
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const AGENT = "agent-b";
let store: Store | undefined;
let storeDir = "";
let generation = 0;
const acks: number[] = [];
const evidence: Json[] = [];
const started = async (operationId: string) => (await entries("agent_tool_started")).filter((entry: Json) => object(entry.data).operationId === operationId).length;
const resumed = async (operationId: string) => (await entries("agent_tool_resume")).filter((entry: Json) => object(entry.data).operationId === operationId).length;
const finals = async () => (await assistantTexts()).filter((text: string) => text.startsWith("FINAL:"));

const ledger = (): AgentToolLedgerPort => {
	const tools = store!.toolPermissions;
	return {
		invocation: (id) => tools.invocation(id),
		bindOrigin: (id, clientInputId) => tools.bindOrigin(id, clientInputId),
		policy: (agentId) => { const page = tools.list(agentId, null); return { view: page.policy, grants: page.items }; },
		policyAck: (revision) => { acks.push(revision); },
		reserve: (id, gen) => tools.reserve(id, gen),
		start: (id, gen) => tools.start(id, gen),
		result: (id, gen, outcome) => tools.result(id, gen, outcome),
	};
};
const calls = { execute: 0, resume: 0 };
const enginePort: AgentToolEnginePort = {
	policy: async (policy) => object(await ok("zgw.agent_tool_policy", { policy })) as { revision: number },
	inspect: async (operationId) => object(await ok("zgw.agent_tool_inspect", { operationId })) as unknown as Awaited<ReturnType<AgentToolEnginePort["inspect"]>>,
	execute: async (operationId, expectation) => {
		calls.execute++;
		return object(await ok("zgw.agent_tool_execute", { operationId, ...(expectation === undefined ? {} : { expect: expectation }) })) as { executed: boolean; state: string; result?: unknown };
	},
	resume: async (operationId, continuationId, expectation) => {
		calls.resume++;
		const end = waitFor((event) => event.type === "agent_end", "resume:agent_end");
		try {
			const data = await ok("zgw.agent_tool_resume", { operationId, continuationId, ...(expectation === undefined ? {} : { expect: expectation }) });
			if (data.duplicate === true) return { accepted: false, duplicate: true };
			await end.promise;
			await Promise.all(current?.handler.pendingPrompts() ?? []);
			return { accepted: true, duplicate: false };
		} finally { end.cancel(); }
	},
};

/** Agent isolation todo 3: each held call's native tool call and the input of its turn, which the Hub's card is signed with and bound to. */
const heldOrigins = new Map<string, { sourceToolCallId: string; originClientInputId: string }>();
/** A policy without an edit grant is applied, then the model's next call is held once; returns its operation id. */
async function heldCall(label: string): Promise<string> {
	const page = store!.toolPermissions.list(AGENT, null);
	await ok("zgw.agent_tool_policy", { policy: { revision: Math.max(page.policy.policyRevision, 1), grants: [] } });
	const before = (await toolResults()).length;
	await turn("prompt", { message: "run the probe " + label, clientInputId: "input-" + label });
	const results = (await toolResults()).slice(before);
	expect(results).toHaveLength(1);
	const pending = JSON.parse(String(object((object(results[0]).content as unknown[])[0]).text));
	expect(pending.state).toBe("permission_pending");
	const operationId = String(pending.operationId);
	const entry = (await entries("agent_tool_operation")).find((candidate: Json) => object(candidate.data).operationId === operationId);
	heldOrigins.set(operationId, { sourceToolCallId: String(object(object(entry).data).toolCallId), originClientInputId: "input-" + label });
	return operationId;
}
/** The engine's held call becomes a gateway request card; the owner answers allow with the server digest. */
function grantFor(operationId: string, collaboration = false): { invocationId: string; grantId: string; decisionId: string } {
	const request = store!.createAgentToolRequest({
		agentId: AGENT, convId: "agent-conv", originInputSeq: 1, originKind: collaboration ? "agent_collaboration" : "user",
		...(collaboration ? { collaborationRequestId: "collab-1", activationId: "activation-1", originAgentId: "agent-a" } : {}),
		durableSessionId: String(current!.manager.getSessionId()), logicalCallId: operationId, ...heldOrigins.get(operationId)!,
		toolKey: TOOL_KEY, operation: "edit", args: PROBE, scope: { paths: ["counter.txt"] },
	});
	const answered = store!.answerAgentToolDecision(request.decisionId, { expectedRevision: store!.getDecision(request.decisionId)!.revision,
		submissionId: crypto.randomUUID(), mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	return { invocationId: answered.result!.invocationId!, grantId: answered.result!.grantId!, decisionId: request.decisionId };
}
const deliver = (invocationId: string, operationId: string, collaboration = false) =>
	deliverGrantedOperation({ ledger: ledger(), engine: enginePort }, { invocationId, operationId, generation: ++generation, collaboration,
		binding: store!.toolPermissions.deliveryTarget(invocationId)!.binding });
const revoke = (grantId: string) => {
	const grant = store!.toolPermissions.grant(grantId)!;
	return store!.toolPermissions.revokeGrant(AGENT, grantId, { operationId: crypto.randomUUID(), expectedRevision: grant.revision }, OWNER);
};

beforeAll(async () => {
	temp = mkdtempSync(join(tmpdir(), "agent-tool-resume-"));
	for (const dir of ["home", "agent", "sessions", "work", "store"]) mkdirSync(join(temp, dir));
	writeFileSync(join(temp, "work/counter.txt"), UNTOUCHED);
	storeDir = join(temp, "store");
	store = new Store(storeDir);
	store.createConversation("agent-conv", "agent");
	engine = buildCandidate();
	native = join(engine, "node_modules/@code-yeongyu/senpi/dist");
	codemode = join(engine, "node_modules/@code-yeongyu/senpi-codemode/src");
	server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const body = object(await request.json());
		requests.push(body);
		return scripted(body);
	} });
	writeFileSync(join(temp, "agent/settings.json"), JSON.stringify({ snapshot: false, defaultProvider: "openai", defaultModel: MODEL.id,
		disabledBuiltinExtensions: ["mcp"], compaction: { speculativeEnabled: false, idleCompactionEnabled: false }, retry: { enabled: false } }));
	process.chdir(join(temp, "work"));
	Object.assign(process.env, { HOME: join(temp, "home"), OMO_CODING_AGENT_DIR: join(temp, "agent"),
		SENPI_CODING_AGENT_DIR: join(temp, "agent"), OMO_OFFLINE: "1", SENPI_OFFLINE: "1" });
	globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		if (url.hostname !== "127.0.0.1" || Number(url.port) !== server?.port) throw new Error("fixture_external_network_forbidden");
		return realFetch(input, init);
	}, { preconnect: realFetch.preconnect });
	current = await open();
	await ok("set_model", { provider: "openai", modelId: MODEL.id });
}, 180_000);

afterAll(async () => {
	try { await current?.handler.dispose(); }
	finally {
		server?.stop(true);
		events.removeAllListeners();
		globalThis.fetch = realFetch;
		process.chdir(savedCwd);
		for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
		Object.assign(process.env, savedEnv);
		store?.close();
		const out = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR ? join(process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR, "resume-contract.json") : null;
		if (out) mkdirSync(join(out, ".."), { recursive: true });
		if (out) writeFileSync(out, JSON.stringify({ test: "test/contract/agent-tool-resume.contract.test.ts", engine: engineDescription(),
			model: "local scripted HTTP fixture (no paid or subscription model)", scenarios: evidence }, null, 2) + "\n");
		if (temp) {
			removeOwnedTemp(temp);
			console.log("AGENT_TOOL_RESUME_CLEANUP", JSON.stringify({ source: basename(temp), action: "remove" }));
		}
	}
}, 60_000);

test("Q02/Q05/Q07: grant stored -> policy ACK -> tool runs once -> the original work answers once; redelivery never re-runs", async () => {
	// Given: the model's call was held and the owner allowed it; then the engine restarted before delivery.
	const operationId = await heldCall("q05");
	expect(counter()).toBe(UNTOUCHED);
	const { invocationId } = grantFor(operationId);
	await restart();
	// When: the host delivers the stored operation.
	const first = await deliver(invocationId, operationId);
	// Then: the ACKed revision preceded the start, the tool ran once, and one FINAL carries its real output.
	expect(first.state).toBe("resumed");
	expect(acks.at(-1)).toBe(store!.toolPermissions.list(AGENT, null).policy.policyRevision);
	expect(counter()).toBe(EDITED);
	expect(await started(operationId)).toBe(1);
	expect(await resumed(operationId)).toBe(1);
	expect(store!.toolPermissions.invocation(invocationId)!.state).toBe("succeeded");
	expect(await finals()).toHaveLength(1);
	expect((await finals())[0]).toContain("counter.txt");
	// When: the result is delivered again after a reconnect (Q07).
	await restart();
	const again = await deliver(invocationId, operationId);
	// Then: the stored continuation is re-delivered, deduplicated, and nothing ran again.
	expect(again).toEqual({ state: "duplicate", continuationId: first.state === "resumed" ? first.continuationId : "" });
	expect(await started(operationId)).toBe(1);
	expect(await resumed(operationId)).toBe(1);
	expect(await finals()).toHaveLength(1);
	expect(counter()).toBe(EDITED);
	evidence.push({ id: "Q02/Q05/Q07", operationId, first, again, toolRuns: await started(operationId), resumes: await resumed(operationId), finals: (await finals()).length, counter: counter().trim() });
}, 180_000);

test("Q06: a revoke committed before start is enforced at the next start; the tool never runs", async () => {
	const operationId = await heldCall("q06");
	const { invocationId, grantId } = grantFor(operationId);
	revoke(grantId);
	const executeBefore = calls.execute;
	const outcome = await deliver(invocationId, operationId);
	// The revoke transaction itself cancels the unstarted execution, so delivery never reaches the start CAS.
	expect(outcome).toEqual({ state: "not_deliverable", reason: "cancelled" });
	expect(calls.execute).toBe(executeBefore);
	expect(await started(operationId)).toBe(0);
	expect(store!.toolPermissions.invocation(invocationId)!.state).toBe("cancelled");
	expect(counter()).toBe(EDITED);
	evidence.push({ id: "Q06", operationId, outcome, toolRuns: await started(operationId), counter: counter().trim() });
}, 120_000);

test("Q08: a start without a stored result is outcome_unknown and is never executed or resumed automatically", async () => {
	const operationId = await heldCall("q08");
	const { invocationId, grantId } = grantFor(operationId);
	const gen = ++generation;
	store!.toolPermissions.reserve(invocationId, gen);
	expect(store!.toolPermissions.start(invocationId, gen)).toEqual({ state: "started" });
	const executeBefore = calls.execute;
	const outcome = await deliver(invocationId, operationId);
	expect(outcome).toEqual({ state: "outcome_unknown", reason: "started_without_result" });
	expect(await deliver(invocationId, operationId)).toEqual(outcome);
	expect(calls.execute).toBe(executeBefore);
	expect(await started(operationId)).toBe(0);
	expect(await resumed(operationId)).toBe(0);
	revoke(grantId);
	evidence.push({ id: "Q08", operationId, outcome, toolRuns: await started(operationId), resumes: await resumed(operationId) });
}, 120_000);

test("292 N6: a collaboration request stores the owner outcome and 294 never prompts the continuation", async () => {
	const operationId = await heldCall("collab");
	const { invocationId, decisionId, grantId } = grantFor(operationId, true);
	const finalsBefore = (await finals()).length;
	const outcome = await deliver(invocationId, operationId, true);
	expect(outcome.state).toBe("stored");
	expect(await started(operationId)).toBe(1);
	expect(await resumed(operationId)).toBe(0);
	expect(await finals()).toHaveLength(finalsBefore);
	const { permissionOutcome } = await import("../../src/agent/tool-permissions.ts");
	const stored = permissionOutcome((store as unknown as { db: import("bun:sqlite").Database }).db, decisionId);
	expect(stored).toMatchObject({ outcome: "allowed", collaborationRequestId: "collab-1", blockedActivationId: "activation-1" });
	revoke(grantId);
	evidence.push({ id: "292-N6", operationId, outcome, toolRuns: await started(operationId), resumes: await resumed(operationId), storedOutcome: stored?.outcome });
}, 120_000);

/** The engine command function the production deliverer receives (Hub.agentToolEngine in the gateway). */
const productionCommand = async (type: string, params: Record<string, unknown>): Promise<unknown> => {
	if (type === "extension_request") return {}; // --no-extensions fixture: agent-control is not loaded, so no tool exposure push
	if (type === "zgw.agent_tool_execute") calls.execute++;
	if (type !== "zgw.agent_tool_resume") return ok(type, params);
	calls.resume++;
	const end = waitFor((event) => event.type === "agent_end", "production_resume:agent_end");
	try {
		const data = await ok(type, params);
		if (data.duplicate === true) return { accepted: false, duplicate: true };
		await end.promise;
		await Promise.all(current?.handler.pendingPrompts() ?? []);
		return { accepted: true, duplicate: false };
	} finally { end.cancel(); }
};
function ownerPath(engineLive: () => boolean) {
	const deliveries: Promise<unknown>[] = [];
	const deliverer = createAgentToolDeliverer({ ledger: store!.toolPermissions, engine: () => (engineLive() ? productionCommand : null), generation: 900 + (++generation) });
	const service = new DecisionService(store!, { liveBinding: () => undefined, sendLive: () => true, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {} },
		() => {}, { onError: (error) => { throw error; } });
	service.useToolPrincipal(() => OWNER);
	service.useToolGranted((invocationId) => { deliveries.push(deliverer.deliver(invocationId)); });
	const request = (operationId: string) => store!.createAgentToolRequest({ agentId: AGENT, convId: "agent-conv", originInputSeq: 1, originKind: "user",
		durableSessionId: String(current!.manager.getSessionId()), logicalCallId: operationId, ...heldOrigins.get(operationId)!,
		toolKey: TOOL_KEY, operation: "edit", args: PROBE, scope: { paths: ["counter.txt"], production: operationId } });
	const answer = async (decisionId: string, proposalDigest: string) => {
		const response = await service.handleHttp(new Request("http://127.0.0.1:8700/api/decisions/" + decisionId + "/answer", { method: "POST",
			body: JSON.stringify({ expectedRevision: store!.getDecision(decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest } } }) }));
		expect(response.status).toBe(200);
	};
	return { deliveries, deliverer, service, request, answer };
}

test("production: an owner allow through the decision HTTP path persists the ACK, runs the call once and the original work answers once", async () => {
	const operationId = await heldCall("production");
	const before = counter();
	const finalsBefore = (await finals()).length;
	const path = ownerPath(() => true);
	try {
		const req = path.request(operationId);
		await path.answer(req.decisionId, req.proposalDigest);
		expect(path.deliveries).toHaveLength(1);
		const outcome = await path.deliveries[0];
		expect(outcome).toMatchObject({ state: "resumed" });
		const invocation = store!.toolPermissions.invocationByRequest(req.id)!;
		expect(invocation.state).toBe("succeeded");
		expect(store!.toolPermissions.appliedRevision(String(current!.manager.getSessionId()), AGENT)).toBe(store!.toolPermissions.policyGrants(AGENT).view.policyRevision);
		expect(await started(operationId)).toBe(1);
		expect(await resumed(operationId)).toBe(1);
		expect(counter()).toBe(before.replace("seed", "seed-run"));
		expect(await finals()).toHaveLength(finalsBefore + 1);
		expect((await finals()).at(-1)).toContain("counter.txt");
		evidence.push({ id: "production-owner-answer", operationId, outcome, toolRuns: await started(operationId), resumes: await resumed(operationId), finalsAdded: (await finals()).length - finalsBefore,
			ackPersisted: true });
		revoke(invocation.grantId!);
	} finally { path.service.stop(); }
}, 180_000);

test("production Q05: an allow while the session is closed stays ready; the session open delivers it once after an engine restart", async () => {
	const operationId = await heldCall("production-q05");
	let live = false;
	const path = ownerPath(() => live);
	try {
		const req = path.request(operationId);
		await path.answer(req.decisionId, req.proposalDigest);
		expect(await path.deliveries[0]).toEqual({ state: "engine_unavailable" });
		const invocation = store!.toolPermissions.invocationByRequest(req.id)!;
		expect(store!.toolPermissions.invocation(invocation.id)!.state).toBe("ready");
		expect(await started(operationId)).toBe(0);
		await restart();
		live = true;
		const finalsBefore = (await finals()).length;
		const ready = await path.deliverer.deliverReady("agent-conv");
		// B1: earlier calls of this file whose accepted continuation the ledger still held as queued are reconciled once as
		// duplicates (the engine already had them; nothing re-runs); this call is the only real resume.
		expect(ready.filter((outcome) => outcome.state !== "duplicate")).toEqual([expect.objectContaining({ state: "resumed" })]);
		expect(await path.deliverer.deliverReady("agent-conv")).toEqual([]);
		expect(await started(operationId)).toBe(1);
		expect(await resumed(operationId)).toBe(1);
		expect(await finals()).toHaveLength(finalsBefore + 1);
		evidence.push({ id: "production-Q05-session-open", operationId, first: "engine_unavailable", onOpen: ready, toolRuns: await started(operationId), resumes: await resumed(operationId) });
		revoke(invocation.grantId!);
	} finally { path.service.stop(); }
}, 180_000);
