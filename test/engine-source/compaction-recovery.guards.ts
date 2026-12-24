import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Mirror, type Module, mirrorSource } from "../fixtures/engine-source-mirror.ts";
import { patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The compaction-recovery patch (engine 5.1.188 source port of omo-5.1.79-compaction-recovery):
// - a summary model out of quota or without a usable account rests until its reset; nothing asks it again before that
// - a failed compaction says what failed, how large the request was, whether it was sent and when to try again,
//   without private data
// - a compaction that may not or cannot ask for a summary applies a checkpoint, and a held model switch uses one too
// - a summary request that is too large is repeated once without its pictures; its text is never shortened
// - a summary that was cut off is never used
const NAME = "compaction-recovery";
export const PATCH = patchFile("senpi", NAME);
const DIR = "core/extensions/builtin/compaction";
const SPECULATIVE = `${DIR}/speculative.ts`;
const REMOTE = `${DIR}/openai-remote.ts`;
const EXTENSION = `${DIR}/index.ts`;
const COMPACTION = "core/compaction/compaction.ts";
const SESSIONS = "core/session-manager.ts";
const LOG = "core/retry-fallback/log.ts";
const ENTRIES = [
	"core/sdk.ts", "core/agent-session.ts", "core/settings-manager.ts", "core/auth-storage.ts", "core/model-runtime.ts", "core/model-registry.ts",
	"core/models-store.ts", "core/extensions/loader.ts", LOG, SESSIONS, COMPACTION, SPECULATIVE, REMOTE, EXTENSION,
];
const TARGETS = [
	"packages/ai/src/types.ts",
	...[
		"core/agent-session.ts", "core/compaction/compaction-execution.ts", COMPACTION,
		"core/extensions/builtin/anthropic-subscription/stream.ts", `${DIR}/context-reduction-lifecycle.ts`, EXTENSION,
		`${DIR}/openai-remote-responses-v2.ts`, REMOTE, `${DIR}/speculative-summary.ts`, SPECULATIVE,
		"core/extensions/runner.ts", "core/extensions/types.ts", "core/model-runtime.ts",
	].map((path) => `packages/coding-agent/src/${path}`),
];

type Fields = Record<string, unknown>;
type Call = (...args: unknown[]) => unknown;
interface Failure {
	readonly kind: string; readonly provider?: string; readonly model?: string; readonly error?: string;
	readonly inputTokens?: number; readonly inputTokensSource?: string; readonly requestSent?: boolean; readonly retryAt?: number;
}
export interface Modules {
	readonly at: Mirror["at"];
	readonly ai: Module;
	readonly targets: readonly string[];
}

/** The engine up to this patch, or up to a later patch `name` for the guards that need the finished compaction. */
export async function load(src: string, root: string, options: { readonly without?: boolean; readonly name?: string } = {}): Promise<Modules> {
	const mirror = await mirrorSource(src, root, options.name ?? NAME, ENTRIES, options.without === true ? "without" : "patched");
	return { at: mirror.at, targets: mirror.targets, ai: await import(join(mirror.tree, "packages/ai/src/compat.ts")) as Module };
}

/** Calls the export or method `name`; asserted, so an engine without the patch fails by assertion. */
function call<T>(owner: unknown, name: string, ...args: unknown[]): T {
	const value = (owner as Fields)[name];
	ok(typeof value === "function", `missing ${name}`);
	return (value as Call).apply(owner, args) as T;
}
const make = <T>(module: Module, name: string, ...args: unknown[]): T => new (module[name] as new (...a: unknown[]) => T)(...args);

interface Settled { readonly value?: unknown; readonly error?: unknown }
export async function settle(run: () => unknown): Promise<Settled> {
	try {
		return { value: await run() };
	} catch (error) {
		return { error };
	}
}
export function failureOf(outcome: Settled): Failure {
	notStrictEqual(outcome.error, undefined, "the compaction did not fail");
	const failure = (outcome.error as { failure?: Failure }).failure;
	ok(failure, `no typed failure: ${String(outcome.error)}`);
	return failure;
}

// ---- messages ----
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
export function assistant(text: string, stopReason = "stop", extra: Fields = {}): Fields {
	return { role: "assistant", content: text === "" ? [] : [{ type: "text", text }], api: "openai-completions", provider: "openai",
		model: "gpt-x", usage, stopReason, timestamp: 2, ...extra };
}
export const failed = (errorMessage: string, extra: Fields = {}): Fields => assistant("", "error", { errorMessage, ...extra });
export const user = (text: string, timestamp = 1): Fields => ({ role: "user", content: [{ type: "text", text }], timestamp });
const picture = (name: string): Fields => ({ type: "image", data: Buffer.from(`picture ${name}`).toString("base64"), mimeType: "image/png" });
export const withPicture = (text: string, ...names: string[]): Fields => ({ role: "user", content: [{ type: "text", text }, ...names.map(picture)], timestamp: 1 });
const entry = (id: string, message: Fields, parentId: string | null = null): Fields =>
	({ type: "message", id, parentId, timestamp: "2026-01-01T00:00:00.000Z", message });

export const TOO_LARGE = "prompt is too long: 250000 tokens > 200000 maximum";
export const SUMMARY = "<summary>\nWHOLE SUMMARY\n</summary>";
export const CUT_OFF = "<summary>\nCUT OFF";

/** Every text a request carries, in order, without the notes that stand for a picture that was left out. */
function textsOf(value: unknown): string[] {
	if (Array.isArray(value)) return value.flatMap(textsOf);
	if (typeof value !== "object" || value === null) return [];
	return Object.entries(value).flatMap(([key, field]) =>
		typeof field === "string" ? (key === "text" || key === "content") && !field.startsWith("[Image elided") ? [field] : [] : textsOf(field));
}
function picturesOf(value: unknown): number {
	if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + picturesOf(item), 0);
	if (typeof value !== "object" || value === null) return 0;
	const { type } = value as { type?: unknown };
	return type === "image" || type === "input_image" ? 1 : picturesOf(Object.values(value));
}
/** A picture-only retry: two requests with the same text, pictures only in the first. */
function assertPictureRetry(requests: readonly unknown[]): void {
	strictEqual(requests.length, 2);
	ok(picturesOf(requests[0]) > 0);
	strictEqual(picturesOf(requests[1]), 0);
	deepStrictEqual(textsOf(requests[1]), textsOf(requests[0]));
}

// ---- the local summary of the extension ----
function model(id = "gpt-x", extra: Fields = {}): Fields & { provider: string; id: string; contextWindow: number } {
	return { provider: "openai", id, name: id, api: "openai-completions", baseUrl: "", reasoning: false, input: ["text", "image"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 8192, ...extra };
}
interface LocalOptions {
	readonly replies: readonly Fields[];
	readonly messages?: readonly Fields[];
	readonly model?: ReturnType<typeof model>;
	readonly manager?: Fields;
	readonly variant?: string;
	readonly origin?: string;
	/** Overrides of the fake model runtime and registry. */
	readonly runtime?: Fields;
	readonly auth?: () => Promise<unknown>;
	readonly choose?: (inputTokens?: number) => unknown;
}
interface Local { readonly outcome: Settled; readonly requests: unknown[]; readonly options: Fields[]; readonly summary?: string; readonly asked: string[] }

/** The two reads of a session's history, over `entries`. */
const history = (entries: () => readonly Fields[]): Fields => ({
	getBranch: async () => entries().slice(),
	reduceHistory: async (reducer: { initial(): unknown; add(state: unknown, entry: Fields): unknown }) => entries().reduce(reducer.add, reducer.initial()),
});
let sessions = 0;
const manager = (): Fields => {
	const id = `recovery-${++sessions}`;
	return { getSessionId: () => id, ...history(() => []) };
};
/** Runs the extension's summary on scripted answers and checks that it left the session's own messages alone. */
export async function summarize(m: Pick<Modules, "at">, options: LocalOptions): Promise<Local> {
	const target = options.model ?? model();
	const requests: unknown[] = [];
	const sent: Fields[] = [];
	const asked: string[] = [];
	const replies = [...options.replies];
	const messages = options.messages ?? [user("Please keep every word.")];
	const before = structuredClone(messages);
	const context = {
		cwd: tmpdir(), model: target, sessionManager: options.manager ?? manager(),
		modelRegistry: {
			getApiKeyAndHeaders: options.auth ?? (async () => ({ ok: true, apiKey: "test-key" })),
			modelRuntime: {
				stream: (asking: Fields, request: unknown, requestOptions: Fields) => {
					asked.push(`${String(asking.provider)}/${String(asking.id)}`);
					requests.push(structuredClone((request as { messages: unknown }).messages));
					sent.push(requestOptions);
					const reply = replies.shift();
					ok(reply, "a request that the case did not expect");
					return { async *[Symbol.asyncIterator]() {}, result: async () => reply };
				},
				...options.runtime,
			},
		},
		getContextUsage: () => undefined,
		getCompactionSettings: () => ({ reserveTokens: 16_384, keepRecentTokens: 20_000, enabled: true }),
		getCompactionModel: options.choose ?? (() => target),
		getMessageRevision: () => 0,
	};
	const snapshot = {
		generation: 1, expectedRevision: 0, model: target, contextWindow: target.contextWindow, branchEntries: [],
		promptVariant: options.variant ?? "default", origin: options.origin ?? "speculative",
		preparation: { messagesToSummarize: messages, turnPrefixMessages: [], firstKeptEntryId: "entry-2", tokensBefore: 100, isSplitTurn: false,
			settings: { reserveTokens: 16_384, keepRecentTokens: 20_000, enabled: true } },
	};
	const outcome = await settle(() => call(m.at(SPECULATIVE), "runExtensionCompaction", context, snapshot));
	deepStrictEqual(messages, before, "the session's own messages changed");
	return { outcome, requests, asked, options: sent, summary: (outcome.value as { summary?: string } | undefined)?.summary };
}

// ---- remote compaction ----
type Route = "endpoint" | "v2" | "websocket";
interface RemoteRun { readonly status: { status: string; failure?: Failure }; readonly requests: unknown[] }
const REMOTE_ITEM = { type: "compaction", encrypted_content: "opaque" };
const REMOTE_OK = { object: "response.compaction", id: "response-1", created_at: 1, status: "completed", output: [REMOTE_ITEM] };
/** The final message of a v2 or WebSocket stream that carries the route's checkpoint item. */
export const remoteStreamReply = (route: "v2" | "websocket", stopReason = "stop"): Fields =>
	assistant("", stopReason, { content: [{ type: "providerNative", raw: { ...REMOTE_ITEM, type: route === "v2" ? "compaction" : "context_compaction" } }] });
/** The compact endpoint's answer; `extra` changes its body. */
export const remoteEndpointReply = (extra: Fields = {}): Fields => ({ status: 200, body: { ...REMOTE_OK, ...extra } });
/** Runs remote compaction; an endpoint reply is a status and a body, a v2 or WebSocket reply is a stream's final message. */
export async function compactRemotely(m: Pick<Modules, "at">, route: Route, message: Fields, replies: readonly Fields[]): Promise<RemoteRun> {
	const requests: unknown[] = [];
	const queue = [...replies];
	const next = (): Fields => {
		const reply = queue.shift();
		ok(reply, "a request that the case did not expect");
		return reply;
	};
	const target = model("gpt-x", { api: "openai-responses", baseUrl: "https://proxy.example.com/v1",
		compat: { supportsRemoteCompactionV2: route === "v2", supportsWebSocket: route === "websocket" } });
	const branchEntries = [entry("u1", message), entry("a1", assistant("Understood."), "u1")];
	const before = structuredClone(branchEntries);
	const settings = { reserveTokens: 16_384, keepRecentTokens: 20_000, enabled: true };
	const status = await call<Promise<RemoteRun["status"]>>(m.at(REMOTE), "runOpenAiRemoteCompaction", {
		model: target, serviceTier: undefined, getSystemPrompt: () => "system", getCompactionSettings: () => settings,
		sessionManager: { getSessionId: () => "remote-session" },
		modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test-key" }) },
	}, {
		type: "session_before_compact", reason: "manual", requestId: "request-1", willRetry: false, branchEntries, signal: new AbortController().signal,
		preparation: { firstKeptEntryId: "a1", tokensBefore: 100, messagesToSummarize: [message], turnPrefixMessages: [], isSplitTurn: false, settings },
	}, undefined, {
		fetch: async (_url: unknown, init: { body: string }) => {
			requests.push(JSON.parse(init.body));
			const reply = next();
			return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status as number });
		},
		streamRunner: (_model: unknown, _context: unknown, options: { onPayload: (payload: Fields) => Promise<unknown> }) => ({
			result: async () => {
				requests.push(structuredClone(await options.onPayload({ input: [] })));
				return next();
			},
		}),
	});
	deepStrictEqual(branchEntries, before, "the session's own records changed");
	return { status, requests };
}
const ROUTES: readonly { readonly route: Route; readonly refused: Fields; readonly done: Fields }[] = [
	{ route: "endpoint", refused: { status: 413 }, done: { status: 200, body: REMOTE_OK } },
	{ route: "v2", refused: failed(TOO_LARGE), done: assistant("", "stop", { content: [{ type: "providerNative", raw: REMOTE_ITEM }] }) },
];

// ---- the engine's own summary request (compact()) ----
interface CoreRun { readonly outcome: Settled; readonly requests: { readonly messages: unknown }[] }
/** Calls generateSummaryWithUsage; `native` sends the messages as they are, as the cache-friendly request does. */
async function summarizeInCore(m: Modules, messages: readonly Fields[], replies: readonly Fields[], contextWindow: number, native = false): Promise<CoreRun> {
	const requests: { messages: unknown }[] = [];
	const queue = [...replies];
	const stream = (_model: unknown, context: { messages: unknown }) => {
		requests.push({ messages: structuredClone(context.messages) });
		const reply = queue.shift();
		ok(reply, "a request that the case did not expect");
		return { async *[Symbol.asyncIterator]() {}, result: async () => reply };
	};
	const none = undefined;
	const outcome = await settle(() => call(m.at(COMPACTION), "generateSummaryWithUsage", messages, model("gpt-x", { contextWindow }), 4096, "test-key",
		none, none, none, none, none, none, stream, none, none, none, none, "session-1",
		native ? { sourceContext: { systemPrompt: "system", messages }, requestOptions: {} } : none));
	return { outcome, requests };
}

// ---- the compaction extension ----
type Handler = (event: Fields, ctx: Fields) => unknown;
interface Extension {
	readonly fire: (name: string, event: Fields) => Promise<unknown[]>;
	readonly entries: Fields[];
	readonly messages: () => Fields[];
	readonly aborts: string[];
	readonly requests: () => number;
}
interface ExtensionOptions {
	readonly enabled: boolean; readonly parked?: boolean; readonly tokens: number; readonly turns?: number; readonly reply?: Fields;
	/** Called when a background summary has ended, with or without a result. */
	readonly onBackgroundEnd?: () => void;
	/** Called when a compaction was written to the branch. */
	readonly onApplied?: () => void;
}
const WINDOW = 100_000;
/** The extension on a fake session of long turns; an accepted compaction is written to its branch. */
export async function withExtension(m: Pick<Modules, "at">, options: ExtensionOptions, run: (extension: Extension) => Promise<void>): Promise<void> {
	const agentDir = mkdtempSync(join(tmpdir(), "zgw-compaction-recovery-"));
	try {
		const target = model("gpt-x", { contextWindow: WINDOW, maxTokens: 4096 });
		const handlers = new Map<string, Handler[]>();
		const entries: Fields[] = Array.from({ length: options.turns ?? 40 }, (_, n) => entry(`e${n}`,
			n % 2 === 0 ? user("public ".repeat(3200), n + 1) : assistant("public ".repeat(3200), "stop", { timestamp: n + 1 }), n === 0 ? null : `e${n - 1}`));
		const built = () => call<{ messages: Fields[] }>(m.at(SESSIONS), "buildSessionContext", entries).messages;
		const aborts: string[] = [];
		let requests = 0;
		const sessionManager = { ...manager(), ...history(() => entries), getLeafId: () => entries.at(-1)?.id,
			buildSessionContext: async () => ({ messages: built() }) };
		const ctx: Fields = {
			agentDir, cwd: agentDir, mode: "rpc", model: target, sessionManager, ui: { notify() {} },
			isIdle: () => true, hasPendingMessages: () => false, isProjectTrusted: () => false,
			getContextUsage: () => ({ tokens: options.tokens, contextWindow: WINDOW, percent: (options.tokens / WINDOW) * 100 }),
			getCompactionSettings: () => ({ enabled: options.enabled, reserveTokens: 16_384, keepRecentTokens: 20_000 }),
			getCompactionModel: () => target, getMessageRevision: () => 0, getSystemPrompt: () => "",
			abort: (source: string) => aborts.push(source),
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test-key" }),
				modelRuntime: { stream: () => {
					requests++;
					return { async *[Symbol.asyncIterator]() {}, result: async () => options.reply ?? assistant(SUMMARY) };
				} },
			},
			applyCompaction: async (result: Fields) => {
				entries.push({ type: "compaction", id: "checkpoint", parentId: entries.at(-1)?.id ?? null, timestamp: "2026-01-02T00:00:00.000Z", ...result });
				options.onApplied?.();
				return { applied: true, reason: "ok" };
			},
		};
		if (options.parked) call(m.at(SPECULATIVE), "noteSummaryUnavailable", sessionManager, target, { kind: "quota" });
		call(m.at(EXTENSION), "default", {
			on: (name: string, handler: Handler) => handlers.set(name, [...handlers.get(name) ?? [], handler]),
			events: { emit() {} }, appendEntry() {}, sendMessage() {}, getAllTools: () => [], getActiveTools: () => [],
		}, options.onBackgroundEnd === undefined ? {} : { onSpeculativeJobSettled: options.onBackgroundEnd });
		await run({
			entries, messages: built, aborts, requests: () => requests,
			fire: async (name, event) => {
				const answers: unknown[] = [];
				for (const handler of handlers.get(name) ?? []) answers.push(await handler({ type: name, ...event }, ctx));
				return answers;
			},
		});
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
}
export const checkpointOf = (entries: readonly Fields[]): Fields | undefined => entries.find((candidate) => candidate.type === "compaction");

// ---- a real session on a scripted provider ----
interface Session {
	readonly model?: { readonly id: string };
	readonly pendingModelSwitch?: { readonly model: { readonly id: string } };
	readonly sessionManager: { getBranch(): Promise<Fields[]> };
	readonly extensionRunner: unknown;
	prompt(text: string): Promise<void>;
	compact(): Promise<{ readonly summary: string; readonly details?: Fields }>;
	setModel(model: unknown): Promise<unknown>;
	subscribe(listener: (event: Fields) => void): () => void;
	waitForIdle(): Promise<void>;
	dispose(): void;
}
export interface OpenSession {
	readonly session: Session;
	readonly model: (id: string) => unknown;
	readonly answer: (...answers: Fields[]) => void;
	/** The models asked so far, one per request. */
	readonly asked: () => string[];
	readonly requests: () => unknown[];
	readonly ends: Fields[];
}
export const PROVIDER = "scripted";
export async function withSession(m: Modules, models: readonly Fields[], settings: Fields, run: (open: OpenSession) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-recovery-session-"));
	const faux = call<Fields & { api: string }>(m.ai, "registerFauxProvider", { provider: PROVIDER, models });
	let session: Session | undefined;
	try {
		const definitions = models.map((definition) => ({ ...call<Fields>(faux, "getModel", definition.id), ...definition }));
		const find = (id: string) => definitions.find((definition) => definition.id === id);
		const credentials = call<object>(m.at("core/auth-storage.ts").AuthStorage, "inMemory");
		await call(credentials, "modify", PROVIDER, async () => ({ type: "api_key", key: "faux-key" }));
		const modelRuntime = await call<Promise<object>>(m.at("core/model-runtime.ts").ModelRuntime, "create", {
			credentials, modelsPath: null, modelsStore: make(m.at("core/models-store.ts"), "InMemoryCodingAgentModelsStore"), allowModelNetwork: false });
		call(make(m.at("core/model-registry.ts"), "ModelRegistry", modelRuntime), "registerProvider", PROVIDER,
			{ baseUrl: "http://127.0.0.1:9", apiKey: "faux-key", api: faux.api, models: definitions });
		const extensions = { extensions: [], errors: [], runtime: call(m.at("core/extensions/loader.ts"), "createExtensionRuntime") };
		const none = (key: string) => () => ({ [key]: [], diagnostics: [] });
		const opened = await call<Promise<{ session: Session }>>(m.at("core/sdk.ts"), "createAgentSession", {
			cwd: dir, agentDir: join(dir, "agent"), modelRuntime, noTools: "all", model: find(String(models[0]!.id)), autoTitleSessions: false,
			sessionManager: call(m.at(SESSIONS).SessionManager, "inMemory"),
			settingsManager: call(m.at("core/settings-manager.ts").SettingsManager, "inMemory", settings, { projectTrusted: true }),
			resourceLoader: {
				getExtensions: () => extensions, getSkills: none("skills"), getPrompts: none("prompts"), getThemes: none("themes"),
				getAgentsFiles: () => ({ agentsFiles: [] }), getSystemPrompt: () => "test", getSystemPromptSource: () => undefined,
				getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [], extendResources() {}, reload: async () => {},
			},
		});
		session = opened.session;
		const ends: Fields[] = [];
		session.subscribe((event) => { if (event.type === "compaction_end") ends.push(event); });
		const log = () => call<{ modelId: string; context: unknown }[]>(faux, "getCallLog");
		await run({ session, model: find, ends, answer: (...answers) => { call(faux, "setResponses", answers); },
			asked: () => log().map((request) => request.modelId), requests: () => log().map((request) => request.context) });
	} finally {
		session?.dispose();
		call(faux, "unregister");
		// The session's log files are closed later; one that is still open would make the folder again.
		await call<Promise<void>>(m.at(LOG), "settledFallbackLoggers");
		rmSync(dir, { recursive: true, force: true });
	}
}
export const SMALL_KEEP = { enabled: false, keepRecentTokens: 1, reserveTokens: 4096 };
export const NO_RETRY = { enabled: false };
/** Two finished turns, so there is something to summarize. */
export async function talk(open: OpenSession, text = "a longer question about the build"): Promise<void> {
	open.answer(assistant("first answer"), assistant("second answer"));
	await open.session.prompt(text);
	await open.session.prompt(`${text}, again`);
	await open.session.waitForIdle();
}
const park = (m: Modules, open: OpenSession, id: string): void => {
	call(m.at(SPECULATIVE), "noteSummaryUnavailable", open.session.sessionManager, { provider: PROVIDER, id }, { kind: "quota" });
};

const NOW = 1_800_000_000_000;
const CHATGPT = { provider: "chatgpt-subscription", id: "gpt-luna" };
const CLAUDE = { provider: "anthropic-subscription", id: "claude-test" };
const CHATGPT_LIMIT = "You have hit your ChatGPT usage limit (pro plan). Try again in ~60 min.";
const POOL_NOTE = "No request was sent: the account pool refused it locally.";

const OPUS = model("claude-opus-test", { provider: "anthropic-subscription" });
const GPT = model("gpt-test", { provider: "chatgpt-subscription" });
const OTHER = model("other-test", { provider: "moonshotai" });
/** The engine's own selection for a Claude session; `signedIn` are the providers with a login or a key besides Claude. */
function selection(m: Modules, sessionManager: Fields, signedIn: readonly string[], options: { spent?: boolean; override?: string; designated?: boolean; fresh?: boolean } = {}) {
	const chat = [OPUS, OTHER, GPT];
	const host = {
		sessionManager, thinkingLevel: "off", _pendingModelSwitch: undefined,
		_getCompactionSettings: () => ({ reserveTokens: 16_384, keepRecentTokens: 20_000, model: options.override }),
		settingsManager: { getRetryFallbackSettings: () => ({ sessionPolicy: options.designated === true }) },
		_modelRuntime: {
			getModels: () => chat, getAvailableSnapshot: () => [], hasFreshAvailabilitySnapshot: () => options.fresh !== false, isFallbackEligible: () => true,
			getModel: (provider: string, id: string) => chat.find((entry) => entry.provider === provider && entry.id === id),
			hasConfiguredAuth: (provider: string) => provider === OPUS.provider || signedIn.includes(provider),
		},
		_retryFallback: { isSpent: (entry: Fields) => options.spent === true && entry.provider === OPUS.provider, compactionFallbackCandidates: () => [] },
	};
	const { prototype } = m.at("core/agent-session.ts").AgentSession as { prototype: Record<string, Call> };
	return (inputTokens?: number) => prototype._resolveCompactionModel!.call(host, OPUS, inputTokens);
}
const LIMITED = failed("limit", { errorCause: { type: "usage_limit", scope: "account" } });

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	...([["a login", { ok: true, ambient: true }], ["an API key only", { ok: true, apiKey: "test-key" }]] as const).map(([kind, auth]): Guard<Modules> => ({
		name: `the session's account is used up: another provider with ${kind} writes the summary`,
		async run(m) {
			const sessionManager = manager();
			const run = await summarize(m, { model: OPUS, manager: sessionManager, auth: async () => auth, replies: [assistant(SUMMARY)],
				choose: selection(m, sessionManager, [GPT.provider], { spent: true }) });
			strictEqual(run.outcome.error, undefined);
			ok(run.summary?.includes("WHOLE SUMMARY"));
			deepStrictEqual(run.asked, ["chatgpt-subscription/gpt-test"]);
		},
	})),
	{
		// The provider without a login stands before the signed-in one in the catalog.
		name: "the session's account is used up while the list of logins is not fresh: a provider with neither a login nor a key is still passed over",
		async run(m) {
			const chosen = await settle(() => selection(m, manager(), [GPT.provider], { spent: true, fresh: false })(1000));
			strictEqual((chosen.value as { id?: string } | undefined)?.id, GPT.id);
			strictEqual(failureOf(await settle(() => selection(m, manager(), [], { spent: true, fresh: false })(1000))).kind, "quota");
		},
	},
	{
		name: "a limit met during the summary moves it to the next signed-in model, each asked once, and a cut-off answer there is not used",
		async run(m) {
			for (const [reply, kind] of [[assistant(SUMMARY), undefined], [LIMITED, "quota"], [assistant(CUT_OFF, "length"), "incomplete"]] as const) {
				const sessionManager = manager();
				const run = await summarize(m, { model: OPUS, manager: sessionManager, replies: [LIMITED, reply], choose: selection(m, sessionManager, [GPT.provider]) });
				deepStrictEqual(run.asked, ["anthropic-subscription/claude-opus-test", "chatgpt-subscription/gpt-test"]);
				strictEqual(run.outcome.error === undefined ? undefined : failureOf(run.outcome).kind, kind);
			}
		},
	},
	{
		name: "an explicit summary model that cannot serve falls back to the session's model, as upstream does",
		async run(m) {
			strictEqual((await settle(() => selection(m, manager(), [], { override: "moonshotai/other-test" })(1000))).value, OPUS);
			strictEqual((await settle(() => selection(m, manager(), ["moonshotai"], { override: "moonshotai/other-test" })(1000))).value, OTHER);
		},
	},
	{
		name: "remote compaction (v2): an account limit is reported as a limit, so the summary can move on",
		run: async (m) => strictEqual((await compactRemotely(m, "v2", user("Only words."), [LIMITED])).status.failure?.kind, "quota"),
	},
	{
		name: "a limited summary model rests until its reset, for its session and model only",
		run(m) {
			const spec = m.at(SPECULATIVE);
			const one = model("one");
			const owner = { getSessionFile: () => `file-${crypto.randomUUID()}` };
			const file = owner.getSessionFile();
			const reloaded = () => ({ getSessionFile: () => file });
			call(spec, "noteSummaryUnavailable", reloaded(), one, { kind: "quota", retryAt: NOW + 1000 }, NOW);
			strictEqual(call<Failure | undefined>(spec, "summaryUnavailable", reloaded(), one, NOW + 999)?.kind, "quota");
			strictEqual(call(spec, "summaryUnavailable", reloaded(), one, NOW + 1000), undefined);
			strictEqual(call(spec, "summaryUnavailable", reloaded(), model("two"), NOW), undefined);
			strictEqual(call(spec, "summaryUnavailable", { getSessionFile: () => "another-file" }, one, NOW), undefined);
			call(spec, "noteSummaryUnavailable", reloaded(), model("three"), { kind: "provider" }, NOW);
			strictEqual(call(spec, "summaryUnavailable", reloaded(), model("three"), NOW), undefined);
			// Without a stated reset the model rests for half an hour.
			call(spec, "noteSummaryUnavailable", reloaded(), model("four"), { kind: "account_blocked" }, NOW);
			ok(call(spec, "summaryUnavailable", reloaded(), model("four"), NOW + 30 * 60_000 - 1));
			strictEqual(call(spec, "summaryUnavailable", reloaded(), model("four"), NOW + 30 * 60_000), undefined);
		},
	},
	{
		name: "a summary that hit the usage limit is not requested again, and the failure says why and until when",
		async run(m) {
			const sessionManager = manager();
			const target = model("gpt-luna", { provider: "chatgpt-subscription" });
			const first = await summarize(m, { replies: [failed(CHATGPT_LIMIT)], model: target, manager: sessionManager, origin: "core-route" });
			strictEqual(first.requests.length, 1);
			const failure = failureOf(first.outcome);
			strictEqual(failure.kind, "quota");
			strictEqual(failure.provider, "chatgpt-subscription");
			strictEqual(failure.error, CHATGPT_LIMIT);
			ok((failure.retryAt ?? 0) > Date.now() + 50 * 60_000);
			strictEqual(failure.inputTokensSource, "estimate");
			ok((failure.inputTokens ?? 0) > 0);
			const second = await summarize(m, { replies: [], model: target, manager: sessionManager, origin: "core-route" });
			strictEqual(second.requests.length, 0);
			strictEqual(failureOf(second.outcome).kind, "quota");
			strictEqual(failureOf(second.outcome).requestSent, false);
		},
	},
	{
		name: "only typed limits and the subscriptions' own words count as a limit",
		run(m) {
			const failure = (value: Fields, target: object, facts?: Fields) => call<Failure>(m.at(SPECULATIVE), "compactionFailure", value, target, facts);
			const refused = failure({ errorMessage: `All accounts blocked.\n${POOL_NOTE}`, requestSent: false }, CLAUDE);
			strictEqual(refused.kind, "account_blocked");
			strictEqual(refused.requestSent, false);
			const pool = failure({ errorMessage: "blocked", providerDiagnostic: { code: "account_pool_blocked", resetsAt: NOW } }, CLAUDE);
			strictEqual(pool.kind, "account_blocked");
			strictEqual(pool.retryAt, NOW);
			strictEqual(failure({ errorCause: { type: "usage_limit" } }, model()).kind, "quota");
			const prose = failure({ errorMessage: CHATGPT_LIMIT }, model(), { inputTokens: 321 });
			strictEqual(prose.kind, "provider");
			strictEqual(prose.retryAt, undefined);
			strictEqual(prose.inputTokens, 321);
			strictEqual("requestSent" in prose, false);
			const measured = failure({ usage: { contextUsage: { input: 612 } }, requestSent: true }, CHATGPT, { inputTokens: 321 });
			strictEqual(measured.inputTokens, 612);
			strictEqual(measured.inputTokensSource, "provider");
			strictEqual(measured.requestSent, true);
		},
	},
	{
		name: "the provider's words survive without credentials, account names, addresses, home paths or conversation",
		run(m) {
			const clean = (text: string) => call<string>(m.at(SPECULATIVE), "sanitizeSummaryDiagnostic", text);
			// Synthetic values, assembled so that no scan takes this file for a leak.
			const cases = [
				["Bearer " + "short-credential", "short-credential"],
				["Authorization: " + "short-header", "short-header"],
				["api_key=" + "short-api-value", "short-api-value"],
				["sk-" + "example-value", "example-value"],
				[["e30", "e30", "c2ln"].join("."), "e30"],
				["a".repeat(24), "a".repeat(24)],
				[["-----BEGIN", "PRIVATE KEY-----\nhidden\n-----END", "PRIVATE KEY-----"].join(" "), "hidden"],
				[["public", "example.invalid"].join("@"), "example.invalid"],
				[["", "Users", "fixture-owner", "data"].join("/"), "fixture-owner"],
				["https://example.invalid/path?key=private-query", "private-query"],
				["Claude account 'private-slot' is blocked", "private-slot"],
			] as const;
			for (const [value, hidden] of cases) {
				const text = clean(`Provider unavailable. ${value}\nTry again in ~8766 min.`);
				ok(text.startsWith("Provider unavailable.") && text.includes("Try again in ~8766 min."), text);
				strictEqual(text.includes(hidden), false, hidden);
			}
			strictEqual(clean(CHATGPT_LIMIT), CHATGPT_LIMIT);
			strictEqual(clean("Provider failed. conversation: private words").includes("private words"), false);
			strictEqual(clean("x ".repeat(400)).length, 512);
		},
	},
	{
		name: "a pooled provider picks the account of a summary itself; no token is resolved for it",
		async run(m) {
			let resolved = 0;
			const auth = async () => {
				resolved++;
				return { ok: true, apiKey: "pinned" };
			};
			const pooled = await summarize(m, { replies: [assistant(SUMMARY)], auth, runtime: { couldRotateCredentials: () => true } });
			strictEqual(pooled.outcome.error, undefined);
			strictEqual(resolved, 0);
			strictEqual(pooled.options[0]?.apiKey, undefined);
			const single = await summarize(m, { replies: [assistant(SUMMARY)], auth, runtime: { couldRotateCredentials: () => false } });
			strictEqual(resolved, 1);
			strictEqual(single.options[0]?.apiKey, "pinned");
		},
	},
	{
		name: "a request that got a response before it failed is reported as sent",
		async run(m) {
			const target = model();
			const run = await summarize(m, { replies: [], model: target, runtime: {
				stream: (_model: unknown, _context: unknown, options: { onResponse?: () => void }) => {
					options.onResponse?.();
					return { async *[Symbol.asyncIterator]() {}, result: async () => failed("synthetic provider failure") };
				},
			} });
			const failure = failureOf(run.outcome);
			strictEqual(failure.kind, "provider");
			strictEqual(failure.requestSent, true);
			strictEqual(failure.error, "synthetic provider failure");
		},
	},
	{
		name: "at the hard limit a turn starts on a checkpoint when summaries are off or their model rests",
		async run(m) {
			for (const options of [{ enabled: false }, { enabled: true, parked: true }]) {
				await withExtension(m, { ...options, tokens: 99_000 }, async (extension) => {
					const before = structuredClone(extension.entries);
					await extension.fire("before_agent_start", { prompt: "next" });
					const checkpoint = checkpointOf(extension.entries);
					ok(checkpoint, "no checkpoint");
					strictEqual((checkpoint.details as Fields).recoveryOrigin, "turn-start");
					strictEqual((checkpoint.details as Fields).originalLeafId, before.at(-1)?.id);
					deepStrictEqual(extension.entries.slice(0, before.length), before);
					strictEqual(extension.requests(), 0);
					deepStrictEqual(extension.aborts, []);
				});
			}
		},
	},
	{
		name: "below the hard limit a turn starts without a compaction while the summary model rests",
		run: (m) => withExtension(m, { enabled: true, parked: true, tokens: 80_000 }, async (extension) => {
			await extension.fire("before_agent_start", { prompt: "next" });
			strictEqual(checkpointOf(extension.entries), undefined);
			strictEqual(extension.requests(), 0);
			deepStrictEqual(extension.aborts, []);
		}),
	},
	{
		name: "a running turn over the hard limit goes on with a checkpoint, and input not saved yet stays in it once",
		run: (m) => withExtension(m, { enabled: false, tokens: 99_000 }, async (extension) => {
			const waiting = user("input that is not saved yet", 9_999);
			// Clones, as the engine hands them out when another handler may edit them.
			const outgoing = structuredClone([...extension.messages(), waiting]);
			const answers = await extension.fire("context", { messages: outgoing, source: "agent" });
			const messages = (answers.at(-1) as { messages: Fields[] }).messages;
			ok(checkpointOf(extension.entries), "no checkpoint");
			ok(messages.length < outgoing.length);
			strictEqual(textsOf(messages).filter((text) => text === "input that is not saved yet").length, 1);
			strictEqual(new Set(messages.map((message) => `${String(message.role)}:${String(message.timestamp)}`)).size, messages.length);
			strictEqual(extension.requests(), 0);
			deepStrictEqual(extension.aborts, []);
		}),
	},
	{
		name: "a session's failed compaction ends with one text and a typed failure, and the limited model is not asked again",
		run: (m) => withSession(m, [{ id: "m1" }], { compaction: SMALL_KEEP, retry: NO_RETRY }, async (open) => {
			await talk(open);
			open.answer(failed("synthetic usage limit", { errorCause: { type: "usage_limit", scope: "account" } }));
			const before = (await open.session.sessionManager.getBranch()).filter((item) => item.type === "message");
			strictEqual(failureOf(await settle(() => open.session.compact())).kind, "quota");
			strictEqual(open.asked().length, 3);
			strictEqual(failureOf(await settle(() => open.session.compact())).kind, "quota");
			strictEqual(open.asked().length, 3);
			strictEqual(open.ends.length, 2);
			for (const end of open.ends) {
				strictEqual(end.errorMessage, "Compaction failed; previous context retained");
				strictEqual((end.failure as Failure).model, "m1");
			}
			deepStrictEqual((await open.session.sessionManager.getBranch()).filter((item) => item.type === "message"), before);
		}),
	},
	{
		name: "while the summary model rests, the next model of its fallback chain writes the summary",
		run: (m) => withSession(m, [{ id: "m1" }, { id: "m2" }],
			{ compaction: SMALL_KEEP, retry: { ...NO_RETRY, fallbackChains: { [`${PROVIDER}/m1`]: [`${PROVIDER}/m2`] } } }, async (open) => {
				await talk(open);
				park(m, open, "m1");
				// A split turn is summarized in two requests, the history and the start of the turn.
				open.answer(assistant("summary by the second model"), assistant("summary by the second model"));
				const result = await open.session.compact();
				deepStrictEqual([...new Set(open.asked().slice(2))], ["m2"]);
				ok(result.summary.includes("summary by the second model"));
				strictEqual(result.details?.requestedModel, "m2");
				strictEqual(open.session.model?.id, "m1");
			}),
	},
	{
		name: "a model switch that needs a smaller context applies at once through a checkpoint while the summary model rests",
		async run(m) {
			const models = [{ id: "big", contextWindow: 262_144, maxTokens: 4096 }, { id: "small", contextWindow: 131_072, maxTokens: 4096 }];
			const settings = { compaction: { enabled: true, keepRecentTokens: 20_000, reserveTokens: 16_384 }, retry: NO_RETRY };
			for (const parked of [false, true]) {
				await withSession(m, models, settings, async (open) => {
					open.answer(...Array.from({ length: 8 }, (_, n) => assistant(`answer ${n}`)));
					for (let turn = 0; turn < 8; turn++) await open.session.prompt(`turn ${turn} ${"public ".repeat(9000)}`);
					await open.session.waitForIdle();
					if (parked) park(m, open, "big");
					const asked = open.asked().length;
					await open.session.setModel(open.model("small"));
					strictEqual(open.asked().length, asked);
					const checkpoint = checkpointOf(await open.session.sessionManager.getBranch());
					const context = call<Fields>(open.session.extensionRunner, "createContext");
					const state = call<{ current?: { id: string }; pending?: { id: string } }>(context, "getModelSwitchState");
					// A healthy summary model still gets to summarize first: the switch stays held for the next send.
					strictEqual(state.current?.id, parked ? "small" : "big");
					strictEqual(state.pending?.id, parked ? undefined : "small");
					strictEqual((checkpoint?.details as Fields | undefined)?.recoveryOrigin, parked ? "explicit-model-switch" : undefined);
				});
			}
		},
	},
	{
		name: "local summary: a request refused as too large is repeated once without its pictures, with the same text",
		async run(m) {
			const messages = [withPicture("Read this diagram word for word.", "one", "two")];
			const run = await summarize(m, { messages, replies: [failed(TOO_LARGE), assistant(SUMMARY)] });
			strictEqual(run.outcome.error, undefined);
			ok(run.summary?.includes("WHOLE SUMMARY"));
			assertPictureRetry(run.requests);
		},
	},
	{
		name: "local summary: still too large without its pictures, it fails after the second request",
		async run(m) {
			const run = await summarize(m, { messages: [withPicture("Read this diagram word for word.", "one")], replies: [failed(TOO_LARGE), failed(TOO_LARGE)] });
			strictEqual(failureOf(run.outcome).kind, "context_budget");
			assertPictureRetry(run.requests);
		},
	},
	{
		name: "local summary: pictures that alone make the request too large are left out before anything is sent",
		async run(m) {
			const pictures = Array.from({ length: 40 }, (_, n) => `large ${n}`);
			const target = model("gpt-x", { contextWindow: 32_000 });
			const run = await summarize(m, { messages: [withPicture("Read these diagrams.", ...pictures)], model: target, replies: [assistant(SUMMARY)] });
			strictEqual(run.outcome.error, undefined);
			strictEqual(run.requests.length, 1);
			strictEqual(picturesOf(run.requests[0]), 0);
			ok(textsOf(run.requests[0]).includes("Read these diagrams."));
			// The same when no model can be chosen for the size with pictures.
			const choose = (inputTokens = 0) => {
				if (inputTokens < 20_000) return target;
				throw Object.assign(new Error("too large"), { failure: { kind: "context_budget" } });
			};
			const chosen = await summarize(m, { messages: [withPicture("Read these diagrams.", ...pictures)], model: target, choose, replies: [assistant(SUMMARY)] });
			strictEqual(chosen.outcome.error, undefined);
			strictEqual(picturesOf(chosen.requests), 0);
		},
	},
	...ROUTES.flatMap(({ route, refused, done }): Guard<Modules>[] => [
		{
			name: `remote compaction (${route}): a request refused as too large is repeated once without its pictures, with the same text`,
			async run(m) {
				const run = await compactRemotely(m, route, withPicture("Read this diagram word for word.", "one", "two"), [refused, done]);
				strictEqual(run.status.status, "accepted", JSON.stringify(run.status.failure));
				assertPictureRetry(run.requests);
			},
		},
		{
			name: `remote compaction (${route}): still too large without its pictures, it fails after the second request`,
			async run(m) {
				const run = await compactRemotely(m, route, withPicture("Read this diagram word for word.", "one"), [refused, refused]);
				strictEqual(run.status.status, "failed");
				strictEqual(run.status.failure?.kind, "context_budget");
				assertPictureRetry(run.requests);
			},
		},
	]),
	{
		name: "remote compaction (v2): too large and without pictures, it fails at once as too large",
		async run(m) {
			const run = await compactRemotely(m, "v2", user("Only words."), [failed(TOO_LARGE)]);
			strictEqual(run.status.failure?.kind, "context_budget");
			strictEqual(run.requests.length, 1);
		},
	},
	{
		name: "the engine's own summary never drops history to fit: too long, it fails before anything is sent",
		async run(m) {
			const messages = Array.from({ length: 12 }, (_, n) => n % 2 === 0 ? user(`question ${n} ${"public ".repeat(2000)}`, n) : assistant(`answer ${n}`, "stop", { timestamp: n }));
			const run = await summarizeInCore(m, messages, [assistant("a summary of a part")], 16_000);
			const failure = failureOf(run.outcome);
			strictEqual(failure.kind, "context_budget");
			strictEqual(failure.requestSent, false);
			strictEqual(run.requests.length, 0);
		},
	},
	{
		name: "the engine's own text summary refused as too large fails at once, without a second request",
		async run(m) {
			const messages = [user("one"), assistant("two"), user("three", 3), assistant("four", "stop", { timestamp: 4 })];
			const run = await summarizeInCore(m, messages, [failed(TOO_LARGE), assistant("a summary of a part")], 200_000);
			strictEqual(failureOf(run.outcome).kind, "context_budget");
			strictEqual(run.requests.length, 1);
		},
	},
	{
		name: "the engine's own native summary refused as too large is repeated once without its pictures, with the same text",
		async run(m) {
			const messages = [withPicture("Read this diagram word for word.", "one"), assistant("Understood.")];
			const done = await summarizeInCore(m, messages, [failed(TOO_LARGE), assistant("whole summary")], 200_000, true);
			strictEqual((done.outcome.value as { text?: string } | undefined)?.text, "whole summary");
			assertPictureRetry(done.requests.map((request) => request.messages));
			const still = await summarizeInCore(m, messages, [failed(TOO_LARGE), failed(TOO_LARGE)], 200_000, true);
			strictEqual(failureOf(still.outcome).kind, "context_budget");
			strictEqual(still.requests.length, 2);
		},
	},
	{
		name: "in a session, a summary refused as too large fails as too large after one request and keeps every record",
		run: (m) => withSession(m, [{ id: "m1" }, { id: "m2" }],
			{ compaction: SMALL_KEEP, retry: { ...NO_RETRY, fallbackChains: { [`${PROVIDER}/m1`]: [`${PROVIDER}/m2`] } } }, async (open) => {
				await talk(open);
				const before = (await open.session.sessionManager.getBranch()).filter((item) => item.type === "message");
				open.answer(failed(TOO_LARGE), assistant("a summary of a part"));
				strictEqual(failureOf(await settle(() => open.session.compact())).kind, "context_budget");
				strictEqual(open.asked().length, 3);
				deepStrictEqual((await open.session.sessionManager.getBranch()).filter((item) => item.type === "message"), before);
			}),
	},
	{
		name: "remote compaction (endpoint): an answer the endpoint calls unfinished is never a checkpoint",
		async run(m) {
			for (const body of [{ ...REMOTE_OK, status: "incomplete" }, { ...REMOTE_OK, status: undefined, incomplete_details: { reason: "max_output_tokens" } }]) {
				const run = await compactRemotely(m, "endpoint", user("Only words."), [{ status: 200, body }]);
				strictEqual(run.status.status, "failed");
				strictEqual(run.status.failure?.kind, "incomplete");
				strictEqual(run.requests.length, 1);
			}
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the account is used up and nothing else may serve: a typed failure, and no request to anyone",
		async run(m) {
			for (const [signedIn, designated] of [[[], false], [[GPT.provider], true]] as const) {
				const sessionManager = manager();
				const run = await summarize(m, { model: OPUS, manager: sessionManager, replies: [], choose: selection(m, sessionManager, signedIn, { spent: true, designated }) });
				strictEqual(failureOf(run.outcome).kind, "quota");
				deepStrictEqual(run.asked, []);
			}
		},
	},
	{
		name: "local summary: too large and without pictures, it fails at once",
		async run(m) {
			const run = await summarize(m, { replies: [failed(TOO_LARGE)] });
			strictEqual(failureOf(run.outcome).kind, "context_budget");
			strictEqual(run.requests.length, 1);
		},
	},
	{
		name: "remote compaction (endpoint): too large and without pictures, it fails at once",
		async run(m) {
			const run = await compactRemotely(m, "endpoint", user("Only words."), [{ status: 413 }]);
			strictEqual(run.status.status, "failed");
			strictEqual(run.status.failure?.kind, "context_budget");
			strictEqual(run.requests.length, 1);
		},
	},
	{
		name: "a failure that is not about size is not repeated without pictures",
		async run(m) {
			const messages = [withPicture("Read this diagram.", "one")];
			const local = await summarize(m, { messages, replies: [failed("synthetic provider failure")] });
			notStrictEqual(local.outcome.error, undefined);
			strictEqual(local.requests.length, 1);
			const remote = await compactRemotely(m, "endpoint", messages[0]!, [{ status: 500 }]);
			strictEqual(remote.status.status, "failed");
			strictEqual(remote.requests.length, 1);
		},
	},
	{
		name: "a finished remote compaction is accepted from one request",
		async run(m) {
			for (const { route, done } of ROUTES) {
				const run = await compactRemotely(m, route, withPicture("Read this diagram.", "one"), [done]);
				strictEqual(run.status.status, "accepted", JSON.stringify(run.status.failure));
				strictEqual(run.requests.length, 1);
			}
		},
	},
	{
		name: "a local summary that was cut off or aborted is never used",
		async run(m) {
			for (const reply of [assistant(CUT_OFF, "length"), assistant(CUT_OFF, "aborted")]) {
				const run = await summarize(m, { replies: [reply] });
				strictEqual(failureOf(run.outcome).kind, "incomplete");
				strictEqual(run.requests.length, 1);
			}
		},
	},
	{
		name: "a remote compaction stream that was cut off or aborted is never used",
		async run(m) {
			for (const stopReason of ["length", "aborted"]) {
				const reply = assistant("", stopReason, { content: [{ type: "providerNative", raw: REMOTE_ITEM }] });
				const run = await compactRemotely(m, "v2", user("Only words."), [reply]);
				strictEqual(run.status.status, "failed");
				strictEqual(run.status.failure?.kind, "incomplete");
			}
		},
	},
	{
		name: "a corrected append-only summary that was cut off is never used",
		async run(m) {
			for (const stopReason of ["length", "aborted"]) {
				const run = await summarize(m, { variant: "append-only", replies: [assistant("not the JSON that was asked for"), assistant(CUT_OFF, stopReason)] });
				strictEqual(run.requests.length, 2);
				strictEqual(JSON.stringify(run.outcome.value ?? "").includes("CUT OFF"), false);
			}
		},
	},
	{
		name: "a summary by the fallback model that was cut off is never used",
		run: (m) => withSession(m, [{ id: "m1" }, { id: "m2" }],
			{ compaction: SMALL_KEEP, retry: { ...NO_RETRY, fallbackChains: { [`${PROVIDER}/m1`]: [`${PROVIDER}/m2`] } } }, async (open) => {
				await talk(open);
				open.answer(failed("HTTP 503 service unavailable"), assistant(CUT_OFF, "length"));
				strictEqual(failureOf(await settle(() => open.session.compact())).kind, "incomplete");
				deepStrictEqual(open.asked(), ["m1", "m1", "m1", "m2"]);
				strictEqual(checkpointOf(await open.session.sessionManager.getBranch()), undefined);
			}),
	},
	{
		name: "a context that fits is sent as it is while summaries are off",
		run: (m) => withExtension(m, { enabled: false, tokens: 6000, turns: 2 }, async (extension) => {
			const outgoing = extension.messages();
			const answers = await extension.fire("context", { messages: outgoing, source: "agent" });
			strictEqual((answers.at(-1) as { messages: Fields[] }).messages.length, outgoing.length);
			strictEqual(checkpointOf(extension.entries), undefined);
			deepStrictEqual(extension.aborts, []);
		}),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes these files and no other",
		run({ targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
		},
	},
];

// apply-patch checks hunk line counts, so every region is one added line that the built-in operators rewrite in place.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"+\treturn block && now < block.retryAt ? block : undefined;",
	"+\tif (failure.kind !== \"quota\" && failure.kind !== \"account_blocked\") return;",
	"+\t\t\tif (failure.kind === \"context_budget\" && sent.images) {",
	"+\treturn messages === context.messages ? undefined : { ...context, messages };",
	"+\t\t\t\tif (isContextOverflow(response, model.contextWindow)) return response;",
	"+\t\t\t\tif (response.stopReason === \"error\") {",
	"+\t\t\tif (this.isIdle && !this.isCompacting && this._summaryUnavailableForSwitch())",
	"+\t\t\t\t\t\t\t.filter((candidate) => summaryUnavailable(this.sessionManager, candidate) === undefined),",
	"+\t\treturn ctx.getCompactionSettings().enabled === false || summaryIsUnavailable(ctx);",
	"+\t\tif (state.compactionRequired && deterministic) {",
	"+\t\tconst additions = event.messages.filter((message) => !held.has(messageKey(message)));",
	"+\tif ((typeof status === \"string\" && status !== \"completed\") || isRecord(incomplete)) return undefined;",
	"+\tif (result || !refusedWithImages || remoteDeadline.remainingMs() <= 0) return result;",
	"+\t\t\t\t].filter((model) => this._modelRuntime.hasConfiguredAuth(model.provider))",
].map((anchor) => ({ file: PATCH, anchor, lines: 1 }));
// Statement deletion skips patch lines because of their "+", so the one line without a comparison has its own operator.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "overflow-return-dropped", pattern: /if \(isContextOverflow\(response, model\.contextWindow\)\) return response;/g, replace: () => "" },
	{ name: "login-not-asked", pattern: /this\._modelRuntime\.hasConfiguredAuth\(model\.provider\)/g, replace: () => "true" },
];
