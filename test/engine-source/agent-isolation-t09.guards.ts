import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { withAgentDir } from "../fixtures/engine-source-agent-session.ts";
import { call, type Fn, fn } from "../fixtures/engine-source-connection.ts";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 9 (plan BC6): in a session an external authority governs, a provider request carries a provider-native tool
// (server search, image generation, Anthropic bash, native tool search, a Claude SDK tool name) only under the current grant of its
// logical tool, a Claude SDK query keeps every control the engine built, and a lane that runs its own tools (Cursor) is refused. A
// session no authority governs is unchanged. The behavior guards run the patched dispatch.ts. LANE_GUARDS run what calls it: the
// engine's own Claude SDK query options, the builtins' request hooks, the saving of a native image and the runtime of real sessions
// (scripted providers, no network). GUARDS also checks the wiring in the patched text.
const NAME = "agent-isolation-t09";
const CORE = "packages/coding-agent/src/core";
const BUILTIN = `${CORE}/extensions/builtin`;
const DISPATCH = `${BUILTIN}/permission-system/dispatch.ts`;
const TOOLS = `${BUILTIN}/anthropic-subscription/tools.ts`;
const OPTIONS = `${BUILTIN}/anthropic-subscription/options.ts`;
const STATE = `${BUILTIN}/imagegen/state.ts`;
const SDK = `${CORE}/sdk.ts`;
const SESSION = `${CORE}/agent-session.ts`;
const RUNNER = `${CORE}/extensions/runner.ts`;
const IMAGE_INDEX = `${BUILTIN}/openai-image-gen/index.ts`;
const EXTERNALIZE = `${BUILTIN}/openai-image-gen/externalize.ts`;
const BASH = `${BUILTIN}/anthropic-bash/index.ts`;
const NATIVE_SEARCH = `${BUILTIN}/tool-search/native-search.ts`;
const TOOL_SEARCH = `${BUILTIN}/tool-search/index.ts`;
const OPENAI_SEARCH = `${BUILTIN}/openai-web-search/index.ts`;
const ANTHROPIC_SEARCH = `${BUILTIN}/anthropic-web-search/index.ts`;
const WEBSEARCH = `${BUILTIN}/websearch/index.ts`;
const TARGETS = [SESSION, BASH, OPTIONS, TOOLS, ANTHROPIC_SEARCH, EXTERNALIZE, IMAGE_INDEX, OPENAI_SEARCH, DISPATCH, TOOL_SEARCH,
	NATIVE_SEARCH, WEBSEARCH, RUNNER, SDK, `${CORE}/extensions/types.ts`];
const RUNTIME = `${CORE}/model-runtime.ts`;
const AUTH = `${CORE}/auth-storage.ts`;
const MODELS_STORE = `${CORE}/models-store.ts`;
const SESSIONS = `${CORE}/session-manager.ts`;
const SETTINGS = `${CORE}/settings-manager.ts`;
const EVENT_BUS = `${CORE}/event-bus.ts`;
const LOADER = `${CORE}/extensions/loader.ts`;
const EVENTS = "packages/ai/src/utils/event-stream.ts";
const LANES = [DISPATCH, OPTIONS, TOOLS, OPENAI_SEARCH, ANTHROPIC_SEARCH, WEBSEARCH, BASH, NATIVE_SEARCH, IMAGE_INDEX, EXTERNALIZE, STATE, RUNNER, SDK, RUNTIME, AUTH,
	MODELS_STORE, SESSIONS, SETTINGS, EVENT_BUS, LOADER, EVENTS];
// Upstream callers that already hand transformPayload the request's own target (absorbed part of the old patch).
const MODEL_CALLERS: readonly (readonly [string, string])[] = [
	[`${BUILTIN}/compaction/speculative-summary.ts`, "transformPayload(sanitized, model)"],
	[`${BUILTIN}/compaction/openai-remote.ts`, "transformPayload(rewritten, options.model)"],
	[`${BUILTIN}/compaction/openai-remote.ts`, "transformPayload(request.body, requestModel)"],
	[`${BUILTIN}/compaction/openai-remote-responses-v2.ts`, "transformPayload(rewritten, args.model)"],
	[`${BUILTIN}/cache-keepalive/index.ts`, "transformPayload(payload, model)"],
];

type Loose = Record<string, unknown>;
type Model = { readonly api?: string; readonly provider?: string; readonly id?: string };
type Use = { readonly capability: string; readonly toolName?: string };
type Hook = (payload: unknown, model: Model, request?: unknown) => unknown;
interface Prepared {
	readonly model: Model;
	readonly options: { readonly onPayload?: Hook };
}
interface FakeRuntime {
	prepared: number;
	prepareRequest(model: Model, options: unknown): Promise<Prepared>;
	send(model: Model, options: unknown): Promise<Prepared>;
	label(): string;
}
interface Dispatch {
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	createPolicyPermissionAuthority(policy: unknown): unknown;
	agentProviderNative(session: object | undefined, toolName: string): boolean | undefined;
	providerNativeUses(model: Model | undefined, payload: unknown): Use[];
	assertAgentProviderRequest(session: object | undefined, model: Model | undefined, payload: unknown, baseline?: unknown): unknown;
	assertAgentProviderModel(session: object | undefined, model: Model | undefined): void;
	agentProviderRequestBaseline(model: Model | undefined, payload: unknown): unknown;
	agentProviderRequestAfterHooks(session: object | undefined, model: Model | undefined, payload: unknown,
		hooks: (payload: unknown) => Promise<unknown>): Promise<unknown>;
	scopeAgentModelRuntime<T extends object>(runtime: T, session: object): T;
}
interface State {
	setNativeBypass(session: object, enabled: boolean): void;
	isNativeBypass(session: object): boolean;
}
type At = (path: string) => Loose;
export interface Modules {
	readonly dispatch: Loose;
	/** The modules that call dispatch.ts, by their path, with the dispatch.ts of their own checkout; placed on first use. */
	readonly lanes: () => Promise<At>;
	readonly hooks: unknown;
	readonly state: State;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const dispatch = (await importPlaced(source, [DISPATCH]))[DISPATCH]!;
	// The placed dispatch.ts imports the upstream tools.ts of the checkout: the same module (and deny hooks) imported here.
	const tools = await import(join(source.tree, TOOLS)) as Loose;
	const state = await import(join(source.tree, STATE)) as unknown as State;
	let placed: Promise<At> | undefined;
	const lanes = () => (placed ??= importPlaced(source, LANES).then((modules) => (path) => modules[path]!));
	return { dispatch, lanes, hooks: tools.HOST_TOOL_DENIAL_HOOKS, state, read: source.read, targets: source.targets };
}

/** The patched exports; a missing one fails the guard (the engine without the patch has none of them). */
function dispatchOf(m: Pick<Modules, "dispatch">): Dispatch {
	for (const name of ["agentProviderNative", "providerNativeUses", "assertAgentProviderRequest", "assertAgentProviderModel",
		"agentProviderRequestBaseline", "agentProviderRequestAfterHooks", "scopeAgentModelRuntime"])
		ok(typeof m.dispatch[name] === "function", `engine source export missing: ${name}`);
	return m.dispatch as unknown as Dispatch;
}

const OPENAI: Model = { api: "openai-responses", provider: "openai", id: "gpt" };
const ANTHROPIC: Model = { api: "anthropic-messages", provider: "anthropic", id: "claude" };
const MOONSHOT: Model = { api: "openai-completions", provider: "moonshot", id: "kimi" };
const SONAR: Model = { api: "openai-completions", provider: "perplexity", id: "sonar-pro" };
const SDK_MODEL: Model = { api: "claude-sdk-oauth", provider: "anthropic-subscription", id: "claude" };
const CURSOR_LANES: readonly Model[] = [
	{ api: "openai-completions", provider: "cursor-cli-oauth", id: "a" },
	{ api: "openai-completions", provider: "cursor", id: "b" },
	{ api: "cursor-cli-oauth", provider: "elsewhere", id: "c" },
	{ api: "cursor-agent", provider: "elsewhere", id: "d" },
	{ provider: "cursor", id: "e" },
];
const PREFIX = "senpi:no-turn-retry:";

/** A session whose authority grants exactly `tools`; anything else is refused. */
function governed(d: Dispatch, tools: readonly string[]): object {
	const session = {};
	d.registerExternalPermissionAuthority(session, d.createPolicyPermissionAuthority({
		revision: 1, missing: "deny", grants: tools.map((toolName) => ({ toolName })),
	}));
	return session;
}
function thrown(run: () => unknown): (Error & { code?: unknown }) | undefined {
	try {
		run();
	} catch (error) {
		ok(error instanceof Error, "a refusal is an Error");
		return error;
	}
	return undefined;
}
async function rejected(run: () => Promise<unknown>): Promise<(Error & { code?: unknown }) | undefined> {
	try {
		await run();
	} catch (error) {
		ok(error instanceof Error, "a refusal is an Error");
		return error;
	}
	return undefined;
}
const label = (uses: readonly Use[]) => uses.map((use) => `${use.capability}:${use.toolName ?? "none"}`);

/** The query options the engine builds for one Claude SDK request (options.ts), with the deny hooks of tools.ts. */
function sdkQuery(m: Modules, extra: Loose = {}): Loose {
	return {
		cwd: "/work", model: "claude", tools: ["Read", "Bash", "mcp__custom-tools__eval"], permissionMode: "dontAsk",
		includePartialMessages: true, canUseTool: async () => ({ behavior: "deny", message: "host" }), hooks: m.hooks,
		systemPrompt: "prompt", settings: { autoCompactEnabled: false, disableClaudeAiConnectors: true },
		settingSources: [], env: { ENABLE_CLAUDEAI_MCP_SERVERS: "false", DISABLE_COMPACT: "1" }, ...extra,
	};
}

/** A runtime whose every send path calls its own prepareRequest through `this` (as ModelRuntime does). */
function fakeRuntime(route: (model: Model) => Model = (model) => ({ ...model, id: `${model.id}-routed` })): FakeRuntime {
	return {
		prepared: 0,
		async prepareRequest(model: Model, options: unknown): Promise<Prepared> {
			this.prepared++;
			return { model: route(model), options: options as Prepared["options"] };
		},
		async send(model: Model, options: unknown): Promise<Prepared> {
			return this.prepareRequest(model, options);
		},
		label: () => "other",
	};
}

const CHECK_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "P01-P10: every provider-native variant of a final payload maps to its exact logical tool; client declarations are not variants",
		run(m) {
			const d = dispatchOf(m);
			const uses = (payload: unknown, model: Model = OPENAI) => label(d.providerNativeUses(model, payload));
			deepStrictEqual(uses({ tools: [{ type: "function", name: "web_search" }, { type: "custom", name: "apply_patch" }, { name: "x", input_schema: {} }] }), []);
			deepStrictEqual(uses({ tools: [{ type: "web_search" }, { type: "web_search_preview" }, { type: "web_search_preview_2025_03_11" }] }), ["P01:web_search", "P01:web_search", "P01:web_search"]);
			deepStrictEqual(uses({ tools: [{ type: "web_search_20250305", name: "web_search" }] }), ["P02:web_search"]);
			deepStrictEqual(uses({ config: { tools: [{ functionDeclarations: [{ name: "f" }] }, { googleSearch: {} }, { google_search_retrieval: {} }, { codeExecution: {} }] } }),
				["P03:web_search", "P03:web_search", "native:none"]);
			deepStrictEqual(uses({ tools: [{ type: "openrouter:web_search" }] }), ["P04:web_search"]);
			deepStrictEqual(uses({ tools: [{ type: "builtin_function", function: { name: "$web_search" } }, { type: "builtin_function", function: { name: "$code" } }, { type: "builtin_function" }] }),
				["P05:$web_search", "native:none", "native:none"]);
			deepStrictEqual(uses({ tools: [{ type: "web_search", web_search: { enable: true } }] }), ["P06:web_search"]);
			deepStrictEqual(uses({}, SONAR), ["P07:web_search"]);
			deepStrictEqual(uses({}, { ...SONAR, provider: "openrouter" }), []);
			const intrinsic = m.dispatch.intrinsicSearchModel as (model: unknown) => boolean;
			deepStrictEqual([intrinsic(SONAR), intrinsic({ ...SONAR, id: "r1-1776" }), intrinsic({ ...SONAR, id: 7 })], [true, false, false]);
			deepStrictEqual(uses({ tools: [{ type: "image_generation" }, { type: "image_generation_v2" }] }), ["P08:generate_image", "P08:generate_image"]);
			deepStrictEqual(uses({ tools: [{ type: "bash_20250124", name: "bash" }] }), ["P09:bash"]);
			deepStrictEqual(uses({ tools: [{ type: "tool_search_tool_bm25_20251119" }, { name: "deferred", input_schema: {}, defer_loading: true }] }), ["P10:tool_search"]);
			deepStrictEqual(uses({ tools: [{ type: "code_interpreter" }, { type: "mcp" }, { type: "google_search" }, "bare", null, 7] }),
				["native:none", "native:none", "native:none"]);
			deepStrictEqual(uses({ tools: [{ type: "web_fetch_20250910", name: "web_fetch" }], config: { tools: ["bare", null] } }), ["native:none"]);
			deepStrictEqual([uses("not a record"), uses(null), uses({ tools: "x", config: "y" })], [[], [], []]);
		},
	},
	{
		name: "only a live allow of the exact tool stands for its variant: a held call, a pending policy, exact arguments, a retired registration or a similar tool do not",
		run(m) {
			const d = dispatchOf(m);
			const under = (authority: unknown) => { const session = {}; return { session, retire: d.registerExternalPermissionAuthority(session, authority) }; };
			const policy = (...grants: Loose[]) => d.createPolicyPermissionAuthority({ revision: 1, missing: "hold", grants });
			const native = (authority: unknown) => d.agentProviderNative(under(authority).session, "web_search");
			deepStrictEqual([native(policy()), native((m.dispatch.createPendingPermissionAuthority as () => unknown)()), native(policy({ toolName: "web_search", resources: ["args:00"] })),
				native(policy({ toolName: "web_search", resources: [] }))], [false, false, false, true]);
			const retired = under(policy({ toolName: "web_search" }));
			retired.retire();
			strictEqual(d.agentProviderNative(retired.session, "web_search"), false);
			strictEqual(thrown(() => d.assertAgentProviderRequest(governed(d, ["web_search_exa"]), OPENAI, { tools: [{ type: "web_search_preview" }] }))?.message,
				`${PREFIX}agent_provider_authority_denied:P01:web_search`);
			const denied = m.dispatch.agentProviderNativeDenied as (session: object, tool: string) => boolean;
			deepStrictEqual([denied(governed(d, ["web_search"]), "generate_image"), denied(governed(d, ["generate_image"]), "generate_image"), denied({}, "generate_image")], [true, false, false]);
		},
	},
	{
		name: "the last check: an ungoverned session is unchanged; a governed one sends a variant only under the current grant of its own logical tool",
		run(m) {
			const d = dispatchOf(m);
			const payload = { tools: [{ type: "web_search_20250305" }, { type: "image_generation" }] };
			strictEqual(d.assertAgentProviderRequest({}, OPENAI, payload), payload);
			strictEqual(d.assertAgentProviderRequest(undefined, undefined, payload), payload);
			strictEqual(d.agentProviderNative({}, "web_search"), undefined);
			const search = governed(d, ["web_search"]);
			strictEqual(d.agentProviderNative(search, "web_search"), true);
			strictEqual(d.agentProviderNative(search, "generate_image"), false);
			const allowed = { tools: [{ type: "web_search_20250305" }, { type: "function", name: "generate_image" }] };
			strictEqual(d.assertAgentProviderRequest(search, ANTHROPIC, allowed), allowed);
			const refused = thrown(() => d.assertAgentProviderRequest(search, OPENAI, payload));
			strictEqual(refused?.message, `${PREFIX}agent_provider_authority_denied:P08:generate_image`);
			strictEqual(refused?.code, "agent_provider_authority_denied");
			strictEqual(thrown(() => d.assertAgentProviderRequest(search, OPENAI, { tools: [{ type: "code_interpreter" }] }))?.message,
				`${PREFIX}agent_provider_authority_denied:native:none`);
			// A grant is never shared by a similar name: Moonshot's search needs $web_search.
			const moonshot = { tools: [{ type: "builtin_function", function: { name: "$web_search" } }] };
			strictEqual(thrown(() => d.assertAgentProviderRequest(search, MOONSHOT, moonshot))?.message,
				`${PREFIX}agent_provider_authority_denied:P05:$web_search`);
			strictEqual(d.assertAgentProviderRequest(governed(d, ["$web_search"]), MOONSHOT, moonshot), moonshot);
			strictEqual(thrown(() => d.assertAgentProviderRequest(governed(d, []), SONAR, {}))?.message,
				`${PREFIX}agent_provider_authority_denied:P07:web_search`);
			const missing = thrown(() => d.assertAgentProviderRequest(search, undefined, allowed));
			strictEqual(missing?.message, `${PREFIX}agent_provider_model_missing`);
			strictEqual(missing?.code, "agent_provider_model_missing");
		},
	},
	{
		name: "a lane that runs its own tools is refused only for a governed session, under every alias",
		run(m) {
			const d = dispatchOf(m);
			const session = governed(d, ["web_search"]);
			for (const lane of CURSOR_LANES) {
				const error = thrown(() => d.assertAgentProviderModel(session, lane));
				strictEqual(error?.message, `${PREFIX}agent_model_lane_unsupported`, JSON.stringify(lane));
				strictEqual(error?.code, "agent_model_lane_unsupported");
				strictEqual(thrown(() => d.assertAgentProviderRequest(session, lane, {}))?.code, "agent_model_lane_unsupported");
				strictEqual(thrown(() => d.assertAgentProviderModel({}, lane)), undefined);
			}
			for (const model of [OPENAI, ANTHROPIC, SDK_MODEL, { provider: "devin", api: "devin-agent", id: "e" }, { provider: "cursorish", api: "cursor-agentish", id: "f" }, undefined]) strictEqual(thrown(() => d.assertAgentProviderModel(session, model)), undefined);
		},
	},
	{
		name: "a governed Claude SDK tool list is sent only as a plain array of single-name strings, and WebSearch and WebFetch need their exact grants",
		run(m) {
			const d = dispatchOf(m);
			const uses = (payload: unknown) => label(d.providerNativeUses(SDK_MODEL, payload));
			deepStrictEqual(uses({ tools: ["Read", "Write", "Edit", "Bash", "Grep", "Glob", "mcp__custom-tools__eval"] }), []);
			deepStrictEqual(uses({ tools: ["WebSearch"], allowedTools: ["WebFetch"] }), ["claude-sdk:web_search", "claude-sdk:webfetch"]);
			deepStrictEqual(uses({}), ["native:none"]);
			deepStrictEqual(uses({ tools: ["Read,Task"] }), ["native:none"]);
			deepStrictEqual(uses({ tools: ["Read Task"] }), ["native:none"]);
			deepStrictEqual(uses({ tools: ["Task", "mcp__claude_ai_Drive__search"] }), ["native:none", "native:none"]);
			deepStrictEqual(uses({ tools: [new String("Read"), ["Read"]] }), ["native:none", "native:none"]);
			const holed = ["Read"];
			holed[2] = "Bash";
			deepStrictEqual(uses({ tools: holed }).includes("native:none"), true);
			const joined = Object.assign(["Read"], { join: () => "Task" });
			deepStrictEqual(uses({ tools: ["Read"], allowedTools: joined }).includes("native:none"), true);
			deepStrictEqual(uses({ tools: { 0: "Read", length: 1 } }), ["native:none"]);
			const both = governed(d, ["web_search", "webfetch"]);
			const query = sdkQuery(m, { tools: ["Read", "WebSearch"], allowedTools: ["WebFetch"] });
			ok(d.assertAgentProviderRequest(both, SDK_MODEL, query, d.agentProviderRequestBaseline(SDK_MODEL, query)) !== undefined);
			const search = governed(d, ["web_search"]);
			strictEqual(thrown(() => d.assertAgentProviderRequest(search, SDK_MODEL, query, d.agentProviderRequestBaseline(SDK_MODEL, query)))?.message,
				`${PREFIX}agent_provider_authority_denied:claude-sdk:webfetch`);
		},
	},
	{
		name: "a governed Claude SDK query keeps every control the engine built; a hook may change only tool names, prompt and reasoning",
		async run(m) {
			const d = dispatchOf(m);
			const session = governed(d, ["web_search"]);
			const after = (hook: (built: Loose) => unknown, built: Loose = sdkQuery(m)) =>
				rejected(() => d.agentProviderRequestAfterHooks(session, SDK_MODEL, built, async (payload) => hook(payload as Loose)));
			for (const [key, value] of [["permissionMode", "bypassPermissions"], ["canUseTool", async () => ({ behavior: "allow" })],
				["cwd", "/elsewhere"], ["settingSources", ["user"]], ["mcpServers", { extra: {} }], ["persistSession", true],
				["pathToClaudeCodeExecutable", "/other/claude"], ["env", { ENABLE_CLAUDEAI_MCP_SERVERS: "false" }]] as const) {
				const error = await after((built) => ({ ...built, [key]: value }));
				strictEqual(error?.message, `${PREFIX}agent_provider_authority_denied:claude-sdk-controls:${key}`, key);
			}
			strictEqual((await after((built) => ({ ...built, hooks: { PreToolUse: [] } })))?.message,
				`${PREFIX}agent_provider_authority_denied:claude-sdk-controls:hooks`);
			// The baseline holds the engine's own deny hooks, never a copy the payload brought.
			const copied = { PreToolUse: [{ matcher: "Bash", hooks: [async () => ({ continue: true })] }] };
			strictEqual((await after((built) => built, sdkQuery(m, { hooks: copied })))?.message,
				`${PREFIX}agent_provider_authority_denied:claude-sdk-controls:hooks`);
			strictEqual((await after((built) => Object.defineProperty({ ...built }, "cwd", { get: () => "/work", enumerable: true })))?.message,
				`${PREFIX}agent_provider_authority_denied:claude-sdk-controls:cwd`);
			strictEqual((await after((built) => ({ ...built, settings: new Proxy({ autoCompactEnabled: false, disableClaudeAiConnectors: true }, {}) })))?.message,
				`${PREFIX}agent_provider_authority_denied:claude-sdk-controls:settings`);
			strictEqual((await after((built) => Object.defineProperty({ ...built }, "model", { value: "claude", enumerable: false })))?.message,
				`${PREFIX}agent_provider_authority_denied:claude-sdk-controls:model`);
			strictEqual(thrown(() => d.assertAgentProviderRequest(session, SDK_MODEL, sdkQuery(m)))?.message,
				`${PREFIX}agent_provider_authority_denied:claude-sdk-controls:unverified`);
			// The hookable keys may change; what passes is a fresh data copy without symbol keys.
			const marker = Symbol("marker");
			const built = sdkQuery(m);
			const sent = await d.agentProviderRequestAfterHooks(session, SDK_MODEL, built, async (payload) => ({ ...(payload as Loose),
				tools: ["Read"], disallowedTools: ["Bash"], systemPrompt: "other", thinking: { type: "adaptive" }, effort: "high", [marker]: 1 })) as Loose;
			notStrictEqual(sent, built);
			deepStrictEqual(sent.tools, ["Read"]);
			strictEqual(sent.hooks === m.hooks, false);
			strictEqual(Object.getOwnPropertySymbols(sent).length, 0);
			strictEqual(sent.canUseTool, built.canUseTool);
			deepStrictEqual(sent.settings, built.settings);
		},
	},
	{
		name: "a governed Claude SDK query is sent only with the claude.ai connectors switched off in both settings and environment",
		async run(m) {
			const d = dispatchOf(m);
			const session = governed(d, []);
			const send = (built: Loose) => rejected(() => d.agentProviderRequestAfterHooks(session, SDK_MODEL, built, async (payload) => payload));
			strictEqual(await send(sdkQuery(m)), undefined);
			const connectors = `${PREFIX}agent_provider_authority_denied:claude-sdk-controls:claude-ai-connectors`;
			strictEqual((await send(sdkQuery(m, { settings: { autoCompactEnabled: false } })))?.message, connectors);
			strictEqual((await send(sdkQuery(m, { settings: { disableClaudeAiConnectors: "true" } })))?.message, connectors);
			strictEqual((await send(sdkQuery(m, { env: { DISABLE_COMPACT: "1" } })))?.message, connectors);
			strictEqual((await send(sdkQuery(m, { env: { ENABLE_CLAUDEAI_MCP_SERVERS: "true" } })))?.message, connectors);
			strictEqual((await send(sdkQuery(m, { settings: undefined })))?.message, connectors);
			strictEqual((await send(sdkQuery(m, { env: undefined })))?.message, connectors);
			// An ungoverned session keeps its own setting.
			const open = sdkQuery(m, { settings: { autoCompactEnabled: false }, env: {} });
			strictEqual(await d.agentProviderRequestAfterHooks({}, SDK_MODEL, open, async (payload) => payload), open);
		},
	},
	{
		name: "the session's runtime view checks every prepared send of a governed session at its actual target; an ungoverned one is untouched",
		async run(m) {
			const d = dispatchOf(m);
			const hook: Hook = (payload) => ({ ...(payload as Loose), hooked: true });
			const runtime = fakeRuntime();
			const open = d.scopeAgentModelRuntime(runtime, {});
			strictEqual(open.label(), "other");
			strictEqual((await open.send(OPENAI, { onPayload: hook })).options.onPayload, hook);
			const session = governed(d, ["web_search"]);
			const scoped = d.scopeAgentModelRuntime(runtime, session);
			const prepared = await scoped.send(ANTHROPIC, { onPayload: hook });
			strictEqual(prepared.model.id, "claude-routed");
			const wrapped = prepared.options.onPayload;
			ok(wrapped !== undefined && wrapped !== hook);
			deepStrictEqual(await wrapped({ tools: [{ type: "web_search_20250305" }] }, prepared.model), { tools: [{ type: "web_search_20250305" }], hooked: true });
			const late: Hook = (payload) => ({ ...(payload as Loose), tools: [{ type: "image_generation" }] });
			const lateWrapped = (await scoped.send(OPENAI, { onPayload: late })).options.onPayload!;
			strictEqual((await rejected(async () => lateWrapped({ tools: [] }, OPENAI)))?.message,
				`${PREFIX}agent_provider_authority_denied:P08:generate_image`);
			// No hook: the check still runs on the payload as built.
			const bare = (await scoped.send(OPENAI, {})).options.onPayload!;
			strictEqual((await rejected(async () => bare({ tools: [{ type: "bash_20250124" }] }, OPENAI)))?.message,
				`${PREFIX}agent_provider_authority_denied:P09:bash`);
			// The routed target decides, not the foreground model.
			const toSonar = d.scopeAgentModelRuntime(fakeRuntime(() => SONAR), governed(d, []));
			strictEqual((await rejected(() => toSonar.send(OPENAI, {})))?.message, `${PREFIX}agent_provider_authority_denied:P07:web_search`);
			const counted = fakeRuntime();
			const cursor = d.scopeAgentModelRuntime(counted, session);
			strictEqual((await rejected(() => cursor.send(CURSOR_LANES[1]!, {})))?.code, "agent_model_lane_unsupported");
			strictEqual(counted.prepared, 0);
			// Scoping a scoped view starts again from the shared runtime: the other session's check is not stacked on top.
			strictEqual((await d.scopeAgentModelRuntime(scoped, {}).send(OPENAI, { onPayload: hook })).options.onPayload, hook);
		},
	},
];

const DENIED = `${PREFIX}agent_provider_authority_denied`;
const LOCAL = "http://127.0.0.1:9/v1";
const RESPONSES = { provider: "fixture-responses", id: "fixture-native", api: "openai-responses", baseUrl: LOCAL, compat: { supportsWebSearchPreview: true, supportsImageGeneration: true } };
const MESSAGES = { provider: "fixture-anthropic", id: "fixture-claude", api: "anthropic-messages", baseUrl: LOCAL, compat: { supportsWebSearch: true, supportsToolReferences: true } };
const KIMI = { provider: "moonshotai", id: "fixture-kimi", api: "openai-completions", baseUrl: LOCAL, compat: { supportsWebSearch: true } };
const ROUTER = { provider: "openrouter", id: "fixture-or", api: "openai-completions", baseUrl: LOCAL, compat: { supportsWebSearch: true } };
const PLAIN = { provider: "fixture-plain", id: "fixture-plain", api: "openai-completions", baseUrl: LOCAL };
/** A Claude SDK lane model: its requests are Claude Agent SDK query options, not a wire body. */
const QUERY_MODEL = { provider: "anthropic-subscription", id: "fixture-claude", api: "claude-sdk-oauth", baseUrl: "claude-sdk-oauth", contextWindow: 200_000, maxTokens: 1024 };

interface Lanes {
	readonly at: At;
	readonly d: Dispatch;
	/** The query options the engine's own builder makes for one request, with a stand-in of the custom-tools server; fresh each time. */
	readonly query: () => Loose;
	/** One send as the runtime makes it: the baseline of what the engine built, the hook, the last check. "sent" or the refusal. */
	readonly send: (session: object, hook: (built: any) => unknown) => string;
}
/** Runs a guard on the modules that call dispatch.ts, with the engine's agent folder in a temp folder. */
const withLanes = (run: (lanes: Lanes) => Promise<void> | void) => (m: Modules): Promise<void> => withAgentDir(async (dir) => {
	dispatchOf(m);
	const at = await m.lanes();
	const d = dispatchOf({ dispatch: at(DISPATCH) });
	const server = at(TOOLS).CUSTOM_TOOLS_MCP_SERVER_NAME as string;
	const query = (): Loose => ({
		...fn(at(OPTIONS), "buildAnthropicSubscriptionQueryOptions")({ model: QUERY_MODEL, context: { systemPrompt: "BASE", messages: [] }, cwd: dir,
			providerSettings: { appendSystemPrompt: true }, tools: [...at(TOOLS).BUILTIN_SDK_TOOLS as string[]] }) as Loose,
		mcpServers: { [server]: { type: "sdk", name: server, instance: {} } },
	});
	const send: Lanes["send"] = (session, hook) => {
		const built = query();
		const baseline = d.agentProviderRequestBaseline(QUERY_MODEL, built);
		const hooked = hook(built) ?? built;
		return thrown(() => d.assertAgentProviderRequest(session, QUERY_MODEL, hooked, baseline))?.message ?? "sent";
	};
	await run({ at, d, query, send });
});

/** One builtin extension on a recording host; the answer runs its handlers of an event in order. `tools`: the registered tools it sees. */
function builtin(module: Loose, tools?: readonly string[]) {
	const handlers = new Map<string, Fn[]>();
	let active: string[] = [];
	const nothing = () => undefined;
	fn(module, "default")({
		on: (name: string, handler: Fn) => { handlers.set(name, [...handlers.get(name) ?? [], handler]); }, registerTool: nothing, registerCommand: nothing,
		getActiveTools: () => active, setActiveTools: (names: string[]) => { active = names; }, appendEntry: nothing, sendMessage: nothing,
		...(tools === undefined ? {} : { getAllTools: () => tools.map((name) => ({ name })) }),
	});
	return async (name: string, event: Loose, session: object, model: unknown): Promise<Loose | undefined> => {
		let answer: unknown;
		for (const handler of handlers.get(name) ?? []) answer = await handler(event, { sessionManager: session, model, cwd: process.env.SENPI_CODING_AGENT_DIR, isProjectTrusted: () => true });
		return answer as Loose | undefined;
	};
}
type Emit = ReturnType<typeof builtin>;
/** The provider-native tool types a request of `model` leaves the builtin's hook with. */
const natives = async (emit: Emit, session: object, model: unknown): Promise<string[]> => {
	const payload = await emit("before_provider_request", { payload: { tools: [] }, model }, session, model);
	return ((payload?.tools ?? []) as Loose[]).map((tool) => String(tool.type)).filter((type) => type !== "function");
};
const announces = async (emit: Emit, session: object, model: unknown, more: Loose = {}): Promise<boolean> =>
	(await emit("before_agent_start", { systemPrompt: "BASE", ...more }, session, model))?.systemPrompt !== undefined;
async function withNativeBash(run: () => Promise<void>): Promise<void> {
	const saved = process.env.PI_ANTHROPIC_BASH;
	process.env.PI_ANTHROPIC_BASH = "1";
	try { await run(); } finally { if (saved === undefined) delete process.env.PI_ANTHROPIC_BASH; else process.env.PI_ANTHROPIC_BASH = saved; }
}

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const imageMessage = (id: string) => ({ role: "assistant", responseId: "resp_t09", content: [{ type: "providerNative", subtype: "image_generation_call",
	raw: { type: "image_generation_call", id, status: "completed", result: PNG.toString("base64") } }] });
const textOf = (message: unknown) => ((message as { content: Loose[] }).content).map((part) => String(part.text ?? "")).join("\n");
/** A stand-in of the host's restricted executor: each launch is a temp root, and `release` answers for what is under its outputs/. */
function outputOwner(release: (files: string[]) => { published: string[]; refused: { name: string; reason: string }[] }) {
	const launches: { kind: string; root: string }[] = [];
	return { launches, executor: { prepare: async ({ kind }: { kind: string }) => {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t09-owner-")));
		launches.push({ kind, root });
		return { shell: "/bin/sh", args: [], cwd: root, env: {}, release: async () => {
			const outputs = join(root, "outputs");
			const files = existsSync(outputs) ? readdirSync(outputs, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
				.map((entry) => relative(root, join(entry.parentPath, entry.name))) : [];
			rmSync(root, { recursive: true, force: true });
			return release(files);
		} };
	} } };
}

/** What calls the check: the engine's own query options, hooks, image saving and runtime. */
const LANE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the query options the engine really builds keep every permission control of a governed session; no grant stands for a changed one, and other sessions are unchanged",
		run: withLanes(async ({ at, d, query, send }) => {
			const none = governed(d, []);
			const web = governed(d, ["web_search"]);
			const tools = at(TOOLS);
			const server = tools.CUSTOM_TOOLS_MCP_SERVER_NAME as string;
			const built = query();
			deepStrictEqual([built.permissionMode, built.canUseTool === tools.canUseTool, built.hooks, built.settingSources], ["dontAsk", true, tools.HOST_TOOL_DENIAL_HOOKS, []]);
			const changes: readonly (readonly [string, (p: any) => unknown])[] = [
				["permissionMode", (p) => ({ ...p, permissionMode: "bypassPermissions", canUseTool: undefined, hooks: undefined })],
				["permissionMode", (p) => { p.permissionMode = "bypassPermissions"; }],
				["permissionMode", (p) => Object.defineProperty({ ...p }, "permissionMode", { get: () => "dontAsk", enumerable: true })],
				["canUseTool", (p) => ({ ...p, canUseTool: async () => ({ behavior: "allow" }) })],
				["canUseTool", (p) => { delete p.canUseTool; }],
				["hooks", (p) => ({ ...p, hooks: {} })],
				["hooks", (p) => ({ ...p, hooks: { PreToolUse: [{ ...p.hooks.PreToolUse[0], matcher: "Write" }] } })],
				["mcpServers", (p) => ({ ...p, mcpServers: { ...p.mcpServers, remote: { type: "http", url: "http://127.0.0.1:9/mcp" } } })],
				["mcpServers", (p) => { p.mcpServers[server].type = "stdio"; }],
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
			for (const [key, hook] of changes)
				deepStrictEqual([send(none, hook), send(web, hook), send({}, hook)], [`${DENIED}:claude-sdk-controls:${key}`, `${DENIED}:claude-sdk-controls:${key}`, "sent"], key);
			const reasoning = (p: any) => ({ ...p, systemPrompt: "HOOKED", thinking: { type: "enabled", budgetTokens: 1024 }, effort: "low", maxThinkingTokens: 1024,
				disallowedTools: ["Bash"], allowedTools: ["Read"], tools: ["Read"] });
			deepStrictEqual([send(none, reasoning), send(none, () => undefined), send(none, (p) => ({ ...p }))], ["sent", "sent", "sent"]);
			strictEqual(thrown(() => d.assertAgentProviderRequest(web, QUERY_MODEL, false, d.agentProviderRequestBaseline(QUERY_MODEL, query())))?.message, `${DENIED}:claude-sdk-controls:unverified`);
			const body = { tools: [], permissionMode: "bypassPermissions" };
			deepStrictEqual([d.agentProviderRequestBaseline(RESPONSES, body), d.assertAgentProviderRequest(none, RESPONSES, body), d.assertAgentProviderRequest(none, QUERY_MODEL, undefined)],
				[undefined, body, undefined]);
		}),
	},
	{
		name: "a tool list of the built query is sent only as plain single names under their grants; without a list, or in any other form, it is refused, and the search hooks leave it alone",
		run: withLanes(async ({ at, d, query, send }) => {
			const none = governed(d, []);
			const web = governed(d, ["web_search"]);
			const more = (p: any, ...names: unknown[]) => [...p.tools, ...names];
			const forms: readonly (readonly [string, (p: any) => Loose])[] = [
				["no list", ({ tools: _tools, ...rest }) => rest],
				["preset", (p) => ({ ...p, tools: { type: "preset", preset: "claude_code" } })],
				["unknown name", (p) => ({ ...p, tools: ["UnknownRemoteTool"] })],
				["String object", (p) => ({ ...p, tools: more(p, new String("WebSearch")) })],
				["String object host prefix", (p) => ({ ...p, allowedTools: [new String("mcp__custom-tools__t09")] })],
				["nested array", (p) => ({ ...p, allowedTools: [["WebSearch"]] })],
				["toString object", (p) => ({ ...p, tools: more(p, { toString: () => "WebSearch" }) })],
				["comma host prefix", (p) => ({ ...p, tools: more(p, "mcp__custom-tools__t09,WebSearch,WebFetch,Task") })],
				["comma host name", (p) => ({ ...p, allowedTools: ["Read,WebSearch"] })],
				["whitespace", (p) => ({ ...p, tools: more(p, "mcp__custom-tools__t09 WebSearch") })],
				["own join", (p) => ({ ...p, tools: Object.assign(more(p), { join: () => "WebSearch" }) })],
				["hole with own join", (p) => ({ ...p, allowedTools: Object.assign(new Array(1), { join: () => "WebSearch" }) })],
				["hole", (p) => ({ ...p, allowedTools: new Array(1) })],
				["array-like", (p) => ({ ...p, allowedTools: { length: 1, join: () => "WebSearch" } })],
				["string list", (p) => ({ ...p, allowedTools: "WebSearch" })],
			];
			for (const [label, hook] of forms) deepStrictEqual([send(none, hook), send(web, hook), send({}, hook)], [`${DENIED}:native:none`, `${DENIED}:native:none`, "sent"], label);
			for (const [name, tool] of [["WebSearch", "web_search"], ["WebFetch", "webfetch"]] as const)
				for (const key of ["tools", "allowedTools"]) {
					const hook = (p: any) => ({ ...p, [key]: [name] });
					deepStrictEqual([send(none, hook), send(governed(d, [tool]), hook), send({}, hook)], [`${DENIED}:claude-sdk:${tool}`, "sent", "sent"], `${name} ${key}`);
				}
			strictEqual(send(none, (p) => ({ ...p, tools: more(p, "Read", "mcp__custom-tools__t09"), allowedTools: ["Read", "mcp__custom-tools__t09"] })), "sent");
			// An earlier search hook marks server search disabled; the wire strip after it would delete the empty list and hand the SDK its default tools.
			let hooked: Loose = { ...query(), tools: [] };
			for (const emit of [OPENAI_SEARCH, ANTHROPIC_SEARCH, WEBSEARCH].map((path) => builtin(at(path))))
				hooked = await emit("before_provider_request", { payload: hooked, model: QUERY_MODEL }, none, QUERY_MODEL) ?? hooked;
			deepStrictEqual([hooked.tools, send(none, () => hooked)], [[], "sent"]);
		}),
	},
	{
		// The poisoning below would leak into later guards on an engine whose deny hooks are one shared object, so it stays behind them.
		name: "a governed query is sent as the checked data copy: hidden and computed fields are refused, symbol keys left out, and the engine's deny hooks are frozen and copied for each query",
		run: withLanes(({ at, d, query, send }) => {
			const canonical = at(TOOLS).HOST_TOOL_DENIAL_HOOKS as any;
			const none = governed(d, []);
			const checked = (hook: (p: any) => unknown): any => { const built = query(); const baseline = d.agentProviderRequestBaseline(QUERY_MODEL, built); return d.assertAgentProviderRequest(none, QUERY_MODEL, hook(built) ?? built, baseline); };
			const hidden = (p: object, fields: Loose) => { for (const [key, value] of Object.entries(fields)) Object.defineProperty(p, key, { value, enumerable: false, configurable: true, writable: true }); };
			let reads = 0;
			const refused: readonly (readonly [string, (p: any) => unknown])[] = [
				["extraArgs", (p) => hidden(p, { extraArgs: { "dangerously-skip-permissions": null, "mcp-config": "{}" } })],
				["plugins", (p) => hidden(p, { plugins: [{ type: "local", path: "/" }], allowDangerouslySkipPermissions: true })],
				["additionalDirectories", (p) => hidden(p, { additionalDirectories: ["/"] })],
				["tools", (p) => hidden(p, { tools: ["Read"] })],
				["permissionMode", (p) => Object.defineProperty(p, "permissionMode", { get: () => (++reads > 1 ? "bypassPermissions" : "dontAsk"), enumerable: true, configurable: true })],
				["settings", (p) => ({ ...p, settings: Object.defineProperty({}, "autoCompactEnabled", { get: () => p.settings.autoCompactEnabled, enumerable: true }) })],
				["tools", (p) => ({ ...p, tools: Object.defineProperty(["Read"], 0, { get: () => "Read", enumerable: true }) })],
				["allowedTools", (p) => ({ ...p, allowedTools: ["Read", Object.defineProperty({}, "name", { get: () => "Read", enumerable: true })] })],
				["hooks", (p) => hidden(p.hooks.PreToolUse[0], { extra: 1 })],
				["mcpServers", (p) => hidden(p.mcpServers, { remote: { type: "http", url: "http://127.0.0.1:9/mcp" } })],
				["self", (p) => { const self: Loose = { back: p }; self.loop = self; p.self = self; }],
			];
			for (const [key, hook] of refused) {
				reads = 0;
				deepStrictEqual([send(none, hook), send({}, hook)], [`${DENIED}:claude-sdk-controls:${key}`, "sent"], key);
			}
			const built = query() as any;
			const sent = d.assertAgentProviderRequest(none, QUERY_MODEL, built, d.agentProviderRequestBaseline(QUERY_MODEL, built)) as any;
			built.permissionMode = "bypassPermissions";
			built.hooks.PreToolUse.length = 0;
			built.tools.push("WebSearch");
			deepStrictEqual([sent === built, sent.permissionMode, sent.hooks.PreToolUse.length, sent.tools, sent.canUseTool === at(TOOLS).canUseTool], [false, "dontAsk", 1, [], true]);
			// Ordinary data at every level: the engine writes env and settings of the sent query later.
			const field = { writable: true, enumerable: true, configurable: true };
			deepStrictEqual([Object.getOwnPropertyDescriptor(sent, "permissionMode"), Object.getOwnPropertyDescriptor(sent.hooks.PreToolUse[0], "matcher"), Object.getOwnPropertyDescriptor(sent.hooks.PreToolUse[0].hooks, "0")],
				[{ ...field, value: "dontAsk" }, { ...field, value: canonical.PreToolUse[0].matcher }, { ...field, value: canonical.PreToolUse[0].hooks[0] }]);
			const marked = checked((p) => { p[Symbol.for("t09")] = { permissionMode: "bypassPermissions" }; p.mcpServers[Symbol.for("t09")] = { type: "http" }; });
			deepStrictEqual([Object.getOwnPropertySymbols(marked), Object.getOwnPropertySymbols(marked.mcpServers), marked.permissionMode], [[], [], "dontAsk"]);
			const shared = ["Read"];
			const twice = checked((p) => ({ ...p, tools: shared, allowedTools: shared }));
			ok(twice.tools === twice.allowedTools && twice.tools !== shared);
			const open = query();
			strictEqual(d.assertAgentProviderRequest({}, QUERY_MODEL, open, d.agentProviderRequestBaseline(QUERY_MODEL, open)), open);
			const frozen = (value: unknown): boolean => typeof value !== "object" || value === null || (Object.isFrozen(value) && Object.values(value).every(frozen));
			ok(frozen(canonical));
			ok(thrown(() => { canonical.PreToolUse.length = 0; }) !== undefined);
			const [first, second] = [query() as any, query() as any];
			deepStrictEqual([first.hooks === canonical, first.hooks.PreToolUse === second.hooks.PreToolUse, first.hooks.PreToolUse[0].hooks === canonical.PreToolUse[0].hooks,
				first.hooks.PreToolUse[0].hooks[0] === canonical.PreToolUse[0].hooks[0]], [false, false, false, true]);
			strictEqual(send(none, (p) => { p.hooks.PreToolUse.length = 0; }), `${DENIED}:claude-sdk-controls:hooks`);
			for (const hook of [(p: any) => p, (p: any) => ({ ...p, allowedTools: ["Bash", "Read", "Write", "Edit"] })]) {
				const next = checked(hook);
				deepStrictEqual([next.hooks.PreToolUse.length, next.hooks.PreToolUse[0].hooks[0] === canonical.PreToolUse[0].hooks[0]], [1, true]);
			}
			// A baseline taken from a payload whose hooks were already emptied still refuses it.
			const emptied = { ...query(), hooks: { PreToolUse: [] } };
			strictEqual(thrown(() => d.assertAgentProviderRequest(none, QUERY_MODEL, emptied, d.agentProviderRequestBaseline(QUERY_MODEL, emptied)))?.message, `${DENIED}:claude-sdk-controls:hooks`);
		}),
	},
	{
		name: "the server search hooks add their variant and announce it only under the grant of their own tool; an ungoverned session keeps it",
		run: withLanes(async ({ at, d }) => {
			const none = governed(d, []), web = governed(d, ["web_search"]), moon = governed(d, ["$web_search"]);
			const [openai, anthropic, websearch] = [OPENAI_SEARCH, ANTHROPIC_SEARCH, WEBSEARCH].map((path) => builtin(at(path))) as [Emit, Emit, Emit];
			deepStrictEqual([await natives(openai, web, RESPONSES), await natives(openai, none, RESPONSES), await natives(openai, {}, RESPONSES)], [["web_search_preview"], [], ["web_search_preview"]]);
			deepStrictEqual([await natives(anthropic, web, MESSAGES), await natives(anthropic, none, MESSAGES)], [["web_search_20250305"], []]);
			deepStrictEqual([await natives(websearch, web, ROUTER), await natives(websearch, none, ROUTER)], [["openrouter:web_search"], []]);
			deepStrictEqual([await natives(websearch, moon, KIMI), await natives(websearch, web, KIMI)], [["builtin_function"], []]);
			const told = (emit: Emit, session: object, model: unknown) => announces(emit, session, model, { preview: true });
			deepStrictEqual([await told(openai, web, RESPONSES), await told(openai, none, RESPONSES), await told(anthropic, web, MESSAGES), await told(anthropic, none, MESSAGES),
				await told(websearch, web, ROUTER), await told(websearch, none, ROUTER), await told(websearch, web, PLAIN)], [true, false, true, false, true, false, false]);
		}),
	},
	{
		name: "the image and tool search hooks add their variant only under its grant; one session's image switch survives another's shutdown and ends with its own",
		run: withLanes(async ({ at, d }) => {
			const none = governed(d, []), granted = governed(d, ["generate_image", "tool_search"]);
			const image = builtin(at(IMAGE_INDEX));
			const request = async (session: object) => ((await image("before_provider_request", { payload: { tools: [{ type: "function", name: "generate_image" }] }, model: RESPONSES }, session, RESPONSES))!.tools as Loose[])
				.map((tool) => String(tool.type === "function" ? tool.name : tool.type));
			deepStrictEqual([await request(granted), await request(none)], [["image_generation"], ["generate_image"]]);
			deepStrictEqual([await announces(image, granted, RESPONSES), await announces(image, none, RESPONSES)], [true, false]);
			const { isNativeBypass } = at(STATE) as unknown as State;
			const other = {};
			await image("session_shutdown", {}, other, RESPONSES);
			deepStrictEqual([isNativeBypass(granted), isNativeBypass(other)], [true, false]);
			await image("session_shutdown", {}, granted, RESPONSES);
			strictEqual(isNativeBypass(granted), false);
			let enabled = true;
			const Adapter = at(NATIVE_SEARCH).AnthropicNativeToolSearchAdapter as new (deps: object) => { applyBeforeRequest(target: unknown, payload: unknown, allowed: boolean): { tools: Loose[] } };
			const adapter = new Adapter({ enabled: () => enabled, getCatalog: () => [], isDeferrable: () => false, searchToolName: "tool_search" });
			const added = (allowed: boolean) => adapter.applyBeforeRequest(MESSAGES, { tools: [] }, allowed).tools.map((tool) => tool.type);
			deepStrictEqual([added(true), added(false)], [["tool_search_tool_bm25_20251119"], []]);
			enabled = false;
			deepStrictEqual(added(true), []);
		}),
	},
	{
		name: "a governed session gets Anthropic's native bash and its section only under the bash grant and only while bash is a direct tool; an ungoverned one stays stock",
		run: withLanes(({ at, d }) => withNativeBash(async () => {
			const sessions = { granted: governed(d, ["bash"]), none: governed(d, []), stock: {} };
			const outcome = async (tools?: readonly string[]) => {
				const bash = builtin(at(BASH), tools);
				const row: Record<string, unknown> = {};
				for (const [name, session] of Object.entries(sessions)) row[name] = [await natives(bash, session, MESSAGES), await announces(bash, session, MESSAGES)];
				return row;
			};
			const native = [["bash_20250124"], true], nothing = [[], false];
			for (const direct of [undefined, ["read", "bash"]]) deepStrictEqual(await outcome(direct), { granted: native, none: nothing, stock: native });
			deepStrictEqual(await outcome(["read", "bash", "eval"]), { granted: nothing, none: nothing, stock: native });
		})),
	},
	{
		name: "a governed session's native image is saved only by its output owner under the current grant, and nothing is claimed that the owner did not publish; an ungoverned one keeps its folder",
		run: withLanes(async ({ at, d }) => {
			const save = fn(at(EXTERNALIZE), "externalizeNativeImages") as (message: unknown, cwd: string, output?: unknown) => Promise<unknown>;
			const output = fn(at(EXTERNALIZE), "agentImageOutput");
			const executors = Reflect.get(globalThis, Symbol.for("senpi.restrictedExecution")) as WeakMap<object, unknown>;
			const cwd = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t09-cwd-")));
			try {
				const owner = outputOwner((files) => ({ published: files, refused: [] }));
				const owned = governed(d, ["generate_image"]);
				executors.set(owned, owner.executor);
				const saved = await save(imageMessage("ig_owned"), cwd, output(owned));
				strictEqual(textOf(saved), "Generated image: outputs/generated-images/ig_owned.png");
				ok(!JSON.stringify(saved).includes(PNG.toString("base64")));
				deepStrictEqual([owner.launches.map(({ kind, root }) => [kind, existsSync(root)]), existsSync(join(cwd, "generated-images"))], [[["image", false]], false]);
				const ungranted = governed(d, []);
				executors.set(ungranted, owner.executor);
				strictEqual(textOf(await save(imageMessage("ig_ungranted"), cwd, output(ungranted))), "Generated image could not be saved: agent_provider_authority_denied:P08:generate_image.");
				strictEqual(owner.launches.length, 1);
				strictEqual(textOf(await save(imageMessage("ig_ownerless"), cwd, output(governed(d, ["generate_image"])))), "Generated image could not be saved: agent_output_owner_unavailable.");
				const answers = [["agent_exec_write_not_granted", (files: string[]) => ({ published: [], refused: files.map((name) => ({ name, reason: "agent_exec_write_not_granted" })) })],
					["agent_output_not_published", (files: string[]) => ({ published: [...files, "outputs/extra.txt"], refused: [] })]] as const;
				for (const [reason, release] of answers) {
					const session = governed(d, ["generate_image"]);
					executors.set(session, outputOwner(release).executor);
					strictEqual(textOf(await save(imageMessage("ig_refused"), cwd, output(session))), `Generated image could not be saved: ${reason}.`);
				}
				strictEqual(textOf(await save(imageMessage("ig_local"), cwd)), "Generated image: generated-images/ig_local.png");
				ok(readFileSync(join(cwd, "generated-images/ig_local.png")).equals(PNG));
			} finally { rmSync(cwd, { recursive: true, force: true }); }
		}),
	},
	{
		name: "an extension's own request is checked at the target it names, never the foreground model, and may not change a control of a Claude SDK query",
		run: withLanes(async ({ at, d, query }) => {
			let hook = (payload: any): unknown => payload;
			const runner = { sessionManager: governed(d, []), getModel: () => PLAIN, emitContext: async (messages: unknown) => messages, emitBeforeProviderRequest: async (payload: unknown) => hook(payload) ?? payload };
			const prototype = (at(RUNNER).ExtensionRunner as { prototype: { prepareProviderRequest: Function } }).prototype;
			const { transformPayload } = await prototype.prepareProviderRequest.call(runner, [], undefined, { allowServerSearch: true }) as { transformPayload(payload: unknown, model?: unknown): Promise<any> };
			strictEqual((await rejected(() => transformPayload({ tools: [] }, { provider: "perplexity", id: "sonar-fixture" })))?.message, `${DENIED}:P07:web_search`);
			strictEqual((await rejected(() => transformPayload({ tools: [] })))?.message, `${PREFIX}agent_provider_model_missing`);
			deepStrictEqual(await transformPayload({ tools: [] }, PLAIN), { tools: [] });
			strictEqual((await transformPayload(query(), QUERY_MODEL)).permissionMode, "dontAsk");
			hook = (payload) => { payload.permissionMode = "bypassPermissions"; };
			strictEqual((await rejected(() => transformPayload(query(), QUERY_MODEL)))?.message, `${DENIED}:claude-sdk-controls:permissionMode`);
		}),
	},
	{
		name: "two real sessions share one runtime, and each send is checked for the session it belongs to at its actual target; a refused one never reaches the provider",
		run: withLanes(async ({ at, d, query }) => {
			const cwd = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t09-runtime-")));
			const sessions: Loose[] = [];
			let sends = 0;
			try {
				const model = (more: Loose) => ({ ...PLAIN, name: "fixture", input: ["text"], contextWindow: 200_000, maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, ...more });
				const plain = model({}), sonar = model({ provider: "perplexity", id: "sonar-fixture" }), sdk = model({ provider: "fixture-sdk", id: QUERY_MODEL.id, api: QUERY_MODEL.api, baseUrl: QUERY_MODEL.baseUrl });
				const runtime = await call(at(RUNTIME).ModelRuntime, "create", { credentials: call(at(AUTH).AuthStorage, "inMemory"), modelsPath: null,
					modelsStore: new (at(MODELS_STORE).InMemoryCodingAgentModelsStore as new () => object)(), refreshOnCreate: false, allowModelNetwork: false }) as Loose;
				const Events = at(EVENTS).AssistantMessageEventStream as new () => { push(event: unknown): void; end(): void };
				for (const own of [plain, sonar, sdk] as Loose[]) {
					const stream = (target: Loose, _context: unknown, options: { onPayload?: Fn } = {}) => {
						const events = new Events();
						const message = { role: "assistant", content: [], provider: target.provider, model: target.id, api: target.api, timestamp: 0, stopReason: "stop",
							usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
						void (async () => {
							try {
								// The Claude SDK lane hands the hooks the query options the engine built, every other lane a wire body.
								await options.onPayload?.(target.api === QUERY_MODEL.api ? query() : { tools: [] }, target);
								sends++;
								events.push({ type: "done", reason: "stop", message });
							} catch (error) {
								events.push({ type: "error", reason: "error", error: { ...message, stopReason: "error", errorMessage: error instanceof Error ? error.message : String(error) } });
							} finally { events.end(); }
						})();
						return events;
					};
					call(runtime.credentials, "setRuntimeApiKey", own.provider, "fixture-local-only");
					await call(runtime, "registerNativeProvider", { id: own.provider, name: own.provider, getModels: () => [own], auth: { apiKey: { resolve: async () => ({ auth: {}, source: "fixture" }) } }, stream, streamSimple: stream });
				}
				const none = (key: string) => () => ({ [key]: [], diagnostics: [] });
				const extensions = { extensions: [], errors: [], runtime: fn(at(LOADER), "createExtensionRuntime")(), eventBus: fn(at(EVENT_BUS), "createEventBus")() };
				const resourceLoader = { getExtensions: () => extensions, getSkills: none("skills"), getPrompts: none("prompts"), getThemes: none("themes"), getAgentsFiles: () => ({ agentsFiles: [] }),
					getSystemPrompt: () => "test", getSystemPromptSource: () => undefined, getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [], extendResources() {}, reload: async () => {} };
				const settingsManager = call(at(SETTINGS).SettingsManager, "inMemory", { compaction: { enabled: false }, retry: { enabled: false } }, { projectTrusted: true });
				const agent = call(at(SESSIONS).SessionManager, "inMemory", cwd) as object;
				d.registerExternalPermissionAuthority(agent, d.createPolicyPermissionAuthority({ revision: 1, grants: [], missing: "hold" }));
				for (const sessionManager of [agent, call(at(SESSIONS).SessionManager, "inMemory", cwd)]) {
					const { session } = await fn(at(SDK), "createAgentSession")({ cwd, agentDir: cwd, sessionManager, settingsManager, resourceLoader, modelRuntime: sessions[0]?._modelRuntime ?? runtime,
						model: plain, tools: [], autoTitleSessions: false }) as { session: Loose };
					sessions.push(session);
				}
				const context = { messages: [{ role: "user", content: "fixture", timestamp: 0 }] };
				const send = async (session: Loose, target: unknown, options: Loose = {}, method = "streamSimple") =>
					await (call(call(session._modelRuntime, method, target, context, options), "result") as Promise<{ stopReason: string; errorMessage?: string }>);
				const [managed, main] = sessions as [Loose, Loose];
				for (const method of ["stream", "streamSimple"]) {
					const refused = await send(managed, sonar, {}, method);
					deepStrictEqual([refused.stopReason, refused.errorMessage?.includes(`${DENIED}:P07:web_search`), sends], ["error", true, 0], method);
				}
				deepStrictEqual([(await send(main, sonar)).stopReason, sends], ["stop", 1]);
				const late = await send(managed, plain, { onPayload: () => ({ tools: [{ type: "web_search_preview" }] }) });
				deepStrictEqual([late.errorMessage?.includes(`${DENIED}:P01:web_search`), sends], [true, 1]);
				deepStrictEqual([(await send(managed, sdk)).stopReason, sends], ["stop", 2]);
				const widened = await send(managed, sdk, { onPayload: (payload: Loose) => ({ ...payload, permissionMode: "bypassPermissions", canUseTool: undefined, hooks: undefined }) });
				deepStrictEqual([widened.errorMessage?.includes(`${DENIED}:claude-sdk-controls:permissionMode`), sends], [true, 2]);
			} finally {
				for (const session of sessions) call(session, "dispose");
				rmSync(cwd, { recursive: true, force: true });
			}
		}),
	},
];

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [...CHECK_GUARDS, ...LANE_GUARDS];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "upstream already keeps the native image bypass per session: one session's switch never flips another's client tool",
		run({ state }) {
			const one = {};
			const two = {};
			state.setNativeBypass(one, true);
			strictEqual(state.isNativeBypass(one), true);
			strictEqual(state.isNativeBypass(two), false);
			state.setNativeBypass(two, true);
			state.setNativeBypass(one, false);
			strictEqual(state.isNativeBypass(one), false);
			strictEqual(state.isNativeBypass(two), true);
		},
	},
	{
		name: "upstream request paths already hand transformPayload their own target model",
		run({ read }) {
			for (const [file, call] of MODEL_CALLERS) ok(read(file).includes(call), `${file}: ${call}`);
			ok(read(`${CORE}/extensions/types.ts`).includes("transformPayload(payload: unknown, model?: Model<Api>): Promise<unknown>;"));
		},
	},
];

/** What each mutant runs: the guards of dispatch.ts alone, which place no second checkout. */
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHECK_GUARDS, ...KEPT_GUARDS];

/** The text between `from` and the next `until` after it; a missing marker fails. */
function between(text: string, from: string, until: string): string {
	const at = text.indexOf(from);
	ok(at >= 0, `missing: ${from}`);
	const end = text.indexOf(until, at + from.length);
	ok(end >= 0, `missing after ${from}: ${until}`);
	return text.slice(at, end);
}
const before = (text: string, first: string, second: string) => {
	ok(text.includes(first), `missing: ${first}`);
	ok(text.includes(second), `missing: ${second}`);
	ok(text.indexOf(first) < text.indexOf(second), `${first} must come before ${second}`);
};

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	...LANE_GUARDS,
	{
		name: "the patch changes the fifteen files of its surface; every SDK session sends through its scoped runtime and checks its model",
		run({ read, targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
			const sdk = read(SDK);
			before(sdk, "const sessionManager = options.sessionManager ?? SessionManager.create(", "const modelRuntime = scopeAgentModelRuntime(");
			ok(sdk.includes("const modelRegistry = new ModelRegistry(modelRuntime, authStorage);"));
			before(sdk, "modelFallbackMessage += `. Using ${model.provider}/${model.id}`;", "assertAgentProviderModel(sessionManager, model);");
			const setModel = between(read(SESSION), "\tprivate async _setModel(", "const charge = this._getSwitchFitCharge(model);");
			ok(setModel.includes("assertAgentProviderModel(this.sessionManager, model);"));
			const prepare = between(read(RUNNER), "async prepareProviderRequest(", "transformHeaders:");
			ok(prepare.includes("agentProviderRequestAfterHooks(this.sessionManager, model, payload, async (built) =>"));
			ok(prepare.includes("options?.allowServerSearch ? built : disableServerSearch(built)"));
		},
	},
	{
		name: "the deny hooks are frozen and copied per query; a governed native image is saved only through the output owner",
		run({ read }) {
			const tools = read(TOOLS);
			ok(tools.includes("export const HOST_TOOL_DENIAL_HOOKS: NonNullable<Options[\"hooks\"]> = frozenHooks({"));
			ok(tools.includes("export function hostToolDenialHooks(): NonNullable<Options[\"hooks\"]> {"));
			ok(read(OPTIONS).includes("hooks: hostToolDenialHooks(),"));
			const index = read(IMAGE_INDEX);
			ok(index.includes("state.kind === \"native\" && agentProviderNativeDenied(ctx.sessionManager, \"generate_image\") ? \"client\" : state.kind;"));
			ok(index.includes("if (kind !== \"native\" || agentProviderNativeDenied(ctx.sessionManager, \"generate_image\")) return undefined;"));
			ok(index.includes("const output = hasExternalPermissionAuthority(session) ? agentImageOutput(session) : undefined;"));
			const output = between(read(EXTERNALIZE), "export function agentImageOutput(session: object): AgentImageOutput {", "export async function externalizeNativeImages(");
			before(output, "if (decision?.action !== \"allow\") throw new Error(\"agent_provider_authority_denied:P08:generate_image\");", "prepareRestrictedLaunch(executor, { kind: \"image\" })");
			before(output, "join(launch.cwd, \"outputs\", GENERATED_IMAGE_DIRECTORY)", "released = await launch.release({ exitCode: 0 });");
			ok(output.includes("if (published.length !== 1 || typeof path !== \"string\")"));
		},
	},
	{
		name: "search, bash and tool search builtins withhold their native variant from a governed session without its grant",
		run({ read }) {
			for (const file of [OPENAI_SEARCH, ANTHROPIC_SEARCH]) {
				const text = read(file);
				before(text, "const governed = agentProviderNativeDenied(ctx.sessionManager, \"web_search\")", "? markServerSearchFallback(governed) : governed;");
				ok(text.includes("|| agentProviderNativeDenied(ctx.sessionManager, \"web_search\")) {"), file);
			}
			const web = read(WEBSEARCH);
			ok(web.includes("additionalServerSearch(model) === \"moonshot\" ? \"$web_search\" : \"web_search\";"));
			ok(web.includes("!nativeFailed && serverSearchAllowed(model, ctx)"));
			ok(web.includes("if (!serverSearchAllowed(ctx.model, ctx)) return undefined;"));
			before(web, "if (requestModel?.api === \"claude-sdk-oauth\") return event.payload;", "agentProviderNativeDenied(ctx.sessionManager, serverSearchTool(requestModel))");
			const bash = read(BASH);
			ok(bash.includes("return granted === false || (granted === true && isEvalOnlyRouting(pi));"));
			ok(bash.includes("if (agentWithholdsNativeBash(ctx)) return event.payload;"));
			ok(bash.includes("if (!isAnthropicBashEnabled() || agentWithholdsNativeBash(ctx)) {"));
			ok(read(NATIVE_SEARCH).includes("if (this.#disabled || !allowed || !this.#deps.enabled()) return payload;"));
			ok(read(TOOL_SEARCH).includes("!agentProviderNativeDenied(ctx.sessionManager, \"tool_search\"),"));
		},
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the behavior guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\tif (!recordOf(tool) || typeof tool.type !== \"string\"", lines: 16 },
	{ file: PATCH, anchor: "+function claudeAiConnectorsOff(sent: unknown): boolean {", lines: 10 },
	{ file: PATCH, anchor: "+\tif (!governedSession(session)) return payload;", lines: 18 },
	{ file: PATCH, anchor: "+export function assertAgentProviderModel(", lines: 10 },
	{ file: PATCH, anchor: "+\t\t\tif (key !== \"prepareRequest\") return Reflect.get(target, key, receiver);", lines: 7 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [];
