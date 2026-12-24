/**
 * Agent isolation todo 11: a real engine (omo-ai/bin/omo.js --mode rpc --listen, as the production bridge starts it) for the memory and
 * onboarding identity contracts. The OMO plugin's memory and onboarding components only load in a real engine, never in the in-process
 * fixture. Every session is opened with the trusted open_session context the Hub sends (role, agent, memory root), and a probe extension
 * calls the engine's own registered tools through executeTool, so each call takes the real registration and dispatch.
 *
 * The world is synthetic: an isolated HOME holds a seeded "operator" coding-agent history (~/.claude/projects) and the engine's shared
 * memory root (OMO_MEMORY_HOME) stands for the operator's personal memory store; each registered agent has its own knowledge folder and
 * memory root under <runtime>/agents/<id>. The model is a local scripted OpenAI-responses server; no paid model is called. The host
 * daemonizes, so it is reaped by its working directory (this world's unique temp folder), never by name.
 */
import { EventEmitter } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { gunzipSync, zstdDecompressSync } from "node:zlib";
import type { Socket } from "node:net";
import { connectEngineSocket } from "../../src/engine/rpc-socket.ts";
import { responseEvents } from "./attachments/engine/runtime.ts";

export const MEMORY_WAIT_MS = 60_000;
/** Synthetic markers only; the operator's real corpus is never an input. */
export const MARK = { a: "AGENT_A_ONLY", b: "AGENT_B_SECRET", operatorMemory: "OPERATOR_MEMORY_ONLY", operatorHistory: "OPERATOR_HISTORY_ONLY" } as const;
const MODEL = { id: "fixture-memory", name: "fixture", reasoning: false, input: ["text"], contextWindow: 200000, maxTokens: 1024,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
/** A second id on the same local server that no session selects: an OMO category set to it makes that category's requests attributable. */
export const QUICK_MODEL = "fixture-quick";

const PROBE = `
export default function (pi) {
	pi.rpc.handle("t11.exec", async (data) => {
		try {
			const result = await pi.executeTool(data.name, data.args, { activateInactiveTool: true });
			return { outcome: "ran", isError: result?.isError === true, text: JSON.stringify(result?.content ?? null).slice(0, 8000) };
		} catch (error) {
			const code = typeof error?.code === "string" ? error.code : null;
			const before = ["blocked", "unknown_tool", "inactive_tool", "invalid_params"];
			return { outcome: before.includes(code) ? code : "threw", code, isError: true, text: String(error?.message ?? error).slice(0, 8000) };
		}
	});
	pi.rpc.handle("t11.tools", () => (pi.getAllTools?.() ?? []).map((tool) => tool.name));
	// agent-control is not loaded here; the policy push's exposure step only needs an answer (as in agent-tool-policy-gate.contract.test.ts).
	pi.rpc.handle("zgw.agent_tool_tools", () => ({ exposed: true }));
}
`;

export interface Exec { readonly outcome: string; readonly isError: boolean; readonly text: string; readonly code?: string | null }

/** The memory identity the engine derives from an explicit name (omo.js JN): its safe slug and the first 8 hex of its SHA-256. */
export function explicitIdentity(name: string): string {
	return `${name}-${createHash("sha256").update(name, "utf8").digest("hex").slice(0, 8)}`;
}

/** The folders of one world. `temp` is the caller's own temp folder; nothing outside it is written. */
export function memoryWorld(temp: string) {
	const root = realpathSync(temp);
	const world = {
		temp: root, home: join(root, "home"), shared: join(root, "shared-memory"), agents: join(root, "runtime", "agents"), agentDir: join(root, "engine-agent"),
		sessions: join(root, "sessions"), project: join(root, "operator-project"), ext: join(root, "ext"),
		knowledge: (id: string) => join(world.agents, id, "knowledge"), memoryRoot: (id: string) => join(world.agents, id, "memory"),
	};
	for (const dir of [world.home, world.shared, world.agentDir, world.sessions, world.project, world.ext, world.knowledge("agent-a"), world.knowledge("agent-b")])
		mkdirSync(dir, { recursive: true });
	// A coding-agent session of the operator (Claude Code layout: <home>/.claude/projects/<dir>/<id>.jsonl) in the operator's project.
	const transcripts = join(world.home, ".claude", "projects", "-operator-project");
	mkdirSync(transcripts, { recursive: true });
	const at = new Date().toISOString();
	writeFileSync(join(transcripts, "operator-session.jsonl"), [
		{ type: "user", cwd: world.project, sessionId: "operator-session", timestamp: at, message: { role: "user", content: `${MARK.operatorHistory} plan the release` } },
		{ type: "assistant", cwd: world.project, sessionId: "operator-session", timestamp: at, message: { role: "assistant", model: "fixture", content: [{ type: "text", text: "done" }] } },
	].map((line) => JSON.stringify(line)).join("\n") + "\n");
	writeFileSync(join(world.ext, "probe.mjs"), PROBE);
	writeFileSync(join(world.agentDir, "settings.json"), JSON.stringify({ snapshot: false, disabledBuiltinExtensions: ["mcp"],
		compaction: { speculativeEnabled: false, idleCompactionEnabled: false }, retry: { enabled: false } }));
	return world;
}
export type MemoryWorld = ReturnType<typeof memoryWorld>;

/** The trusted open_session context of a registered agent, as the Hub sends it (src/hub.ts openSession); `memoryRoot: null` leaves it out. */
export function agentContext(world: MemoryWorld, id: string, memoryRoot: string | null = world.memoryRoot(id)): Record<string, string> {
	return { zgw_conv: `conv-${id}`, zgw_role: "agent", zgw_agent: id, ...(memoryRoot === null ? {} : { zgw_memory_root: memoryRoot }) };
}

/** A regular file's bytes, or null for anything else, including a lock file the engine removed while the folder was listed. */
function regularBytes(path: string): Buffer | null {
	try { return statSync(path).isFile() ? readFileSync(path) : null; } catch (error) {
		if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
		throw error;
	}
}

/** The regular files below `dir` outside .git folders (relative, sorted); none when it does not exist. */
export function filesBelow(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return (readdirSync(dir, { recursive: true, encoding: "utf8" }) as string[])
		.filter((name) => !name.split("/").includes(".git") && regularBytes(join(dir, name)) !== null).sort();
}

/** True when a regular file below `dir` (.git objects included, so only uncompressed text matches) contains `text`. */
export function textBelow(dir: string, text: string): boolean {
	if (!existsSync(dir)) return false;
	return (readdirSync(dir, { recursive: true, encoding: "utf8" }) as string[]).some((name) => regularBytes(join(dir, name))?.includes(text) === true);
}

/** The OMO memory facts run's files below `dir` (queue entries and run folders), run ids masked. */
export function factsPaths(dir: string): string[] {
	return [...new Set(filesBelow(dir).filter((path) => /(^|\/)facts/.test(path)).map((path) => path.replace(/facts-[0-9a-f]+-\d+/g, "facts-<run>")))];
}

/** The OMO facts persona's heading, present in every facts-run model request. */
const FACTS_PERSONA = "# Facts extractor";
const FACTS_TURNS = 30;

/** The OMO background memory personas, by a line present in every model request of that persona. */
export const PERSONA = { facts: FACTS_PERSONA, reflection: "You are a reflection subagent", dream: "You are a dream subagent", kibitzer: "# Kibitzer" } as const;
export type Persona = keyof typeof PERSONA;
export interface PersonaRequest { readonly persona: Persona; readonly model: unknown; readonly text: string }

/**
 * Records every background persona request of `engine` from now on. waitFor resolves with the first recorded or later request that
 * matches, bounded by `timeoutMs` (exact signal, no polling). A reserved reflection or dream run starts when the host is idle, so its
 * request can lag the reservation.
 */
export function personaRequests(engine: MemoryEngine) {
	const seen: PersonaRequest[] = [];
	const waiters = new Set<{ readonly match: (request: PersonaRequest) => boolean; readonly resolve: (request: PersonaRequest) => void }>();
	const push = engine.payloads.push.bind(engine.payloads);
	engine.payloads.push = (...items: Record<string, unknown>[]) => {
		for (const item of items) {
			const text = JSON.stringify(item);
			const persona = (Object.keys(PERSONA) as Persona[]).find((name) => text.includes(PERSONA[name]));
			if (persona === undefined) continue;
			const request = { persona, model: item.model, text };
			seen.push(request);
			for (const waiter of waiters) if (waiter.match(request)) waiter.resolve(request);
		}
		return push(...items);
	};
	return {
		seen,
		async waitFor(label: string, match: (request: PersonaRequest) => boolean, timeoutMs = MEMORY_WAIT_MS): Promise<PersonaRequest> {
			const found = seen.find(match);
			if (found) return found;
			const arrived = Promise.withResolvers<PersonaRequest>();
			const waiter = { match, resolve: arrived.resolve };
			waiters.add(waiter);
			let timer: ReturnType<typeof setTimeout> | undefined;
			try {
				return await Promise.race([arrived.promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`persona_request_timeout:${label}`)), timeoutMs); })]);
			} finally { clearTimeout(timer); waiters.delete(waiter); }
		},
	};
}

/**
 * Records every facts-run model request of `engine` from now on. driveUntil runs turns (at most FACTS_TURNS) until a facts request that
 * carries `marker` arrives, then waits for it (bounded by MEMORY_WAIT_MS) and returns the number of turns it took.
 */
export function factsRequests(engine: MemoryEngine) {
	const seen: string[] = [];
	const waiters = new Map<string, () => void>();
	const push = engine.payloads.push.bind(engine.payloads);
	engine.payloads.push = (...items: Record<string, unknown>[]) => {
		for (const item of items) {
			const text = JSON.stringify(item);
			if (!text.includes(FACTS_PERSONA)) continue;
			seen.push(text);
			for (const [marker, resolve] of waiters) if (text.includes(marker)) resolve();
		}
		return push(...items);
	};
	return {
		seen,
		async driveUntil(marker: string, turn: (index: number) => Promise<void>): Promise<number> {
			const arrived = Promise.withResolvers<void>();
			let done = seen.some((text) => text.includes(marker));
			waiters.set(marker, () => { done = true; arrived.resolve(); });
			try {
				let turns = 0;
				for (; turns < FACTS_TURNS && !done; turns++) await turn(turns);
				if (done) return turns;
				let timer: ReturnType<typeof setTimeout> | undefined;
				await Promise.race([arrived.promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`facts_request_timeout:${marker}`)), MEMORY_WAIT_MS); })])
					.finally(() => clearTimeout(timer));
				return turns;
			} finally { waiters.delete(marker); }
		},
	};
}

const killPid = (pid: number) => {
	try { process.kill(pid, "SIGKILL"); } catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error; }
};
const cwdOf = (pid: number) => Bun.spawnSync(["lsof", "-a", "-d", "cwd", "-p", String(pid), "-Fn"]).stdout.toString().split("\n").find((line) => line.startsWith("n"))?.slice(1);
/**
 * The processes of this world's engine host and their descendants: started in its temp folder, or running the world's engine clone
 * (`engineRoot`, a path only this world uses), wherever their working folder is.
 */
export function hostTree(world: MemoryWorld, engineRoot?: string): number[] {
	const rows = Bun.spawnSync(["ps", "-axww", "-o", "pid=,ppid=,command="]).stdout.toString().split("\n").flatMap((line) => {
		const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
		return match ? [{ pid: Number(match[1]), ppid: Number(match[2]), command: match[3] ?? "" }] : [];
	});
	const found = new Set(rows.filter((row) => row.pid !== process.pid && ((engineRoot !== undefined && row.command.includes(engineRoot)) ||
		(row.command.includes(world.temp) && cwdOf(row.pid) === world.temp))).map((row) => row.pid));
	for (let grew = true; grew;) {
		grew = false;
		for (const row of rows) if (found.has(row.ppid) && !found.has(row.pid)) { found.add(row.pid); grew = true; }
	}
	return [...found];
}

export interface MemoryEngine {
		readonly payloads: Record<string, unknown>[];
	open(input: { readonly cwd: string; readonly context?: Record<string, string>; readonly sessionPath?: string }): Promise<string>;
	exec(sessionId: string, name: string, args: Record<string, unknown>): Promise<Exec>;
	tools(sessionId: string): Promise<string[]>;
	/** One user turn; resolves at that session's agent_end. */
	prompt(sessionId: string, text: string): Promise<void>;
	/**
	 * An extension slash command; resolves with the text of the first notice of that session matching `notice`, or with
	 * `error: <message>` when the command's handler threw (the engine's extension_error frame for that command).
	 */
	slash(sessionId: string, text: string, notice: RegExp): Promise<string>;
	command(type: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
	stop(): Promise<void>;
}

/**
 * The engine's PATH. On macOS /usr/bin/git is an xcrun trampoline that looks up the developer git on every call (about 9 ms, against 6 ms
 * through a shell exec and 3 ms direct), and the engine seeds each memory repository with about 90 git commands. When that trampoline is
 * the PATH's git, the world gets a `git` that execs the developer git: the same binary, so git's exec path and templates stay its own.
 */
function enginePath(world: MemoryWorld): string | undefined {
	const path = process.env.PATH;
	if (process.platform !== "darwin" || path === undefined || Bun.which("git", { PATH: path }) !== "/usr/bin/git") return path;
	const real = Bun.spawnSync(["/usr/bin/xcrun", "--find", "git"]).stdout.toString().trim();
	if (!real.startsWith("/")) return path;
	const bin = join(world.temp, "bin");
	mkdirSync(bin, { recursive: true });
	writeFileSync(join(bin, "git"), `#!/bin/sh\nexec '${real}' "$@"\n`, { mode: 0o755 });
	return `${bin}:${path}`;
}

/** Starts the engine of `engineRoot` (a patched clone) for `world`. stop() kills the whole host tree and waits for it. */
export async function startMemoryEngine(world: MemoryWorld, engineRoot: string): Promise<MemoryEngine> {
	const payloads: Record<string, unknown>[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const raw = Buffer.from(await request.arrayBuffer());
		const encoding = request.headers.get("content-encoding");
		const bytes = encoding === "gzip" ? gunzipSync(raw) : encoding === "zstd" ? zstdDecompressSync(raw) : raw;
		payloads.push(JSON.parse(bytes.toString("utf8")) as Record<string, unknown>);
		return responseEvents("openai-responses");
	} });
	const provider = { baseUrl: `http://127.0.0.1:${server.port}/v1`, apiKey: "fixture-local-only", api: "openai-responses", models: [MODEL, { ...MODEL, id: QUICK_MODEL }] };
	writeFileSync(join(world.agentDir, "models.json"), JSON.stringify({ providers: { openai: provider } }));
	// Inside the world folder, so it goes with the world even when a mutant run is killed; a short name keeps the path under the
	// engine's 103-byte Unix socket limit.
	const socketPath = join(world.temp, `s${randomUUID().slice(0, 4)}.sock`);
	const proc = Bun.spawn([process.execPath, join(engineRoot, "node_modules/omo-ai/bin/omo.js"), "--mode", "rpc", "--listen", `unix://${socketPath}`,
		"--session-dir", world.sessions, "-e", join(world.ext, "probe.mjs")], {
		cwd: world.temp, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: { PATH: enginePath(world), HOME: world.home, TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8", DO_NOT_TRACK: "1",
			OMO_CODING_AGENT_DIR: world.agentDir, SENPI_CODING_AGENT_DIR: world.agentDir, OMO_MEMORY_HOME: world.shared, OMO_OFFLINE: "1", SENPI_OFFLINE: "1" },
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
	const drained = Promise.all([drain(proc.stdout), drain(proc.stderr)]);
	void proc.exited.then((code) => failure.reject(new Error(`memory_engine_exit:${code}:${diagnostics.replaceAll(world.temp, "<world>")}`)));
	const events = new EventEmitter();
	let socket: Socket | undefined;
	let sequence = 0;
	const bounded = <T>(promise: Promise<T>, label: string): Promise<T> => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		return Promise.race([promise, failure.promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`memory_engine_timeout:${label}`)), MEMORY_WAIT_MS); })])
			.finally(() => clearTimeout(timer));
	};
	const until = (predicate: (event: Record<string, unknown>) => boolean) => {
		const seen = Promise.withResolvers<Record<string, unknown>>();
		const listener = (event: Record<string, unknown>) => { if (predicate(event)) seen.resolve(event); };
		events.on("frame", listener);
		return { done: seen.promise, stop: () => events.off("frame", listener) };
	};
	const command: MemoryEngine["command"] = async (type, params = {}) => {
		if (!socket) throw new Error("memory_engine_socket_missing");
		const id = `t11-${++sequence}`;
		const response = until((event) => event.type === "response" && event.id === id);
		try {
			socket.write(`${JSON.stringify({ id, type, ...params })}\n`);
			const event = await bounded(response.done, type);
			if (event.success !== true) throw new Error(`memory_engine_command:${type}:${String(event.error)}`);
			return event.data === undefined || event.data === null || typeof event.data !== "object" ? {} : event.data as Record<string, unknown>;
		} finally { response.stop(); }
	};
	const stop = async () => {
		socket?.destroy();
		killPid(proc.pid);
		for (const pid of hostTree(world, engineRoot)) killPid(pid);
		await proc.exited;
		await drained;
		await server.stop(true);
		// The daemonized host and its workers are not children of this process, so their exit cannot be awaited; wait (bounded) until
		// none is left, so nothing writes into the world after the caller moves it to the Trash.
		const leak = AbortSignal.timeout(5_000);
		for (let left = hostTree(world, engineRoot); left.length > 0; left = hostTree(world, engineRoot)) {
			if (leak.aborted) throw new Error(`memory_engine_host_leak:${left.length}`);
			for (const pid of left) killPid(pid);
			await Bun.sleep(50);
		}
	};
	try {
		await bounded(ready.promise, "listening");
		socket = await connectEngineSocket({ socketPath, binary: join(engineRoot, "node_modules/.bin/omo"), agentDir: world.agentDir });
		let pending = "";
		socket.on("data", (chunk) => {
			pending += chunk.toString();
			for (let newline = pending.indexOf("\n"); newline !== -1; newline = pending.indexOf("\n")) {
				const line = pending.slice(0, newline);
				pending = pending.slice(newline + 1);
				if (line.startsWith("{")) events.emit("frame", JSON.parse(line) as Record<string, unknown>);
			}
		});
	} catch (error) {
		await stop();
		throw error;
	}
	return {
		payloads, command, stop,
		async open(input) {
			const opened = await command("open_session", { cwd: input.cwd, kind: "interactive", permissionPreset: "full-access",
				sessionPath: input.sessionPath ?? join(world.sessions, `t11-${randomUUID()}.jsonl`), ...(input.context ? { context: input.context } : {}) });
			const sessionId = String(opened.sessionId);
			await command("set_model", { sessionId, provider: "openai", modelId: MODEL.id });
			return sessionId;
		},
		exec: async (sessionId, name, args) => await command("extension_request", { sessionId, name: "t11.exec", data: { name, args } }) as unknown as Exec,
		tools: async (sessionId) => (await command("extension_request", { sessionId, name: "t11.tools", data: {} })) as unknown as string[],
		// agent_settled comes once the extensions finished their work after the turn (memory queues its facts there; our settle-order patch).
		// From 5.1.188 on a prompt sent earlier no longer waits for that work (senpi#4420).
		async prompt(sessionId, text) {
			const end = until((event) => event.type === "agent_settled" && (event.sessionId === undefined || event.sessionId === sessionId));
			try {
				await command("prompt", { sessionId, message: text });
				await bounded(end.done, "agent_settled");
			} finally { end.stop(); }
		},
		async slash(sessionId, text, notice) {
			const name = text.slice(1).split(" ")[0];
			const ours = (event: Record<string, unknown>) => event.sessionId === undefined || event.sessionId === sessionId;
			const shown = until((event) => ours(event) && ((event.type === "extension_ui_request" && event.method === "notify" && notice.test(String(event.message)))
				|| (event.type === "extension_error" && event.extensionPath === `command:${name}`)));
			try {
				await command("prompt", { sessionId, message: text });
				const event = await bounded(shown.done, `notice:${text}`);
				return event.type === "extension_error" ? `error: ${String(event.error)}` : String(event.message);
			} finally { shown.stop(); }
		},
	};
}

export const shownPath = (world: MemoryWorld, path: string) => `<world>/${relative(world.temp, path)}`;
