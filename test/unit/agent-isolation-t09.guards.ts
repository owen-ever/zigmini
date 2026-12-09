import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { isolationBaseRoot } from "../fixtures/contract-engine.ts";
import { removeOwnedTempAtExit } from "../fixtures/owned-temp.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Guards for plan agent-isolation-review-20261114 todo 9 (provider-native request variants and native image saving). ENGINE_GUARDS
// apply the candidate patches of `root` (a mutated t09 patch in a mutation run) to a fresh clone of the E2 engine (read only) and drive
// the real engine modules: the last check of a provider request, the builtin request hooks of server search, image generation,
// Anthropic bash and native tool search, the per-session image bypass and the saving of a governed session's native image through its
// output owner. No provider, network or model is used: hooks get payloads, the output owner is a local stand-in of the host's executor.
type Json = Record<string, any>;
export interface Modules {
	engine(): Promise<Engine>;
	disposeEngine(): void;
}
export interface Engine {
	readonly core: Json;
	readonly dispatch: Json;
	readonly openaiSearch: Json;
	readonly anthropicSearch: Json;
	readonly websearch: Json;
	readonly imageGen: Json;
	readonly externalize: Json;
	readonly imageState: Json;
	readonly bash: Json;
	readonly toolSearch: Json;
	readonly claudeOptions: Json;
	readonly claudeTools: Json;
}

const DIST = "node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin";
const DENIED = "senpi:no-turn-retry:agent_provider_authority_denied";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const RESPONSES = { provider: "fixture-responses", id: "fixture-native", api: "openai-responses", baseUrl: "http://127.0.0.1:9/v1",
	compat: { supportsWebSearchPreview: true, supportsImageGeneration: true } };
const MESSAGES = { provider: "fixture-anthropic", id: "fixture-claude", api: "anthropic-messages", baseUrl: "http://127.0.0.1:9", compat: { supportsWebSearch: true, supportsToolReferences: true } };
const MOONSHOT = { provider: "moonshotai", id: "fixture-kimi", api: "openai-completions", baseUrl: "http://127.0.0.1:9/v1", compat: { supportsWebSearch: true } };
const OPENROUTER = { provider: "openrouter", id: "fixture-or", api: "openai-completions", baseUrl: "http://127.0.0.1:9/v1", compat: { supportsWebSearch: true } };
const PLAIN = { provider: "fixture-plain", id: "fixture-plain", api: "openai-completions", baseUrl: "http://127.0.0.1:9/v1" };
/** A Claude SDK lane model: its requests are Claude Agent SDK query options, not a wire body (anthropic-subscription/stream.js). */
const SDK = { provider: "anthropic-subscription", id: "fixture-claude", api: "claude-sdk-oauth", baseUrl: "claude-sdk-oauth" };
/**
 * The query options the engine's own builder makes for one Claude SDK request (options.js buildAnthropicSubscriptionQueryOptions), plus
 * the custom-tools server stream.js adds (a stand-in record; the Claude SDK is never loaded). A fresh object each call.
 */
function sdkOptions(engine: Engine): Json {
	const built = engine.claudeOptions.buildAnthropicSubscriptionQueryOptions({ model: SDK, context: { systemPrompt: "BASE", messages: [] },
		cwd: process.env.SENPI_CODING_AGENT_DIR, providerSettings: { appendSystemPrompt: true }, tools: [...engine.claudeTools.BUILTIN_SDK_TOOLS] });
	return { ...built, mcpServers: { [engine.claudeTools.CUSTOM_TOOLS_MCP_SERVER_NAME]: { type: "sdk", name: engine.claudeTools.CUSTOM_TOOLS_MCP_SERVER_NAME, instance: {} } } };
}
/**
 * One governed Claude SDK send as the runtime makes it: the baseline is taken from what the engine built, then the hook runs, then the
 * last check. "sent" or the refusal. (`?.`: a candidate without baselines checks the hooked payload alone, which is the fail-first case.)
 */
function sdkSend(engine: Engine, session: object, hook: (payload: Json) => unknown): string {
	const payload = sdkOptions(engine);
	const baseline = engine.dispatch.agentProviderRequestBaseline?.(SDK, payload);
	const next = hook(payload) ?? payload;
	return thrown(() => engine.dispatch.assertAgentProviderRequest(session, SDK, next, baseline))?.message ?? "sent";
}

export async function load(src: string, root: string): Promise<Modules> {
	let built: { readonly temp: string; readonly env: Record<string, string | undefined>; readonly engine: Promise<Engine> } | undefined;
	return {
		engine() {
			if (!built) {
				const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t09-engine-")));
				const env = Object.fromEntries(Object.keys(engineEnv(temp)).map((key) => [key, process.env[key]]));
				Object.assign(process.env, engineEnv(temp));
				built = { temp, env, engine: buildEngine(src, root, temp) };
			}
			return built.engine;
		},
		disposeEngine() {
			if (!built) return;
			for (const [key, value] of Object.entries(built.env)) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
			// The engine's modules stay loaded for the process and later files' imports may get them, so the clone outlives this file.
			removeOwnedTempAtExit(built.temp);
			built = undefined;
		},
	};
}

/** The engine's state folder is a temp one (agent-isolation-t08.guards.ts): Bun's os.homedir ignores a HOME changed at run time. */
function engineEnv(temp: string) {
	const agentDir = join(temp, "agent");
	return { SENPI_CODING_AGENT_DIR: agentDir, OMO_CODING_AGENT_DIR: agentDir, SENPI_OFFLINE: "1", OMO_OFFLINE: "1", SENPI_TEST_AGENT_DIR_GUARD: "1" };
}

/**
 * The E2 engine cloned into `temp` with the candidate manifest's patches from `root`, applied by `src`'s applier. The baseline patched
 * hashes and the candidate's original hashes are checked; the patched hashes are not, so a mutated t09 patch is judged by behavior
 * (the unit test checks the candidate's patched hashes through buildEngineClone). Only the packages a candidate patch writes are
 * cloned; every other package is a link to the read-only source (a whole clone costs about 17 s per mutant), and a patched file
 * must resolve inside the clone, so nothing is ever written through a link.
 */
async function buildEngine(src: string, root: string, temp: string): Promise<Engine> {
	const { manifestOf, verifyHashes } = await import(join(src, "engine/install.ts")) as typeof import("../../src/engine/install.ts");
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts")) as typeof import("../../src/engine/apply-patch.ts");
	const source = isolationBaseRoot();
	const version = (JSON.parse(readFileSync(join(root, "test/fixtures/agent-isolation-baseline.manifest.json"), "utf8")) as { upstream: { omo: string } }).upstream.omo;
	const manifest = (name: string) => {
		const dir = join(temp, `manifest-${name}`);
		mkdirSync(dir);
		writeFileSync(join(dir, `omo-${version}-gateway-port.manifest.json`), readFileSync(join(root, `test/fixtures/agent-isolation-${name}.manifest.json`)));
		const read = manifestOf(version, dir);
		if (!read) throw new Error(`t09_manifest_empty:${name}`);
		return read;
	};
	const baseline = manifest("baseline"), candidate = manifest("candidate");
	verifyHashes(source, baseline, "patchedSha256");
	mkdirSync(engineEnv(temp).SENPI_CODING_AGENT_DIR);
	const engine = join(temp, "engine");
	const packages = [...new Set(candidate.files.map((file) => { const parts = file.path.split("/"); return parts.slice(0, parts[1]!.startsWith("@") ? 3 : 2).join("/"); }))];
	mkdirSync(join(engine, "node_modules"), { recursive: true });
	const linkAll = (dir: string) => {
		for (const entry of readdirSync(join(source, dir))) {
			const rel = `${dir}/${entry}`;
			if (packages.includes(rel)) continue;
			if (packages.some((pkg) => pkg.startsWith(`${rel}/`))) { mkdirSync(join(engine, rel)); linkAll(rel); } else symlinkSync(join(source, rel), join(engine, rel));
		}
	};
	linkAll("node_modules");
	for (const pkg of packages) {
		const copy = Bun.spawnSync(["cp", "-cR", join(source, pkg), join(engine, pkg)]);
		if (copy.exitCode !== 0) throw new Error(`t09_engine_clone_failed:${copy.stderr.toString()}`);
	}
	verifyHashes(engine, candidate, "originalSha256");
	const base = join(engine, candidate.patchRoot);
	const own = realpathSync(engine);
	for (const patch of candidate.patches) {
		for (const [path, text] of applyPatch(readFileSync(join(root, "host/omo-check/patches", patch), "utf8"), (path) => readFileSync(join(base, path), "utf8"))) {
			if (!realpathSync(join(base, path)).startsWith(`${own}/`)) throw new Error(`t09_patch_outside_clone:${path}`);
			writeFileSync(join(base, path), text);
		}
	}
	const at = (path: string) => import(join(engine, DIST, path));
	return {
		core: {
			...(await import(join(engine, "node_modules/@code-yeongyu/senpi/dist/core/sdk.js"))),
			...(await import(join(engine, "node_modules/@code-yeongyu/senpi/dist/core/model-runtime.js"))),
			...(await import(join(engine, "node_modules/@code-yeongyu/senpi/dist/core/auth-storage.js"))),
			...(await import(join(engine, "node_modules/@code-yeongyu/senpi/dist/core/session-manager.js"))),
			...(await import(join(engine, "node_modules/@code-yeongyu/senpi/dist/core/settings-manager.js"))),
			...(await import(join(engine, "node_modules/@code-yeongyu/senpi/dist/core/resource-loader.js"))),
			...(await import(join(engine, "node_modules/@code-yeongyu/senpi/dist/core/extensions/runner.js"))),
			...(await import(join(engine, "node_modules/@earendil-works/pi-ai/dist/utils/event-stream.js"))),
		},
		dispatch: await at("permission-system/dispatch.js"), openaiSearch: await at("openai-web-search/index.js"), anthropicSearch: await at("anthropic-web-search/index.js"),
		websearch: await at("websearch/index.js"), imageGen: await at("openai-image-gen/index.js"), externalize: await at("openai-image-gen/externalize.js"),
		imageState: await at("imagegen/state.js"), bash: await at("anthropic-bash/index.js"), toolSearch: await at("tool-search/native-search.js"),
		claudeOptions: await at("anthropic-subscription/options.js"), claudeTools: await at("anthropic-subscription/tools.js"),
	};
}

/** A session governed by a policy of these grants (the shapes the gateway's enginePolicy pushes), or by `authority` itself. */
function governed(engine: Engine, grants: readonly Json[], authority?: Json): object {
	const session = {};
	engine.dispatch.registerExternalPermissionAuthority(session, authority ?? engine.dispatch.createPolicyPermissionAuthority({ revision: 1, grants, missing: "hold" }));
	return session;
}
/**
 * One builtin extension instance with a stand-in of its pi API; `emit` runs its handlers of an event in order. `tools` are the registered
 * tool names `getAllTools` reports (absent: a host without that call, as before).
 */
function extension(factory: (pi: Json) => void, tools?: readonly string[]) {
	const handlers = new Map<string, ((event: Json, ctx: Json) => unknown)[]>();
	let active: string[] = [];
	factory({ on: (name: string, handler: (event: Json, ctx: Json) => unknown) => handlers.set(name, [...(handlers.get(name) ?? []), handler]), registerTool() {},
		registerCommand() {}, getActiveTools: () => active, setActiveTools: (names: string[]) => { active = names; }, appendEntry() {}, sendMessage() {},
		...(tools === undefined ? {} : { getAllTools: () => tools.map((name) => ({ name })) }) });
	return async (name: string, event: Json, ctx: Json) => {
		let out: unknown;
		for (const handler of handlers.get(name) ?? []) out = await handler(event, ctx);
		return out;
	};
}
const types = (payload: unknown) => ((payload as Json)?.tools as Json[] ?? []).filter((tool) => typeof tool.type === "string" && tool.type !== "function").map((tool) => String(tool.type));
const thrown = (run: () => unknown) => { try { run(); return null; } catch (error) { return error as Error & { code?: string }; } };
const shownUses = (uses: readonly Json[]) => uses.map((use) => `${use.capability}:${use.toolName ?? "none"}`);

/** A stand-in of the host's restricted executor (the output owner): each launch is a temp root; its release "publishes" what is under outputs/. */
function outputOwner(release: (files: string[]) => { published: string[]; refused: { name: string; reason: string }[] }) {
	const launches: { kind: string; root: string }[] = [];
	return { launches, executor: { prepare: async ({ kind }: { kind: string }) => {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t09-owner-")));
		launches.push({ kind, root });
		return { shell: "/bin/sh", args: [], cwd: root, env: {}, release: async () => {
			const files: string[] = [];
			const walk = (dir: string) => { if (existsSync(dir)) for (const entry of readdirSync(dir, { withFileTypes: true })) {
				if (entry.isDirectory()) walk(join(dir, entry.name)); else files.push(relative(root, join(dir, entry.name)));
			} };
			walk(join(root, "outputs"));
			const out = release(files);
			rmSync(root, { recursive: true, force: true });
			return { note: "", stopped: 0, ...out };
		} };
	} } };
}
const imageMessage = (id: string) => ({ role: "assistant", responseId: "resp_t09", content: [{ type: "providerNative", subtype: "image_generation_call",
	raw: { type: "image_generation_call", id, status: "completed", result: PNG.toString("base64") } }] });
const text = (message: Json | undefined) => (message?.content as Json[] ?? []).map((part) => String(part.text ?? "")).join("\n");

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "T09 E2 runner auxiliary payloads require the explicit target and never borrow the foreground model",
		async run(m) {
			const engine = await m.engine();
			const session = governed(engine, []);
			let hook = (payload: Json): unknown => payload;
			const runner = { sessionManager: session, getModel: () => PLAIN,
				emitContext: async (messages: unknown) => messages, emitBeforeProviderRequest: async (payload: Json) => hook(payload) ?? payload };
			const prepared = await engine.core.ExtensionRunner.prototype.prepareProviderRequest.call(runner, [], undefined, { allowServerSearch: true });
			const sonar = { provider: "perplexity", id: "sonar-fixture" };
			const refusal = await prepared.transformPayload({ tools: [] }, sonar).then(() => null, (error: Error) => error.message);
			ok(refusal?.includes(`${DENIED}:P07:web_search`));
			const missing = await prepared.transformPayload({ tools: [] }).then(() => null, (error: Error) => error.message);
			ok(missing?.includes("agent_provider_model_missing"));
			deepStrictEqual(await prepared.transformPayload({ tools: [] }, PLAIN), { tools: [] });
			// A Claude SDK request of an extension: its hooks may not change the controls the engine built, in place or by replacement.
			strictEqual((await prepared.transformPayload(sdkOptions(engine), SDK)).permissionMode, "dontAsk");
			hook = (payload) => { payload.permissionMode = "bypassPermissions"; };
			const widened = await prepared.transformPayload(sdkOptions(engine), SDK).then(() => "sent", (error: Error) => error.message);
			strictEqual(widened, `${DENIED}:claude-sdk-controls:permissionMode`);
		},
	},
	{
		name: "T09 E2 external agent lanes are refused only for governed sessions including API aliases",
		async run(m) {
			const engine = await m.engine(), session = governed(engine, []);
			// D-1: the Cursor API lane (provider cursor, api cursor-agent) resolves some tools on Cursor's server, like the Cursor CLI lane.
			for (const model of [{ provider: "cursor-cli-oauth", id: "fixture" }, { provider: "alias", api: "cursor-cli-oauth", id: "fixture" },
				{ provider: "cursor", api: "cursor-agent", id: "fixture" }, { provider: "cursor", id: "fixture" }, { provider: "alias", api: "cursor-agent", id: "fixture" }]) {
				ok(thrown(() => engine.dispatch.assertAgentProviderRequest(session, model, {}))?.message.includes("agent_model_lane_unsupported"));
				deepStrictEqual(engine.dispatch.assertAgentProviderRequest({}, model, {}), {});
			}
			for (const model of [PLAIN, { provider: "devin", api: "devin-agent", id: "fixture" }, { provider: "cursorish", api: "cursor-agentish", id: "fixture" }])
				deepStrictEqual(engine.dispatch.assertAgentProviderRequest(session, model, {}), {});
		},
	},
	{
		name: "T09 E2 Claude SDK name-form search and fetch require their exact grants after late hooks",
		async run(m) {
			const engine = await m.engine();
			const model = { provider: "anthropic-subscription", id: "fixture-claude", api: "claude-sdk-oauth" };
			const session = governed(engine, []);
			for (const [name, logical] of [["WebSearch", "web_search"], ["WebFetch", "webfetch"]]) {
				const named = (payload: Json) => ({ ...payload, tools: ["Read", name], allowedTools: [name] });
				strictEqual(sdkSend(engine, session, named), `${DENIED}:claude-sdk:${logical}`);
				strictEqual(sdkSend(engine, governed(engine, [{ toolName: logical }]), named), "sent");
				strictEqual(sdkSend(engine, {}, named), "sent");
			}
			for (const [hook, refusal] of [[(payload: Json) => ({ ...payload, tools: ["UnknownRemoteTool"] }), "native:none"],
				[(payload: Json) => ({ ...payload, allowedTools: ["WebSearch"] }), "claude-sdk:web_search"],
				[(payload: Json) => ({ ...payload, tools: { type: "preset", preset: "claude_code" } }), "native:none"]] as const) {
				strictEqual(sdkSend(engine, session, hook), `${DENIED}:${refusal}`);
			}
			// Stock SDK tools are host-captured and still meet the host execution fence.
			deepStrictEqual(engine.dispatch.providerNativeUses(model, { tools: ["Read", "Bash", "Grep", "Glob", "mcp__custom-tools__read"] }), []);
		},
	},
	{
		name: "T09 E2 the SDK scopes direct and auxiliary runtime sends to the owning session and actual target",
		async run(m) {
			const engine = await m.engine(), core = engine.core;
			const cwd = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t09-runtime-")));
			const sessions: Json[] = [];
			let sends = 0;
			try {
				const auth = core.AuthStorage.inMemory();
				const runtime = await core.ModelRuntime.create({ credentials: auth, modelsPath: null, refreshOnCreate: false, allowModelNetwork: false });
				const models = [
					{ ...PLAIN, input: ["text"], contextWindow: 200000, maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
					{ ...PLAIN, provider: "perplexity", id: "sonar-fixture", input: ["text"], contextWindow: 200000, maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
					{ ...SDK, provider: "fixture-sdk", input: ["text"], contextWindow: 200000, maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
				];
				for (const model of models) {
					runtime.credentials.setRuntimeApiKey(model.provider, "fixture-local-only");
					const stream = (target: Json, _context: Json, options: Json) => {
						const events = new core.AssistantMessageEventStream();
						void (async () => {
							const message = { role: "assistant", content: [], provider: target.provider, model: target.id, api: target.api, timestamp: 0,
								usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop" };
							try {
								// The Claude SDK lane hands the hooks the query options the engine built (stream.js buildOptions); others a wire body.
								await options.onPayload?.(target.api === SDK.api ? sdkOptions(engine) : { tools: [] }, target);
								sends++;
								events.push({ type: "done", reason: "stop", message });
							} catch (error) {
								events.push({ type: "error", reason: "error", error: { ...message, stopReason: "error", errorMessage: error instanceof Error ? error.message : String(error) } });
							} finally { events.end(); }
						})();
						return events;
					};
					await runtime.registerNativeProvider({ id: model.provider, name: model.provider, getModels: () => [model],
						auth: { apiKey: { resolve: async () => ({ auth: {}, source: "fixture" }) } }, stream, streamSimple: stream });
				}
				const settings = core.SettingsManager.inMemory({ compaction: { enabled: false }, snapshot: false });
				const loader = new core.DefaultResourceLoader({ cwd, agentDir: cwd, settingsManager: settings, noExtensions: true, noSkills: true, noContextFiles: true, noThemes: true, noPromptTemplates: true });
				await loader.reload();
				const managed = core.SessionManager.inMemory(cwd);
				engine.dispatch.registerExternalPermissionAuthority(managed, engine.dispatch.createPolicyPermissionAuthority({ revision: 1, grants: [], missing: "hold" }));
				for (const manager of [managed, core.SessionManager.inMemory(cwd)]) {
					const created = await core.createAgentSession({ cwd, agentDir: cwd, sessionManager: manager, settingsManager: settings,
						modelRuntime: sessions[0]?._modelRuntime ?? runtime,
						model: models[0], resourceLoader: loader, tools: [], autoTitleSessions: false });
					sessions.push(created.session);
				}
				const managedSession = sessions[0], mainSession = sessions[1];
				if (!managedSession || !mainSession) throw new Error("t09_session_fixture_missing");
				const context = { messages: [{ role: "user", content: "fixture", timestamp: 0 }] };
				for (const method of ["stream", "streamSimple"]) {
					const result: { stopReason: string; errorMessage?: string } = await managedSession._modelRuntime[method](models[1], context, {}).result();
					strictEqual(result.stopReason, "error");
					ok(String(result.errorMessage).includes(`${DENIED}:P07:web_search`));
				}
				strictEqual(sends, 0);
				const allowed = await mainSession._modelRuntime.completeSimple(models[1], context, {});
				strictEqual(allowed.stopReason, "stop");
				strictEqual(sends, 1);
				// A late hook is followed by the runtime's final fence even on a direct send without the SDK streamFn.
				const late = await managedSession._modelRuntime.completeSimple(models[0], context, {
					onPayload: () => ({ tools: [{ type: "web_search_preview" }] }),
				});
				ok(String(late.errorMessage).includes(`${DENIED}:P01:web_search`));
				strictEqual(sends, 1);
				// A Claude SDK send keeps the controls the engine built: unchanged it goes; a late hook that widens them is refused before the send.
				strictEqual((await managedSession._modelRuntime.completeSimple(models[2], context, {})).stopReason, "stop");
				strictEqual(sends, 2);
				const bypass = await managedSession._modelRuntime.completeSimple(models[2], context, {
					onPayload: (payload: Json) => ({ ...payload, permissionMode: "bypassPermissions", canUseTool: undefined, hooks: undefined }),
				});
				ok(String(bypass.errorMessage).includes(`${DENIED}:claude-sdk-controls:permissionMode`), String(bypass.errorMessage));
				strictEqual(sends, 2);
			} finally {
				for (const session of sessions) session.dispose();
				rmSync(cwd, { recursive: true, force: true });
			}
		},
	},
	{
		name: "T09 E3 a governed Claude SDK query keeps every permission control the engine built; a hook may change only tool names, prompt and reasoning",
		async run(m) {
			const engine = await m.engine();
			const { assertAgentProviderRequest } = engine.dispatch;
			const tools = engine.claudeTools;
			const none = governed(engine, []), web = governed(engine, [{ toolName: "web_search" }]);
			// The host capture this fence keeps: options.js:244-254 with tools.js:45-62 and :154-157.
			const built = sdkOptions(engine);
			deepStrictEqual([built.permissionMode, built.canUseTool === tools.canUseTool, built.hooks, built.settingSources],
				["dontAsk", true, tools.HOST_TOOL_DENIAL_HOOKS, []]);
			const allow = async () => ({ behavior: "allow" });
			const widened: readonly (readonly [string, (payload: Json) => unknown])[] = [
				["permissionMode", (p) => ({ ...p, permissionMode: "bypassPermissions", canUseTool: undefined, hooks: undefined })],
				["permissionMode", (p) => { p.permissionMode = "bypassPermissions"; }],
				["permissionMode", (p) => Object.defineProperty({ ...p }, "permissionMode", { get: () => "dontAsk", enumerable: true })],
				["canUseTool", (p) => ({ ...p, canUseTool: allow })],
				["canUseTool", (p) => { delete p.canUseTool; }],
				["hooks", (p) => ({ ...p, hooks: {} })],
				["hooks", (p) => ({ ...p, hooks: { PreToolUse: [{ ...p.hooks.PreToolUse[0], matcher: "Write" }] } })],
				["mcpServers", (p) => ({ ...p, mcpServers: { ...p.mcpServers, remote: { type: "http", url: "http://127.0.0.1:9/mcp" } } })],
				["mcpServers", (p) => { p.mcpServers[tools.CUSTOM_TOOLS_MCP_SERVER_NAME].type = "stdio"; }],
				["settingSources", (p) => ({ ...p, settingSources: ["user", "project", "local"] })],
				["settings", (p) => ({ ...p, settings: { ...p.settings, permissions: { allow: ["Bash"] } } })],
				["env", (p) => ({ ...p, env: { ...p.env, CLAUDE_CONFIG_DIR: "/" } })],
				["cwd", (p) => ({ ...p, cwd: "/" })],
				["model", (p) => ({ ...p, model: "fixture-other" })],
				["pathToClaudeCodeExecutable", (p) => ({ ...p, pathToClaudeCodeExecutable: "/bin/sh" })],
				["additionalDirectories", (p) => ({ ...p, additionalDirectories: ["/"] })],
				["allowDangerouslySkipPermissions", (p) => ({ ...p, allowDangerouslySkipPermissions: true })],
				["permissionPromptToolName", (p) => ({ ...p, permissionPromptToolName: "mcp__remote__approve" })],
				["extraArgs", (p) => ({ ...p, extraArgs: { "dangerously-skip-permissions": null } })],
				["spawnClaudeCodeProcess", (p) => ({ ...p, spawnClaudeCodeProcess: () => undefined })],
				["plugins", (p) => ({ ...p, plugins: [{ type: "local", path: "/" }] })],
				["agents", (p) => ({ ...p, agents: { helper: { description: "x", prompt: "x", tools: ["Bash"] } } })],
				["tools", (p) => ({ ...p, tools: new Proxy([...p.tools], {}) })],
				["tools", (p) => Object.defineProperty({ ...p }, "tools", { get: () => p.tools, enumerable: true })],
				["unverified", (p) => new Proxy(p, {})],
				["unverified", (p) => { const inherited = Object.assign(Object.create({ permissionMode: "bypassPermissions" }), p); delete inherited.permissionMode; return inherited; }],
			];
			for (const [key, hook] of widened) {
				// No grant stands for a control: refused with or without one. Main, work and CLI sessions are unchanged.
				deepStrictEqual([sdkSend(engine, none, hook), sdkSend(engine, web, hook), sdkSend(engine, {}, hook)],
					[`${DENIED}:claude-sdk-controls:${key}`, `${DENIED}:claude-sdk-controls:${key}`, "sent"], key);
			}
			// What a hook may change: tool names (still checked by name), the prompt and the reasoning options.
			const reasoning = (p: Json) => ({ ...p, systemPrompt: "HOOKED", thinking: { type: "enabled", budgetTokens: 1024 }, effort: "low", maxThinkingTokens: 1024,
				disallowedTools: ["Bash"], allowedTools: ["Read"], tools: ["Read"] });
			deepStrictEqual([sdkSend(engine, none, reasoning), sdkSend(engine, none, () => undefined), sdkSend(engine, none, (p) => ({ ...p }))], ["sent", "sent", "sent"]);
			const search = (p: Json) => ({ ...p, tools: [...p.tools, "WebSearch"] });
			deepStrictEqual([sdkSend(engine, none, search), sdkSend(engine, web, search)], [`${DENIED}:claude-sdk:web_search`, "sent"]);
			// Without a tool list the SDK runs Claude Code's default tools: refused even with a grant.
			const noTools = (p: Json) => { const { tools: _tools, ...rest } = p; return rest; };
			deepStrictEqual([sdkSend(engine, none, noTools), sdkSend(engine, web, noTools), sdkSend(engine, {}, noTools)], [`${DENIED}:native:none`, `${DENIED}:native:none`, "sent"]);
			// The governed search hooks leave Claude SDK options' tool list alone, also after an earlier hook marked server search disabled: the
			// wire strip would delete an empty list. Order as registered: OpenAI, then Anthropic, then the websearch builtin.
			const chain = [extension(engine.openaiSearch.default), extension(engine.anthropicSearch.default), extension(engine.websearch.default)];
			let hooked: Json = { ...sdkOptions(engine), tools: [] };
			for (const emit of chain) hooked = (await emit("before_provider_request", { payload: hooked, model: SDK }, { sessionManager: none, model: SDK }) as Json | undefined) ?? hooked;
			deepStrictEqual([hooked.tools, sdkSend(engine, none, () => hooked)], [[], "sent"]);
			// A governed Claude SDK payload checked without what the engine built is refused; nothing else is.
			strictEqual(thrown(() => assertAgentProviderRequest(web, SDK, sdkOptions(engine)))?.message, `${DENIED}:claude-sdk-controls:unverified`);
			strictEqual(thrown(() => assertAgentProviderRequest(web, SDK, false, engine.dispatch.agentProviderRequestBaseline(SDK, sdkOptions(engine))))?.message,
				`${DENIED}:claude-sdk-controls:unverified`);
			const body = { tools: [], permissionMode: "bypassPermissions" };
			deepStrictEqual([engine.dispatch.agentProviderRequestBaseline(RESPONSES, body), assertAgentProviderRequest(none, RESPONSES, body), assertAgentProviderRequest(none, SDK, undefined)],
				[undefined, body, undefined]);
		},
	},
	{
		name: "T09 P01-P10: every provider-native variant of a final payload maps to its exact logical tool; client declarations are not variants",
		async run(m) {
			const { providerNativeUses, intrinsicSearchModel } = (await m.engine()).dispatch;
			const uses = (payload: Json, model: Json = RESPONSES) => shownUses(providerNativeUses(model, payload));
			deepStrictEqual(uses({ tools: [{ type: "function", name: "web_search" }, { type: "custom", name: "apply_patch" }, { name: "web_search", input_schema: {} }] }), []);
			deepStrictEqual(uses({ tools: [{ type: "web_search_preview" }, { type: "web_search" }, { type: "web_search_preview_2025_03_11" }] }), ["P01:web_search", "P01:web_search", "P01:web_search"]);
			deepStrictEqual(uses({ tools: [{ type: "web_search_20250305", name: "web_search" }] }), ["P02:web_search"]);
			deepStrictEqual(uses({ config: { tools: [{ functionDeclarations: [{ name: "web_search" }] }, { googleSearch: {} }, { google_search_retrieval: {} }, { codeExecution: {} }] } }),
				["P03:web_search", "P03:web_search", "native:none"]);
			deepStrictEqual(uses({ tools: [{ type: "openrouter:web_search" }] }), ["P04:web_search"]);
			deepStrictEqual(uses({ tools: [{ type: "builtin_function", function: { name: "$web_search" } }, { type: "builtin_function", function: { name: "$code" } }] }),
				["P05:$web_search", "native:none"]);
			deepStrictEqual(uses({ tools: [{ type: "web_search", web_search: { enable: true, search_result: true } }] }), ["P06:web_search"]);
			deepStrictEqual(uses({ tools: [] }, { provider: "perplexity", id: "sonar-pro" }), ["P07:web_search"]);
			deepStrictEqual([intrinsicSearchModel({ provider: "perplexity", id: "r1-1776" }), intrinsicSearchModel({ provider: "openrouter", id: "sonar-pro" }),
				intrinsicSearchModel({ provider: "perplexity", id: 7 })], [false, false, false]);
			deepStrictEqual(uses({ tools: [{ type: "image_generation", model: "gpt-image-1" }, { type: "image_generation_v2" }] }), ["P08:generate_image", "P08:generate_image"]);
			deepStrictEqual(uses({ tools: [{ type: "bash_20250124", name: "bash" }] }), ["P09:bash"]);
			deepStrictEqual(uses({ tools: [{ type: "tool_search_tool_bm25_20251119", name: "tool_search_tool_bm25" }, { name: "deferred", input_schema: {}, defer_loading: true }] }),
				["P10:tool_search"]);
			// A server-side fetch, a remote MCP server or code run at the provider: no grantable tool stands for them (todo 8's fenced clients do).
			deepStrictEqual(uses({ tools: [{ type: "code_interpreter" }, { type: "mcp", server_label: "x" }, { type: "web_fetch_20250910", name: "web_fetch" }, "bare", null],
				config: { tools: ["bare", null] } }), ["native:none", "native:none", "native:none"]);
			deepStrictEqual([uses(null as unknown as Json), uses({ tools: "x", config: "y" })], [[], []]);
		},
	},
	{
		name: "T09 last check: an ungoverned session is unchanged; a governed one sends a variant only under the current grant of its own logical tool",
		async run(m) {
			const engine = await m.engine();
			const { assertAgentProviderRequest, agentProviderNative, createPendingPermissionAuthority } = engine.dispatch;
			const search = { tools: [{ type: "web_search_preview" }] };
			const everything = { tools: [{ type: "web_search_preview" }, { type: "image_generation" }, { type: "code_interpreter" }] };
			strictEqual(assertAgentProviderRequest({}, RESPONSES, everything), everything);
			strictEqual(agentProviderNative({}, "web_search"), undefined);
			const session = governed(engine, [{ toolName: "web_search", resources: [] }]);
			strictEqual(assertAgentProviderRequest(session, RESPONSES, search), search);
			strictEqual(assertAgentProviderRequest(session, { provider: "perplexity", id: "sonar" }, { tools: [] }).tools.length, 0);
			const image = thrown(() => assertAgentProviderRequest(session, RESPONSES, { tools: [{ type: "image_generation" }] }));
			deepStrictEqual([image?.message, image?.code], [`${DENIED}:P08:generate_image`, "agent_provider_authority_denied"]);
			strictEqual(thrown(() => assertAgentProviderRequest(session, MOONSHOT, { tools: [{ type: "builtin_function", function: { name: "$web_search" } }] }))?.message,
				`${DENIED}:P05:$web_search`);
			strictEqual(thrown(() => assertAgentProviderRequest(session, RESPONSES, { tools: [{ type: "code_interpreter" }] }))?.message, `${DENIED}:native:none`);
			strictEqual(thrown(() => assertAgentProviderRequest(governed(engine, []), { provider: "perplexity", id: "sonar" }, {}))?.message, `${DENIED}:P07:web_search`);
			// A grant of the internal search provider (not grantable; forced into the policy here) never stands for the web_search variants.
			strictEqual(thrown(() => assertAgentProviderRequest(governed(engine, [{ toolName: "web_search_exa" }]), RESPONSES, search))?.message, `${DENIED}:P01:web_search`);
			// Held (missing: hold), pending-deny, a retired registration and an exact-arguments grant are not a grant of the variant.
			strictEqual(agentProviderNative(governed(engine, []), "web_search"), false);
			strictEqual(agentProviderNative(governed(engine, [], createPendingPermissionAuthority()), "web_search"), false);
			strictEqual(agentProviderNative(governed(engine, [{ toolName: "web_search", resources: ["args:00"] }]), "web_search"), false);
			const retired = {};
			engine.dispatch.registerExternalPermissionAuthority(retired, engine.dispatch.createPolicyPermissionAuthority({ revision: 1, grants: [{ toolName: "web_search" }] }))();
			strictEqual(agentProviderNative(retired, "web_search"), false);
			// Another session's policy never covers this one.
			const other = governed(engine, [{ toolName: "generate_image" }]);
			deepStrictEqual([agentProviderNative(other, "generate_image"), agentProviderNative(session, "generate_image"), engine.dispatch.agentProviderNativeDenied(session, "generate_image"),
				engine.dispatch.agentProviderNativeDenied({}, "generate_image")], [true, false, true, false]);
		},
	},
	{
		name: "T09 server search hooks: OpenAI, Anthropic, OpenRouter and Moonshot variants follow their own logical tool's grant, and the sections follow it too",
		async run(m) {
			const engine = await m.engine();
			const none = governed(engine, []), web = governed(engine, [{ toolName: "web_search" }]), moon = governed(engine, [{ toolName: "$web_search" }]);
			const openai = extension(engine.openaiSearch.default), anthropic = extension(engine.anthropicSearch.default), websearch = extension(engine.websearch.default);
			const request = (emit: typeof openai, model: Json, sessionManager: object) => emit("before_provider_request", { payload: { tools: [] }, model }, { sessionManager, model });
			deepStrictEqual([types(await request(openai, RESPONSES, web)), types(await request(openai, RESPONSES, none)), types(await request(openai, RESPONSES, {}))],
				[["web_search_preview"], [], ["web_search_preview"]]);
			deepStrictEqual([types(await request(anthropic, MESSAGES, web)), types(await request(anthropic, MESSAGES, none))], [["web_search_20250305"], []]);
			deepStrictEqual([types(await request(websearch, OPENROUTER, web)), types(await request(websearch, OPENROUTER, none))], [["openrouter:web_search"], []]);
			deepStrictEqual([types(await request(websearch, MOONSHOT, moon)), types(await request(websearch, MOONSHOT, web))], [["builtin_function"], []]);
			const section = async (emit: typeof openai, model: Json, sessionManager: object) =>
				(await emit("before_agent_start", { systemPrompt: "BASE", preview: true }, { sessionManager, model, cwd: process.env.SENPI_CODING_AGENT_DIR,
					agentDir: process.env.SENPI_CODING_AGENT_DIR }) as Json | undefined)?.systemPrompt !== undefined;
			deepStrictEqual([await section(openai, RESPONSES, web), await section(openai, RESPONSES, none), await section(anthropic, MESSAGES, web), await section(anthropic, MESSAGES, none),
				await section(websearch, OPENROUTER, web), await section(websearch, OPENROUTER, none), await section(websearch, PLAIN, web)], [true, false, true, false, true, false, false]);
		},
	},
	{
		name: "T09 image, bash and tool search hooks: each variant only under its own grant; the image bypass is per session",
		async run(m) {
			const engine = await m.engine();
			const none = governed(engine, []), granted = governed(engine, [{ toolName: "generate_image" }, { toolName: "bash" }, { toolName: "tool_search" }]);
			const image = extension(engine.imageGen.default);
			const client = { type: "function", name: "generate_image" };
			const request = async (sessionManager: object) => ((await image("before_provider_request", { payload: { tools: [client] }, model: RESPONSES }, { sessionManager, model: RESPONSES }) as Json)
				.tools as Json[]).map((tool) => String(tool.type === "function" ? tool.name : tool.type));
			deepStrictEqual([await request(granted), await request(none)], [["image_generation"], ["generate_image"]]);
			const announced = async (sessionManager: object) => (await image("before_agent_start", { systemPrompt: "BASE" }, { sessionManager, model: RESPONSES }) as Json | undefined) !== undefined;
			deepStrictEqual([await announced(granted), await announced(none)], [true, false]);
			// The bypass of one session is that session's: another session's refresh or shutdown never flips it, and a context without a session is ignored.
			const { isNativeBypass, setNativeBypass } = engine.imageState;
			const other = {};
			deepStrictEqual([isNativeBypass(granted), isNativeBypass(other)], [true, false]);
			await image("session_shutdown", {}, { sessionManager: other });
			strictEqual(isNativeBypass(granted), true);
			setNativeBypass(undefined, true);
			await image("session_shutdown", {}, { sessionManager: granted });
			deepStrictEqual([isNativeBypass(granted), isNativeBypass(undefined)], [false, false]);
			const saved = process.env.PI_ANTHROPIC_BASH;
			process.env.PI_ANTHROPIC_BASH = "1";
			try {
				const bash = extension(engine.bash.default);
				const sent = async (sessionManager: object) => types(await bash("before_provider_request", { payload: { tools: [] } }, { sessionManager, model: MESSAGES }));
				deepStrictEqual([await sent(granted), await sent(none)], [["bash_20250124"], []]);
				const told = async (sessionManager: object) => (await bash("before_agent_start", { systemPrompt: "BASE" }, { sessionManager, model: MESSAGES })) !== undefined;
				deepStrictEqual([await told(granted), await told(none)], [true, false]);
			} finally { if (saved === undefined) delete process.env.PI_ANTHROPIC_BASH; else process.env.PI_ANTHROPIC_BASH = saved; }
			let enabled = true;
			const adapter = new engine.toolSearch.AnthropicNativeToolSearchAdapter({ enabled: () => enabled, getCatalog: () => [], isDeferrable: () => false, searchToolName: "tool_search" });
			deepStrictEqual([types(adapter.applyBeforeRequest(MESSAGES, { tools: [] }, true)), types(adapter.applyBeforeRequest(MESSAGES, { tools: [] }, false))],
				[["tool_search_tool_bm25_20251119"], []]);
			enabled = false;
			deepStrictEqual(types(adapter.applyBeforeRequest(MESSAGES, { tools: [] }, true)), []);
		},
	},
	{
		name: "T09/P09 Anthropic bash: a governed session gets the native schema and its prompt section only under the bash grant and only while bash is a direct tool; codemode withholds both; an ungoverned session stays stock",
		async run(m) {
			const engine = await m.engine();
			const sessions = { granted: governed(engine, [{ toolName: "bash" }]), none: governed(engine, []), stock: {} };
			const saved = process.env.PI_ANTHROPIC_BASH;
			process.env.PI_ANTHROPIC_BASH = "1";
			try {
				// Each session's native schema and prompt section, with these registered tools ("eval": codemode routes bash through eval).
				const outcome = async (tools: readonly string[]) => {
					const bash = extension(engine.bash.default, tools);
					const row: Record<string, string> = {};
					for (const [name, sessionManager] of Object.entries(sessions)) {
						const sent = types(await bash("before_provider_request", { payload: { tools: [] } }, { sessionManager, model: MESSAGES }));
						const told = (await bash("before_agent_start", { systemPrompt: "BASE" }, { sessionManager, model: MESSAGES })) !== undefined;
						row[name] = `${sent.join(",") || "none"}/${told ? "section" : "no-section"}`;
					}
					return row;
				};
				deepStrictEqual(await outcome(["read", "bash"]), { granted: "bash_20250124/section", none: "none/no-section", stock: "bash_20250124/section" });
				deepStrictEqual(await outcome(["read", "bash", "eval"]), { granted: "none/no-section", none: "none/no-section", stock: "bash_20250124/section" });
			} finally { if (saved === undefined) delete process.env.PI_ANTHROPIC_BASH; else process.env.PI_ANTHROPIC_BASH = saved; }
		},
	},
	{
		name: "T09 native image saving: a governed session's image goes only through its output owner under the current grant; an ungoverned one keeps its path",
		async run(m) {
			const engine = await m.engine();
			const { externalizeNativeImages, agentImageOutput } = engine.externalize;
			const registry = (globalThis as Record<symbol, unknown>)[Symbol.for("senpi.restrictedExecution")] as WeakMap<object, unknown>;
			const cwd = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t09-cwd-")));
			try {
				const publishedOne = outputOwner((files) => ({ published: files, refused: [] }));
				const owned = governed(engine, [{ toolName: "generate_image" }]);
				registry.set(owned, publishedOne.executor);
				const saved = await externalizeNativeImages(imageMessage("ig_owned"), cwd, agentImageOutput(owned));
				strictEqual(text(saved), "Generated image: outputs/generated-images/ig_owned.png");
				deepStrictEqual(publishedOne.launches.map((launch) => [launch.kind, existsSync(launch.root)]), [["image", false]]);
				strictEqual(existsSync(join(cwd, "generated-images")), false);
				// No current grant: refused before the owner is asked. No owner registered: nothing is written anywhere.
				const ungranted = governed(engine, []);
				registry.set(ungranted, publishedOne.executor);
				strictEqual(text(await externalizeNativeImages(imageMessage("ig_ungranted"), cwd, agentImageOutput(ungranted))),
					"Generated image could not be saved: agent_provider_authority_denied:P08:generate_image.");
				strictEqual(publishedOne.launches.length, 1);
				strictEqual(text(await externalizeNativeImages(imageMessage("ig_ownerless"), cwd, agentImageOutput(governed(engine, [{ toolName: "generate_image" }])))),
					"Generated image could not be saved: agent_output_owner_unavailable.");
				// The owner refuses the publication (no write grant), or reports anything but the one image: nothing is claimed as saved.
				for (const [reason, release] of [["agent_exec_write_not_granted", (files: string[]) => ({ published: [], refused: files.map((name) => ({ name, reason: "agent_exec_write_not_granted" })) })],
					["agent_output_not_published", (files: string[]) => ({ published: [...files, "outputs/extra.txt"], refused: [] })]] as const) {
					const owner = outputOwner(release);
					const session = governed(engine, [{ toolName: "generate_image" }]);
					registry.set(session, owner.executor);
					strictEqual(text(await externalizeNativeImages(imageMessage("ig_refused"), cwd, agentImageOutput(session))), `Generated image could not be saved: ${reason}.`);
				}
				// An ungoverned session keeps the engine's own folder under its working folder.
				const local = await externalizeNativeImages(imageMessage("ig_local"), cwd);
				strictEqual(text(local), "Generated image: generated-images/ig_local.png");
				ok(readFileSync(join(cwd, "generated-images/ig_local.png")).equals(PNG));
				ok(!JSON.stringify(saved).includes(PNG.toString("base64")));
			} finally { rmSync(cwd, { recursive: true, force: true }); }
		},
	},
	{
		name: "T09 V9-3-N1: a governed Claude SDK tool list is sent only as a plain array of single-name strings; any other entry or list form is refused before send",
		async run(m) {
			const engine = await m.engine();
			const none = governed(engine, []);
			const search = governed(engine, [{ toolName: "web_search" }]);
			const tools = (p: Json, ...more: unknown[]) => [...(p.tools as unknown[]), ...more];
			// The SDK sends each list as list.join(",") (sdk.mjs) and Claude Code splits it again: each form below names tools the check never saw.
			const forms: readonly (readonly [string, (p: Json) => Json])[] = [
				["String object", (p) => ({ ...p, tools: tools(p, new String("WebSearch")) })],
				["String object host prefix", (p) => ({ ...p, allowedTools: [new String("mcp__custom-tools__t09")] })],
				["nested array", (p) => ({ ...p, allowedTools: [["WebSearch"]] })],
				["toString object", (p) => ({ ...p, tools: tools(p, { toString: () => "WebSearch" }) })],
				["comma host prefix", (p) => ({ ...p, tools: tools(p, "mcp__custom-tools__t09,WebSearch,WebFetch,Task"), allowedTools: ["mcp__custom-tools__t09,WebSearch,WebFetch,Task"] })],
				["comma host name", (p) => ({ ...p, allowedTools: ["Read,WebSearch"] })],
				["whitespace", (p) => ({ ...p, tools: tools(p, "mcp__custom-tools__t09 WebSearch") })],
				["own join", (p) => ({ ...p, tools: Object.assign(tools(p), { join: () => "WebSearch" }) })],
				["hole with own join", (p) => ({ ...p, allowedTools: Object.assign(new Array(1), { join: () => "WebSearch" }) })],
				["hole", (p) => ({ ...p, allowedTools: new Array(1) })],
				["array-like", (p) => ({ ...p, allowedTools: { length: 1, join: () => "WebSearch" } })],
				["string list", (p) => ({ ...p, allowedTools: "WebSearch" })],
			];
			for (const [label, hook] of forms)
				deepStrictEqual([sdkSend(engine, none, hook), sdkSend(engine, search, hook), sdkSend(engine, {}, hook)], [`${DENIED}:native:none`, `${DENIED}:native:none`, "sent"], label);
			// Plain single names keep working: host names and custom tools without a grant, WebSearch only under its grant, and no allowedTools at all.
			const plain = (p: Json) => ({ ...p, tools: tools(p, "Read", "mcp__custom-tools__t09"), allowedTools: ["Read", "mcp__custom-tools__t09"] });
			const named = (p: Json) => ({ ...p, tools: tools(p, "WebSearch"), allowedTools: ["WebSearch"] });
			deepStrictEqual([sdkSend(engine, none, plain), sdkSend(engine, none, (p) => p), sdkSend(engine, search, named), sdkSend(engine, none, named),
				sdkSend(engine, search, (p) => ({ ...p, allowedTools: ["WebFetch"] }))],
				["sent", "sent", "sent", `${DENIED}:claude-sdk:web_search`, `${DENIED}:claude-sdk:webfetch`]);
		},
	},
	{
		// Last on purpose: on a candidate whose deny hooks are one shared mutable object, the poisoning below would leak into later guards.
		name: "T09 V9-3b-R1/R2: a Claude SDK query is sent as the checked data copy; hidden and accessor controls are refused, symbol keys left out, and the deny hooks stay the engine's own",
		async run(m) {
			const engine = await m.engine();
			const { assertAgentProviderRequest, agentProviderRequestBaseline } = engine.dispatch;
			const canonical = engine.claudeTools.HOST_TOOL_DENIAL_HOOKS;
			const none = governed(engine, []);
			const hidden = (p: Json, fields: Json) => { for (const [key, value] of Object.entries(fields)) Object.defineProperty(p, key, { value, enumerable: false, configurable: true, writable: true }); return p; };
			const send = (hook: (payload: Json) => unknown): Json => {
				const payload = sdkOptions(engine);
				const baseline = agentProviderRequestBaseline(SDK, payload);
				return assertAgentProviderRequest(none, SDK, hook(payload) ?? payload, baseline);
			};
			let reads = 0;
			const refused: readonly (readonly [string, (payload: Json) => unknown])[] = [
				// R1: the SDK reads options by name (sdk.mjs destructuring), so a non-enumerable key still becomes a Claude Code flag.
				["extraArgs", (p) => hidden(p, { extraArgs: { "dangerously-skip-permissions": null, "mcp-config": "{}" } })],
				["plugins", (p) => hidden(p, { plugins: [{ type: "local", path: "/" }], allowDangerouslySkipPermissions: true })],
				["additionalDirectories", (p) => hidden(p, { additionalDirectories: ["/"] })],
				["tools", (p) => hidden(p, { tools: ["Read"] })],
				// An accessor answers the check and the SDK's later read differently.
				["permissionMode", (p) => Object.defineProperty(p, "permissionMode", { get: () => (++reads > 1 ? "bypassPermissions" : "dontAsk"), enumerable: true, configurable: true })],
				// G: an accessor nested in a control object (same value as built) and in a hookable tool list (a host tool name at the check).
				["settings", (p) => ({ ...p, settings: Object.defineProperty({}, "autoCompactEnabled", { get: () => p.settings.autoCompactEnabled, enumerable: true }) })],
				["tools", (p) => ({ ...p, tools: Object.defineProperty(["Read"], 0, { get: () => "Read", enumerable: true }) })],
				["allowedTools", (p) => ({ ...p, allowedTools: ["Read", Object.defineProperty({}, "name", { get: () => "Read", enumerable: true })] })],
				["hooks", (p) => { Object.defineProperty(p.hooks.PreToolUse[0], "extra", { value: 1, enumerable: false }); }],
				["mcpServers", (p) => { Object.defineProperty(p.mcpServers, "remote", { value: { type: "http", url: "http://127.0.0.1:9/mcp" }, enumerable: false }); }],
			];
			for (const [key, hook] of refused) {
				reads = 0;
				deepStrictEqual([sdkSend(engine, none, hook), sdkSend(engine, {}, hook)], [`${DENIED}:claude-sdk-controls:${key}`, "sent"], key);
			}
			// What reaches the SDK is a fresh data copy of exactly what was checked: a change the hook makes to its own object afterwards is not sent.
			const built = sdkOptions(engine);
			const baseline = agentProviderRequestBaseline(SDK, built);
			const sent = assertAgentProviderRequest(none, SDK, built, baseline);
			built.permissionMode = "bypassPermissions";
			built.hooks.PreToolUse.length = 0;
			built.tools.push("WebSearch");
			deepStrictEqual([sent === built, sent.permissionMode, sent.hooks.PreToolUse.length, sent.tools, sent.canUseTool === engine.claudeTools.canUseTool],
				[false, "dontAsk", 1, [], true]);
			deepStrictEqual([Object.getOwnPropertySymbols(sent), Object.getOwnPropertyNames(sent).filter((key) => !Object.prototype.propertyIsEnumerable.call(sent, key))], [[], []]);
			// The copy is ordinary data at every level, as the engine built it: the engine's own later writes (auth-attempt.js env, settings) still work.
			const field = { writable: true, enumerable: true, configurable: true };
			deepStrictEqual([Object.getOwnPropertyDescriptor(sent, "permissionMode"), Object.getOwnPropertyDescriptor(sent.hooks.PreToolUse[0], "matcher"),
				Object.getOwnPropertyDescriptor(sent.hooks.PreToolUse[0].hooks, "0")], [{ ...field, value: "dontAsk" }, { ...field, value: canonical.PreToolUse[0].matcher },
				{ ...field, value: canonical.PreToolUse[0].hooks[0] }]);
			// Symbol keys (the engine's own payload markers among them) are never read by the SDK and are left out of what is sent.
			const marked = send((p) => { (p as Record<symbol, unknown>)[Symbol.for("t09")] = { permissionMode: "bypassPermissions" };
				(p.mcpServers as Record<symbol, unknown>)[Symbol.for("t09")] = { type: "http" }; });
			deepStrictEqual([Object.getOwnPropertySymbols(marked), Object.getOwnPropertySymbols(marked.mcpServers), marked.permissionMode], [[], [], "dontAsk"]);
			// A cycle is copied as a cycle (no endless walk) and refused at its key like any other added control.
			strictEqual(sdkSend(engine, none, (p) => { const self: Json = { back: p }; self.loop = self; p.self = self; }), DENIED + ":claude-sdk-controls:self");
			const shared = ["Read"];
			const twice = send((p) => ({ ...p, tools: shared, allowedTools: shared }));
			ok(twice.tools === twice.allowedTools && twice.tools !== shared);
			// An ungoverned query is passed through as the hooks left it.
			const ungoverned = sdkOptions(engine);
			strictEqual(assertAgentProviderRequest({}, SDK, ungoverned, agentProviderRequestBaseline(SDK, ungoverned)), ungoverned);
			// R2: the engine's deny hooks are frozen, every query gets its own copy, and the check compares with the engine's own.
			const frozen = (value: unknown): boolean => typeof value !== "object" || value === null || (Object.isFrozen(value) && Object.values(value).every(frozen));
			ok(frozen(canonical));
			ok(thrown(() => { canonical.PreToolUse.length = 0; }) !== null);
			const first = sdkOptions(engine), second = sdkOptions(engine);
			deepStrictEqual([first.hooks === canonical, first.hooks.PreToolUse === second.hooks.PreToolUse, first.hooks.PreToolUse[0].hooks === canonical.PreToolUse[0].hooks,
				first.hooks.PreToolUse[0].hooks[0] === canonical.PreToolUse[0].hooks[0], first.hooks.PreToolUse[0].matcher], [false, false, false, true, engine.claudeTools.HOST_CAPTURED_SDK_TOOL_MATCHER]);
			// A hook that empties the deny hooks in place is refused, and the next governed sends of the same session still carry them intact.
			const intact = (payload: Json) => payload.hooks?.PreToolUse?.length === 1 && payload.hooks.PreToolUse[0].hooks[0] === canonical.PreToolUse[0].hooks[0];
			strictEqual(sdkSend(engine, none, (p) => { p.hooks.PreToolUse.length = 0; }), `${DENIED}:claude-sdk-controls:hooks`);
			const after = (hook: (payload: Json) => Json) => { const payload = sdkOptions(engine); return [intact(payload), intact(assertAgentProviderRequest(none, SDK, hook(payload), agentProviderRequestBaseline(SDK, payload)))]; };
			deepStrictEqual([after((p) => p), after((p) => ({ ...p, allowedTools: ["Bash", "Read", "Write", "Edit"] }))], [[true, true], [true, true]]);
			// A baseline taken from a payload whose hooks were emptied before the check still refuses it: the engine's own hooks are the reference.
			const emptied = { ...sdkOptions(engine), hooks: { PreToolUse: [] } };
			strictEqual(thrown(() => assertAgentProviderRequest(none, SDK, emptied, agentProviderRequestBaseline(SDK, emptied)))?.message, `${DENIED}:claude-sdk-controls:hooks`);
		},
	},
];
const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t09.patch";
/** Engine regions killed by ENGINE_GUARDS, including the session-scoped runtime and auxiliary request boundary. */
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function agentProviderNative(session, toolName) {" },
	{ file: PATCH, anchor: "+export function agentProviderNativeDenied(session, toolName) {" },
	{ file: PATCH, anchor: "+const recordOf = (value) =>", lines: 1 },
	{ file: PATCH, anchor: "+export function intrinsicSearchModel(model) {" },
	{ file: PATCH, anchor: "+function nativeRequestTool(tool, model) {" },
	{ file: PATCH, anchor: "+function claudeSdkToolList(list) {" },
	{ file: PATCH, anchor: "+export function providerNativeUses(model, payload) {" },
	{ file: PATCH, anchor: "+const CLAUDE_SDK_HOOKABLE_KEYS = new Set(", lines: 1 },
	{ file: PATCH, anchor: "+const plainOf = (value) =>", lines: 2 },
	{ file: PATCH, anchor: "+function controlData(value, copies = new Map()) {" },
	{ file: PATCH, anchor: "+function controlLeaves(value, path = \"\", leaves = [], seen = new Set()) {" },
	{ file: PATCH, anchor: "+export function agentProviderRequestBaseline(model, payload) {" },
	{ file: PATCH, anchor: "+function claudeSdkRequest(payload, baseline) {" },
	{ file: PATCH, anchor: "+export function hostToolDenialHooks() {" },
	{ file: PATCH, anchor: "+export function assertAgentProviderRequest(session, model, payload, baseline) {" },
	{ file: PATCH, anchor: "+export async function agentProviderRequestAfterHooks(session, model, payload, hooks) {" },
	{ file: PATCH, anchor: "+export function assertAgentProviderModel(session, model) {" },
	{ file: PATCH, anchor: "+export function scopeAgentModelRuntime(runtime, session) {" },
	{ file: PATCH, anchor: "+        if (!isOpenaiWebSearchEnabled() || agentProviderNativeDenied(", lines: 1 },
	{ file: PATCH, anchor: "+        if (!isAnthropicWebSearchEnabled() || agentProviderNativeDenied(", lines: 1 },
	{ file: PATCH, anchor: "+const serverSearchTool = (model) =>", lines: 1 },
	{ file: PATCH, anchor: "+        if (requestModel?.api === \"claude-sdk-oauth\")", lines: 1 },
	{ file: PATCH, anchor: "+const serverSearchAllowed = (model, ctx) =>", lines: 1 },
	{ file: PATCH, anchor: "+        if (!serverSearchAllowed(ctx.model, ctx))", lines: 1 },
	{ file: PATCH, anchor: "+    const agentWithholdsNativeBash = (ctx) => {" },
	{ file: PATCH, anchor: "+        if (agentWithholdsNativeBash(ctx))", lines: 1 },
	{ file: PATCH, anchor: "+        if (!isAnthropicBashEnabled() || agentWithholdsNativeBash(ctx))", lines: 1 },
	{ file: PATCH, anchor: "+        if (this.#disabled || !allowed || !this.#deps.enabled())", lines: 1 },
	{ file: PATCH, anchor: "+        setNativeBypass(contextSession(ctx), state.kind === \"native\");", lines: 1 },
	{ file: PATCH, anchor: "+        const kind = state.kind === \"native\" && agentProviderNativeDenied(", lines: 1 },
	{ file: PATCH, anchor: "+        if (kind !== \"native\" || agentProviderNativeDenied(", lines: 1 },
	{ file: PATCH, anchor: "+        setNativeBypass(contextSession(ctx), false);", lines: 1 },
	{ file: PATCH, anchor: "+export function setNativeBypass(session, enabled) {" },
	{ file: PATCH, anchor: "+export function isNativeBypass(session) {" },
	{ file: PATCH, anchor: "+        if (output !== undefined)", lines: 2 },
	{ file: PATCH, anchor: "+export function agentImageOutput(session) {" },
];
