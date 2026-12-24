import { AssertionError, deepStrictEqual, match, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mirrorSource, type Mirror, type Module } from "../fixtures/engine-source-mirror.ts";
import { patchFile } from "../fixtures/engine-source.ts";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT } from "../fixtures/mutation.ts";

// The rpc-port patch: what the gateway needs of the engine's RPC surface. An input keeps the gateway's own clientInputId, a
// queued input can be resumed by id and queue epoch, a permission dialog names its request, a waiting question has no time
// limit and survives a host restart (bugs 32 and 69), and a session reopened after a handoff asks the connections that are
// there (bug 151). The guards run the patched modules; the session guards use the engine's own scripted model. No network
// and no provider account.
const NAME = "rpc-port";
export const PATCH = patchFile("senpi", NAME);
const RPC = "modes/rpc";
const ASK = "core/extensions/builtin/ask-user";
const PERMISSION = "core/extensions/builtin/permission-system";
const ENTRIES = [
	"core/agent-session.ts", "core/agent-session-runtime.ts", "core/sdk.ts", "core/client-message-identity.ts", "core/auth-storage.ts",
	"core/event-bus.ts", "core/model-registry.ts", "core/model-runtime.ts", "core/models-store.ts", "core/session-manager.ts",
	"core/settings-manager.ts", "core/trust-manager.ts", "core/retry-fallback/log.ts", "core/extensions/loader.ts",
	`${ASK}/index.ts`, `${ASK}/pending.ts`, `${ASK}/registry.ts`, `${ASK}/resume.ts`, `${ASK}/schema.ts`, `${ASK}/tool.ts`,
	`${PERMISSION}/index.ts`, `${PERMISSION}/events.ts`, `${PERMISSION}/pending-requests.ts`, `${PERMISSION}/prompt.ts`, `${PERMISSION}/service.ts`,
	`${RPC}/connection-handler.ts`, `${RPC}/method-classes.ts`, `${RPC}/method-classes-schema.ts`, `${RPC}/method-effects.ts`, `${RPC}/rpc-input-validation.ts`,
	`${RPC}/session-command-router.ts`, `${RPC}/session-event-writer.ts`, `${RPC}/session-registry.ts`, `${RPC}/session-router-close.ts`,
	`${RPC}/session-router-open.ts`, `${RPC}/session-router-open-binding.ts`,
];

type Fn = (...args: unknown[]) => unknown;
type Loose = Record<string, unknown>;
export interface Modules {
	readonly at: Mirror["at"];
	readonly read: Mirror["read"];
	readonly targets: readonly string[];
	/** The scripted model of the engine. */
	readonly ai: Module;
	/** The engine's own fake session surface for host tests. */
	readonly fakes: Module;
}

async function modulesOf(src: string, root: string, engine: "patched" | "without" | "stock"): Promise<Modules> {
	const mirror = await mirrorSource(src, root, NAME, ENTRIES, engine);
	return {
		at: mirror.at, read: mirror.read, targets: mirror.targets,
		ai: await import(join(mirror.tree, "packages/ai/src/compat.ts")) as Module,
		fakes: await import(join(mirror.tree, "packages/coding-agent/test/helpers/fake-session-base.ts")) as Module,
	};
}
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> =>
	modulesOf(src, root, options.without === true ? "without" : "patched");
/** The engine as upstream released it, with no gateway patch at all. */
export const loadStock = (src: string, root: string): Promise<Modules> => modulesOf(src, root, "stock");

/** An export of a module. A missing one fails the guard: that is how an engine without the patch looks. */
function fn(module: Module, name: string): Fn {
	const value = module[name];
	ok(typeof value === "function", `the engine has no ${name}`);
	return value as Fn;
}
const make = (module: Module, name: string, ...args: unknown[]): object => new (fn(module, name) as unknown as new (...a: unknown[]) => object)(...args);
const call = (owner: unknown, name: string, ...args: unknown[]): unknown => (owner as Record<string, Fn>)[name]!(...args);

/** The value of `promise`, or an assertion failure once 20 s pass first: a signal that never comes fails the guard. */
async function within<T>(what: string, promise: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new AssertionError({ message: `${what} did not happen` })), 20_000); });
	return await Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Runs `run` and answers how many timers were armed with an infinite delay, which setTimeout fires at once. */
async function infiniteTimers(run: () => Promise<void> | void): Promise<number> {
	const original = globalThis.setTimeout;
	let armed = 0;
	globalThis.setTimeout = Object.assign((handler: () => void, delay?: number, ...args: unknown[]) => {
		if (delay === Number.POSITIVE_INFINITY) armed++;
		return (original as unknown as Fn)(handler, delay, ...args);
	}, original) as unknown as typeof setTimeout;
	try { await run(); } finally { globalThis.setTimeout = original; }
	return armed;
}

// ---------------------------------------------------------------------------------------------------------------- questions

interface Entry { readonly type: string; readonly customType?: string; readonly data?: Loose; readonly message?: Loose }
interface Asked { readonly request: { readonly requestId: string; readonly waitForAnswer: boolean }; readonly resolve: (response: object) => void }
interface Pending { readonly request: { readonly requestId: string }; readonly completion: Promise<object>; cancel(origin: string): void }
const RESUMED = "ask-user:resumed";
const SETTLEMENT = "ask-user:settlement";
const INTERRUPTED = "ask-user:interrupted";
const QUESTION = { questions: [{ header: "DB", question: "Which database?", options: [{ label: "SQLite" }, { label: "Postgres" }], multiSelect: false }] };
const ANSWER = { status: "answered", answers: { q1: { selected: ["SQLite"] } }, unanswered: [] };

const asks = (id: string, waitForAnswer: boolean, block: Loose = {}): Entry =>
	({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name: "ask_user_question", arguments: { ...QUESTION, waitForAnswer }, ...block }] } });
const resultOf = (id: string, isError: boolean, details: Loose = {}): Entry =>
	({ type: "message", message: { role: "toolResult", toolCallId: id, isError, content: [], details } });
const accepted = (id: string): Entry => resultOf(id, false, { accepted: true, requestId: id, status: "pending" });
const custom = (customType: string, data: Loose): Entry => ({ type: "custom", customType, data });

/** A session branch. A restart is a fresh session id over the same entries: the in-process registry is empty again. */
class Branch {
	readonly entries: Entry[];
	constructor(...entries: Entry[]) { this.entries = entries; }

	open(sessionId: string) {
		const asked: Asked[] = [];
		const append = (customType: string, data: Loose) => { this.entries.push(custom(customType, data)); return "entry"; };
		const sessionManager = { getSessionId: () => sessionId, appendCustomEntry: append };
		return {
			sessionId, asked, sessionManager,
			pi: { appendEntry: append, events: { emit() {} }, sendUserMessage: (content: unknown) => { this.entries.push({ type: "message", message: { role: "user", content } }); } },
			ctx: {
				sessionManager, getAskUserSettings: () => ({ timeoutMinutes: 30 }), isIdle: () => true,
				ui: { notify() {}, question: (request: Asked["request"]) => new Promise<object>((resolve) => { asked.push({ request, resolve }); }) },
			},
		};
	}

	restart(m: Modules, sessionId = crypto.randomUUID() as string) {
		const opened = this.open(sessionId);
		fn(m.at(`${ASK}/resume.ts`), "resumeDanglingQuestion")(opened.pi, opened.ctx, [...this.entries]);
		return opened;
	}

	asked(m: Modules): string[] { return this.restart(m).asked.map(({ request }) => request.requestId); }
	data(type: string): Loose[] { return this.entries.filter((entry) => entry.customType === type).map((entry) => entry.data ?? {}); }
}
const pendingOf = (m: Modules, sessionId: string): Pending[] => [...fn(m.at(`${ASK}/registry.ts`), "getPendingQuestions")(sessionId) as Pending[]];

async function settle(m: Modules, opened: ReturnType<Branch["open"]>, response: object): Promise<void> {
	const pending = pendingOf(m, opened.sessionId)[0];
	ok(pending !== undefined && opened.asked[0] !== undefined, "no question is open");
	opened.asked[0].resolve(response);
	await within("the settlement", pending.completion);
}

/** A question timer over a hand-driven clock. */
function questionTimer(m: Modules, idleTimeoutMs: number) {
	const armed: number[] = [];
	let now = 0;
	const pending = fn(m.at(`${ASK}/pending.ts`), "createPendingQuestion")({
		request: { requestId: "q", waitForAnswer: true, timeoutMs: idleTimeoutMs, questions: [{ id: "q1" }] },
		now: () => now, idleTimeoutMs, onTimeout() {}, setTimeout: (_run: () => void, delay: number) => { armed.push(delay); return armed.length; }, clearTimeout() {},
	}) as { readonly state: string; readonly deadlineAtMs: number; touch(): void };
	return { pending, armed, at: (value: number) => { now = value; } };
}

const canonical = (m: Modules, args: Loose, options: Loose = { requestId: "q", timeoutMs: 60_000 }) =>
	fn(m.at(`${ASK}/schema.ts`), "toCanonical")("claude", args, options) as { readonly timeoutMs: number; readonly waitForAnswer: boolean };

// ------------------------------------------------------------------------------------------------------------- permissions

interface Reply { readonly requestID: string; readonly reply: string; readonly correlationId?: string; readonly source?: string; readonly choice?: string }
const permission = (id: string, patterns: string[] = ["git push"]): Loose =>
	({ id, sessionID: "s1", correlationId: `c-${id}`, permission: "bash", patterns, always: ["git *"], metadata: { command: "git push" } });

function replies(m: Modules) {
	const emitter = fn(m.at(`${PERMISSION}/events.ts`), "createLocalEventEmitter")() as { onReplied(handler: (event: Reply) => void): void };
	const events: Reply[] = [];
	emitter.onReplied((event) => { events.push(event); });
	return { emitter, events };
}

function pendingRequests(m: Modules, covered = false) {
	const { emitter, events } = replies(m);
	const requests = make(m.at(`${PERMISSION}/pending-requests.ts`), "PendingRequests", { emitter, approve() {}, decide: () => covered ? "allow" : "ask" });
	return {
		events,
		reply: (input: Loose) => call(requests, "reply", input),
		ask: (request: Loose) => (call(requests, "register", request, {}) as Promise<void>).then(() => "allowed", () => "refused"),
	};
}

async function prompted(m: Modules, choice: string | undefined, feedback?: string) {
	const dialogs: Loose[] = [];
	const ctx = { ui: {
		select: async (_title: string, _options: string[], options: Loose) => { dialogs.push(options); return choice; },
		input: async (_title: string, _placeholder: string, options: Loose) => { dialogs.push(options); return feedback; },
	} };
	const request = { ...permission("permission-1"), tool: { callID: "call-1" }, widerAlways: { label: "Allow all git", patterns: ["git *"] } };
	return { dialogs, reply: await fn(m.at(`${PERMISSION}/prompt.ts`), "showPermissionPrompt")(ctx, request) as Loose };
}

// ------------------------------------------------------------------------------------------------- a session behind its RPC

interface Session {
	readonly messages: readonly Loose[];
	resumeQueuedInput(id: string, epoch: string): { readonly disposition: string };
	clearQueue(): unknown;
	subscribe(listener: (event: Loose) => void): () => void;
	waitForIdle(): Promise<void>;
	waitForSessionWork(): Promise<void>;
	dispose(): void;
}
interface Faux {
	readonly api: string; readonly models: readonly object[]; getModel(): { readonly provider: string };
	setResponses(answers: readonly unknown[]): void; getCallLog(): readonly { readonly context: { readonly messages: readonly unknown[] } }[]; unregister(): void;
}
interface Ui { question(request: object, options?: object): Promise<Loose>; select(title: string, options: string[], opts?: object): Promise<string | undefined>; input(title: string, placeholder?: string, opts?: object): Promise<string | undefined> }
interface OpenOptions { readonly capabilities?: readonly string[]; readonly clientInfo?: object; readonly settings?: object; readonly extensions?: readonly string[] }

/** One session on the scripted model, driven through the engine's RPC connection handler. */
async function connect(m: Modules, options: OpenOptions = {}) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-rpc-port-")));
	const agentDir = join(dir, "agent");
	mkdirSync(agentDir, { recursive: true });
	writeFileSync(join(agentDir, "settings.json"), JSON.stringify(options.settings ?? {}));
	const faux = fn(m.ai, "registerFauxProvider")({}) as Faux;
	faux.setResponses([]);
	const model = faux.getModel();
	const authStorage = call(m.at("core/auth-storage.ts").AuthStorage, "inMemory");
	await call(authStorage, "modify", model.provider, async () => ({ type: "api_key", key: "faux-key" }));
	const modelRuntime = await call(m.at("core/model-runtime.ts").ModelRuntime, "create", {
		credentials: authStorage, modelsPath: null, modelsStore: make(m.at("core/models-store.ts"), "InMemoryCodingAgentModelsStore"), allowModelNetwork: false });
	const modelRegistry = make(m.at("core/model-registry.ts"), "ModelRegistry", modelRuntime);
	call(modelRegistry, "registerProvider", model.provider, { baseUrl: "http://127.0.0.1:9", apiKey: "faux-key", api: faux.api, models: faux.models });
	const settingsManager = call(m.at("core/settings-manager.ts").SettingsManager, "inMemory",
		{ retry: { enabled: false }, compaction: { enabled: false }, ...options.settings }, { projectTrusted: true });

	let ui: Ui | undefined;
	const probe = (pi: { on(event: string, handler: (event: unknown, ctx: { ui: Ui }) => void): void }) => { pi.on("session_start", (_event, ctx) => { ui = ctx.ui; }); };
	const loader = m.at("core/extensions/loader.ts");
	const runtime = fn(loader, "createExtensionRuntime")();
	const eventBus = fn(m.at("core/event-bus.ts"), "createEventBus")() as { on(channel: string, handler: (data: unknown) => void): unknown };
	const extensions: unknown[] = [];
	for (const [path, factory] of [["probe", probe], ...(options.extensions ?? []).map((path) => [path, fn(m.at(path), "default")])] as [string, unknown][])
		extensions.push(await fn(loader, "loadExtensionFromFactory")(factory, dir, eventBus, runtime, `<inline:${path}>`));
	const none = (key: string) => () => ({ [key]: [], diagnostics: [] });
	const resourceLoader = {
		getExtensions: () => ({ extensions, errors: [], runtime, eventBus }), getSkills: none("skills"), getPrompts: none("prompts"), getThemes: none("themes"),
		getAgentsFiles: () => ({ agentsFiles: [] }), getSystemPrompt: () => "test", getSystemPromptSource: () => undefined,
		getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [], extendResources() {}, reload: async () => {},
	};
	const { session } = await fn(m.at("core/sdk.ts"), "createAgentSession")({
		cwd: dir, agentDir, modelRuntime, model, noTools: "builtin", autoTitleSessions: false, settingsManager, resourceLoader,
		sessionManager: call(m.at("core/session-manager.ts").SessionManager, "create", dir, join(dir, "sessions")),
	}) as { session: Session & { readonly agent: object } };

	const records: Loose[] = [];
	const waiting: { readonly matches: (record: Loose) => boolean; readonly resolve: (record: Loose) => void }[] = [];
	const next = (what: string, matches: (record: Loose) => boolean): Promise<Loose> => {
		const seen = records.find(matches);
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
		session, faux, eventBus, records, next, send,
		ui: () => { ok(ui !== undefined, "the session never started"); return ui; },
		state: async () => (await send({ type: "get_state" })).data as Loose & { readonly ordered: Loose[]; readonly queueEpoch: string },
		data: async (command: Loose) => {
			const response = await send(command);
			ok(response.success === true, `refused: ${String(response.error)}`);
			return response.data as Loose;
		},
		dialog: (methods: readonly string[], after = 0) =>
			next(`a ${methods.join(" or ")} dialog`, (record) => record.type === "extension_ui_request" && methods.includes(String(record.method)) && records.indexOf(record) >= after),
		answer: (id: unknown, body: Loose) => handler.handleInputLine(JSON.stringify({ type: "extension_ui_response", id, ...body })),
		say: (content: unknown, more: Loose = {}) => fn(m.ai, "fauxAssistantMessage")(content, more),
		async close() {
			await handler.dispose();
			session.dispose();
			faux.unregister();
			await fn(m.at("core/retry-fallback/log.ts"), "settledFallbackLoggers")();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}
type Connection = Awaited<ReturnType<typeof connect>>;
const connected = (options: OpenOptions, run: (c: Connection, m: Modules) => Promise<void>) => async (m: Modules) => {
	const c = await connect(m, options);
	try { await run(c, m); } finally { await c.close(); }
};
const resumeResult = (id: string) => (record: Loose): boolean => record.type === "queued_input_resume" && record.clientInputId === id;

// ------------------------------------------------------------------------------------------------------------------- a host

/** One RPC host over a real session registry, with a session surface that has no model behind it. */
function startHost(m: Modules, onAbort: (manager: Loose) => void = () => {}) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-rpc-port-host-")));
	const createRuntime = async (options: { readonly cwd: string; readonly agentDir: string; readonly sessionManager: Loose }) => {
		await call(make(m.at("core/trust-manager.ts"), "ProjectTrustStore", options.agentDir), "set", options.cwd, true);
		return {
			session: {
				...fn(m.fakes, "fakeSessionBase")(options) as object,
				sessionId: call(options.sessionManager, "getSessionId"), isFastModeActive: () => false, agent: { state: { messages: [] } }, isStreaming: false,
				getContextUsage: () => undefined, favoriteModels: [], scopedModels: [], isBashRunning: false, messages: [], pendingMessageCount: 0, thinkingLevel: "high",
				extensionRunner: { getFlagValues: () => new Map(), hasHandlers: () => false, emit: async () => {} },
				abort: async () => {}, abortForHostShutdown: async () => onAbort(options.sessionManager), waitForIdle: async () => {}, dispose() {},
			},
			services: { cwd: options.cwd, agentDir: options.agentDir }, diagnostics: [],
		};
	};
	const registry = make(m.at(`${RPC}/session-registry.ts`), "RpcSessionRegistry", { agentDir: dir, createRuntime });
	const router = make(m.at(`${RPC}/session-command-router.ts`), "SessionCommandRouter", registry, make(m.at(`${RPC}/session-event-writer.ts`), "SessionEventWriter", () => {}),
		{ cwd: dir }, async () => ({ handle: async () => {}, dispose: async () => {}, cancelPendingExtensionUiRequests() {} }), {}, {}) as {
		readonly context: { readonly registry: { list(): { sessionId: string }[]; peek(id: string): { attachments: number; runtime?: { session: { sessionManager: Loose } } } | undefined } };
		reopenParked(park: object): Promise<unknown>; dispose(): Promise<void> };
	let stopped: Promise<void> | undefined;
	return {
		router,
		file(name: string): string {
			const path = join(dir, `${name}.jsonl`);
			writeFileSync(path, `${JSON.stringify({ type: "session", id: crypto.randomUUID(), cwd: dir, timestamp: "2026-12-23T00:00:00.000Z", version: 3 })}\n`);
			return path;
		},
		park: (sessionPath: string) => ({ sessionPath, retainOnDisconnect: true, live: true, cwd: dir }),
		open: async (sessionPath: string) => strictEqual(await fn(m.at(`${RPC}/session-router-open.ts`), "open")(router.context,
			{ type: "open_session", id: "open", sessionPath, cwd: dir, retain_on_disconnect: true }, undefined, { reply: false }), undefined),
		closeSession: (sessionId: string) => fn(m.at(`${RPC}/session-router-close.ts`), "close")(router.context, { type: "close_session", id: "close", sessionId }) as Promise<unknown>,
		sessions: () => router.context.registry.list().map(({ sessionId }) => sessionId),
		entry(sessionId: string) {
			const entry = router.context.registry.peek(sessionId);
			ok(entry !== undefined, "the session is not open");
			return entry;
		},
		stop: () => stopped ??= router.dispose(),
		async close() {
			await (stopped ??= router.dispose());
			rmSync(dir, { recursive: true, force: true });
		},
	};
}

/** The custom entries written to a session since its question opened; readable after the session closed. */
const written = new WeakMap<Loose, Entry[]>();

/** Leaves a waiting question open in the session, as the model's own call does. */
function openQuestion(m: Modules, manager: Loose, id: string): void {
	const entries: Entry[] = [];
	written.set(manager, entries);
	const original = (manager.appendCustomEntry as Fn).bind(manager);
	manager.appendCustomEntry = (type: string, data: Loose) => { entries.push(custom(type, data)); return original(type, data); };
	const branch = new Branch(asks(id, true));
	const { pi, ctx } = branch.open(call(manager, "getSessionId") as string);
	const append = (type: string, data: Loose) => call(manager, "appendCustomEntry", type, data);
	fn(m.at(`${ASK}/resume.ts`), "resumeDanglingQuestion")({ ...pi, appendEntry: append }, ctx, branch.entries);
	strictEqual(pendingOf(m, call(manager, "getSessionId") as string).length, 1);
}
const interruptions = (manager: Loose): unknown[] => (written.get(manager) ?? []).filter(({ customType }) => customType === INTERRUPTED).map(({ data }) => data);

/** The host's signal handler, taken out of its module: it is not exported and registers on the process. */
function shutdownOrder(m: Modules, signal: string): string[] {
	const text = m.read(`${RPC}/multi-session-host.ts`);
	const start = text.indexOf("function registerShutdownSignals(");
	ok(start >= 0, "the host registers no shutdown signals");
	const code = new Bun.Transpiler({ loader: "ts" }).transformSync(`${text.slice(start, text.indexOf("\n}\n", start) + 3)}\nglobalThis.registered = registerShutdownSignals;`);
	const scope: { registered?: Fn } = {};
	const handlers = new Map<string, () => void>();
	const order: string[] = [];
	new Function("globalThis", "process", "killTrackedDetachedChildren", "markHostStopping", code)(scope,
		{ platform: "darwin", on: (name: string, handler: () => void) => { handlers.set(name, handler); } }, () => order.push("children"), () => order.push("stopping"));
	scope.registered!(async (code: number) => { order.push(`shutdown ${code}`); });
	handlers.get(signal)!();
	return order;
}

type Router = Parameters<typeof advertises>[1];
function advertises(m: Modules, router: { attached?: Record<string, string[]>; others?: Record<string, string[]>; released?: string[]; unregistered?: string[] }, sessionId = "s1"): unknown {
	const { attached = {}, others = {}, released = [], unregistered = [] } = router;
	return fn(m.at(`${RPC}/session-router-open-binding.ts`), "sessionAdvertises")({
		sessionsByConnection: new Map(Object.keys(attached).map((id) => [id, new Map([["s1", 1]])])), releasedConnections: new Set(released),
		pendingCapabilities: new Map(Object.entries({ ...attached, ...others })), writer: { hasRegisteredConnectionCapabilities: (id: string) => !unregistered.includes(id) },
	}, sessionId, "question");
}

const payloadError = (m: Modules, command: Loose): string => String(fn(m.at(`${RPC}/rpc-input-validation.ts`), "rpcCommandPayloadError")(command) ?? "accepted");
const INPUTS = ["prompt", "steer", "follow_up"] as const;

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a clientInputId is kept and stands in for a missing clientMessageId",
		run(m) {
			const identity = fn(m.at("core/client-message-identity.ts"), "clientMessageIdentity");
			deepStrictEqual(identity({ clientInputId: "a", text: "dropped" }), { clientInputId: "a", clientMessageId: "a" });
			deepStrictEqual(identity({ clientInputId: "a", clientMessageId: "b", clientTurnId: "t" }), { clientInputId: "a", clientMessageId: "b", clientTurnId: "t" });
			deepStrictEqual(identity({ clientMessageId: "b" }), { clientMessageId: "b" });
			deepStrictEqual(identity({}), {});
		},
	},
	{
		name: "a clientInputId is 1 to 128 characters and never one of the host's own ids",
		run(m) {
			for (const type of INPUTS) {
				strictEqual(payloadError(m, { type, message: "x", clientInputId: "i".repeat(128) }), "accepted");
				for (const clientInputId of ["", "i".repeat(129), 7]) match(payloadError(m, { type, message: "x", clientInputId }), /clientInputId/);
				match(payloadError(m, { type, message: "x", clientInputId: "host:s1:1" }), /^clientInputId must not start with "host:"/);
				match(payloadError(m, { type, message: "x", clientInputId: "a", clientMessageId: "host:s1:1" }), /^clientMessageId must not start with "host:"/);
			}
		},
	},
	{
		name: "resume_queued_input needs an input id and a queue epoch, and both command tables know it",
		run(m) {
			const command = { type: "resume_queued_input", clientInputId: "a", queueEpoch: "e" };
			strictEqual(payloadError(m, { ...command, clientInputId: "i".repeat(128), queueEpoch: "e".repeat(128) }), "accepted");
			for (const field of ["clientInputId", "queueEpoch"])
				for (const value of [undefined, "", 7, "x".repeat(129)]) match(payloadError(m, { ...command, [field]: value }), new RegExp(`^${field} must be`));
			strictEqual(fn(m.at(`${RPC}/method-classes.ts`), "classifyRpcMethod")(command), "drive");
			strictEqual((m.at(`${RPC}/method-effects.ts`).RPC_METHOD_EFFECT as Loose).resume_queued_input, "new_work");
			const valid = fn(m.at(`${RPC}/method-classes-schema.ts`), "validateRpcInboundRecord");
			deepStrictEqual(valid(command), { ok: true });
			for (const type of INPUTS) deepStrictEqual(valid({ type, message: "x", clientInputId: "a" }), { ok: true });
		},
	},
	{
		name: "a queued input keeps its clientInputId, a resend of it is the same input, and a resume starts it once",
		run: connected({}, async (c) => {
			const { session, faux } = c;
			faux.setResponses([c.say("one"), c.say("two")]);
			const input = { type: "steer", message: "first", clientInputId: "in-1" };
			const answer = await c.data(input);
			deepStrictEqual([answer.disposition, answer.clientInputId, answer.clientMessageId], ["queued", "in-1", "in-1"]);
			await c.data(input);
			const state = await c.state();
			deepStrictEqual([state.clientInputIdentity, state.atomicQueuedResume], [true, true]);
			deepStrictEqual(state.ordered.map(({ text, clientInputId, clientMessageId }) => [text, clientInputId, clientMessageId]), [["first", "in-1", "in-1"]]);
			const update = await c.next("a queue update", (record) => record.type === "queue_update");
			strictEqual(update.queueEpoch, state.queueEpoch);
			strictEqual(faux.getCallLog().length, 0);

			const resume = { type: "resume_queued_input", clientInputId: "in-1", queueEpoch: state.queueEpoch };
			deepStrictEqual(await c.data({ ...resume, queueEpoch: "another" }), { disposition: "stale_epoch" });
			deepStrictEqual(await c.data({ ...resume, clientInputId: "in-9" }), { disposition: "not_queued" });
			strictEqual(faux.getCallLog().length, 0);
			// Called twice before anything ran, as two settles in a row make the gateway do.
			deepStrictEqual([session.resumeQueuedInput("in-1", state.queueEpoch), session.resumeQueuedInput("in-1", state.queueEpoch)], [{ disposition: "scheduled" }, { disposition: "scheduled" }]);
			await c.next("the resumed run", (record) => resumeResult("in-1")(record) && record.disposition === "resumed");
			await within("the end of the resumed work", session.waitForSessionWork());
			await within("the idle session", session.waitForIdle());
			strictEqual(faux.getCallLog().length, 1);
			strictEqual(c.records.filter((record) => resumeResult("in-1")(record) && record.disposition === "resumed").length, 1);
			deepStrictEqual(session.messages.filter(({ role }) => role === "user").map(({ clientInputId }) => clientInputId), ["in-1"]);
			deepStrictEqual(await c.data(resume), { disposition: "not_queued" });
		}),
	},
	{
		name: "a resume that is not for the head of the queue, or whose queue was cleared meanwhile, starts nothing and reports no settle",
		run: connected({}, async (c) => {
			const { session, faux } = c;
			faux.setResponses([c.say("one")]);
			for (const id of ["in-1", "in-2"]) await c.data({ type: "steer", message: id, clientInputId: id });
			const { queueEpoch } = await c.state();
			deepStrictEqual(await c.data({ type: "resume_queued_input", clientInputId: "in-2", queueEpoch }), { disposition: "scheduled" });
			strictEqual((await c.next("the refused resume", resumeResult("in-2"))).disposition, "not_head");
			await within("the end of the refused resume", session.waitForSessionWork());

			deepStrictEqual(session.resumeQueuedInput("in-1", queueEpoch), { disposition: "scheduled" });
			session.clearQueue();
			strictEqual((await c.next("the outdated resume", resumeResult("in-1"))).disposition, "stale_epoch");
			await within("the end of the outdated resume", session.waitForSessionWork());
			notStrictEqual((await c.state()).queueEpoch, queueEpoch);
			strictEqual(faux.getCallLog().length, 0);
			deepStrictEqual(c.records.filter(({ type }) => type === "agent_settled" || type === "agent_start"), []);
		}),
	},
	{
		name: "a resume during a run answers busy and leaves the input to that run",
		run: connected({}, async (c) => {
			const { session, faux } = c;
			const requested = Promise.withResolvers<void>();
			const gate = Promise.withResolvers<void>();
			faux.setResponses([async () => { requested.resolve(); await gate.promise; return c.say("one"); }, c.say("two")]);
			try {
				strictEqual((await c.data({ type: "prompt", message: "go", clientInputId: "in-1" })).disposition, "started");
				await within("the first request", requested.promise);
				await c.data({ type: "steer", message: "and this", clientInputId: "in-2" });
				const { queueEpoch } = await c.state();
				deepStrictEqual(await c.data({ type: "resume_queued_input", clientInputId: "in-2", queueEpoch }), { disposition: "busy" });
			} finally { gate.resolve(); }
			await within("the idle session", session.waitForIdle());
			strictEqual(faux.getCallLog().length, 2);
			deepStrictEqual(c.records.filter(({ type }) => type === "queued_input_resume"), []);
		}),
	},
	{
		name: "a waiting question has no time limit; a question that does not wait keeps the setting",
		run(m) {
			strictEqual(canonical(m, { ...QUESTION, waitForAnswer: true }).timeoutMs, Number.POSITIVE_INFINITY);
			strictEqual(canonical(m, { ...QUESTION, waitForAnswer: false }).timeoutMs, 60_000);
			const { pending, armed, at } = questionTimer(m, Number.POSITIVE_INFINITY);
			at(30 * 24 * 3_600_000);
			pending.touch();
			deepStrictEqual({ armed, state: pending.state, deadline: pending.deadlineAtMs }, { armed: [], state: "pending", deadline: Number.POSITIVE_INFINITY });
		},
	},
	{
		name: "a waiting question first passes the permission rule for it, and the dialog, the reply event and the question name what they belong to",
		run: connected({ capabilities: ["question"], extensions: [`${PERMISSION}/index.ts`, `${ASK}/index.ts`], settings: { permissionPreset: "read-only", permission: { ask_user_question: "ask" } } }, async (c, m) => {
			const asked = fn(m.ai, "fauxToolCall")("ask_user_question", { ...QUESTION, waitForAnswer: true }, { id: "call-1" });
			c.faux.setResponses([c.say([asked], { stopReason: "toolUse" }), c.say("done")]);
			const replied = Promise.withResolvers<Reply>();
			c.eventBus.on("permission_replied", (event) => replied.resolve(event as Reply));
			strictEqual(await infiniteTimers(async () => {
				await c.data({ type: "prompt", message: "ask me", clientInputId: "in-1" });
				const dialog = await c.dialog(["select", "question"]);
				strictEqual(dialog.method, "select");
				const native = dialog.nativePermission as Loose;
				strictEqual(native.requestID, "permission-1");
				strictEqual(native.sessionID, (await c.state()).sessionId);
				match(String(native.correlationId), /^[0-9a-f-]{36}$/);
				ok(dialog.permissionRequest !== undefined, "upstream's own request fields are gone");
				await c.answer(dialog.id, { value: "Allow once" });
				const reply = await within("the reply event", replied.promise);
				deepStrictEqual([reply.requestID, reply.reply, reply.correlationId, reply.source, reply.choice], ["permission-1", "once", native.correlationId, "user", "Allow once"]);
				const question = await c.dialog(["question"]);
				deepStrictEqual([question.requestId, question.waitForAnswer, question.timeout, question.deadlineAtMs], ["call-1", true, null, null]);
				await c.answer(question.id, { answers: { q1: { selected: ["SQLite"] } } });
				await within("the idle session", c.session.waitForIdle());
			}), 0);
			strictEqual(c.faux.getCallLog().length, 2);
			ok(JSON.stringify(c.faux.getCallLog()[1]!.context.messages).includes("SQLite"));
		}),
	},
	{
		name: "dialogs without a time limit arm no timer, and tell a permission request and an optional input apart",
		run: connected({}, async (c) => {
			strictEqual(await infiniteTimers(async () => {
				const picked = c.ui().select("Pick", ["A", "B"], { timeout: Number.POSITIVE_INFINITY });
				picked.catch(() => undefined); // Closing the connection after a failed check below ends the dialog.
				const select = await c.dialog(["select"]);
				strictEqual(select.nativePermission, null);
				await c.answer(select.id, { value: "B" });
				strictEqual(await within("the pick", picked), "B");
				const typed = c.ui().input("Why?", undefined, { required: false });
				typed.catch(() => undefined);
				const input = await c.dialog(["input"]);
				strictEqual(input.required, false);
				await c.answer(input.id, { value: "because" });
				strictEqual(await within("the text", typed), "because");
			}), 0);
		}),
	},
	{
		name: "a binding made without a connection asks a structured question when the session's connections take one",
		run: connected({ clientInfo: { connectionId: () => undefined, setCapabilities() {}, sessionHasCapability: (capability: string) => capability === "question" } }, async (c, m) => {
			const answered = c.ui().question(canonical(m, { ...QUESTION, waitForAnswer: true }));
			answered.catch(() => undefined);
			const frame = await c.dialog(["question", "select"]);
			strictEqual(frame.method, "question");
			await c.answer(frame.id, { answers: { q1: { selected: ["SQLite"] } } });
			strictEqual((await within("the answer", answered)).status, "answered");
		}),
	},
	{
		name: "the session's own connections decide whether it takes questions; with none attached the host's live ones do",
		run(m) {
			const asks = ["question", "extension_events"];
			const cases: readonly [boolean, Router, string?][] = [
				[true, { attached: { gw: asks } }], [false, { attached: { cli: [] }, others: { gw: asks } }],
				[true, { attached: { cli: [], gw: asks } }], [true, { others: { gw: asks } }], [false, { others: { gw: ["extension_events"] } }],
				[false, { attached: { gw: asks }, released: ["gw"] }], [false, { others: { gw: asks }, released: ["gw"] }],
				[false, { others: { gw: asks }, unregistered: ["gw"] }], [true, { attached: { cli: [] }, others: { gw: asks } }, "s2"], [false, {}],
			];
			deepStrictEqual(cases.map(([, router, sessionId]) => advertises(m, router, sessionId)), cases.map(([expected]) => expected));
		},
	},
	{
		name: "every permission reply says which request it ends and who decided it",
		async run(m) {
			const user = pendingRequests(m);
			const first = user.ask(permission("p1"));
			const second = user.ask(permission("p2"));
			user.reply({ requestID: "p1", reply: "reject", choice: "Deny" });
			deepStrictEqual([await first, await second], ["refused", "refused"]);
			deepStrictEqual(user.events, [
				{ requestID: "p1", sessionID: "s1", reply: "reject", correlationId: "c-p1", source: "user", choice: "Deny" },
				{ requestID: "p2", sessionID: "s1", reply: "reject", correlationId: "c-p2", source: "cascade" },
			]);
			const always = pendingRequests(m, true);
			const covered = [always.ask(permission("p3")), always.ask(permission("p4"))];
			always.reply({ requestID: "p3", reply: "always" });
			deepStrictEqual(await Promise.all(covered), ["allowed", "allowed"]);
			deepStrictEqual(always.events, [
				{ requestID: "p3", sessionID: "s1", reply: "always", correlationId: "c-p3", source: "system" },
				{ requestID: "p4", sessionID: "s1", reply: "always", correlationId: "c-p4", source: "cascade" },
			]);
			const policy = replies(m);
			const service = make(m.at(`${PERMISSION}/service.ts`), "PermissionService", [{ permission: "bash", pattern: "*", action: "allow" }], [], policy.emitter);
			await call(service, "ask", permission("p5"));
			deepStrictEqual(policy.events, [{ requestID: "p5", sessionID: "s1", reply: "allow", correlationId: "c-p5", source: "policy" }]);
			call(service, "dispose");
		},
	},
	{
		name: "a permission prompt carries the request's ids and answers the option the user picked",
		async run(m) {
			const picked = async (choice: string | undefined) => { const { reply } = await prompted(m, choice); return [reply.reply, reply.choice]; };
			deepStrictEqual(await picked("Allow once"), ["once", "Allow once"]);
			deepStrictEqual(await picked("Allow always"), ["always", "Allow always"]);
			deepStrictEqual(await picked("Allow all git"), ["always", "Allow all git"]);
			deepStrictEqual(await picked("Deny"), ["reject", "Deny"]);
			deepStrictEqual(await picked(undefined), ["reject", undefined]);
			const { dialogs, reply } = await prompted(m, "Deny with feedback", "not now");
			deepStrictEqual([reply.reply, reply.choice, reply.message], ["reject", "Deny with feedback", "not now"]);
			deepStrictEqual(dialogs[0]!.nativePermission, { sessionID: "s1", requestID: "permission-1", correlationId: "c-permission-1" });
			deepStrictEqual(dialogs.map(({ toolCallId, required }) => [toolCallId, required]), [["call-1", undefined], ["call-1", false]]);
		},
	},
	{
		name: "a waiting question is asked again after every restart (bug 32), and its resume record says that it settles durably",
		run(m) {
			const branch = new Branch(asks("g1", true));
			for (let restart = 1; restart <= 3; restart++) deepStrictEqual(branch.asked(m), ["g1"], `restart ${restart}`);
			deepStrictEqual(branch.data(RESUMED), Array.from({ length: 3 }, () => ({ toolCallId: "g1", settlesDurably: true })));
			deepStrictEqual(new Branch(asks("g2", true), custom(RESUMED, { toolCallId: "g2", settlesDurably: true })).asked(m), ["g2"]);
		},
	},
	{
		name: "a resumed waiting question records its cancel and is not asked again",
		async run(m) {
			const branch = new Branch(asks("g3", true));
			await settle(m, branch.restart(m), { status: "cancelled", answers: {}, unanswered: ["q1"] });
			deepStrictEqual(branch.data(SETTLEMENT), [{ requestId: "g3", status: "cancelled" }]);
			deepStrictEqual(branch.asked(m), []);
		},
	},
	{
		name: "a question that does not wait is resumed until it settles",
		async run(m) {
			const branch = new Branch(asks("g7", false), accepted("g7"));
			deepStrictEqual(branch.asked(m), ["g7"]);
			const second = branch.restart(m);
			deepStrictEqual(second.asked.map(({ request }) => request.requestId), ["g7"]);
			await settle(m, second, { status: "timed_out", answers: {}, unanswered: ["q1"] });
			deepStrictEqual(branch.asked(m), []);
		},
	},
	{
		name: "a host shutdown records live waiting questions only, and its abort neither settles nor hides them (bug 69)",
		async run(m) {
			const interrupt = fn(m.at(`${ASK}/resume.ts`), "interruptRequiredQuestionsForHostShutdown");
			const branch = new Branch(asks("g9", true));
			const live = branch.restart(m);
			const optional = new Branch(asks("g9o", false), accepted("g9o"));
			const liveOptional = optional.restart(m);
			for (const { sessionManager } of [live, liveOptional]) interrupt(sessionManager);
			deepStrictEqual([branch.data(INTERRUPTED), optional.data(INTERRUPTED)], [[{ toolCallId: "g9" }], []]);
			const [pending] = pendingOf(m, live.sessionId);
			ok(pending !== undefined, "the question left the registry before the abort");
			pending.cancel("turn_abort");
			await within("the abort", pending.completion);
			branch.entries.push(resultOf("g9", true));
			deepStrictEqual(branch.data(SETTLEMENT), []);
			deepStrictEqual(branch.asked(m), ["g9"]);
			for (const entry of pendingOf(m, liveOptional.sessionId)) entry.cancel("turn_abort");
		},
	},
	{
		name: "a stopping host records a waiting question before it aborts the turn, and a closed session keeps it too; a user's close records nothing",
		async run(m) {
			const seen: unknown[][] = [];
			const running = startHost(m);
			const stopping = startHost(m, (manager) => { seen.push(interruptions(manager)); });
			try {
				await running.open(running.file("closed-by-user"));
				const [user] = running.sessions();
				const userManager = running.entry(user!).runtime!.session.sessionManager;
				openQuestion(m, userManager, "h1");
				await running.closeSession(user!);
				deepStrictEqual(interruptions(userManager), []);

				for (const name of ["stopped", "closing"]) await stopping.open(stopping.file(name));
				const [stopped, closing] = stopping.sessions();
				const managers = [stopped, closing].map((id) => stopping.entry(id!).runtime!.session.sessionManager);
				managers.forEach((manager, index) => openQuestion(m, manager, `h${index + 2}`));
				fn(m.at(`${RPC}/session-router-close.ts`), "markHostStopping")();
				await stopping.closeSession(closing!);
				deepStrictEqual(interruptions(managers[1]!), [{ toolCallId: "h3" }]);
				await stopping.stop();
				// What the abort saw: the record was already there. It is written once.
				deepStrictEqual(seen, [[{ toolCallId: "h2" }]]);
				deepStrictEqual(interruptions(managers[0]!), [{ toolCallId: "h2" }]);
			} finally {
				await running.close();
				await stopping.close();
			}
		},
	},
	{
		name: "SIGTERM and SIGHUP mark the host as stopping before anything is shut down",
		run(m) {
			deepStrictEqual(shutdownOrder(m, "SIGTERM"), ["stopping", "children", "shutdown 143"]);
			deepStrictEqual(shutdownOrder(m, "SIGHUP"), ["stopping", "children", "shutdown 129"]);
		},
	},
];

/** The old patch released the attachment of a reopen that no connection asked for; upstream now never counts one. */
export const TAKEN_OVER_GUARD: Guard<Modules> = {
	name: "a session the host reopened by itself holds no attachment, so the gateway's one close ends it",
	async run(m) {
		const host = startHost(m);
		try {
			const path = host.file("main");
			strictEqual(await host.router.reopenParked(host.park(path)), undefined);
			const [sessionId] = host.sessions();
			strictEqual(host.entry(sessionId!).attachments, 0);
			await host.open(path);
			deepStrictEqual(host.sessions(), [sessionId]);
			strictEqual(host.entry(sessionId!).attachments, 1);
			await host.closeSession(sessionId!);
			deepStrictEqual(host.sessions(), []);
		} finally { await host.close(); }
	},
};

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	TAKEN_OVER_GUARD,
	{
		name: "a question with an idle limit still ends at the 2-hour cap",
		run(m) {
			const { pending, armed, at } = questionTimer(m, 60_000);
			deepStrictEqual(armed, [60_000]);
			at(7_190_000);
			pending.touch();
			deepStrictEqual(armed, [60_000, 10_000]);
			at(7_200_000);
			pending.touch();
			strictEqual(pending.state, "timed_out");
		},
	},
	{
		name: "a connection that takes questions gets the structured one, and any other gets a select",
		async run(m) {
			for (const [capabilities, method] of [[["question"], "question"], [[], "select"]] as const) {
				await connected({ capabilities }, async (c) => {
					const answered = c.ui().question(canonical(m, { ...QUESTION, waitForAnswer: false }));
					const frame = await c.dialog(["question", "select"]);
					strictEqual(frame.method, method);
					await c.answer(frame.id, method === "question" ? { answers: { q1: { selected: ["SQLite"] } } } : { value: "SQLite" });
					deepStrictEqual((await within("the answer", answered)).answers, { q1: { selected: ["SQLite"] } });
				})(m);
			}
		},
	},
	{
		name: "a resume record of an engine before the patch, a tool result, or an answer ends a question",
		async run(m) {
			deepStrictEqual(new Branch(asks("k1", true), custom(RESUMED, { toolCallId: "k1" })).asked(m), []);
			deepStrictEqual(new Branch(asks("k2", true), resultOf("k2", true)).asked(m), []);
			deepStrictEqual(new Branch(asks("k3", true), custom(RESUMED, { toolCallId: "k3", settlesDurably: true }), resultOf("k3", true)).asked(m), []);
			const answered = new Branch(asks("k4", true));
			await settle(m, answered.restart(m), ANSWER);
			deepStrictEqual(answered.asked(m), []);
			// The answer the model read ends it on its own, without a settlement record.
			const frame = new Branch(...answered.entries.filter(({ customType }) => customType !== SETTLEMENT && customType !== RESUMED));
			ok(frame.entries.some(({ message }) => message?.role === "user"));
			deepStrictEqual(frame.asked(m), []);
		},
	},
	{
		name: "an unfinished call, a refused question and a call that is no question are not asked; one id is asked once",
		run(m) {
			deepStrictEqual(new Branch(asks("k5", true, { incomplete: true })).asked(m), []);
			deepStrictEqual(new Branch(asks("k6", false), resultOf("k6", false, { status: "unavailable" })).asked(m), []);
			deepStrictEqual(new Branch(asks("k7", false), resultOf("k7", true, { accepted: true, requestId: "k7", status: "pending" })).asked(m), []);
			const broken = new Branch(asks("k8", true, { arguments: { questions: [], waitForAnswer: true } }));
			deepStrictEqual(broken.asked(m), []);
			deepStrictEqual(broken.data(SETTLEMENT), [{ requestId: "k8", status: "orphaned-after-restart" }]);
			const twice = new Branch(asks("k9", true), asks("k9", true));
			const first = twice.restart(m);
			deepStrictEqual(first.asked.map(({ request }) => request.requestId), ["k9"]);
			deepStrictEqual(twice.restart(m, first.sessionId).asked, []);
			strictEqual(twice.data(RESUMED).length, 1);
		},
	},
	{
		name: "a question asked in this process records a settlement only when its answer is not the tool result",
		async run(m) {
			for (const [waitForAnswer, settlements] of [[false, 1], [true, 0]] as const) {
				const branch = new Branch();
				const { pi, ctx, asked } = branch.open(crypto.randomUUID());
				const request = canonical(m, { ...QUESTION, waitForAnswer }, { requestId: `k10${waitForAnswer}`, timeoutMs: 60_000 });
				const completion = fn(m.at(`${ASK}/tool.ts`), "startQuestion")(pi, ctx, request, undefined, { timedOut: false, unavailable: false }, "claude") as Promise<object>;
				asked[0]!.resolve(ANSWER);
				await within("the answer", completion);
				strictEqual(branch.data(SETTLEMENT).length, settlements);
			}
		},
	},
	{
		name: "only a start that resumes or reloads, or a startup with a UI, restores questions",
		run(m) {
			const resumes = fn(m.at(`${ASK}/resume.ts`), "resumesDanglingQuestions");
			const answers = (hasUI: boolean) => ["resume", "reload", "startup", "new", "fork"].map((reason) => resumes({ reason }, { hasUI }));
			deepStrictEqual(answers(true), [true, true, true, false, false]);
			deepStrictEqual(answers(false), [true, true, false, false, false]);
			strictEqual(resumes({ reason: "resume", sizesOnly: true }, { hasUI: true }), false);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

const region = (anchor: string, lines = 1): MutationRegion => ({ file: PATCH, anchor, lines });
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	region("+	const clientMessageId = value.clientMessageId ?? value.clientInputId;"),
	region("+		...(value.clientInputId === undefined ? {} :"),
	region("+		if (!Number.isFinite(delayMs)) return;"),
	region("+		timeoutMs: waitForAnswer ? Number.POSITIVE_INFINITY"),
	region("+			if (typeof toolCallId === \"string\" && entry.data.settlesDurably !== true)"),
	region("+			const ended = results.has(block.id)"),
	region("+		if (!entry.request.waitForAnswer) continue;"),
	region("+		pi.appendEntry(ASK_USER_RESUMED_ENTRY,"),
	region("+		if (!request.waitForAnswer || resuming)"),
	region("+			source: input.choice === undefined ?"),
	region("+				correlationId: randomUUID(),"),
	region("+			required: false,"),
	region("+	const identified: RpcClientInput ="),
	region("+			if (opts?.timeout && Number.isFinite(opts.timeout)) {"),
	region("+			clientCapabilities?.includes(QUESTION_CAPABILITY) ||"),
	region("+					nativePermission: opts?.nativePermission ?? null,"),
	region("+							required: opts?.required,"),
	region("+				if (Number.isFinite(timeout)) timer ="),
	region("+			if (typeof id === \"string\" && id.startsWith(HOST_MINTED_ID_PREFIX))"),
	region("+			if (typeof id !== \"string\" || id.length === 0 || id.length > 128)"),
	region("+		clientInputIdentity: true,"),
	region("+		atomicQueuedResume: true,"),
	region("+			markHostStopping();"),
	region("+	hostStopping = true;"),
	region("+	if (!hostStopping || interruptedForHostStop.has(sessionId)) return;"),
	region("+	if (!runtime) return;"),
	region("+	interruptForHostStop(host, sessionId);"),
	region("+				interruptForHostStop(host, sessionId);"),
	region("+	const live = (connection: string) =>"),
	region("+		.filter(([connection, sessions]) => sessions.has(sessionId)"),
	region("+	if (attached.length > 0)"),
	region("+		return attached.some((connection) =>"),
	region("+			live(connection) &&", 2),
	region("+			queueEpoch: this.queueEpoch,"),
	region("+		if (queueEpoch !== this.queueEpoch) return"),
	region("+		if (!this._queuedInputOrder.some((input) => input.clientInputId"),
	region("+		if (this.isStreaming || this.isCompacting) return"),
	region("+		this.queueEpoch = randomUUID();"),
	region("+				const head = this.agent.peekQueuedMessages()[0];"),
	region("+				const atHead = readClientMessageIdentity(head)"),
	region("+				const current = retainedInput.queueEpoch === this.queueEpoch;"),
	region("+				if (!current || !atHead) {"),
	region("+				if (options.retainedInput !== undefined) {"),
];
// apply-patch checks hunk line counts, so every mutant rewrites one added line in place.
const dropped = (name: string, pattern: RegExp): MutationOperator => ({ name, pattern, replace: () => "" });
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	NUMBER_SHIFT,
	dropped("input-id-not-mapped", / \?\? value\.clientInputId/g),
	dropped("identity-not-mapped", /, \.\.\.clientMessageIdentity\(command\)/g),
	dropped("infinite-timer-armed", /if \(Number\.isFinite\(timeout\)\) /g),
	dropped("correlation-dropped", /correlationId: randomUUID\(\),/g),
	dropped("required-dropped", /required: opts\?\.required,/g),
	dropped("epoch-not-published", /(?<=\+\t\t\t)queueEpoch: this\.queueEpoch,/g),
	dropped("epoch-kept-on-clear", /(?<=\+\t\t)this\.queueEpoch = randomUUID\(\);/g),
	dropped("stop-not-marked", /(?<=\+\t\t\t)markHostStopping\(\);/g),
	dropped("questions-not-recorded", /(?<=\+\t+)interruptForHostStop\(host, sessionId\);/g),
	{ name: "limit-on-the-wrong-question", pattern: /waitForAnswer \?/g, replace: () => "!waitForAnswer ?" },
	{ name: "permission-ids-lost", pattern: /opts\?\.nativePermission \?\? null/g, replace: () => "null" },
];
