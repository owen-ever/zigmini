/**
 * 294 item 11: an existing agent moves to managed permissions only through the owner's answer, at an idle boundary.
 *
 * Real pinned engine clone with the agent-tool-authority patch, a real gateway Store (temp folder) and the gateway
 * migration card. Model answers come from a local scripted HTTP server; no paid or subscription model is called. Every
 * wait is an exact RPC event with a bounded timeout.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { manifestOf, verifyHashes } from "../../src/engine/install.ts";
import { Store } from "../../src/store.ts";
import { legacyToolScopes } from "../../src/agent/definition.ts";
import { agentToolHttp, type AgentToolClients } from "../../src/agent/tool-permissions.ts";
import { enginePolicy } from "../../src/agent/tool-delivery.ts";

const REPO = new URL("../../", import.meta.url).pathname;
const PATCHES = join(REPO, "host/omo-check/patches");
const PATCH = "omo-5.1.51-agent-tool-authority.patch";
const SOURCE = process.env.AGENT_TOOL_ENGINE_SOURCE ?? join(homedir(), ".zigmini/omo/5.1.51-zgw.4");
const REAL_HOME = homedir();
const MODEL = { id: "fixture-tools", provider: "openai", api: "openai-responses", input: ["text"],
	contextWindow: 200000, maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const PROBE = { path: "counter.txt", edits: [{ oldText: "seed", newText: "seed-run" }] };
const STEP_TIMEOUT = 30_000;
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const KNOWLEDGE = "/agents/agent-m/knowledge";

type Json = Record<string, unknown>;
function object(value: unknown): Json {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("fixture_object_required");
	return value as Json;
}

let temp = "";
let engine = "";
let native = "";
const events = new EventEmitter();
let server: ReturnType<typeof Bun.serve> | undefined;
let current: { manager: any; runtime: any; handler: any } | undefined;
let sequence = 0;
let store: Store | undefined;
/** Runs inside the scripted model request, i.e. while the engine turn is in flight. */
let duringTurn: (() => void) | null = null;
const savedEnv = { ...process.env };
const savedCwd = process.cwd();
const realFetch = globalThis.fetch;
const evidence: Json[] = [];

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

function message(text: string, n: number): Json {
	return { type: "message", id: `msg_${n}`, role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] };
}

/** A prompt gets one edit call; its tool result gets a text answer. */
function scripted(body: Json, n: number): Response {
	const input = Array.isArray(body.input) ? body.input.map(object) : [];
	const last = input.at(-1) ?? {};
	const item = last.type === "function_call_output" ? message(`WAITING:${String(last.output ?? "")}`, n)
		: { type: "function_call", id: `fc_${n}`, call_id: `call_${n}`, name: "edit", arguments: JSON.stringify(PROBE), status: "completed" };
	const frames = [
		{ type: "response.output_item.added", output_index: 0, item: item.type === "message" ? { ...item, content: [] } : { ...item, arguments: "" } },
		...(item.type === "function_call"
			? [{ type: "response.function_call_arguments.delta", item_id: item.id, output_index: 0, delta: item.arguments },
				{ type: "response.function_call_arguments.done", item_id: item.id, output_index: 0, arguments: item.arguments }]
			: []),
		{ type: "response.output_item.done", output_index: 0, item },
		{ type: "response.completed", response: { id: `resp_${n}`, status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
	];
	return new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}

function buildCandidate(): string {
	const manifest = manifestOf("5.1.51", PATCHES);
	if (!manifest) throw new Error("manifest_missing");
	const root = join(temp, "engine");
	const copy = Bun.spawnSync(["cp", "-cR", SOURCE, root]);
	if (copy.exitCode !== 0) throw new Error(`engine_clone_failed:${copy.stderr.toString()}`);
	if (manifest.patches.includes(PATCH)) {
		const base = join(root, manifest.patchRoot);
		// The source engine (5.1.51-zgw.4) ends at the Terra patch: apply every later manifest patch in order (memory receipts, then this one).
		for (const patch of manifest.patches.slice(manifest.patches.indexOf("omo-5.1.51-chatgpt-terra.patch") + 1)) for (const [path, text] of applyPatch(readFileSync(join(PATCHES, patch), "utf8"), (path) => readFileSync(join(base, path), "utf8"))) {
			if (!manifest.files.some((file) => file.path === `${manifest.patchRoot}/${path}`)) throw new Error(`patch_unlisted:${path}`);
			writeFileSync(join(base, path), text);
		}
	}
	verifyHashes(root, manifest, "patchedSha256");
	return root;
}

async function open() {
	const { ModelRuntime } = await import(`${native}/core/model-runtime.js`);
	const { AuthStorage } = await import(`${native}/core/auth-storage.js`);
	const { SessionManager } = await import(`${native}/core/session-manager.js`);
	const { createAgentSessionRuntime } = await import(`${native}/core/agent-session-runtime.js`);
	const { createCliRuntimeFactory } = await import(`${native}/main.js`);
	const { parseArgs } = await import(`${native}/cli/args.js`);
	const { createRpcConnectionHandler } = await import(`${native}/modes/rpc/connection-handler.js`);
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
	const parsed = parseArgs(["--mode", "rpc", "--no-extensions", "--no-skills", "--no-context-files",
		"--no-prompt-templates", "--no-themes", "--permission-preset=full-access"]);
	if (parsed.diagnostics.length) throw new Error("native_cli_arguments");
	const factory = createCliRuntimeFactory({ parsed, cwd: join(temp, "work"), agentDir, appMode: "rpc" }, { modelRuntime });
	const manager = SessionManager.create(join(temp, "work"), join(temp, "sessions"));
	const runtime = await createAgentSessionRuntime(factory, { cwd: join(temp, "work"), agentDir, sessionManager: manager,
		launchProfile: { cwd: join(temp, "work"), promptSurface: "app", autoTitle: false, retryFallback: { modelFallback: false, fallbackChains: {} } } });
	const handler = createRpcConnectionHandler(runtime, { writeRaw(chunk: string) {
		for (const line of chunk.split("\n").filter(Boolean)) events.emit("rpc", object(JSON.parse(line)));
	}, waitForBackpressure: async () => {} });
	await handler.ready;
	return { manager, runtime, handler };
}

async function ok(type: string, params: Json = {}): Promise<Json> {
	if (!current) throw new Error("native_runtime_missing");
	const id = `migration-${++sequence}`;
	const response = waitFor((event) => event.type === "response" && event.id === id, type);
	try {
		await current.handler.handleInputLine(JSON.stringify({ id, type, ...params }));
		const event = await response.promise;
		if (event.success !== true) throw new Error(`native_rpc:${type}:${String(event.error)}`);
		return event.data === undefined ? {} : object(event.data);
	} finally { response.cancel(); }
}

/** One prompt to agent_end; `idle` runs exactly at that boundary (what Hub.toolMigrationIdle does on agent_settled). */
async function turn(text: string, idle: () => void): Promise<void> {
	const end = waitFor((event) => event.type === "agent_end", `${text}:agent_end`);
	try {
		await ok("prompt", { message: text, clientInputId: `input-${sequence}` });
		await end.promise;
		await Promise.all(current?.handler.pendingPrompts() ?? []);
		idle();
	} finally { end.cancel(); }
}

const db = () => (store as unknown as { db: import("bun:sqlite").Database }).db;
const mode = (agentId: string) => db().query<{ mode: string }, [string]>("SELECT mode FROM agent_permission_epochs WHERE agent_id = ?").get(agentId)?.mode ?? "legacy";
const texts = () => (current?.manager.buildSessionContext().messages ?? []).filter((entry: Json) => entry.role === "assistant")
	.map((entry: Json) => (Array.isArray(entry.content) ? entry.content : []).map(object).map((part) => String(part.text ?? "")).join(""));
const toolResults = () => (current?.manager.buildSessionContext().messages ?? []).filter((entry: Json) => entry.role === "toolResult");
const fields = (web: boolean) => ({ fields: { name: "M", description: "d", tools: { web } }, origins: (web ? { "tools.web": "defaults" } : {}) as Record<string, string> });
function answer(decisionId: string, digest: string, items: Record<string, string>) {
	return store!.answerAgentToolDecision(decisionId, { expectedRevision: store!.getDecision(decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
		response: { toolMigration: { proposalDigest: digest, items } } } as never, OWNER);
}
async function pushPolicy(agentId: string) {
	const { view, grants } = store!.toolPermissions.policyGrants(agentId);
	const policy = enginePolicy(view, grants);
	return { policy, ack: await ok("zgw.agent_tool_policy", { policy }) };
}

beforeAll(async () => {
	temp = mkdtempSync(join(tmpdir(), "agent-tool-migration-"));
	for (const dir of ["home", "agent", "sessions", "work", "store"]) mkdirSync(join(temp, dir));
	writeFileSync(join(temp, "work/counter.txt"), "seed\n");
	store = new Store(join(temp, "store"));
	store.createConversation("conv-m", "M");
	store.createConversation("conv-d", "D");
	engine = buildCandidate();
	native = join(engine, "node_modules/@code-yeongyu/senpi/dist");
	let n = 0;
	server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const body = object(await request.json());
		const hook = duringTurn;
		duringTurn = null;
		hook?.();
		return scripted(body, ++n);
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
		const evidenceDir = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR ?? savedEnv.ZGW_AGENT_TOOL_EVIDENCE_DIR;
		const out = evidenceDir ? join(evidenceDir, "migration-contract.json") : null;
		if (out) mkdirSync(join(out, ".."), { recursive: true });
		if (out) writeFileSync(out, JSON.stringify({ test: "test/contract/agent-tool-migration.contract.test.ts", engine: SOURCE.replace(REAL_HOME, "~") + " (APFS clone, agent-tool-authority patch applied)",
			model: "local scripted HTTP fixture (no paid or subscription model)", scenarios: evidence }, null, 2) + "\n");
		if (temp) {
			const trash = join(REAL_HOME, ".Trash", basename(temp) + "-" + crypto.randomUUID());
			renameSync(temp, trash);
			console.log("AGENT_TOOL_MIGRATION_CLEANUP", JSON.stringify({ source: basename(temp), destination: trash.replace(REAL_HOME, "~"), action: "move_to_trash" }));
		}
	}
}, 60_000);

test("Q18/Q20: an answer during a running turn lets it finish under legacy; managed starts at the idle boundary with only the confirmed scopes", async () => {
	// Given: a legacy agent with defaults web true gets one card listing each scope with its source.
	const card = store!.createAgentToolMigration("agent-m", "conv-m", legacyToolScopes(fields(true), KNOWLEDGE))!;
	expect(card.items.map((item) => [item.id, item.source])).toEqual([["knowledge_read", "implicit"], ["knowledge_write", "implicit"], ["history_search", "implicit"], ["web", "defaults"]]);
	expect(store!.toolPermissions.grants("agent-m")).toEqual([]);
	// When: the owner confirms two scopes while the engine is in the middle of a real turn.
	const seen: Json = {};
	duringTurn = () => {
		answer(card.decisionId, card.proposalDigest, { knowledge_read: "allow", knowledge_write: "deny", history_search: "deny", web: "allow" });
		seen.modeDuringTurn = mode("agent-m");
	};
	// The fresh session has no pushed policy: its legacy scope runs the edit, and the turn must finish with that result.
	await turn("legacy work", () => {
		seen.modeAtEnd = mode("agent-m");
		seen.switched = store!.toolPermissions.applyMigrationAtIdle("agent-m");
	});
	// Then: the turn completed, the mode stayed legacy until agent_end, and the switch happened exactly there.
	expect(texts().at(-1)).toStartWith("WAITING:Successfully replaced");
	expect(seen).toEqual({ modeDuringTurn: "legacy", modeAtEnd: "legacy", switched: true });
	expect(mode("agent-m")).toBe("managed");
	const { policy, ack } = await pushPolicy("agent-m");
	expect([...policy.grants].sort((a, b) => a.toolName.localeCompare(b.toolName))).toEqual([{ toolName: "read", resources: [`path:${KNOWLEDGE}`] }, { toolName: "web_search", resources: ["provider:engine/web_search"] }]);
	expect(ack.revision).toBe(policy.revision);
	evidence.push({ scenario: "Q18 confirm during turn", items: card.items.map((item) => item.id), ...seen, policyGrants: policy.grants.map((g) => g.toolName), engineAck: ack.revision });
});

test("a declined card switches to managed with zero grants: the engine holds the next tool call and nothing is granted implicitly", async () => {
	const card = store!.createAgentToolMigration("agent-d", "conv-d", legacyToolScopes(fields(false), KNOWLEDGE))!;
	answer(card.decisionId, card.proposalDigest, { knowledge_read: "deny", knowledge_write: "deny", history_search: "deny" });
	expect(store!.toolPermissions.applyMigrationAtIdle("agent-d")).toBe(true);
	const { policy } = await pushPolicy("agent-d");
	expect(policy.grants).toEqual([]);
	const before = toolResults().length;
	const counterBefore = readFileSync(join(temp, "work/counter.txt"), "utf8");
	await turn("run the probe", () => {});
	const results = toolResults().slice(before);
	expect(results).toHaveLength(1);
	const held = JSON.parse(String(object((object(results[0]).content as unknown[])[0]).text));
	expect(held.state).toBe("permission_pending");
	expect(readFileSync(join(temp, "work/counter.txt"), "utf8")).toBe(counterBefore);
	expect(store!.toolPermissions.grants("agent-d")).toEqual([]);
	evidence.push({ scenario: "decline then held call", heldState: held.state, grants: 0, counterUntouched: true });
});

test("migrate route returns the same card to the verified owner and refuses a managed agent", async () => {
	const deps = { ledger: store!.toolPermissions, clients: { principal: () => OWNER } as unknown as AgentToolClients, changed: () => {},
		migration: (agentId: string) => store!.createAgentToolMigration(agentId, "conv-m", legacyToolScopes(fields(false), KNOWLEDGE)) };
	const call = (agentId: string) => agentToolHttp(new Request(`http://127.0.0.1:8700/api/agents/${agentId}/tool-permissions/migrate`,
		{ method: "POST", body: JSON.stringify({ operationId: crypto.randomUUID() }) }), { trusted: true, device: null }, deps);
	const first = await (await call("agent-r")).json();
	expect((await (await call("agent-r")).json()).decisionId).toBe(first.decisionId);
	expect((await call("agent-m")).status).toBe(409);
	expect(store!.toolPermissions.grants("agent-r")).toEqual([]);
	evidence.push({ scenario: "migrate route", sameCard: true, managedRefused: 409 });
});
