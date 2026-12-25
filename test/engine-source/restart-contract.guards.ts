import { AssertionError, deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The restart-contract patch (operator decisions 2026-11-21 and 2026-12-23): after a stop, a crash or a kill the next host
// neither reopens a session nor continues a run by itself. An open session is never recorded as resident, a stop records its
// park only while the host drains for a handoff, startup drops a resident record whose writer is gone, only the reopen watch
// keeps the park it clears itself, host gc keeps a dead endpoint that still holds a park, a run a restart cut waits for
// the gateway (senpi#7020, senpi#8501), and a clean stop leaves a root session free for its next automatic update. The guards run the patched rpc modules with the real router and session registry, and
// a real session on the engine's own scripted model. No network and no provider account.
const NAME = "restart-contract";
export const PATCH = patchFile("senpi", NAME);
const PACKAGE = "packages/coding-agent";
const RPC = PACKAGE + "/src/modes/rpc";
const CORE = PACKAGE + "/src/core";
// session-router-dormant.ts is not patched; it is placed so that a wake runs the patched reopen.
const RPC_FILES = ["host-gc.ts", "host-handover-reopen.ts", "multi-session-host.ts", "session-command-router.ts", "session-router-close.ts",
	"session-router-dormant.ts", "session-router-open.ts", "session-router-reopen.ts", "session-router-residency.ts"].map((name) => RPC + "/" + name);
// sdk.ts, agent-session.ts and lifecycle-session-binding.ts are not patched; they are placed so that a session runs the patched restart rules.
const CORE_FILES = ["host-restart-continuation.ts", "agent-session.ts", "sdk.ts", "session-lifecycle.ts", "lifecycle-session-binding.ts"].map((name) => CORE + "/" + name);
const TARGETS = [CORE_FILES[0]!, CORE_FILES[3]!, ...RPC_FILES.filter((path) => !path.endsWith("/session-router-dormant.ts"))];

type Fn = (...args: unknown[]) => unknown;
type Class = new (...args: unknown[]) => object;
type Loose = Record<string, unknown>;
export interface Park {
	readonly sessionPath: string; readonly retainOnDisconnect: boolean; readonly parkedBy?: string; readonly residentWriter?: object;
	readonly live?: true; readonly durableSessionId?: string; readonly cwd?: string;
}
interface Hold { readonly kind: string; readonly key: string; readonly since: string; readonly sourceCounts: Readonly<Record<string, number>> }
interface Entry {
	readonly retainOnDisconnect: boolean; readonly recordedPath?: string;
	readonly profile: { readonly attended?: boolean; readonly continued?: boolean };
}
interface Registry { list(): readonly { readonly sessionId: string }[]; peek(sessionId: string): Entry | undefined }
interface Context { draining: boolean; readonly registry: Registry; readonly bindings: Map<string, object>; readonly routes: { readonly table: { reopen(park: Park): Promise<unknown> } } }
interface Router { readonly context: Context; reopenParked(park: Park, keepParkedRecord?: boolean): Promise<unknown>; dispose(): Promise<void> }
interface Watch {
	readonly hostInstance: string; readonly shouldReopen: () => boolean;
	readonly onProgress?: (state: { readonly pending: number } | undefined) => void;
}
export interface Session {
	readonly holds: readonly Hold[]; readonly isIdle: boolean;
	readonly sessionManager: { getBranch(): Promise<readonly Loose[]> };
	bindExtensions(bindings: object): Promise<void>;
	resumeSession(): Promise<void>;
	prompt(text: string): Promise<void>;
	abortForHostShutdown(): Promise<void>;
	sendCustomMessage(message: { readonly customType: string; readonly content: string; readonly display: boolean }, options: { readonly triggerTurn: boolean }): Promise<unknown>;
	subscribe(listener: (event: { readonly type: string }) => void): () => void;
	waitForIdle(): Promise<void>;
	dispose(): void;
}
interface History { getSessionId(): string; getSessionFile(): string | undefined; appendMessage: Fn; appendCustomEntry: Fn; appendCustomMessageEntry: Fn }
type Answer = (context: unknown, options: { readonly signal?: AbortSignal } | undefined) => Promise<object>;
interface Faux {
	readonly api: string; readonly models: readonly object[]; getModel(): { readonly provider: string };
	setResponses(answers: readonly (object | Answer)[]): void; getCallLog(): readonly { readonly context: { readonly messages: readonly unknown[] } }[]; unregister(): void;
}
export interface Modules {
	readonly rpc: Readonly<Record<string, Loose>>;
	readonly core: Readonly<Record<string, Loose>>;
	/** The other modules of the same checkout the guards use, by file name. */
	readonly stock: Readonly<Record<string, Loose>>;
	readonly targets: readonly string[];
}

const STOCK = ["ai/src/compat.ts", ...["auth-storage.ts", "event-bus.ts", "model-registry.ts", "model-runtime.ts", "models-store.ts", "session-manager.ts", "settings-manager.ts",
	"trust-manager.ts", "extensions/loader.ts", "extensions/builtin/ask-user/index.ts", "retry-fallback/log.ts"].map((name) => "coding-agent/src/core/" + name),
	...["host-daemon-paths.ts", "host-handover-parked.ts", "host-handover-resident-writer.ts", "session-event-writer.ts", "session-registry.ts"].map((name) => "coding-agent/src/modes/rpc/" + name),
	"coding-agent/test/helpers/fake-session-base.ts"];

/** `patch` names another patch whose guards use the host or the session of this file; `also` are more files of the checkout it needs. */
export async function load(src: string, root: string, options: { readonly without?: boolean; readonly patch?: string; readonly also?: readonly string[] } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", options.patch ?? NAME, options);
	const placed = await importPlaced(source, [...RPC_FILES, ...CORE_FILES, ...STOCK.map((path) => `packages/${path}`), ...options.also ?? []]);
	const stock: Record<string, Loose> = {};
	for (const path of STOCK) stock[path.slice(path.lastIndexOf("/") + 1) === "index.ts" ? "ask-user" : path.slice(path.lastIndexOf("/") + 1)] = placed[`packages/${path}`]!;
	return { rpc: placed, core: placed, stock, targets: source.targets };
}

const fn = (module: Loose | undefined, name: string): Fn => {
	const value = module?.[name];
	if (typeof value !== "function") throw new Error("engine_source_export_missing:" + name);
	return value as Fn;
};
const rpcFn = (m: Modules, file: string, name: string): Fn => fn(m.rpc[RPC + "/" + file], name);
const make = (module: Loose | undefined, name: string, ...args: unknown[]): object => new (fn(module, name) as unknown as Class)(...args);
const statics = (module: Loose | undefined, owner: string, name: string, ...args: unknown[]): unknown => {
	const target = fn(module, owner) as unknown as Record<string, Fn>;
	return target[name]!(...args);
};

/** The value of promise, or an assertion failure once 20 s pass first: a signal that never comes fails the guard. */
export async function within<T>(what: string, promise: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new AssertionError({ message: what + " did not happen" })), 20_000); });
	return await Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

const PREVIOUS = "previous-host";
const SUCCESSOR = "successor-host";

/** A temp agent folder with session files, the record of one endpoint and everything a guard opened on it. */
function endpoint(m: Modules) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-restart-source-")));
	const socket = join(dir, "rpc.sock");
	const daemon = (fn(m.stock["host-daemon-paths.ts"], "createHostDaemonPaths")({ socket, agentDir: dir }) as { dir: string }).dir;
	const parked = m.stock["host-handover-parked.ts"];
	const closers: (() => Promise<void>)[] = [];
	return {
		dir, socket, daemon,
		record: (park: Park) => fn(parked, "recordHandoverParkedSession")(daemon, park) as Promise<void>,
		records: async () => [...await fn(parked, "readHandoverParkedSessions")(daemon) as readonly Park[]].sort((a, b) => a.sessionPath.localeCompare(b.sessionPath)),
		recordFile: (sessionPath: string) => join(daemon, "handover-parked", createHash("sha256").update(sessionPath, "utf8").digest("hex").slice(0, 16) + ".json"),
		/** A session file with no lifecycle record: the restore cannot prove it idle, so it counts as work. */
		park(name: string, fields: Partial<Park> = {}): Park {
			const sessionPath = join(dir, name + ".jsonl");
			const id = crypto.randomUUID();
			writeFileSync(sessionPath, JSON.stringify({ type: "session", id, cwd: dir, timestamp: "2026-12-23T00:00:00.000Z", version: 3 }) + "\n");
			return { sessionPath, retainOnDisconnect: true, parkedBy: PREVIOUS, durableSessionId: id, cwd: dir, live: true, ...fields };
		},
		onClose: (close: () => Promise<void>) => { closers.push(close); },
		async close() {
			for (const close of closers.splice(0).reverse()) await close();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}
export type Endpoint = ReturnType<typeof endpoint>;
export const onEndpoint = (run: (m: Modules, t: Endpoint) => Promise<void>) => async (m: Modules) => {
	const t = endpoint(m);
	try { await run(m, t); } finally { await t.close(); }
};

/** The runtime the registry opens: the session surface the router reads, with no model behind it. */
function createRuntime(m: Modules) {
	return async (options: { readonly cwd: string; readonly agentDir: string; readonly sessionManager: { getSessionId(): string } }) => {
		await (make(m.stock["trust-manager.ts"], "ProjectTrustStore", options.agentDir) as { set(cwd: string, trusted: boolean): Promise<void> }).set(options.cwd, true);
		return {
			session: {
				...fn(m.stock["fake-session-base.ts"], "fakeSessionBase")(options) as object,
				sessionId: options.sessionManager.getSessionId(), isFastModeActive: () => false, agent: { state: { messages: [] } }, isStreaming: false, getContextUsage: () => undefined, favoriteModels: [],
				scopedModels: [], isBashRunning: false, messages: [], pendingMessageCount: 0, thinkingLevel: "high",
				extensionRunner: { getFlagValues: () => new Map(), hasHandlers: () => false, emit: async () => {} },
				abort: async () => {}, abortForHostShutdown: async () => {}, waitForIdle: async () => {}, dispose() {},
			},
			services: { cwd: options.cwd, agentDir: options.agentDir }, diagnostics: [],
		};
	};
}
export const binding = async (): Promise<object> => ({ handle: async () => {}, dispose: async () => {}, cancelPendingExtensionUiRequests() {} });

/** One host generation of the endpoint: the patched router over a real session registry. `bind` makes the binding of a session. */
export function startHost(m: Modules, t: Endpoint, bind = binding) {
	const registry = make(m.stock["session-registry.ts"], "RpcSessionRegistry", { agentDir: t.dir, createRuntime: createRuntime(m) });
	const writer = make(m.stock["session-event-writer.ts"], "SessionEventWriter", () => {});
	const router = make(m.rpc[RPC + "/session-command-router.ts"], "SessionCommandRouter", registry, writer,
		{ cwd: t.dir, hostContext: { host_instance: SUCCESSOR } }, bind, {}, { handoverParkedDir: t.daemon }) as Router;
	let stopped: Promise<void> | undefined;
	const stop = () => stopped ??= router.dispose();
	t.onClose(stop);
	return {
		router, context: router.context, stop,
		/** The gateway's open_session of a retained session. */
		open: (park: Park) => rpcFn(m, "session-router-open.ts", "open")(router.context,
			{ type: "open_session", id: "open-1", sessionPath: park.sessionPath, cwd: t.dir, retain_on_disconnect: true }, undefined, { reply: false }) as Promise<unknown>,
		entry() {
			const [row, ...rest] = router.context.registry.list();
			deepStrictEqual(rest, []);
			const entry = row === undefined ? undefined : router.context.registry.peek(row.sessionId);
			ok(entry !== undefined, "the host has no open session");
			return entry;
		},
		/** The rows list_sessions adds for sessions that are parked and not loaded. */
		dormant: async () => (rpcFn(m, "session-router-dormant.ts", "dormantRows")(router.context,
			await rpcFn(m, "session-router-dormant.ts", "listableParks")(router.context), router.context.registry.list()) as { sessionPath?: string; dormant?: boolean }[])
			.map(({ sessionPath, dormant }) => ({ sessionPath, dormant })),
	};
}
const watch = (m: Modules, t: Endpoint, open: (park: Park) => Promise<unknown>, holder: Watch) =>
	rpcFn(m, "host-handover-reopen.ts", "reopenHandoverParkedSessions")(open, t.dir, t.socket, holder) as Promise<void>;
/** The opener multi-session-host.ts gives the watch. */
const watchOpener = (router: Router) => async (park: Park) => { deepStrictEqual(await router.reopenParked(park, true), undefined); };

const CALL = "call_restart_question";
export const NOTICE = "The engine was updated during a step of your turn.";
export const HANDOFF = "zgw:engine-handoff";
interface Queued { readonly customType: string; readonly content: string }
interface Cut {
	/** Who started the run the restart cut; absent: the session was idle. */
	readonly startedBy?: "person" | "engine";
	/** The superseded host's drain held the session (a handover to another generation). */
	readonly drained?: boolean;
	/** A message in durable custody that the reopen delivers. */
	readonly queued?: Queued | readonly Queued[];
	/** The cut run waits in a required question. */
	readonly question?: boolean;
	/** The session is a child task of this parent. */
	readonly spawnedBy?: { readonly parentSessionId: string; readonly rootSessionId: string; readonly taskId: string };
}

/** Writes the session file a host leaves behind and answers its path. */
export function sessionFile(m: Modules, t: Endpoint, cut: Cut): string {
	const say = fn(m.stock["compat.ts"], "fauxAssistantMessage");
	const saved = statics(m.stock["session-manager.ts"], "SessionManager", "create", t.dir, join(t.dir, "sessions"), { spawnedBy: cut.spawnedBy }) as History;
	const sessionId = saved.getSessionId();
	saved.appendMessage({ role: "user", content: "Original request", timestamp: 1 });
	saved.appendMessage(say("Previous answer"));
	if (cut.startedBy === "person") saved.appendMessage({ role: "user", content: "Do the work", timestamp: 2 });
	if (cut.startedBy === "engine") {
		saved.appendCustomEntry("engine-turn-start", { customType: "senpi-monitor:event" });
		saved.appendCustomMessageEntry("senpi-monitor:event", "build finished", false, {});
	}
	if (cut.startedBy !== undefined) {
		saved.appendCustomEntry("session-lifecycle", {
			sessionId, state: "running", seq: 2, epoch: 1, epochOrigin: cut.startedBy === "person" ? "human" : "automatic", humanInputRevision: 1, selfSettleEligible: true,
			runPaused: false, since: "2026-12-23T00:00:00.000Z", role: "root", rootSessionId: sessionId, persisted: true, runActive: true, epochSealed: false, runId: "cut-run",
		});
		const call = cut.question === true
			? { type: "toolCall", id: CALL, name: "ask_user_question", arguments: { waitForAnswer: true,
				questions: [{ header: "Database", question: "Which database?", multiSelect: false, options: [{ label: "SQLite" }, { label: "Postgres" }] }] } }
			: { type: "toolCall", id: "call-1", name: "bash", arguments: { command: "make deploy" } };
		saved.appendMessage({ ...say("") as object, content: [call], stopReason: "toolUse" });
	}
	if (cut.drained === true)
		saved.appendCustomEntry("session-hold", { op: "add", kind: "unattended", key: "host-drain", pauseSeq: 1, at: "2026-12-23T00:00:00.000Z" });
	for (const [index, message] of [cut.queued ?? []].flat().entries())
		saved.appendCustomEntry("work-custody", { sessionId, id: `queued-message-${index}`, key: `delivery:${message.customType}:queued-${index}`, kind: "background", state: "queued",
			ticketId: `queued-ticket-${index}`, payload: { message: { ...message, display: false } } });
	const file = saved.getSessionFile();
	if (file === undefined) throw new Error("engine_source_session_file_missing");
	return file;
}

/** What session_start says: the gateway's own open_session, or the reopen watch's reopen of a live park. */
export const OPENED = { type: "session_start", reason: "resume" } as const;
const REOPENED = { ...OPENED, continued: true } as const;

/** Opens the session file on the next host, on a scripted model, and binds it as an rpc host does; `before` runs just before that. */
export async function openSession(m: Modules, t: Endpoint, path: string, sessionStartEvent: object, before: (session: Session) => void = () => {}) {
	const faux = fn(m.stock["compat.ts"], "registerFauxProvider")({}) as Faux;
	const say = fn(m.stock["compat.ts"], "fauxAssistantMessage");
	faux.setResponses(["one", "two", "three"].map((text) => say(text) as object));
	const model = faux.getModel();
	const credentials = statics(m.stock["auth-storage.ts"], "AuthStorage", "inMemory") as { modify: Fn };
	await credentials.modify(model.provider, async () => ({ type: "api_key", key: "faux-key" }));
	const modelRuntime = await statics(m.stock["model-runtime.ts"], "ModelRuntime", "create", {
		credentials, modelsPath: null, modelsStore: make(m.stock["models-store.ts"], "InMemoryCodingAgentModelsStore"), allowModelNetwork: false });
	(make(m.stock["model-registry.ts"], "ModelRegistry", modelRuntime) as { registerProvider: Fn }).registerProvider(model.provider,
		{ baseUrl: "http://127.0.0.1:9", apiKey: "faux-key", api: faux.api, models: faux.models });
	const loader = m.stock["loader.ts"];
	const runtime = fn(loader, "createExtensionRuntime")();
	const eventBus = fn(m.stock["event-bus.ts"], "createEventBus")();
	const askUser = await fn(loader, "loadExtensionFromFactory")(fn(m.stock["ask-user"], "default"), t.dir, eventBus, runtime, "<inline:ask-user>");
	const extensions = { extensions: [askUser], errors: [], runtime, eventBus };
	const none = (key: string) => () => ({ [key]: [], diagnostics: [] });
	const { session } = await fn(m.core[CORE_FILES[2]!], "createAgentSession")({
		cwd: t.dir, agentDir: join(t.dir, "agent"), modelRuntime, model, noTools: "all", sessionStartEvent,
		sessionManager: statics(m.stock["session-manager.ts"], "SessionManager", "open", path),
		settingsManager: statics(m.stock["settings-manager.ts"], "SettingsManager", "inMemory", { retry: { enabled: false }, compaction: { enabled: false } }, { projectTrusted: true }),
		resourceLoader: {
			getExtensions: () => extensions, getSkills: none("skills"), getPrompts: none("prompts"), getThemes: none("themes"),
			getAgentsFiles: () => ({ agentsFiles: [] }), getSystemPrompt: () => "test", getSystemPromptSource: () => undefined,
			getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [], extendResources() {}, reload: async () => {},
		},
	}) as { session: Session };
	const turn = Promise.withResolvers<void>();
	let started = false;
	session.subscribe((event) => {
		if (event.type === "agent_start") started = true;
		if (started && event.type === "agent_idle") turn.resolve();
	});
	t.onClose(async () => {
		await within("the session's last turn end", session.waitForIdle());
		session.dispose();
		faux.unregister();
		await fn(m.stock["log.ts"], "settledFallbackLoggers")();
	});
	type Request = { readonly requestId: string; readonly waitForAnswer: boolean; readonly questions: readonly { readonly id: string }[] };
	const asked = Promise.withResolvers<Request>();
	const answer = Promise.withResolvers<object>();
	const ui: Record<string, unknown> = { notify() {}, question: (request: Request) => { asked.resolve(request); return answer.promise; } };
	before(session);
	await session.bindExtensions({ mode: "rpc", shutdownHandler() {}, uiContext: new Proxy(ui, { get: (target, key) => key === "then" ? undefined : target[String(key)] ?? (() => undefined) }) });
	return {
		session, asked: asked.promise, answer: answer.resolve,
		/** Starts a person's turn whose answer never comes and ends it as a clean host stop does. */
		async cutByStop() {
			const reached = Promise.withResolvers<void>();
			faux.setResponses([(_context, options) => new Promise((resolve) => {
				options?.signal?.addEventListener("abort", () => resolve(say("cut") as object), { once: true });
				reached.resolve();
			})]);
			const running = session.prompt("Do the work");
			await within("the model request", reached.promise);
			await within("the stop", session.abortForHostShutdown());
			await within("the end of the cut turn", running);
		},
		/** The first turn after the open has ended. */
		turn: () => within("a turn", turn.promise),
		held: () => session.holds.map((hold) => hold.key),
		requests: () => faux.getCallLog().map((call) => JSON.stringify(call.context.messages)),
	};
}

const hold = (kind: string, key: string, sourceCounts: Record<string, number> = {}): Hold => ({ kind, key, since: "2026-12-23T00:00:00.000Z", sourceCounts });
const DRAIN = hold("unattended", "host-drain");
const INTERRUPTED = hold("session_hold", "interrupted-run");
const STOP = hold("session_hold", "session_hold:3");
const asking = (base: Hold, count = 1): Hold => ({ ...base, sourceCounts: { [HANDOFF]: count } });
const answered = { type: "message", id: "a", parentId: null, message: { role: "assistant", content: [], stopReason: "toolUse" } };
const BRANCHES = {
	person: [{ type: "message", id: "u", parentId: null, message: { role: "user", content: "go" } }, answered],
	engine: [{ type: "custom", id: "e", parentId: null, customType: "engine-turn-start", data: {} }, answered],
};
const released = (m: Modules, holds: readonly Hold[], by: keyof typeof BRANCHES = "engine") => fn(m.core[CORE_FILES[0]!], "restartRelease")(holds, () => BRANCHES[by]);

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an open retained session writes no record entry and clears an earlier park of its path",
		run: onEndpoint(async (m, t) => {
			const park = t.park("main");
			await t.record(park);
			const host = startHost(m, t);
			strictEqual(await host.open(park), undefined);
			strictEqual(host.entry().retainOnDisconnect, true);
			deepStrictEqual(await t.records(), []);
			strictEqual(host.entry().recordedPath, undefined);
		}),
	},
	{
		name: "after a plain stop the next host has no session to list, wake or reopen; after a draining stop it has the park",
		run: onEndpoint(async (m, t) => {
			const park = t.park("main");
			const plain = startHost(m, t);
			strictEqual(await plain.open(park), undefined);
			await plain.stop();
			deepStrictEqual(await t.records(), []);
			deepStrictEqual(await startHost(m, t).dormant(), []);
			const draining = startHost(m, t);
			strictEqual(await draining.open(park), undefined);
			draining.context.draining = true;
			await draining.stop();
			const [left, ...rest] = await t.records();
			deepStrictEqual(rest, []);
			deepStrictEqual({ path: left?.sessionPath, by: left?.parkedBy, live: left?.live, writer: left?.residentWriter },
				{ path: park.sessionPath, by: SUCCESSOR, live: true, writer: undefined });
			deepStrictEqual(await startHost(m, t).dormant(), [{ sessionPath: park.sessionPath, dormant: true }]);
		}),
	},
	{
		name: "after a crash or a kill startup drops the resident record of the gone writer; a live writer's record, an idle park and a handoff park keep their meaning",
		run: onEndpoint(async (m, t) => {
			const writer = await fn(m.stock["host-handover-resident-writer.ts"], "currentResidentWriter")() as object;
			// A writer of an earlier boot is gone whatever its pid is now. One on another host cannot be probed, so it counts as live.
			await t.record(t.park("dead", { residentWriter: { ...writer, bootAtMs: 0, processStartedAtMs: 0 } }));
			const live = t.park("live", { residentWriter: { ...writer, host: "another-mac" } });
			const { live: _live, ...idle } = t.park("idle");
			const handoff = t.park("handoff");
			for (const park of [live, idle, handoff]) await t.record(park);
			const opened: string[] = [];
			const pending: number[] = [];
			let checks = 0;
			await watch(m, t, async (park) => { opened.push(park.sessionPath); }, {
				hostInstance: SUCCESSOR, onProgress: (state) => { pending.push(state?.pending ?? 0); },
				// Ends the watch once the handoff park is consumed, or at the fourth check without it.
				shouldReopen: () => ++checks < 4 && !(opened.length > 0 && !existsSync(t.recordFile(handoff.sessionPath))),
			});
			deepStrictEqual(opened, [handoff.sessionPath]);
			deepStrictEqual(await t.records(), [idle, live]);
			strictEqual(Math.max(...pending), 1);
		}),
	},
	{
		name: "a successor's reopen keeps the inherited park until the watch decides",
		run: onEndpoint(async (m, t) => {
			const park = t.park("main");
			await t.record(park);
			const first = startHost(m, t);
			strictEqual(await first.router.reopenParked(park, true), undefined);
			deepStrictEqual(await t.records(), [park]);
			await first.stop();
			// The host began draining while the reopen was in flight: the park stays for the next generation.
			const second = startHost(m, t);
			let reopened = false;
			await watch(m, t, async (entry) => { await watchOpener(second.router)(entry); reopened = true; }, { hostInstance: SUCCESSOR, shouldReopen: () => !reopened });
			ok(reopened);
			deepStrictEqual(await t.records(), [park]);
			await second.stop();
			// Not draining: the watch clears the predecessor's park after the open.
			let checks = 0;
			await watch(m, t, watchOpener(startHost(m, t).router), { hostInstance: SUCCESSOR, shouldReopen: () => ++checks < 3 });
			deepStrictEqual(await t.records(), []);
		}),
	},
	{
		name: "the host's own watch opens a park without clearing it, so a host that starts draining meanwhile leaves it to its successor",
		run: onEndpoint(async (m, t) => {
			const park = t.park("main");
			await t.record(park);
			const ended = Promise.withResolvers<void>();
			let opened = false;
			let after = 0;
			const core = rpcFn(m, "multi-session-host.ts", "createHostCore")(
				{ agentDir: t.dir, cwd: t.dir, listen: "unix://" + t.socket, createRuntime: createRuntime(m), createBinding: async () => { opened = true; return await binding(); } },
				make(m.stock["session-event-writer.ts"], "SessionEventWriter", () => {}), [], {}, undefined,
				// The watch asks once after the open, before it clears the park, and once after the pass.
				{ shouldReopenParked: () => { if (!opened) return true; if (++after === 2) ended.resolve(); return false; } },
			) as { readonly router: Router };
			t.onClose(() => core.router.dispose());
			await within("the end of the reopen watch", ended.promise);
			deepStrictEqual(await t.records(), [park]);
		}),
	},
	{
		name: "waking a dormant session and switching a session from its predecessor clear the park they opened",
		run: onEndpoint(async (m, t) => {
			const { live: _live, ...woken } = t.park("woken");
			await t.record(woken);
			const host = startHost(m, t);
			strictEqual(typeof await rpcFn(m, "session-router-dormant.ts", "wakeByDurableId")(host.context, woken.durableSessionId), "string");
			deepStrictEqual(await t.records(), []);
			const switched = t.park("switched");
			await t.record(switched);
			strictEqual(await startHost(m, t).context.routes.table.reopen(switched), undefined);
			deepStrictEqual(await t.records(), []);
		}),
	},
	{
		name: "host gc keeps a dead endpoint while handover-parked/ holds a park and collects it once the park is gone",
		run: onEndpoint(async (m, t) => {
			const park = t.park("main");
			mkdirSync(t.daemon, { recursive: true });
			await t.record(park);
			// An unfinished write beside the park is not a park, and does not hide one.
			const unfinished = t.recordFile(park.sessionPath) + ".1.tmp";
			writeFileSync(unfinished, "{");
			const collect = () => rpcFn(m, "host-gc.ts", "gcEndpoint")(t.socket, t.daemon, {}) as Promise<{ readonly removed: boolean; readonly reason: string }>;
			deepStrictEqual(await collect(), { removed: false, reason: "parked_sessions" });
			ok(existsSync(t.recordFile(park.sessionPath)));
			rmSync(t.recordFile(park.sessionPath));
			strictEqual((await collect()).removed, true);
			strictEqual(existsSync(t.daemon), false);
		}),
	},
	{
		name: "a run a restart cut is never the engine's to release: only the gateway's own message or resume continues it",
		run(m) {
			for (const by of ["person", "engine"] as const) {
				deepStrictEqual(released(m, [DRAIN, INTERRUPTED], by), { release: ["host-drain"] });
				strictEqual(released(m, [INTERRUPTED], by), undefined);
				deepStrictEqual(released(m, [asking(INTERRUPTED)], by), { resume: true, interruptedRun: true });
				deepStrictEqual(released(m, [DRAIN, asking(INTERRUPTED)], by), { resume: true, interruptedRun: true });
				deepStrictEqual(released(m, [asking(DRAIN)], by), { resume: true, interruptedRun: false });
				strictEqual(released(m, [asking(INTERRUPTED, 0)], by), undefined);
				strictEqual(released(m, [{ ...INTERRUPTED, sourceCounts: { monitor: 3 } }], by), undefined);
				// A person's Stop stays, whoever asks.
				strictEqual(released(m, [asking(INTERRUPTED), asking(STOP)], by), undefined);
				deepStrictEqual(released(m, [asking(DRAIN), asking(INTERRUPTED), asking(STOP)], by), { release: ["host-drain"] });
			}
		},
	},
	{
		name: "a reopened session does not continue the engine's own cut run; the gateway's resume_session does",
		run: onEndpoint(async (m, t) => {
			const opened = await openSession(m, t, sessionFile(m, t, { startedBy: "engine" }), REOPENED);
			deepStrictEqual(opened.held(), ["interrupted-run"]);
			strictEqual(opened.session.isIdle, true);
			deepStrictEqual(opened.requests(), []);
			await within("the end of the resumed turn", opened.session.resumeSession());
			strictEqual(opened.requests().length, 1);
			deepStrictEqual(opened.held(), []);
		}),
	},
	{
		name: "a handover does not continue a cut run by itself (senpi#8501); it only lifts the drain's own hold",
		run: onEndpoint(async (m, t) => {
			const opened = await openSession(m, t, sessionFile(m, t, { startedBy: "person", drained: true }), REOPENED);
			deepStrictEqual(opened.held(), ["interrupted-run"]);
			strictEqual(opened.session.isIdle, true);
			deepStrictEqual(opened.requests(), []);
		}),
	},
	{
		name: "a handover goes on with a cut run when the gateway left its message with the session, and the model reads that message once",
		run: onEndpoint(async (m, t) => {
			const opened = await openSession(m, t, sessionFile(m, t, { startedBy: "person", queued: { customType: HANDOFF, content: NOTICE } }), REOPENED);
			deepStrictEqual(opened.held(), []);
			await opened.turn();
			const requests = opened.requests();
			strictEqual(requests.length, 1);
			strictEqual(requests[0]!.split(NOTICE).length - 1, 1);
		}),
	},
	{
		name: "a turn a clean stop cut does not hold the session: after the gateway's open_session the next automatic update starts a turn",
		run: onEndpoint(async (m, t) => {
			const path = sessionFile(m, t, {});
			await (await openSession(m, t, path, OPENED)).cutByStop();
			const opened = await openSession(m, t, path, OPENED);
			deepStrictEqual(opened.held(), []);
			deepStrictEqual(opened.requests(), []);
			await opened.session.sendCustomMessage({ customType: "senpi-monitor:event", content: "build finished", display: false }, { triggerTurn: true });
			await opened.turn();
			deepStrictEqual(opened.held(), []);
			const requests = opened.requests();
			strictEqual(requests.length, 1);
			ok(requests[0]!.includes("build finished"), "the model did not read the update");
		}),
	},
	{
		name: "a required question that waited through a handover is asked again while its run stays held, and its answer continues the run",
		run: onEndpoint(async (m, t) => questionSurvives(m, t, { startedBy: "person", drained: true, question: true }, REOPENED)),
	},
];

/** The question is open under its own id, nothing has settled it and no turn ran; its answer then starts one turn. */
async function questionSurvives(m: Modules, t: Endpoint, cut: Cut, start: object): Promise<void> {
	const opened = await openSession(m, t, sessionFile(m, t, cut), start);
	deepStrictEqual(opened.held(), ["interrupted-run"]);
	const request = await within("the question", opened.asked);
	deepStrictEqual({ id: request.requestId, waits: request.waitForAnswer }, { id: CALL, waits: true });
	const branch = await opened.session.sessionManager.getBranch();
	deepStrictEqual(branch.filter((entry) => entry.customType === "ask-user:settlement" || (entry.message as Loose | undefined)?.toolCallId === CALL), []);
	deepStrictEqual(opened.requests(), []);
	opened.answer({ status: "answered", answers: { [request.questions[0]!.id]: { selected: ["SQLite"] } }, unanswered: [] });
	await opened.turn();
	const requests = opened.requests();
	strictEqual(requests.length, 1);
	ok(requests[0]!.includes("[Answer to question " + CALL + "]") && requests[0]!.includes("SQLite"), "the model did not read the answer");
	deepStrictEqual(opened.held(), []);
}

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the gateway's open_session of a session a crash cut starts nothing, whoever started the run, and holds its queued updates",
		run: onEndpoint(async (m, t) => {
			for (const startedBy of ["engine", "person"] as const) {
				const opened = await openSession(m, t, sessionFile(m, t, { startedBy, queued: { customType: "senpi-monitor:event", content: "build finished" } }), OPENED);
				deepStrictEqual(opened.held(), ["interrupted-run"]);
				strictEqual(opened.session.isIdle, true);
				deepStrictEqual(opened.requests(), []);
			}
		}),
	},
	{
		name: "a required question that waited when the engine was killed is asked again after the gateway's open_session, and its answer continues the run",
		run: onEndpoint(async (m, t) => questionSurvives(m, t, { startedBy: "person", question: true }, OPENED)),
	},
	{
		name: "a child task's turn that a clean stop cut stays marked, so that its parent resumes it",
		run: onEndpoint(async (m, t) => {
			const path = sessionFile(m, t, { spawnedBy: { parentSessionId: "parent", rootSessionId: "parent", taskId: "st_1" } });
			await (await openSession(m, t, path, OPENED)).cutByStop();
			const opened = await openSession(m, t, path, OPENED);
			deepStrictEqual(opened.held(), ["interrupted-run"]);
			deepStrictEqual(opened.requests(), []);
		}),
	},
	{
		name: "a handover delivers what the drain held to a session whose run was not cut",
		run: onEndpoint(async (m, t) => {
			const opened = await openSession(m, t, sessionFile(m, t, { drained: true, queued: { customType: HANDOFF, content: NOTICE } }), REOPENED);
			await opened.turn();
			deepStrictEqual(opened.held(), []);
			const requests = opened.requests();
			strictEqual(requests.length, 1);
			ok(requests[0]!.includes(NOTICE));
		}),
	},
	{
		name: "the drain's hold alone is released as before",
		run(m) {
			deepStrictEqual(released(m, [DRAIN]), { resume: true, interruptedRun: false });
			deepStrictEqual(released(m, [DRAIN, STOP]), { release: ["host-drain"] });
			strictEqual(released(m, []), undefined);
			strictEqual(released(m, [STOP]), undefined);
		},
	},
	{
		name: "a live park reopens as its host left it and an idle park reopens unattended",
		run: onEndpoint(async (m, t) => {
			const profile = async (park: Park) => {
				const host = startHost(m, t);
				strictEqual(await host.router.reopenParked(park, true), undefined);
				const { attended, continued } = host.entry().profile;
				await host.stop();
				return { attended, continued };
			};
			const { live: _live, ...idle } = t.park("idle");
			deepStrictEqual(await profile(t.park("live")), { attended: undefined, continued: true });
			deepStrictEqual(await profile(idle), { attended: false, continued: undefined });
		}),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the files the guards run", run: ({ targets }) => deepStrictEqual([...targets].sort(), [...TARGETS].sort()) },
];

const RESIDENT_WRITE = "const entry = host.registry.peek(sessionId); const sessionPath = entry === undefined ? undefined : currentPath(entry); "
	+ "if (entry?.retainOnDisconnect === true && sessionPath !== undefined) { await recordRetainedSession(host, entry, sessionPath, true)"
	+ ".catch(reportRecordFailure(sessionId)); if (requestedPath === undefined || requestedPath === sessionPath) return; }";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ anchor: '+const GATEWAY_CONTINUATION_SOURCE = "zgw:engine-handoff";', lines: 1 },
	{ anchor: "+\treturn holds.some((hold) => (hold.sourceCounts[GATEWAY_CONTINUATION_SOURCE]", lines: 1 },
	{ anchor: "+\tif (gatewayAskedToContinue(holds)) restartKeys.add(INTERRUPTED_RUN_HOLD_KEY);", lines: 1 },
	{ anchor: "+\t\treturn { resume: true, interruptedRun: restartHolds.some(", lines: 1 },
	{ anchor: '+\t\tif (this.ledger.snapshot.role === "root") return;', lines: 1 },
	{ anchor: "+\t\tif (await holdsHandoverParks(dir)) return", lines: 1 },
	{ anchor: "+\treturn names.some((name) => name.endsWith(", lines: 1 },
	{ anchor: "+\t\tif (entry.residentWriter !== undefined) {", lines: 1 },
	{ anchor: "+\t\t\tif (await clearParkedSessionIfUnchanged(daemonDir, entry))", lines: 1 },
	{ anchor: "+\t\t\tcontinue;", lines: 1 },
	{ anchor: "+\t\t\t\tconst refused = await router.reopenParked(entry, true);", lines: 1 },
	{ anchor: "+\treopenParked(entry: HandoverParkedEntry, keepParkedRecord = false)", lines: 1 },
	{ anchor: "+\t\treturn reopenParked(this.context, entry, false, keepParkedRecord);", lines: 1 },
	{ anchor: "+\t\t\t\tif (entry !== undefined && parkedPath !== undefined && host.draining)", lines: 1 },
	{ anchor: "+\t\tif (options?.keepParkedRecord !== true)", lines: 1 },
	{ anchor: "+\t\t\tawait syncRetainedRecord(host, openedSession.sessionId, command.sessionPath);", lines: 1 },
	{ anchor: "+\tkeepParkedRecord = false,", lines: 1 },
	{ anchor: "+\t\tkeepParkedRecord,", lines: 1 },
	{ anchor: "+\t// zigmini restart-contract: an open session is never recorded as resident", lines: 1 },
].map((region) => ({ file: PATCH, ...region }));
// apply-patch checks hunk line counts, so every mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	// A dropped return after a brace-less if would leave the next line as its body (a load error, not a behavior).
	{ name: "statement-dropped", pattern: /^\+\t+(?!\t|\/\/|return \{)[^\n]*;$/g, replace: () => "+" },
	{ name: "gateway-source-changed", pattern: /"zgw:engine-handoff"/g, replace: () => '"monitor"' },
	{ name: "child-left-unmarked", pattern: /snapshot\.role === "root"/g, replace: () => 'snapshot.role === "child"' },
	{ name: "some-to-every", pattern: /(?:holds|names)\.some\(/g, replace: (match) => match.replace(".some(", ".every(") },
	{ name: "any-count-asks", pattern: /\?\? 0\) > 0/g, replace: () => "?? 0) >= 0" },
	{ name: "engine-always-continues", pattern: /if \(gatewayAskedToContinue\(holds\)\)/g, replace: () => "if (true)" },
	{ name: "gateway-ask-negated", pattern: /if \(gatewayAskedToContinue\(holds\)\)/g, replace: () => "if (!gatewayAskedToContinue(holds))" },
	{ name: "parks-check-negated", pattern: /if \(await holdsHandoverParks\(dir\)\)/g, replace: () => "if (!(await holdsHandoverParks(dir)))" },
	{ name: "keep-reason-changed", pattern: /"parked_sessions"/g, replace: () => '"live_claim"' },
	{ name: "record-suffix-changed", pattern: /\.endsWith\("\.json"\)/g, replace: () => '.endsWith(".lock")' },
	{ name: "resident-drop-skipped", pattern: /if \(entry\.residentWriter !== undefined\) \{/g, replace: () => "if (false) {" },
	{ name: "resident-clear-skipped", pattern: /if \(await clearParkedSessionIfUnchanged\(daemonDir, entry\)\)/g, replace: () => "if (true)" },
	{ name: "drain-check-dropped", pattern: / && host\.draining/g, replace: () => "" },
	{ name: "drain-check-negated", pattern: /host\.draining/g, replace: () => "!host.draining" },
	{ name: "keep-not-passed", pattern: /^\+\t\tkeepParkedRecord,$/g, replace: () => "+" },
	{ name: "resident-write-restored", pattern: /^\+\t\/\/ zigmini restart-contract: an open session is never recorded as resident.*$/g, replace: () => "+\t" + RESIDENT_WRITE },
];
