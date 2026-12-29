import { AssertionError, ok } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mirrorSource, type Mirror, type Module } from "./engine-source-mirror.ts";

// A real engine session behind the engine's own RPC connection handler, for the engine source guards: the patched modules,
// the engine's scripted model and an agent folder in a temp folder. No network and no provider account.
const RPC = "modes/rpc";
const ASK = "core/extensions/builtin/ask-user";
export const CONNECTION_ENTRIES = [
	"core/agent-session.ts", "core/agent-session-runtime.ts", "core/sdk.ts", "core/auth-storage.ts", "core/event-bus.ts", "core/model-registry.ts",
	"core/model-runtime.ts", "core/models-store.ts", "core/session-manager.ts", "core/settings-manager.ts", "core/retry-fallback/log.ts",
	"core/extensions/loader.ts", `${ASK}/index.ts`, `${ASK}/registry.ts`, `${ASK}/resume.ts`, `${RPC}/connection-handler.ts`,
];

export type Fn = (...args: unknown[]) => unknown;
export type Loose = Record<string, unknown>;
export interface Modules {
	readonly at: Mirror["at"];
	readonly read: Mirror["read"];
	readonly targets: readonly string[];
	/** The scripted model of the engine. */
	readonly ai: Module;
	/** The engine's own fake session surface for host tests. */
	readonly fakes: Module;
}

/** `stock` loads the engine as upstream released it, for a guard of behavior that upstream has taken over. */
export async function loadConnection(src: string, root: string, name: string, entries: readonly string[],
	options: { readonly without?: boolean; readonly stock?: boolean } = {}): Promise<Modules> {
	const engine = options.stock === true ? "stock" : options.without === true ? "without" : "patched";
	const mirror = await mirrorSource(src, root, name, [...new Set([...CONNECTION_ENTRIES, ...entries])], engine);
	return {
		at: mirror.at, read: mirror.read, targets: mirror.targets,
		ai: await import(join(mirror.tree, "packages/ai/src/compat.ts")) as Module,
		fakes: await import(join(mirror.tree, "packages/coding-agent/test/helpers/fake-session-base.ts")) as Module,
	};
}

/** An export of a module. A missing one fails the guard: that is how an engine without the patch looks. */
export function fn(module: Module, name: string): Fn {
	const value = module[name];
	ok(typeof value === "function", `the engine has no ${name}`);
	return value as Fn;
}
export const make = (module: Module, name: string, ...args: unknown[]): object => new (fn(module, name) as unknown as new (...a: unknown[]) => object)(...args);
export const call = (owner: unknown, name: string, ...args: unknown[]): unknown => (owner as Record<string, Fn>)[name]!(...args);

/** The value of `promise`, or an assertion failure once 20 s pass first: a signal that never comes fails the guard. */
export async function within<T>(what: string, promise: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new AssertionError({ message: `${what} did not happen` })), 20_000); });
	return await Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

export interface Session {
	readonly sessionId: string;
	readonly isIdle: boolean;
	readonly isStreaming: boolean;
	readonly sessionManager: Loose;
	abortForHostShutdown(): Promise<void>;
	subscribe(listener: (event: Loose) => void): () => void;
	waitForIdle(): Promise<void>;
	dispose(): void;
}
export interface Faux {
	readonly api: string;
	readonly models: readonly object[];
	getModel(): { readonly provider: string };
	setResponses(answers: readonly unknown[]): void;
	getCallLog(): readonly { readonly context: { readonly messages: readonly unknown[] } }[];
	unregister(): void;
}
export interface ConnectOptions {
	readonly capabilities?: readonly string[];
	readonly clientInfo?: object;
	/** Built-in extensions by their path under src/. */
	readonly extensions?: readonly string[];
	/** The scripted model's id, for what the engine does by a model's name. */
	readonly modelId?: string;
	/** The stored accounts, as auth.json holds them. */
	readonly auth?: Loose;
	/** Keeps the accounts in auth.json of the agent folder and their health beside it, as the engine does; without it both stay out of the folder. */
	readonly accountFiles?: boolean;
	/** The file of a closed session to open again; a new session without it. */
	readonly sessionFile?: string;
}

/** One session on the scripted model, driven through the engine's RPC connection handler. */
export async function connect(m: Modules, options: ConnectOptions = {}) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-engine-rpc-")));
	const agentDir = join(dir, "agent");
	mkdirSync(agentDir, { recursive: true });
	writeFileSync(join(agentDir, "settings.json"), "{}");
	const faux = fn(m.ai, "registerFauxProvider")(options.modelId === undefined ? {} : { models: [{ id: options.modelId }] }) as Faux;
	faux.setResponses([]);
	const model = faux.getModel();
	const AuthStorage = m.at("core/auth-storage.ts").AuthStorage;
	if (options.accountFiles === true) writeFileSync(join(agentDir, "auth.json"), JSON.stringify(options.auth ?? {}), { mode: 0o600 });
	const authStorage = (options.accountFiles === true ? call(AuthStorage, "create", join(agentDir, "auth.json")) : call(AuthStorage, "inMemory", options.auth ?? {})) as object;
	await call(authStorage, "modify", model.provider, async () => ({ type: "api_key", key: "faux-key" }));
	const modelRuntime = await call(m.at("core/model-runtime.ts").ModelRuntime, "create", {
		credentials: authStorage, modelsPath: null, modelsStore: make(m.at("core/models-store.ts"), "InMemoryCodingAgentModelsStore"), allowModelNetwork: false,
		...(options.accountFiles === true ? { agentDir } : {}) }) as object;
	const modelRegistry = make(m.at("core/model-registry.ts"), "ModelRegistry", modelRuntime, authStorage);
	call(modelRegistry, "registerProvider", model.provider, { baseUrl: "http://127.0.0.1:9", apiKey: "faux-key", api: faux.api, models: faux.models });
	const settingsManager = call(m.at("core/settings-manager.ts").SettingsManager, "inMemory",
		{ retry: { enabled: false }, compaction: { enabled: false } }, { projectTrusted: true }) as object;

	const loader = m.at("core/extensions/loader.ts");
	const runtime = fn(loader, "createExtensionRuntime")();
	const eventBus = fn(m.at("core/event-bus.ts"), "createEventBus")();
	const extensions: unknown[] = [];
	for (const path of options.extensions ?? [])
		extensions.push(await fn(loader, "loadExtensionFromFactory")(fn(m.at(path), "default"), dir, eventBus, runtime, `<inline:${path}>`));
	const none = (key: string) => () => ({ [key]: [], diagnostics: [] });
	const resourceLoader = {
		getExtensions: () => ({ extensions, errors: [], runtime, eventBus }), getSkills: none("skills"), getPrompts: none("prompts"), getThemes: none("themes"),
		getAgentsFiles: () => ({ agentsFiles: [] }), getSystemPrompt: () => "test", getSystemPromptSource: () => undefined,
		getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [], extendResources() {}, reload: async () => {},
	};
	const { session } = await fn(m.at("core/sdk.ts"), "createAgentSession")({
		cwd: dir, agentDir, authStorage, modelRuntime, model, noTools: "builtin", autoTitleSessions: false, settingsManager, resourceLoader,
		sessionManager: options.sessionFile === undefined ? call(m.at("core/session-manager.ts").SessionManager, "create", dir, join(dir, "sessions"))
			: call(m.at("core/session-manager.ts").SessionManager, "open", options.sessionFile, undefined, dir),
	}) as { session: Session & { readonly agent: object } };

	const records: Loose[] = [];
	const waiting: { readonly matches: (record: Loose) => boolean; readonly resolve: (record: Loose) => void }[] = [];
	/** The first record from `after` on that matches, now or later. */
	const next = (what: string, matches: (record: Loose) => boolean, after = 0): Promise<Loose> => {
		const seen = records.slice(after).find(matches);
		if (seen !== undefined) return Promise.resolve(seen);
		const { promise, resolve } = Promise.withResolvers<Loose>();
		waiting.push({ matches, resolve });
		return within(what, promise);
	};
	const host = make(m.at("core/agent-session-runtime.ts"), "AgentSessionRuntime", session,
		{ cwd: dir, agentDir, authStorage, modelRegistry, modelRuntime, settingsManager, resourceLoader, diagnostics: [] },
		async () => { throw new Error("engine_source_session_replaced"); });
	const handler = fn(m.at(`${RPC}/connection-handler.ts`), "createRpcConnectionHandler")(host, {
		writeRaw(chunk: string) {
			for (const line of chunk.split("\n").filter((text) => text !== "")) {
				const record = JSON.parse(line) as Loose;
				records.push(record);
				for (const entry of waiting.filter(({ matches }) => matches(record))) {
					waiting.splice(waiting.indexOf(entry), 1);
					entry.resolve(record);
				}
			}
		},
		waitForBackpressure: async () => {},
	}, { disposeRuntime: false, eventFlushScheduler: (flush: () => void) => flush(), capabilities: options.capabilities ?? [], ...(options.clientInfo === undefined ? {} : { clientInfo: options.clientInfo }) }) as {
		readonly ready: Promise<void>; handleInputLine(line: string): Promise<void>; dispose(): Promise<void> };
	await within("the session's bind", handler.ready);
	let requests = 0;
	const send = async (command: Loose): Promise<Loose> => {
		const id = `request-${++requests}`;
		const answered = next(`the answer to ${String(command.type)}`, (record) => record.type === "response" && record.id === id);
		await handler.handleInputLine(JSON.stringify({ ...command, id }));
		return await answered;
	};
	return {
		session, host, faux, records, next, send, authStorage, modelRuntime, settingsManager, agentDir,
		data: async (command: Loose) => {
			const response = await send(command);
			ok(response.success === true, `refused: ${String(response.error)}`);
			return response.data as Loose;
		},
		/** The next structured question the engine asks. */
		question: (after = 0) => next("a question", (record) => record.type === "extension_ui_request" && record.method === "question", after),
		answer: (id: unknown, body: Loose) => handler.handleInputLine(JSON.stringify({ type: "extension_ui_response", id, ...body })),
		say: (content: unknown, more: Loose = {}) => fn(m.ai, "fauxAssistantMessage")(content, more),
		/** A model answer that asks one question. */
		ask: (id: string, waitForAnswer: boolean) => fn(m.ai, "fauxAssistantMessage")([fn(m.ai, "fauxToolCall")("ask_user_question", {
			questions: [{ header: "DB", question: "Which database?", options: [{ label: "SQLite" }, { label: "Postgres" }], multiSelect: false }], waitForAnswer,
		}, { id })], { stopReason: "toolUse" }),
		async close() {
			await handler.dispose();
			session.dispose();
			faux.unregister();
			await fn(m.at("core/retry-fallback/log.ts"), "settledFallbackLoggers")();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}
export type Connection = Awaited<ReturnType<typeof connect>>;
export const connected = (options: ConnectOptions, run: (c: Connection, m: Modules) => Promise<void>) => async (m: Modules): Promise<void> => {
	const c = await connect(m, options);
	try { await run(c, m); } finally { await c.close(); }
};
