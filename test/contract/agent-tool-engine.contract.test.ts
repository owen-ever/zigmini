/**
 * 294 item 3: the registered-agent tool authority inside the real OMO engine.
 *
 * The candidate engine is an APFS clone of the installed pinned build in a temp folder, with the
 * manifest's agent-tool-authority patch applied by the gateway's own patch applier and every
 * manifest patched hash verified. The installed engine is only read. Model responses come from a
 * local scripted HTTP server; no paid or subscription model is called.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { manifestOf, verifyHashes } from "../../src/engine/install.ts";

const REPO = new URL("../../", import.meta.url).pathname;
const PATCHES = join(REPO, "host/omo-check/patches");
const PATCH = "omo-5.1.51-agent-tool-authority.patch";
const SOURCE = process.env.AGENT_TOOL_ENGINE_SOURCE ?? join(homedir(), ".zigmini/omo/5.1.51-zgw.4");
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
		item = { type: "function_call", id: "fc_probe", call_id: "call_probe", name: "edit",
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

async function open(sessionPath?: string) {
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
const entries = (customType: string) => (current?.manager.getEntries() ?? []).filter((entry: Json) => entry.type === "custom" && entry.customType === customType);
const assistantTexts = () => (current?.manager.buildSessionContext().messages ?? [])
	.filter((entry: Json) => entry.role === "assistant")
	.map((entry: Json) => (Array.isArray(entry.content) ? entry.content : []).map(object).map((part) => String(part.text ?? "")).join(""));
const toolResults = () => (current?.manager.buildSessionContext().messages ?? []).filter((entry: Json) => entry.role === "toolResult");

const shared: { operationId?: string } = {};

beforeAll(async () => {
	temp = mkdtempSync(join(tmpdir(), "agent-tool-engine-"));
	for (const dir of ["home", "agent", "sessions", "work"]) mkdirSync(join(temp, dir));
	writeFileSync(join(temp, "work/counter.txt"), UNTOUCHED);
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
		if (temp) {
			const trash = join(REAL_HOME, ".Trash", `${basename(temp)}-${crypto.randomUUID()}`);
			renameSync(temp, trash);
			console.log("AGENT_TOOL_ENGINE_CLEANUP", JSON.stringify({ source: basename(temp), destination: trash.replace(REAL_HOME, "~"), action: "move_to_trash" }));
		}
	}
}, 60_000);

test("Q12: an ungranted direct call under the full-access preset is held once and never runs", async () => {
	// Given: the host pushed an empty policy; the native preset alone would allow edit.
	expect(await ok("zgw.agent_tool_policy", { policy: { revision: 1, grants: [] } })).toEqual({ revision: 1, grants: 0, missing: "hold" });
	// When: the model's first answer calls edit directly.
	await turn("prompt", { message: "run the probe", clientInputId: "input-probe-1" });
	// Then: the call ended with one pending result, the command never ran, one operation is stored.
	const results = toolResults();
	expect(results).toHaveLength(1);
	const pending = JSON.parse(object(results[0]).content ? String(object((object(results[0]).content as unknown[])[0]).text) : "{}");
	expect(pending.state).toBe("permission_pending");
	expect(typeof pending.operationId).toBe("string");
	expect(counter()).toBe(UNTOUCHED);
	expect(entries("agent_tool_operation")).toHaveLength(1);
	expect(assistantTexts().at(-1)).toContain("permission_pending");
	shared.operationId = pending.operationId;
}, 60_000);

test("Q05: after consent and two restarts the stored call runs once and the original work continues once", async () => {
	const operationId = shared.operationId;
	if (!operationId) throw new Error("held_operation_missing");
	// Given: no grant yet, so the host cannot execute the stored operation.
	expect(await ok("zgw.agent_tool_execute", { operationId })).toMatchObject({ executed: false, state: "not_granted" });
	expect(counter()).toBe(UNTOUCHED);
	// When: the grant is applied, the engine restarts, and the host re-applies the latest policy.
	await ok("zgw.agent_tool_policy", { policy: { revision: 2, grants: [{ toolName: "edit" }] } });
	await restart();
	await ok("zgw.agent_tool_policy", { policy: { revision: 2, grants: [{ toolName: "edit" }] } });
	const first = await ok("zgw.agent_tool_execute", { operationId });
	const again = await ok("zgw.agent_tool_execute", { operationId });
	// Then: the real tool ran exactly once and the second request returned the stored result.
	expect(first).toMatchObject({ executed: true, state: "succeeded" });
	expect(again).toMatchObject({ executed: false, state: "succeeded" });
	expect(counter()).toBe(EDITED);
	// When: another restart, then the same continuation is delivered twice.
	await restart();
	await ok("zgw.agent_tool_policy", { policy: { revision: 2, grants: [{ toolName: "edit" }] } });
	const pendingBefore = toolResults().length;
	await turn("zgw.agent_tool_resume", { operationId, continuationId: "continuation-1" });
	const duplicate = await ok("zgw.agent_tool_resume", { operationId, continuationId: "continuation-1" });
	// Then: one continuation, the original call's real output reached the model, no second run.
	expect(duplicate).toMatchObject({ accepted: false, duplicate: true });
	expect(entries("agent_tool_resume")).toHaveLength(1);
	expect(entries("agent_tool_result")).toHaveLength(1);
	const finals = assistantTexts().filter((text: string) => text.startsWith("FINAL:"));
	expect(finals).toHaveLength(1);
	expect(finals[0]).toContain("counter.txt");
	expect(finals[0]).not.toContain("permission_pending");
	expect(toolResults()).toHaveLength(pendingBefore);
	expect(entries("agent_tool_operation")).toHaveLength(1);
	expect(counter()).toBe(EDITED);
}, 120_000);

test("Q10/Q12: executeTool, nested calls, the Cursor bridge and raw RPC bash meet the same authority", async () => {
	// Given: a refusing policy while the native full-access preset stays active.
	await ok("zgw.agent_tool_policy", { policy: { revision: 3, grants: [], missing: "deny" } });
	const live = session();
	// When/Then: ctx.executeTool (codemode and extensions) is blocked by the authority.
	await expect(live.executeTool("edit", PROBE)).rejects.toThrow("agent_tool_denied");
	// Nested ctx.executeTool from inside a running tool call.
	const nested = await live._executeNestedToolCall("parent-call", "edit", PROBE, {});
	expect(JSON.stringify(nested)).toContain("agent_tool_denied");
	// Cursor exec bridge: wired preflight blocks; a missing preflight fails closed.
	const { createCursorExecBridge } = await import(`${native}/core/cursor-exec-bridge.js`);
	const run = new AbortController();
	const bridgeOptions = { getAbortSignal: () => run.signal, emitEvent: async () => {},
		getTool: (name: string) => live.agent.state.tools.find((tool: { name: string }) => tool.name === name) };
	const wired = createCursorExecBridge({ ...bridgeOptions, preflightToolCall: (event: Json) =>
		live.preflightToolCall({ id: event.toolCallId, name: event.toolName }, event.input, { waitForEventQueue: false }) });
	expect(JSON.stringify(await wired.piEdit({ toolCallId: "cursor-1", args: PROBE }))).toContain("agent_tool_denied");
	const bare = createCursorExecBridge(bridgeOptions);
	expect(JSON.stringify(await bare.piEdit({ toolCallId: "cursor-2", args: PROBE }))).toContain("preflight is unavailable");
	// Raw RPC bash from the host channel.
	const raw = await rpc("bash", { command: "printf rpc > rpc.txt" });
	expect(raw.success).toBe(false);
	expect(String(raw.error)).toContain("agent_tool_denied");
	expect(existsSync(join(temp, "work/rpc.txt"))).toBe(false);
	expect(counter()).toBe(EDITED);
}, 60_000);

test("Q10: MCP dispatch checks the inner proxy identity and its fence re-checks before dispatch", async () => {
	const { authorizeToolDispatch } = await import(`${native}/core/extensions/builtin/permission-system/dispatch.js`);
	const live = session();
	const ctx = { cwd: join(temp, "work"), agentDir: join(temp, "agent"), sessionManager: live.sessionManager, hasUI: false };
	const call = { toolName: "mcp_fixture_echo", toolCallId: "mcp-1", input: { text: "hi" },
		identity: { owner: "mcp:fixture", operation: "echo", metadata: "fixture-v1" } };
	// Given: no grant for the inner MCP operation.
	await ok("zgw.agent_tool_policy", { policy: { revision: 4, grants: [], missing: "deny" } });
	await expect(authorizeToolDispatch(live.sessionManager, call, ctx, undefined)).rejects.toThrow("agent_tool_denied");
	// A grant for a different inner operation behind the same exposed name does not match.
	await ok("zgw.agent_tool_policy", { policy: { revision: 5, grants: [{ toolName: "mcp_fixture_echo", owner: "mcp:fixture", operation: "delete" }] } });
	await expect(authorizeToolDispatch(live.sessionManager, call, ctx, undefined)).rejects.toThrow("agent_tool_denied");
	// When: the exact inner identity is granted, the native preset allows, and a fence is returned.
	await ok("zgw.agent_tool_policy", { policy: { revision: 6, grants: [{ toolName: "mcp_fixture_echo", owner: "mcp:fixture", operation: "echo" }] } });
	const fence = await authorizeToolDispatch(live.sessionManager, call, ctx, undefined);
	expect(fence()).toBe(true);
	// Then: revoking before dispatch closes the same fence.
	await ok("zgw.agent_tool_policy", { policy: { revision: 7, grants: [], missing: "deny" } });
	expect(fence()).toBe(false);
}, 60_000);

test("Q11: a governed eval is forced into the QuickJS isolate and its tool proxy meets the authority", async () => {
	const { enforceAgentIsolation, agentAuthorityGoverns } = await import(`${codemode}/tool/eval-tool.ts`);
	const { sandboxCellExecutor } = await import(`${codemode}/kernels/sandbox/sandbox-cell.ts`);
	const live = session();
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
