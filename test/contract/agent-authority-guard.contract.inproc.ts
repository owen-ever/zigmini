/**
 * Improvement 474: the agent authority guard (host/omo-bridge/agent-authority-guard.ts) inside the real OMO engine.
 *
 * The engine is the pinned build cloned with the manifest patches (test/fixtures/agent-tool-engine.ts), started under the
 * native full-access preset like a managed agent session, with the guard loaded as an extension (-e) and the session
 * context the Hub gives the session. The front check is the engine authority the Hub registers with zgw.agent_tool_policy;
 * "missing" means the Hub never registered it (a failed bind or policy push, src/hub.ts bindAgentTools). Model responses come
 * from a local scripted HTTP server; no paid or subscription model and no gateway is called.
 * The engine runs in this one process, so the loop and the tool host are not apart: this file covers the guard's decisions
 * and a fault inside the guard. The production topology (the real bridge, loop and tool host apart) is
 * agent-authority-guard-bridge.contract.test.ts.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { AUTHORITY_MISSING, GUARD_FAILED } from "../../host/omo-bridge/agent-authority-guard.ts";
import { AGENT_AUTHORITY_REGISTRY } from "../../src/engine/index.ts";
import { buildEngineClone, object, type Json } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

const GUARD = join(import.meta.dir, "../../host/omo-bridge/agent-authority-guard.ts");
const MODEL = { id: "fixture-tools", provider: "openai", api: "openai-responses", input: ["text"],
	contextWindow: 200000, maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const TURN_WRITE = { path: "turn.txt", content: "ran\n" };
const MANAGED = { zgw_conv: "conv-fixture", zgw_role: "agent", zgw_agent: "agent-fixture", zgw_tool_authority: "managed" };
const MAIN = { zgw_conv: "main", zgw_role: "main" };
const STEP_TIMEOUT = 30_000;

let temp = "";
let native = "";
const events = new EventEmitter();
let server: ReturnType<typeof Bun.serve> | undefined;
let current: { manager: any; runtime: any; handler: any } | undefined;
let sequence = 0;
let responses = 0;
const guardLog: string[] = [];
const savedEnv = { ...process.env };
const savedCwd = process.cwd();
const realFetch = globalThis.fetch;
const realError = console.error;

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
	const id = ++responses;
	const item: Json = input.at(-1)?.type === "function_call_output"
		? { type: "message", id: `msg_${id}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: "DONE", annotations: [] }] }
		: { type: "function_call", id: `fc_${id}`, call_id: `call_${id}`, name: "write", arguments: JSON.stringify(TURN_WRITE), status: "completed" };
	const frames = [
		{ type: "response.output_item.added", output_index: 0, item: item.type === "message" ? { ...item, content: [] } : { ...item, arguments: "" } },
		...(item.type === "function_call"
			? [{ type: "response.function_call_arguments.delta", item_id: item.id, output_index: 0, delta: item.arguments },
				{ type: "response.function_call_arguments.done", item_id: item.id, output_index: 0, arguments: item.arguments }]
			: []),
		{ type: "response.output_item.done", output_index: 0, item },
		{ type: "response.completed", response: { id: `resp_${id}`, status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
	];
	return new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}

async function open(sessionContext: Record<string, string>) {
	const engine = join(temp, "engine");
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
	const parsed = parseArgs(["--mode", "rpc", "--no-extensions", "-e", GUARD, "--no-skills", "--no-context-files",
		"--no-prompt-templates", "--no-themes", "--permission-preset=full-access"]);
	if (parsed.diagnostics.length) throw new Error("native_cli_arguments");
	const work = join(temp, "work");
	const factory = createCliRuntimeFactory({ parsed, cwd: work, agentDir, appMode: "rpc" }, { modelRuntime });
	const manager = SessionManager.create(work, join(temp, "sessions"));
	const runtime = await createAgentSessionRuntime(factory, { cwd: work, agentDir, sessionManager: manager,
		launchProfile: { cwd: work, promptSurface: "app", autoTitle: false, sessionKind: "interactive", sessionContext,
			retryFallback: { modelFallback: false, fallbackChains: {} } } });
	const handler = createRpcConnectionHandler(runtime, { writeRaw(chunk: string) {
		for (const line of chunk.split("\n").filter(Boolean)) events.emit("rpc", object(JSON.parse(line)));
	}, waitForBackpressure: async () => {} });
	await handler.ready;
	current = { manager, runtime, handler };
	await ok("set_model", { provider: "openai", modelId: MODEL.id });
}

async function ok(type: string, params: Json = {}): Promise<Json> {
	if (!current) throw new Error("native_runtime_missing");
	const id = `authority-guard-${++sequence}`;
	const response = waitFor((event) => event.type === "response" && event.id === id, type);
	try {
		await current.handler.handleInputLine(JSON.stringify({ id, type, ...params }));
		const event = await response.promise;
		if (event.success !== true) throw new Error(`native_rpc:${type}:${String(event.error)}`);
		return event.data === undefined ? {} : object(event.data);
	} finally { response.cancel(); }
}
async function turn(message: string): Promise<void> {
	const end = waitFor((event) => event.type === "agent_end", "agent_end");
	try {
		await ok("prompt", { message, clientInputId: `input-${++sequence}` });
		await end.promise;
		await Promise.all(current?.handler.pendingPrompts() ?? []);
	} finally { end.cancel(); }
}
const session = () => current?.runtime.session;
const file = (name: string) => join(temp, "work", name);
const lastToolText = () => {
	const results = (current?.manager.buildSessionContext().messages ?? []).filter((entry: Json) => entry.role === "toolResult");
	const content = object(results.at(-1) ?? {}).content;
	return Array.isArray(content) ? content.map(object).map((part) => String(part.text ?? "")).join("") : "";
};

beforeAll(async () => {
	temp = mkdtempSync(join(tmpdir(), "agent-authority-guard-"));
	for (const dir of ["home", "agent", "sessions", "work"]) mkdirSync(join(temp, dir));
	const engine = buildEngineClone(temp);
	if (engine !== join(temp, "engine")) throw new Error("engine_clone_location");
	native = join(engine, "node_modules/@code-yeongyu/senpi/dist");
	server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) { return scripted(object(await request.json())); } });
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
	console.error = (...args: unknown[]) => {
		const line = args.map(String).join(" ");
		if (line.startsWith("agent authority guard:")) guardLog.push(line);
		else realError(...args);
	};
	await open(MANAGED);
}, 180_000);

afterAll(async () => {
	try { await current?.handler.dispose(); }
	finally {
		console.error = realError;
		server?.stop(true);
		events.removeAllListeners();
		globalThis.fetch = realFetch;
		process.chdir(savedCwd);
		for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
		Object.assign(process.env, savedEnv);
		if (temp) {
			removeOwnedTemp(temp);
			console.log("AGENT_AUTHORITY_GUARD_CLEANUP", JSON.stringify({ source: basename(temp), action: "remove" }));
		}
	}
}, 60_000);

test("a managed agent session whose authority was never registered cannot run a tool call", async () => {
	// Given: a managed agent session under full-access; the Hub's policy push is missing, so the engine has no authority.
	expect(session().hasExternalPermissionAuthority()).toBe(false);
	// When: the model's answer calls write.
	await turn("write the file");
	// Then: the guard refused the call before it ran and logged who, which tool and why.
	expect(lastToolText()).toContain(AUTHORITY_MISSING);
	expect(existsSync(file("turn.txt"))).toBe(false);
	expect(guardLog).toHaveLength(1);
	expect(guardLog[0]).toContain("agent=agent-fixture conv=conv-fixture tool=write");
	expect(guardLog[0]).toContain(`reason=${AUTHORITY_MISSING}`);
	// The engine's own tool entry point meets the same hook.
	await expect(session().executeTool("write", { path: "direct.txt", content: "x" })).rejects.toThrow(AUTHORITY_MISSING);
	expect(existsSync(file("direct.txt"))).toBe(false);
}, 60_000);

test("after the Hub registers the policy, a granted call runs and an ungranted one is still held by the engine", async () => {
	guardLog.length = 0;
	// Given: the policy grants write.
	expect(await ok("zgw.agent_tool_policy", { policy: { revision: 1, grants: [{ toolName: "write" }] } })).toMatchObject({ revision: 1, grants: 1 });
	// When/Then: the granted call runs unchanged.
	await session().executeTool("write", { path: "granted.txt", content: "granted\n" });
	expect(readFileSync(file("granted.txt"), "utf8")).toBe("granted\n");
	// When: a policy without the grant is in place and the model calls write again.
	await ok("zgw.agent_tool_policy", { policy: { revision: 2, grants: [] } });
	await turn("write the file again");
	// Then: the engine authority held it for consent (the card path); the guard never saw it.
	expect(JSON.parse(lastToolText()).state).toBe("permission_pending");
	expect(existsSync(file("turn.txt"))).toBe(false);
	expect(guardLog).toEqual([]);
}, 60_000);

test("a fault inside the guard refuses the call instead of letting it through", async () => {
	guardLog.length = 0;
	await ok("zgw.agent_tool_policy", { policy: { revision: 3, grants: [{ toolName: "write" }] } });
	const registry = (globalThis as Record<symbol, unknown>)[AGENT_AUTHORITY_REGISTRY];
	// Given: the authority allows write, but the guard's registry lookup throws (a Proxy is not a WeakMap receiver).
	(globalThis as Record<symbol, unknown>)[AGENT_AUTHORITY_REGISTRY] = new Proxy(registry as object, {});
	try {
		await expect(session().executeTool("write", { path: "fault.txt", content: "x" })).rejects.toThrow(GUARD_FAILED);
	} finally { (globalThis as Record<symbol, unknown>)[AGENT_AUTHORITY_REGISTRY] = registry; }
	expect(existsSync(file("fault.txt"))).toBe(false);
	expect(guardLog).toHaveLength(1);
	expect(guardLog[0]).toContain(`reason=${GUARD_FAILED}`);
	// When the lookup works again, the same call runs.
	await session().executeTool("write", { path: "fault.txt", content: "ok\n" });
	expect(readFileSync(file("fault.txt"), "utf8")).toBe("ok\n");
}, 60_000);

test("a main session with the guard loaded and no authority keeps running its tools", async () => {
	guardLog.length = 0;
	await current?.handler.dispose();
	// Given: a gateway main session (no agent authority by design) with the same extension list.
	await open(MAIN);
	expect(session().hasExternalPermissionAuthority()).toBe(false);
	// When/Then: its calls run and the guard stays silent.
	await turn("write the file");
	expect(readFileSync(file("turn.txt"), "utf8")).toBe("ran\n");
	expect(guardLog).toEqual([]);
}, 60_000);
