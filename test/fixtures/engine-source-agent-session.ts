import { ok } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { call, connect, type Fn, fn, type Loose, make, type Modules, within } from "./engine-source-connection.ts";

// Real engine sessions with one recording tool, for the guards of the registered-agent patches (agent-tool-authority and
// agent isolation todos 2, 3 and 5). `withAgents` opens sessions behind the engine's RPC connection handler; `withHost` runs
// the engine's multi-session host over the CLI's own runtime factory, as the gateway's engine process does. The model is the
// engine's scripted one. No network, no provider account; every file is in a temp folder.
export const TOOL = "probe_write";
export const DISPATCH = "core/extensions/builtin/permission-system/dispatch.ts";
export const DISPATCH_METADATA = "core/extensions/builtin/permission-system/dispatch-metadata.ts";
/** What the guards of a session need besides the entries of loadConnection. */
export const AGENT_ENTRIES = [DISPATCH, DISPATCH_METADATA] as const;
/** What `withHost` needs besides the entries of loadConnection. */
export const HOST_ENTRIES = ["main.ts", "cli/args.ts", "modes/rpc/multi-session-host.ts", "modes/rpc/session-event-writer.ts"] as const;
const PROBE = "guard:probe";
const SESSIONS = "core/session-manager.ts";

interface Pi {
	readonly events: { emit(channel: string, data: unknown): void };
	registerTool(tool: object): void;
	registerProvider(provider: unknown): void;
	on(event: string, handler: (event: Loose, ctx: { readonly sessionManager: object }) => unknown): void;
}

/** The recording tool, and an extension that sees every tool call the engine's hooks see. */
function probeExtension(onInput: (text: string) => void = () => {}) {
	const runs: Loose[] = [];
	const hooks: string[] = [];
	const state = { body: (): Promise<void> | void => {}, events: undefined as Pi["events"] | undefined };
	const parameters = { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false };
	const extension = (pi: Pi): void => {
		state.events = pi.events;
		pi.registerTool({
			name: TOOL, label: TOOL, description: "Records its input.", parameters,
			execute: async (_id: string, input: Loose) => {
				runs.push({ ...input });
				await state.body();
				return { content: [{ type: "text", text: `wrote ${String(input.path)}` }], details: {} };
			},
		});
		pi.on("tool_call", ({ toolName }) => { hooks.push(String(toolName)); });
		pi.on("input", ({ text }) => { onInput(String(text)); });
	};
	return { extension, runs, hooks, state, parameters };
}

/** Points the engine's agent folder (its logs and caches) at `dir` until the returned function runs. */
function useAgentDir(dir: string): () => void {
	const next: Record<string, string | undefined> = { SENPI_CODING_AGENT_DIR: dir, OMO_CODING_AGENT_DIR: dir,
		OMO_RPC_SOCKET_PATH: undefined, OMO_RPC_SOCKET: undefined, SENPI_RPC_SOCKET: undefined, PI_RPC_SOCKET: undefined };
	const saved = Object.keys(next).map((key) => [key, process.env[key]] as const);
	const set = (key: string, value: string | undefined) => { if (value === undefined) delete process.env[key]; else process.env[key] = value; };
	for (const [key, value] of Object.entries(next)) set(key, value);
	return () => { for (const [key, value] of saved) set(key, value); };
}

/** A temp folder with the engine's agent folder in it; both are gone after `run`, whatever it does. */
export async function withAgentDir(run: (dir: string) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-engine-agent-")));
	mkdirSync(join(dir, "agent"), { mode: 0o700 });
	const restore = useAgentDir(join(dir, "agent"));
	try { await run(dir); } finally {
		restore();
		rmSync(dir, { recursive: true, force: true });
	}
}

export interface OpenOptions {
	/** A session file to open again, as a restart does. */
	readonly file?: string;
	/** Runs on the session manager before the session is created. */
	readonly prepare?: (manager: object) => void;
	/** Sees each user input after the RPC took it and before the session expands it. */
	readonly onInput?: (text: string) => void;
}

const textOf = (content: unknown): string =>
	(content as { readonly type: string; readonly text?: string }[]).map((part) => part.text ?? "").join("");

async function openAgent(m: Modules, dir: string, options: OpenOptions) {
	const sessions = m.at(SESSIONS).SessionManager;
	const manager = (options.file === undefined ? call(sessions, "create", dir, join(dir, "sessions")) : call(sessions, "open", options.file)) as Loose;
	options.prepare?.(manager);
	const probe = probeExtension(options.onInput);
	const at: Modules["at"] = (path) => path === PROBE ? { default: probe.extension } : path === SESSIONS ? { SessionManager: { create: () => manager } } : m.at(path);
	const c = await connect({ ...m, at }, { extensions: [PROBE] });
	const idle = (): Promise<void> => within("the idle session", c.session.waitForIdle());
	const lastRequest = (): Loose[] => c.faux.getCallLog().at(-1)!.context.messages as Loose[];
	const entries = async (): Promise<Loose[]> => await call(manager, "getEntries") as Loose[];
	/** One owner turn in which the model calls the tool once; answers the text of that call's result. */
	const turn = async (path: string, callId: string, clientInputId = `input-${callId}`): Promise<string> => {
		c.faux.setResponses([c.say([fn(m.ai, "fauxToolCall")(TOOL, { path }, { id: callId })], { stopReason: "toolUse" }), c.say("done")]);
		await c.data({ type: "prompt", message: `write ${path}`, clientInputId });
		await idle();
		const result = lastRequest().filter(({ role, toolCallId }) => role === "toolResult" && toolCallId === callId).at(-1);
		ok(result !== undefined, "the model got no result of its call");
		return textOf(result.content);
	};
	let closed: Promise<void> | undefined;
	return {
		c, manager, idle, lastRequest, entries, turn,
		session: c.session as unknown as Loose,
		sessionId: call(manager, "getSessionId") as string,
		runs: probe.runs, hooks: probe.hooks, parameters: probe.parameters,
		/** The session's file; written once the model answered for the first time. */
		file: (): string => call(manager, "getSessionFile") as string,
		emit(channel: string, data: unknown): void { probe.state.events!.emit(channel, data); },
		/** The data of the session's custom entries of one type, in order. */
		custom: async (type: string): Promise<Loose[]> => (await entries()).filter((entry) => entry.type === "custom" && entry.customType === type).map((entry) => entry.data as Loose),
		say: async (message: string, clientInputId: string): Promise<void> => {
			c.faux.setResponses([c.say("ok")]);
			await c.data({ type: "prompt", message, clientInputId });
			await idle();
		},
		policy: (policy: Loose, more: Loose = {}) => c.data({ type: "zgw.agent_tool_policy", policy, ...more }),
		/** `turn` whose call the engine holds; answers the held operation's id. */
		hold: async (path: string, callId: string, clientInputId?: string): Promise<string> => {
			const text = await turn(path, callId, clientInputId);
			ok(text.startsWith("{"), `the call was not held: ${text}`);
			const pending = JSON.parse(text) as Loose;
			ok(pending.state === "permission_pending", `the call was not held: ${text}`);
			return String(pending.operationId);
		},
		execute: (operationId: string, more: Loose = {}) => c.data({ type: "zgw.agent_tool_execute", operationId, ...more }),
		resume: (operationId: string, continuationId: unknown, more: Loose = {}) => c.send({ type: "zgw.agent_tool_resume", operationId, continuationId, ...more }),
		/** The error of a command the engine must refuse. */
		refusal: async (command: Loose): Promise<string> => {
			const response = await c.send(command);
			ok(response.success === false, `accepted: ${String(command.type)}`);
			return String(response.error);
		},
		/** The next runs of the tool wait inside it until `release`. */
		pauseTool() {
			const entered = Promise.withResolvers<void>();
			const go = Promise.withResolvers<void>();
			probe.state.body = async () => { entered.resolve(); await go.promise; };
			return { entered: () => within("the tool's start", entered.promise), release: go.resolve };
		},
		failTool(message: string): void { probe.state.body = () => { throw new Error(message); }; },
		/** The `nth` read of the session's entries from now on stops after its first entry until `release`. */
		pauseRead(nth = 1) {
			const entered = Promise.withResolvers<void>();
			const go = Promise.withResolvers<void>();
			const original = (manager.entries as Fn).bind(manager) as (...args: unknown[]) => AsyncIterableIterator<unknown>;
			let reads = 0;
			manager.entries = (...args: unknown[]) => {
				const iterator = original(...args);
				if (++reads !== nth) return iterator;
				return (async function* () {
					const first = await iterator.next();
					entered.resolve();
					await go.promise;
					if (first.done !== true) yield first.value;
					yield* iterator;
				})();
			};
			return { entered: () => within(`read ${nth} of the entries`, entered.promise), release: go.resolve };
		},
		/** Makes the session of `next` the one this connection serves, as a finished new_session does. */
		async replaceBy(next: { readonly session: Loose }): Promise<void> {
			const host = c.host as Loose;
			host._session = next.session;
			await (host.rebindSession as Fn)(next.session);
		},
		close: (): Promise<void> => closed ??= c.close(),
	};
}
export type Agent = Awaited<ReturnType<typeof openAgent>>;

/** Runs a guard that opens sessions in one temp folder; every session it opened is closed after it. */
export const withAgents = (run: (open: (options?: OpenOptions) => Promise<Agent>, m: Modules) => Promise<void>) => (m: Modules): Promise<void> =>
	withAgentDir(async (dir) => {
		const opened: Agent[] = [];
		try {
			await run(async (options = {}) => {
				const agent = await openAgent(m, dir, options);
				opened.push(agent);
				return agent;
			}, m);
		} finally {
			for (const agent of opened.reverse()) await agent.close();
		}
	});

interface HostCore {
	readonly router: { readonly context: { readonly sessionsByConnection: Map<string, Map<string, number>>; readonly handoffGraceMs: number; draining: boolean; drainStartedAt?: number; idleNow(): number } };
	handle(line: string): Promise<void>;
	disposeSessions(): Promise<void>;
	peekSession(id: string): { readonly runtime?: { readonly session: Loose & { waitForIdle(): Promise<void> } } } | undefined;
}

async function startHost(m: Modules, dir: string) {
	const cwd = join(dir, "work");
	const agentDir = join(dir, "agent");
	mkdirSync(cwd);
	const faux = fn(m.ai, "fauxProvider")({}) as { readonly provider: unknown; getModel(): { readonly provider: string; readonly id: string }; setResponses(answers: readonly unknown[]): void };
	const probe = probeExtension();
	/** Whether each session was under an authority when its extensions started. */
	const governedAtStart: unknown[] = [];
	const setup = (pi: Pi): void => {
		pi.registerProvider(faux.provider);
		pi.on("session_start", (_event, ctx) => { governedAtStart.push(fn(m.at(DISPATCH), "hasExternalPermissionAuthority")(ctx.sessionManager)); });
	};
	const parsed = fn(m.at("cli/args.ts"), "parseArgs")(["--mode", "rpc", "--multi-session", "--no-extensions", "--no-skills", "--no-context-files", "--no-prompt-templates", "--no-themes"]);
	const writer = make(m.at("modes/rpc/session-event-writer.ts"), "SessionEventWriter", () => {});
	const model = faux.getModel();
	const core = fn(m.at("modes/rpc/multi-session-host.ts"), "createHostCore")({
		agentDir, cwd, permissionPreset: "full-access", creationModel: { provider: model.provider, modelId: model.id },
		createRuntime: fn(m.at("main.ts"), "createCliRuntimeFactory")({ parsed, cwd, agentDir, appMode: "rpc" }, { extensionFactories: [setup, probe.extension] }),
	}, writer, []) as HostCore;
	let requests = 0;
	/** One client connection of the host. */
	const connection = (id: string) => {
		const waiting = new Map<string, (record: Loose) => void>();
		call(writer, "registerConnection", id, {
			writeRaw(chunk: string) {
				for (const line of chunk.split("\n").filter((text) => text !== "")) {
					const record = JSON.parse(line) as Loose;
					if (record.type === "response") waiting.get(String(record.id))?.(record);
				}
			},
			waitForBackpressure: async () => {},
		});
		const send = async (type: string, params: Loose = {}): Promise<Loose> => {
			const request = `host-request-${++requests}`;
			const { promise, resolve } = Promise.withResolvers<Loose>();
			waiting.set(request, resolve);
			await (call(writer, "withConnection", id, () => core.handle(JSON.stringify({ ...params, type, id: request }))) as Promise<void>);
			await call(writer, "flush");
			return await within(`the host's answer to ${type}`, promise);
		};
		return {
			id, send,
			data: async (type: string, params: Loose = {}): Promise<Loose> => {
				const response = await send(type, params);
				ok(response.success === true, `refused: ${String(response.error)}`);
				return (response.data ?? {}) as Loose;
			},
		};
	};
	return {
		cwd, governedAtStart, runs: probe.runs, connection, client: connection("guard-client"),
		session(id: unknown) {
			const session = core.peekSession(String(id))?.runtime?.session;
			ok(session !== undefined, "the host does not hold the session");
			return session;
		},
		/** Gives a connection the attachment a successor host's route to this host holds after its attach. */
		attach(connectionId: string, sessionId: string): void {
			call(writer, "attachConnectionToSession", connectionId, sessionId);
			core.router.context.sessionsByConnection.set(connectionId, new Map([[sessionId, 1]]));
		},
		/** The host drains for a successor since `graces` times its handoff grace. */
		drain(graces: number): void {
			const { context } = core.router;
			context.draining = true;
			context.drainStartedAt = context.idleNow() - graces * context.handoffGraceMs;
		},
		/** The model answers the next request with `text`. */
		answer: (text: string): void => faux.setResponses([fn(m.ai, "fauxAssistantMessage")(text)]),
		close: (): Promise<void> => core.disposeSessions(),
	};
}
export type Host = Awaited<ReturnType<typeof startHost>>;

/** Runs a guard against the engine's multi-session host in one temp folder. */
export const withHost = (run: (h: Host, m: Modules) => Promise<void>) => (m: Modules): Promise<void> =>
	withAgentDir(async (dir) => {
		const h = await startHost(m, dir);
		try { await run(h, m); } finally { await h.close(); }
	});
