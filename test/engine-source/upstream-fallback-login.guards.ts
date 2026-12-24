import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, type PatchedSource, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Operator decision (2026-12-23): the engine may hand a turn over to another model, and a saved API key counts as signed in,
// but it never goes to a provider that has neither a login nor an API key. Upstream keeps that rule itself: the chain walk
// skips a rung whose provider is not configured (retry-fallback/candidates.ts:103), the session answers that question from
// the engine's own login check (agent-session.ts:2426, model-runtime.ts:843, packages/ai/src/models.ts:679-721). These
// guards run a real session with the engine's own catalog, login check and chain walk on the unmodified source; only the
// saved logins and the models' answers are scripted. No gateway patch has lines here, so there is nothing to mutate.
// summary-fallback-login.guards.ts runs the same sessions on the patched engine for the model that writes a summary.
const CORE = "packages/coding-agent/src/core";
const FILES = {
	ai: "packages/ai/src/compat.ts", sdk: `${CORE}/sdk.ts`, auth: `${CORE}/auth-storage.ts`, runtime: `${CORE}/model-runtime.ts`,
	stores: `${CORE}/models-store.ts`, sessions: `${CORE}/session-manager.ts`, settings: `${CORE}/settings-manager.ts`,
	extensions: `${CORE}/extensions/loader.ts`, log: `${CORE}/retry-fallback/log.ts`,
} as const;

type Fields = Record<string, unknown>;
type Placed = Readonly<Record<keyof typeof FILES, Record<string, unknown>>>;
interface Model { readonly provider: string; readonly id: string; readonly api: string }
interface Message { readonly role: string; readonly stopReason?: string; readonly errorMessage?: string }
interface EventStream { push(event: object): void }
interface Session {
	readonly agent: { streamFunction: (model: Model) => EventStream };
	readonly messages: readonly Message[];
	readonly model?: Model;
	readonly sessionManager: { getBranch(): Promise<Fields[]> };
	prompt(text: string): Promise<void>;
	compact(): Promise<unknown>;
	subscribe(listener: (event: Fields) => void): () => void;
	waitForIdle(): Promise<void>;
	dispose(): void;
}
interface Runtime {
	getModel(provider: string, id: string): Model | undefined;
	getAvailable(): Promise<unknown>;
}
/** What a model answers with instead of its text. */
export type Refusal = Readonly<{ errorMessage: string; errorCause?: Fields }>;
export interface LoginSession {
	readonly session: Session;
	/** The models that were asked, one "provider/id" per request. */
	readonly asked: string[];
	readonly events: Fields[];
	/** From now on `model` answers with `refusal`. */
	readonly refuse: (model: string, refusal: Refusal) => void;
}
export interface LoginOptions {
	/** The saved login or API key of each provider that has one. */
	readonly logins: Readonly<Record<string, object>>;
	readonly compaction?: object;
}
export interface Modules {
	readonly withLogins: (options: LoginOptions, run: (open: LoginSession) => Promise<void>) => Promise<void>;
}

export const PRIMARY = "anthropic/claude-opus-5-6";
/** The first rung of the chain; it has neither a login nor a key unless a case saves one. */
export const FIRST = "moonshotai/kimi-k3.1-pro";
export const SECOND = "chatgpt-subscription/gpt-6.3-astra";
/** Synthetic: nothing is ever sent with these. */
export const API_KEY = { type: "api_key", key: "saved" };
export const LOGIN = { type: "oauth", access: "a", refresh: "r", expires: 4_102_444_800_000, scopes: ["chatgpt.tokens.use.direct"] };
/** Nobody behind the first model can serve: no login at all, or one that was signed out. */
export const NOBODY_LEFT: readonly LoginOptions["logins"][] = [{}, { "chatgpt-subscription": { ...LOGIN, signedOut: true } }];
export const OVERLOADED: Refusal = { errorMessage: "overloaded_error" };
export const LIMITED: Refusal = {
	errorMessage: "You have hit your usage limit. Try again in ~60 min.", errorCause: { type: "usage_limit", scope: "account" } };
const KEY_VARIABLE = /(?:API_KEY|AUTH_TOKEN|OAUTH_TOKEN)$/;

const call = <T>(owner: unknown, name: string, ...args: unknown[]): T => (owner as Record<string, (...a: unknown[]) => T>)[name]!(...args);
const named = (model: Model): string => `${model.provider}/${model.id}`;

/** Takes API keys of this shell away from the engine and refuses every network request; returns how to undo both. */
function closeOff(): () => void {
	const keys = Object.entries(process.env).filter(([name]) => KEY_VARIABLE.test(name));
	for (const [name] of keys) delete process.env[name];
	const { fetch } = globalThis;
	globalThis.fetch = Object.assign(async () => { throw new Error("a guard sends nothing"); }, { preconnect() {} }) as typeof fetch;
	return () => {
		globalThis.fetch = fetch;
		for (const [name, value] of keys) process.env[name] = value;
	};
}

async function withLogins(placed: Placed, options: LoginOptions, run: (open: LoginSession) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-fallback-login-"));
	const reopen = closeOff();
	let session: Session | undefined;
	try {
		const credentials = call<object>(placed.auth.AuthStorage, "inMemory");
		for (const [provider, login] of Object.entries(options.logins)) await call(credentials, "modify", provider, async () => login);
		const modelsStore = new (placed.stores.InMemoryCodingAgentModelsStore as new () => object)();
		const modelRuntime = await call<Promise<Runtime>>(placed.runtime.ModelRuntime, "create", { credentials, modelsPath: null, modelsStore, allowModelNetwork: false });
		await modelRuntime.getAvailable();
		const model = (name: string): Model => {
			const slash = name.indexOf("/");
			const found = modelRuntime.getModel(name.slice(0, slash), name.slice(slash + 1));
			ok(found, `the engine's catalog has no ${name}`);
			return found;
		};
		// A rung the catalog does not know would be skipped for that reason, not for its login.
		for (const rung of [FIRST, SECOND]) model(rung);
		const extensions = { extensions: [], errors: [], runtime: call(placed.extensions, "createExtensionRuntime") };
		const none = (key: string) => () => ({ [key]: [], diagnostics: [] });
		({ session } = await call<Promise<{ session: Session }>>(placed.sdk, "createAgentSession", {
			cwd: dir, agentDir: join(dir, "agent"), modelRuntime, noTools: "all", model: model(PRIMARY), autoTitleSessions: false,
			sessionManager: call(placed.sessions.SessionManager, "inMemory"),
			settingsManager: call(placed.settings.SettingsManager, "inMemory", {
				compaction: { enabled: false, ...options.compaction },
				retry: { enabled: true, maxRetries: 0, baseDelayMs: 1, fallbackChains: { [PRIMARY]: [FIRST, SECOND] } },
			}, { projectTrusted: true }),
			resourceLoader: {
				getExtensions: () => extensions, getSkills: none("skills"), getPrompts: none("prompts"), getThemes: none("themes"),
				getAgentsFiles: () => ({ agentsFiles: [] }), getSystemPrompt: () => "test", getSystemPromptSource: () => undefined,
				getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [], extendResources() {}, reload: async () => {},
			},
		}));
		const asked: string[] = [];
		const events: Fields[] = [];
		const refusals = new Map<string, Refusal>();
		session.subscribe((event) => { events.push(event); });
		// The last step before a provider: every turn and every summary of the session goes through it.
		session.agent.streamFunction = (target) => {
			const name = named(target);
			asked.push(name);
			const refusal = refusals.get(name);
			const message = {
				...call<Fields>(placed.ai, "fauxAssistantMessage", refusal === undefined ? `written by ${name}` : "", refusal === undefined ? {} : { stopReason: "error" }),
				...refusal, api: target.api, provider: target.provider, model: target.id,
			};
			const stream = call<EventStream>(placed.ai, "createAssistantMessageEventStream");
			queueMicrotask(() => stream.push(refusal === undefined ? { type: "done", reason: "stop", message } : { type: "error", reason: "error", error: message }));
			return stream;
		};
		await run({ session, asked, events, refuse: (name, refusal) => { refusals.set(name, refusal); } });
	} finally {
		session?.dispose();
		await call<Promise<void>>(placed.log, "settledFallbackLoggers");
		reopen();
		rmSync(dir, { recursive: true, force: true });
	}
}

/** The sessions of these guards on `source`. */
export async function loginSessions(source: PatchedSource): Promise<Modules> {
	const modules = await importPlaced(source, Object.values(FILES));
	const placed = Object.fromEntries(Object.entries(FILES).map(([key, path]) => [key, modules[path]!])) as Placed;
	return { withLogins: (options, run) => withLogins(placed, options, run) };
}
export const load = (): Promise<Modules> => loginSessions(upstreamSource("senpi"));

/** One turn whose chosen model refuses it. */
const turn = (m: Modules, logins: LoginOptions["logins"], refusal: Refusal, check: (open: LoginSession) => void): Promise<void> =>
	m.withLogins({ logins: { anthropic: API_KEY, ...logins } }, async (open) => {
		open.refuse(PRIMARY, refusal);
		await open.session.prompt("hello");
		await open.session.waitForIdle();
		check(open);
	});

export const GUARDS: readonly Guard<Modules>[] = [
	{
		// Fails if candidates.ts:103 stops asking for a login, or agent-session.ts:2426 answers yes for every provider.
		name: "upstream fallback-login: a refused turn passes over a provider with neither a login nor a key and goes to the next one that has a login",
		async run(m) {
			for (const refusal of [OVERLOADED, LIMITED])
				await turn(m, { "chatgpt-subscription": LOGIN }, refusal, ({ asked, session }) => {
					deepStrictEqual(asked, [PRIMARY, SECOND], refusal.errorMessage);
					strictEqual(session.messages.at(-1)?.stopReason, "stop");
				});
		},
	},
	{
		// The same first rung as above: only the saved key makes the difference.
		name: "upstream fallback-login: a provider with only a saved API key counts as signed in and takes the refused turn",
		async run(m) {
			for (const refusal of [OVERLOADED, LIMITED])
				await turn(m, { moonshotai: API_KEY, "chatgpt-subscription": LOGIN }, refusal, ({ asked, session }) => {
					deepStrictEqual(asked, [PRIMARY, FIRST], refusal.errorMessage);
					strictEqual(session.messages.at(-1)?.stopReason, "stop");
				});
		},
	},
	{
		name: "upstream fallback-login: with no signed-in provider left, a signed-out one included, the turn ends with the first model's own error",
		async run(m) {
			for (const logins of NOBODY_LEFT)
				for (const refusal of [OVERLOADED, LIMITED])
					await turn(m, logins, refusal, ({ asked, session, events }) => {
						deepStrictEqual(asked, [PRIMARY], refusal.errorMessage);
						const last = session.messages.at(-1);
						deepStrictEqual([last?.stopReason, last?.errorMessage], ["error", refusal.errorMessage]);
						strictEqual(session.model && named(session.model), PRIMARY);
						strictEqual(events.some((event) => event.type === "retry_fallback_applied"), false);
					});
		},
	},
];
