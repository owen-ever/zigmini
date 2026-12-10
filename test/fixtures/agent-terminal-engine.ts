/**
 * Agent isolation todo 13: a real engine host for the terminal handle and monitor contracts, started the way the production bridge starts
 * it (omo-ai/bin/omo.js --mode rpc --listen, with the bridge's gateway extensions, agent-control included). A registered agent's session is
 * opened with the Hub's trusted open_session context (zgw_tool_binding: managed before creation), then bound by the Hub
 * (AgentToolBindings.bind, zgw.agent_tool_bind) and given its policy through the production push (pushSessionPolicy over the bound engine
 * command: install, stored ACK, activate). A probe extension calls the engine's own registered tools through executeTool, so every call
 * takes the real registration, the agent authority and the restricted executor of agent-control.
 *
 * The fixture gateway serves the agent definition and the real /internal/agent-tools routes (AgentToolInternalApi over a real Store). The
 * engine's TMPDIR is a folder of this world, so every restricted launch root stays inside it. The model is a local scripted
 * OpenAI-responses server; no paid or subscription model is called. Every wait is an exact frame with a bounded timeout.
 */
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, zstdDecompressSync } from "node:zlib";
import type { Socket } from "node:net";
import { connectEngineSocket } from "../../src/engine/rpc-socket.ts";
import { Store } from "../../src/store.ts";
import { admitAgentSessionIdentity, AgentToolBindings, AgentToolInternalApi, claimAgentSessionIdentity } from "../../src/hub.ts";
import { boundEngineCommand, engineBinding, engineCommands, enginePolicy, pushSessionPolicy, type EngineBinding, type SessionPolicyOutcome } from "../../src/agent/tool-delivery.ts";
import { BRIDGE_EXTENSIONS, buildEngineClone, managedAgentContext, OWNER } from "./agent-tool-engine.ts";
import { definition } from "./agent-control.ts";
import { testTrashEnv } from "./owned-temp.ts";
import { responseEvents } from "./attachments/engine/runtime.ts";

export const TERMINAL_WAIT_MS = 60_000;
const MODEL = { id: "fixture-terminal", name: "fixture", reasoning: false, input: ["text"], contextWindow: 200000, maxTokens: 1024,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };

const PROBE = `
export default function (pi) {
	let manager;
	pi.on("session_start", (_event, ctx) => { manager = ctx.sessionManager; });
	pi.rpc.handle("t13.identity", () => ({ durableSessionId: manager?.getSessionId(), sessionFile: manager?.getSessionFile() }));
	pi.rpc.handle("t13.exec", async (data) => {
		try {
			const result = await pi.executeTool(data.name, data.args, { activateInactiveTool: true });
			return { outcome: "ran", isError: result?.isError === true, text: JSON.stringify(result?.content ?? null).slice(0, 8000),
				details: result?.details ?? null };
		} catch (error) {
			const code = typeof error?.code === "string" ? error.code : null;
			// executeTool throws these codes before the tool body (agent-session.js executeTool); any other error came from the body.
			const before = ["blocked", "unknown_tool", "inactive_tool", "invalid_params"];
			return { outcome: before.includes(code) ? code : "threw", code, isError: true, text: String(error?.message ?? error).slice(0, 8000), details: null };
		}
	});
}
`;

export interface Exec { readonly outcome: string; readonly isError: boolean; readonly text: string; readonly details: Record<string, unknown> | null; readonly code?: string | null }
export type Frame = Record<string, unknown>;

const killPid = (pid: number, signal: NodeJS.Signals = "SIGKILL") => {
	try { process.kill(pid, signal); } catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error; }
};
/** The processes whose command line names `marker` (this world's temp root, or a test's unique command token), this process excluded. */
export function processesNaming(marker: string): number[] {
	return Bun.spawnSync(["ps", "-axww", "-o", "pid=,command="]).stdout.toString().split("\n").flatMap((line) => {
		const match = /^\s*(\d+)\s+(.*)$/.exec(line);
		return match && Number(match[1]) !== process.pid && match[2]!.includes(marker) ? [Number(match[1])] : [];
	});
}

/**
 * One world: its folders, the candidate engine clone (E2 + the candidate manifest's patches), a real Store, the Hub's bindings and the
 * fixture gateway. `startHost()` starts (or restarts, after `stopHost()`) the engine host; sessions and the session files survive.
 */
export async function startTerminalWorld(agentId: string, convId: string, options: { readonly model?: (body: Record<string, unknown>) => Response | Promise<Response>; readonly extraModels?: readonly string[];
	readonly candidateManifest?: string; readonly env?: Readonly<Record<string, string>>; readonly definition?: string | (() => string);
	/** Todo 16: the engine's thread tools use this host as their shared host (OMO_RPC_SOCKET); without it they find none. */
	readonly threadHost?: boolean;
	/** Todo 16: the fixture client offers moving its sessions (session_relocation) and answers the host's requests itself (send). */
	readonly relocation?: boolean } = {}) {
	// A short root: the engine's Unix socket path must stay under 104 bytes.
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t13-")));
	const dirs = { home: join(temp, "home"), agentDir: join(temp, "agent"), sessions: join(temp, "sessions"), ext: join(temp, "ext"), tmp: join(temp, "tmp"),
		runtime: join(temp, "runtime"), work: join(temp, "work"), outside: join(temp, "outside"), store: join(temp, "store") };
	for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true });
	const knowledge = join(dirs.runtime, "agents", agentId, "knowledge");
	for (const dir of [join(dirs.runtime, "secrets"), join(knowledge, "notes"), join(knowledge, "outputs"), join(knowledge, "source")]) mkdirSync(dir, { recursive: true });
	const token = `fixture-${randomUUID()}`;
	writeFileSync(join(dirs.runtime, "secrets/omo-ws-token"), token, { mode: 0o600 });
	writeFileSync(join(dirs.ext, "probe.mjs"), PROBE);
	writeFileSync(join(dirs.agentDir, "settings.json"), JSON.stringify({ snapshot: false, disabledBuiltinExtensions: ["mcp"],
		compaction: { speculativeEnabled: false, idleCompactionEnabled: false }, retry: { enabled: false } }));
	const servers: ReturnType<typeof Bun.serve>[] = [];
	let store: Store | undefined;
	let engineRoot = "";
	try {
		engineRoot = options.candidateManifest === undefined ? buildEngineClone(temp) : buildEngineClone(temp, undefined, undefined, options.candidateManifest);
		store = new Store(dirs.store);
	} catch (error) {
		store?.close();
		throw Object.assign(error as Error, { temp });
	}
	const bindings = new AgentToolBindings();
	// Read at every fetch, so a test can change the applied skills between session starts.
	const currentDefinition = () => definition(typeof options.definition === "function" ? options.definition() : options.definition);
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/api/profile") return Response.json({ nickname: "Fixture", agentName: "Fixture main" });
		if (AgentToolInternalApi.route(path)) return new AgentToolInternalApi({ store: store!, resolver: bindings.resolver, omoToken: token, changed: () => {}, policy: enginePolicy }).handle(request, true);
		if (request.headers.get("authorization") !== `Bearer ${token}`) return new Response("unauthorized", { status: 401 });
		if (path === `/internal/agent/${encodeURIComponent(agentId)}`) return Response.json(currentDefinition());
		return new Response("not found", { status: 404 });
	} });
	servers.push(gateway);
	const model = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const raw = Buffer.from(await request.arrayBuffer());
		const encoding = request.headers.get("content-encoding");
		const bytes = encoding === "gzip" ? gunzipSync(raw) : encoding === "zstd" ? zstdDecompressSync(raw) : raw;
		const body = JSON.parse(bytes.toString("utf8")) as Record<string, unknown>;
		return options.model?.(body) ?? responseEvents("openai-responses");
	} });
	servers.push(model);
	writeFileSync(join(dirs.agentDir, "models.json"), JSON.stringify({ providers: { openai: { baseUrl: `http://127.0.0.1:${model.port}/v1`, apiKey: "fixture-local-only",
		api: "openai-responses", models: [MODEL, ...(options.extraModels ?? []).map((id) => ({ ...MODEL, id }))] } } }));

	const events = new EventEmitter();
	const frames: Frame[] = [];
	let host: { proc: ReturnType<typeof Bun.spawn>; socket: Socket; failure: Promise<never>; drained: Promise<unknown>; socketPath: string } | undefined;
	let sequence = 0;

	const bounded = <T>(promise: Promise<T>, label: string): Promise<T> => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		return Promise.race([promise, ...(host ? [host.failure] : []), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`terminal_engine_timeout:${label}`)), TERMINAL_WAIT_MS); })])
			.finally(() => clearTimeout(timer));
	};
	/** Subscribe to the first frame matching `predicate`; call before the trigger. */
	function waitFrame(predicate: (frame: Frame) => boolean, label: string) {
		const seen = Promise.withResolvers<Frame>();
		const listener = (frame: Frame) => { if (predicate(frame)) seen.resolve(frame); };
		events.on("frame", listener);
		const promise = bounded(seen.promise, label).finally(() => events.off("frame", listener));
		void promise.catch(() => {});
		return { promise, cancel: () => events.off("frame", listener) };
	}
	async function command(type: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
		if (!host) throw new Error("terminal_engine_not_running");
		const id = `t13-${++sequence}`;
		const response = waitFrame((frame) => frame.type === "response" && frame.id === id, type);
		host.socket.write(`${JSON.stringify({ id, type, ...params })}\n`);
		const frame = await response.promise;
		if (frame.success !== true) throw new Error(`terminal_engine_command:${type}:${String(frame.error)}`);
		return frame.data === undefined || frame.data === null || typeof frame.data !== "object" ? {} : frame.data as Record<string, unknown>;
	}

	async function startHost(): Promise<void> {
		if (host) throw new Error("terminal_engine_already_running");
		const socketPath = join(temp, `s${randomUUID().slice(0, 4)}.sock`);
		const proc = Bun.spawn([process.execPath, join(engineRoot, "node_modules/omo-ai/bin/omo.js"), "--mode", "rpc", "--listen", `unix://${socketPath}`,
			"--session-dir", dirs.sessions, ...BRIDGE_EXTENSIONS.flatMap((path) => ["-e", path]), "-e", join(dirs.ext, "probe.mjs")], {
			cwd: temp, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: { PATH: process.env.PATH, HOME: dirs.home, TMPDIR: dirs.tmp, LANG: "en_US.UTF-8", DO_NOT_TRACK: "1", PI_RULES_DISABLED: "1",
				OMO_CODING_AGENT_DIR: dirs.agentDir, SENPI_CODING_AGENT_DIR: dirs.agentDir, OMO_OFFLINE: "1", SENPI_OFFLINE: "1",
				ZIGMINI_HOME: dirs.runtime, ZGW_WORK_URL: `http://127.0.0.1:${gateway.port}`, ZGW_OMO_BIN: join(engineRoot, "node_modules/.bin/omo"),
				// Bug 450: the bridge executor in this engine trashes each launch root through the tests' trash stand-in into this temp root.
				...testTrashEnv(join(temp, "trash")), ...(options.threadHost ? { OMO_RPC_SOCKET: socketPath } : {}), ...options.env },
		});
		const failure = Promise.withResolvers<never>();
		void failure.promise.catch(() => {});
		const ready = Promise.withResolvers<void>();
		let diagnostics = "";
		const drain = async (stream: ReadableStream<Uint8Array>) => {
			const decoder = new TextDecoder();
			for await (const chunk of stream) {
				diagnostics = (diagnostics + decoder.decode(chunk, { stream: true })).slice(-8192);
				if (diagnostics.includes(`rpc listening on unix://${socketPath}`)) ready.resolve();
			}
		};
		const drained = Promise.all([drain(proc.stdout as ReadableStream<Uint8Array>), drain(proc.stderr as ReadableStream<Uint8Array>)]);
		void proc.exited.then((code) => failure.reject(new Error(`terminal_engine_exit:${code}:${diagnostics.replaceAll(temp, "<world>")}`)));
		let timer: ReturnType<typeof setTimeout> | undefined;
		await Promise.race([ready.promise, failure.promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("terminal_engine_timeout:listening")), TERMINAL_WAIT_MS); })])
			.finally(() => clearTimeout(timer));
		const socket = await connectEngineSocket({ socketPath, binary: join(engineRoot, "node_modules/.bin/omo"), agentDir: dirs.agentDir });
		let pending = "";
		socket.on("data", (chunk) => {
			pending += chunk.toString();
			for (let newline = pending.indexOf("\n"); newline !== -1; newline = pending.indexOf("\n")) {
				const line = pending.slice(0, newline);
				pending = pending.slice(newline + 1);
				if (!line.startsWith("{")) continue;
				const frame = JSON.parse(line) as Frame;
				frames.push(frame);
				events.emit("frame", frame);
			}
		});
		host = { proc, socket, failure: failure.promise, drained, socketPath };
		// The Hub's handshake (src/omo/client.ts): extension events (zgw.agent_exec among them) reach the client only after this declaration.
		await command("set_client_info", { width: 100, capabilities: ["question", "extension_events", ...(options.relocation ? ["session_relocation"] : [])] });
	}
	/**
	 * Stop the host as a restart does: SIGTERM, then (bounded) SIGKILL of anything of this world's engine left. The session files and the
	 * terminal manifests stay.
	 */
	async function stopHost(): Promise<void> {
		const running = host;
		host = undefined;
		if (!running) return;
		running.socket.destroy();
		killPid(running.proc.pid, "SIGTERM");
		const exited = await Promise.race([running.proc.exited.then(() => true), new Promise<boolean>((done) => setTimeout(() => done(false), 10_000))]);
		if (!exited) killPid(running.proc.pid);
		await running.proc.exited;
		await running.drained;
		const leak = AbortSignal.timeout(5_000);
		for (let left = processesNaming(engineRoot); left.length > 0; left = processesNaming(engineRoot)) {
			if (leak.aborted) throw new Error(`terminal_engine_host_leak:${left.length}`);
			for (const pid of left) killPid(pid);
			await Bun.sleep(50);
		}
	}

	/** open_session of a registered agent's session in its knowledge folder (the Hub's trusted context), or of an ordinary session. */
	/** `beforeOpen` (todo 16 F14 race): runs after the Hub's identity choice and before the engine reads the open. */
	async function open(input: { readonly managed: boolean; readonly sessionPath?: string; readonly beforeOpen?: () => void }): Promise<string> {
		const sessionPath = input.sessionPath ?? join(dirs.sessions, `t13-${randomUUID()}.jsonl`);
		// Todo 16 (F14): a managed agent's new file gets the identity the Hub chose and recorded before the open (src/hub.ts openSession).
		const chosen = input.managed && !existsSync(sessionPath) ? claimAgentSessionIdentity(store!, conversationOf(sessionPath), sessionPath) : undefined;
		input.beforeOpen?.();
		const opened = await command("open_session", { cwd: input.managed ? knowledge : dirs.work, kind: "interactive", permissionPreset: "full-access", sessionPath,
			...(chosen === undefined ? {} : { durableSessionId: chosen }), ...(input.managed ? { context: managedAgentContext(agentId, convId) } : {}) });
		const sessionId = String(opened.sessionId);
		lastOpen.set(sessionId, sessionPath);
		await command("set_model", { sessionId, provider: "openai", modelId: MODEL.id });
		return sessionId;
	}
	/** Todo 16 (F1c): the path the latest open of each handle asked for (the Hub's own path, not the file of a live session the engine attached). */
	const lastOpen = new Map<string, string>();
	/** The fixture's conversation of a session file (the Hub keeps one session file per conversation, chosen when it creates it). */
	const conversationOf = (sessionFile: string) => `t16-conv:${sessionFile}`;
	/** The session's own durable id and file (its session manager), which the Hub's bind names. */
	const identity = async (sessionId: string) => {
		const found = await command("extension_request", { sessionId, name: "t13.identity", data: {} }) as { durableSessionId?: unknown; sessionFile?: unknown };
		if (typeof found.durableSessionId !== "string" || typeof found.sessionFile !== "string") throw new Error("terminal_fixture_identity_missing");
		return { durableSessionId: found.durableSessionId, sessionFile: found.sessionFile };
	};
	const sessionCommand = (sessionId: string) => (type: string, params: Record<string, unknown>) => command(type, { sessionId, ...params });
	/** The Hub's open of the managed session: a new incarnation's bind, the secret handed to agent-control, then the policy push with rebind. */
	/**
	 * `recorded` (todo 16 F1b, engine side): bind with this durable id, the gateway's record, instead of checking the file first; the engine's
	 * bind (agent-tool-permissions zgw.agent_tool_bind) must refuse it when the file's own id differs.
	 */
	async function bind(sessionId: string, recorded?: string): Promise<{ readonly binding: EngineBinding; readonly pushed: SessionPolicyOutcome }> {
		const found = await identity(sessionId);
		const sessionFile = found.sessionFile, durableSessionId = recorded ?? found.durableSessionId;
		// Todo 16 (F1b/F1c/F14): the Hub's identity admission before the bind (src/hub.ts ensureSession): the file must be the recorded one
		// with the recorded id; a refused file is closed and bound to nothing.
		const openedPath = lastOpen.get(sessionId) ?? sessionFile;
		const refusal = recorded === undefined ? admitAgentSessionIdentity(store!, conversationOf(openedPath), openedPath, durableSessionId) : null;
		if (refusal !== null) {
			await command("close_session", { sessionId });
			throw new Error(refusal);
		}
		const issued = bindings.bind({ role: "agent", agentId, convId, convEpoch: 1, lifecycleEpoch: store!.toolPermissions.policyGrants(agentId).view.lifecycleEpoch,
			sessionPath: sessionFile, durableSessionId }, () => true);
		await command("extension_request", { sessionId, name: "zgw.agent_tool_bind", data: { secret: issued.secret, identity: issued.identity } });
		const binding = engineBinding(issued.identity);
		const pushed = await pushSessionPolicy({ ledger: store!.toolPermissions, engine: engineCommands(boundEngineCommand(sessionCommand(sessionId), binding, { rebind: true, sequence: issued.sequence })) },
			{ agentId, durableSessionId });
		return { binding, pushed };
	}
	/** The Hub's push after an owner change of the agent's grants, on the session's current binding. */
	async function push(sessionId: string, binding: EngineBinding): Promise<SessionPolicyOutcome> {
		return pushSessionPolicy({ ledger: store!.toolPermissions, engine: engineCommands(boundEngineCommand(sessionCommand(sessionId), binding)) },
			{ agentId, durableSessionId: binding.durableSessionId });
	}
	/**
	 * Todo 16: the engine's own `omo thread <args> --json` CLI on this world (the operator's binding commands), with the host's environment and
	 * the running host as its thread host. Returns the parsed JSON result; throws on a non-zero exit.
	 */
	async function cli(args: readonly string[]): Promise<Record<string, unknown>> {
		if (!host) throw new Error("terminal_engine_not_running");
		const proc = Bun.spawn([process.execPath, join(engineRoot, "node_modules/omo-ai/bin/omo.js"), "thread", ...args, "--json"], {
			cwd: temp, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: { PATH: process.env.PATH, HOME: dirs.home, TMPDIR: dirs.tmp, LANG: "en_US.UTF-8", DO_NOT_TRACK: "1", OMO_CODING_AGENT_DIR: dirs.agentDir,
				SENPI_CODING_AGENT_DIR: dirs.agentDir, OMO_OFFLINE: "1", SENPI_OFFLINE: "1", OMO_RPC_SOCKET: host.socketPath },
		});
		const [code, out, err] = await bounded(Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]), `cli ${args[0]}`);
		if (code !== 0) throw new Error(`terminal_engine_cli:${args[0]}:${code}:${(out + err).replaceAll(temp, "<world>").slice(-600)}`);
		return JSON.parse(out) as Record<string, unknown>;
	}
	/** Todo 16: one raw frame to the host (a host_response to a request the host sent this client). */
	function send(frame: Frame): void {
		if (!host) throw new Error("terminal_engine_not_running");
		host.socket.write(`${JSON.stringify(frame)}\n`);
	}
	const exec = async (sessionId: string, name: string, args: Record<string, unknown>): Promise<Exec> =>
		await command("extension_request", { sessionId, name: "t13.exec", data: { name, args } }) as unknown as Exec;
	/** The owner's inbox allow of one held call per tool (the Store's real card and answer), as agent-tool-policy-gate.contract.test.ts grants. */
	/** `resources`: the scope the owner approves (todo 16: a relocation destination); none by default. */
	function grant(tools: readonly (readonly [string, readonly string[]])[], resources?: readonly string[]): void {
		for (const [toolName, operations] of tools) {
			const request = store!.createAgentToolRequest({ agentId, convId, originInputSeq: 1, originKind: "user", durableSessionId: "durable-t13",
				logicalCallId: `seed-${toolName}`, sourceToolCallId: `seed-${toolName}`, toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: toolName,
					registrationDigest: "d".repeat(64) }, operation: operations[0]!, args: { name: toolName }, scope: resources === undefined ? null : { resources: [...resources] } });
			store!.answerAgentToolDecision(request.decisionId, { expectedRevision: store!.getDecision(request.decisionId)!.revision, submissionId: randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
		}
	}
	function revoke(toolName: string): void {
		const row = store!.toolPermissions.grants(agentId).find((entry) => entry.state === "active" && entry.toolKey.originalName === toolName);
		if (!row) throw new Error(`terminal_fixture_no_grant:${toolName}`);
		store!.toolPermissions.revokeGrant(agentId, row.id, { operationId: randomUUID(), expectedRevision: row.revision }, OWNER);
	}

	/** Stops the host and the servers and closes the Store. The caller moves `temp` to the Trash. */
	async function dispose(): Promise<{ readonly processesLeft: number }> {
		const failures: unknown[] = [];
		try { await stopHost(); } catch (error) { failures.push(error); }
		for (const server of servers) server.stop(true);
		store?.close();
		const left = processesNaming(temp);
		for (const pid of left) killPid(pid);
		if (failures.length > 0) throw failures[0];
		return { processesLeft: left.length };
	}

	return { temp, dirs, knowledge, engineRoot, frames, get store() { return store!; }, startHost, stopHost, open, identity, bind, push, exec, grant, revoke, command, send, cli, waitFrame, dispose };
}
export type TerminalWorld = Awaited<ReturnType<typeof startTerminalWorld>>;
