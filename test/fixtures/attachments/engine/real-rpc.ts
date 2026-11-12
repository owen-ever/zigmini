import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { gunzipSync, zstdDecompressSync } from "node:zlib";
import { connectEngineSocket } from "../../../../src/engine/rpc-socket.ts";
import { engineRoot } from "./candidate-ready.ts";
import { attachment, cost, document, inputId, object, representation, responseEvents } from "./runtime.ts";

const here = new URL(".", import.meta.url).pathname;
export const documentParams = { message: "", clientInputId: inputId, documents: [document], attachments: [attachment] };
const fixtureModel = { id: "fixture-vision", name: "fixture", reasoning: false, input: ["text", "image"], contextWindow: 200000, maxTokens: 1024, cost };

// The launcher starts a daemonized host (own session, ppid 1, hashed socket) that outlives it. It keeps this run's unique fixture directory as its working directory, which identifies it exactly.
const hostSockets = new Map<number, { readonly marker: string; readonly root: string }>();
const killPid = (pid: number) => {
	try { process.kill(pid, "SIGKILL"); }
	catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error; }
};
const workingDirectoryOf = (pid: number) => Bun.spawnSync(["lsof", "-a", "-d", "cwd", "-p", String(pid), "-Fn"]).stdout.toString().split("\n").find(line => line.startsWith("n"))?.slice(1);
function hostTree(marker: string, root: string): number[] {
	const rows = Bun.spawnSync(["ps", "-axww", "-o", "pid=,ppid=,command="]).stdout.toString().split("\n").flatMap(line => {
		const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
		return match ? [{ pid: Number(match[1]), ppid: Number(match[2]), command: match[3] ?? "" }] : [];
	});
	const found = new Set(rows.filter(row => row.command.includes(root) && row.pid !== process.pid && workingDirectoryOf(row.pid) === marker).map(row => row.pid));
	for (let grew = true; grew;) {
		grew = false;
		for (const row of rows) if (found.has(row.ppid) && !found.has(row.pid)) { found.add(row.pid); grew = true; }
	}
	return [...found];
}
const reapHost = (pid: number, marker: string, root: string) => { killPid(pid); for (const target of hostTree(marker, root)) killPid(target); };
let reapInstalled = false;
function installReap(): void {
	if (reapInstalled) return;
	reapInstalled = true;
	process.on("exit", () => { for (const [pid, host] of hostSockets) reapHost(pid, host.marker, host.root); });
	for (const [signal, code] of [["SIGALRM", 142], ["SIGTERM", 143], ["SIGINT", 130], ["SIGHUP", 129]] as const) {
		process.on(signal, () => process.exit(code));
	}
}

export interface RealRpcFixture {
	readonly payloads: Record<string, unknown>[];
	command(type: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
	prompt(params: Record<string, unknown>): Promise<void>;
	setStatus(status: "ready" | "attachment_revoked" | "attachment_unavailable"): void;
	resolutions(): Record<string, unknown>[];
	second(): string;
	transcript(): string;
}

export async function withRealRpcHost(run: (fixture: RealRpcFixture) => Promise<void>,
	options: { readonly root?: string; readonly extensions?: readonly string[]; readonly env?: Readonly<Record<string, string>> } = {}): Promise<void> {
	const realHome = process.env.HOME;
	if (!realHome) throw new Error("fixture_home_missing");
	const root = options.root ?? process.env.ATTACHMENT_ENGINE_ROOT ?? engineRoot;
	const temp = mkdtempSync(join(tmpdir(), "attachment-rpc-"));
	const agentDir = join(temp, "agent");
	const sessions = join(temp, "sessions");
	for (const directory of [agentDir, sessions, join(temp, "home"), join(temp, "memory")]) mkdirSync(directory);
	const payloads: Record<string, unknown>[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const raw = Buffer.from(await request.arrayBuffer());
		const encoding = request.headers.get("content-encoding");
		const bytes = encoding === "gzip" ? gunzipSync(raw) : encoding === "zstd" ? zstdDecompressSync(raw) : raw;
		payloads.push(object(JSON.parse(bytes.toString("utf8"))));
		return responseEvents("openai-responses");
	} });
	const baseUrl = `http://127.0.0.1:${server.port}/v1`;
	const provider = { baseUrl, apiKey: "fixture-local-only", api: "openai-responses", models: [fixtureModel] };
	writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { openai: provider, "local-pages": provider } }));
	writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ snapshot: false, disabledBuiltinExtensions: ["mcp"],
		compaction: { speculativeEnabled: false, idleCompactionEnabled: false }, retry: { enabled: false } }));
	const setStatus = (status: string) => writeFileSync(join(temp, "state.json"), JSON.stringify({ status,
		replies: Object.fromEntries(["native-document", "pages", "ocr"].map(mode => [mode, representation(mode)])) }));
	setStatus("ready");
	const socketPath = join(temp, "rpc.sock");
	const extensions = options.extensions ?? [join(here, "resolver-extension.ts")];
	const proc = Bun.spawn([process.execPath, join(root, "node_modules/omo-ai/bin/omo.js"), "--mode", "rpc", "--listen", `unix://${socketPath}`,
		"--session-dir", sessions, ...extensions.flatMap(extension => ["-e", extension])], {
		cwd: temp, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: { PATH: process.env.PATH, HOME: join(temp, "home"), TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8", DO_NOT_TRACK: "1",
			OMO_CODING_AGENT_DIR: agentDir, SENPI_CODING_AGENT_DIR: agentDir, OMO_MEMORY_HOME: join(temp, "memory"),
			OMO_OFFLINE: "1", SENPI_OFFLINE: "1", ATTACHMENT_RPC_FIXTURE_DIR: temp, ...options.env },
	});
	installReap();
	const marker = realpathSync(temp);
	hostSockets.set(proc.pid, { marker, root });
	const signal = AbortSignal.timeout(60_000);
	const failure = Promise.withResolvers<never>();
	void failure.promise.catch(() => {});
	signal.addEventListener("abort", () => failure.reject(new Error("real_rpc_timeout")), { once: true });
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
	void proc.exited.then(code => failure.reject(new Error(`real_rpc_exit:${code}:${diagnostics.replaceAll(temp, "<fixture>").replaceAll(realHome, "~")}`)));
	const events = new EventEmitter();
	let socket: Awaited<ReturnType<typeof connectEngineSocket>> | undefined;
	let sequence = 0;
	const until = async (predicate: (event: Record<string, unknown>) => boolean) => {
		const seen = Promise.withResolvers<Record<string, unknown>>();
		const listener = (event: Record<string, unknown>) => { if (predicate(event)) seen.resolve(event); };
		events.on("frame", listener);
		return { done: Promise.race([seen.promise, failure.promise]), stop: () => events.off("frame", listener) };
	};
	let sessionId: string | undefined;
	const command: RealRpcFixture["command"] = async (type, params = {}) => {
		if (!socket) throw new Error("real_rpc_socket_missing");
		const id = `real-rpc-${++sequence}`;
		const response = await until(event => event.type === "response" && event.id === id);
		try {
			socket.write(`${JSON.stringify({ id, type, ...(sessionId ? { sessionId } : {}), ...params })}\n`);
			const event = await response.done;
			if (event.success !== true) throw new Error(`real_rpc_command:${type}:${String(event.error)}`);
			return event.data === undefined ? {} : object(event.data);
		} finally { response.stop(); }
	};
	try {
		await Promise.race([ready.promise, failure.promise]);
		socket = await connectEngineSocket({ socketPath, binary: join(root, "node_modules/.bin/omo"), agentDir });
		let pending = "";
		socket.on("data", chunk => {
			pending += chunk.toString();
			for (let newline = pending.indexOf("\n"); newline !== -1; newline = pending.indexOf("\n")) {
				const line = pending.slice(0, newline);
				pending = pending.slice(newline + 1);
				if (line) events.emit("frame", object(JSON.parse(line)));
			}
		});
		const opened = await command("open_session", { cwd: temp });
		sessionId = String(opened.sessionId);
		await command("set_model", { provider: "openai", modelId: fixtureModel.id });
		await run({ payloads, command, setStatus,
			async prompt(params) {
				const end = await until(event => event.type === "agent_end");
				try {
					await command("prompt", params);
					await end.done;
				} finally { end.stop(); }
			},
			resolutions: () => readFileSync(join(temp, "resolutions.ndjson"), "utf8").trim().split("\n").map(line => object(JSON.parse(line))),
			second: () => existsSync(join(temp, "second.txt")) ? readFileSync(join(temp, "second.txt"), "utf8").trim() : "",
			transcript: () => readdirSync(temp, { recursive: true, encoding: "utf8" }).filter(name => name.endsWith(".jsonl"))
				.map(name => readFileSync(join(temp, name), "utf8")).join("\n"),
		});
	} finally {
		socket?.destroy();
		reapHost(proc.pid, marker, root);
		await proc.exited;
		const leak = AbortSignal.timeout(5_000);
		while (hostTree(marker, root).length > 0) {
			if (leak.aborted) throw new Error("real_rpc_host_leak");
			await Bun.sleep(50);
		}
		hostSockets.delete(proc.pid);
		await drained;
		await server.stop(true);
		const destination = join(realHome, ".Trash", `${basename(temp)}-${crypto.randomUUID()}`);
		console.log("T5_OWNED_CLEANUP", JSON.stringify({ source: basename(temp), destination: destination.replace(realHome, "~"), action: "move_to_trash" }));
		renameSync(temp, destination);
	}
}
