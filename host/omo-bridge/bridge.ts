import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import type { ServerWebSocket, Socket, Subprocess } from "bun";

const home = process.env.ZGW_HOME ?? join(process.env.HOME ?? ".", ".zigmini-gateway");
const agentDir = process.env.ZGW_OMO_AGENT_DIR ?? join(process.env.HOME ?? ".", ".omo", "agent");
const sessionDir = process.env.ZGW_OMO_SESSION_DIR ?? join(home, "omo-agent", "sessions");
const socketPath = process.env.ZGW_OMO_SOCKET ?? join(home, "run", "omo-rpc.sock");
const tokenFile = process.env.ZGW_OMO_TOKEN_FILE ?? join(home, "secrets", "omo-ws-token");
const port = Number(process.env.ZGW_OMO_PORT ?? 18990);
// stop.sh / doctor.sh 가 이 파일의 PID만 골라 끕니다 (이름 매칭 pkill 은 bridge.ts 를 연 편집기까지 죽임).
const pidFile = join(home, "run", "omo-bridge.pid");

for (const dir of [sessionDir, dirname(socketPath), dirname(tokenFile), dirname(pidFile)]) {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
}
writeFileSync(pidFile, `${process.pid}\n`);
if (!existsSync(tokenFile)) writeFileSync(tokenFile, randomBytes(32).toString("hex"), { mode: 0o600 });
const token = readFileSync(tokenFile, "utf8").trim();

// The gateway runs its own pinned omo (installed by ./check-omo.sh --accept into <home>/omo/<version>, with
// <home>/omo/current pointing at the verified one), so a global `omo update` cannot change it underneath.
// ZGW_OMO_BIN overrides (contract tests point it at a candidate); with no pin yet, the omo on PATH is used.
const pinnedBin = join(home, "omo", "current", "node_modules", ".bin", "omo");
const omoBin = process.env.ZGW_OMO_BIN || (existsSync(pinnedBin) ? pinnedBin : "omo");
const omoPath =
	omoBin === "omo" ? process.env.PATH : [dirname(omoBin), join(dirname(omoBin), "..", "omo-ai", "node_modules", ".bin"), process.env.PATH].join(":");
console.log(`omo bridge: using ${omoBin}`);

let shuttingDown = false;
let restartDelayMs = 1000;

function spawnOmo(): Subprocess {
	if (existsSync(socketPath)) rmSync(socketPath);
	const child = Bun.spawn([omoBin, "--mode", "rpc", "--listen", `unix://${socketPath}`, "--session-dir", sessionDir, "-e", join(import.meta.dir, "model-control.ts"), "-e", join(import.meta.dir, "task-control.ts")], {
		cwd: process.env.HOME ?? home,
		env: { ...process.env, PATH: omoPath, OMO_CODING_AGENT_DIR: agentDir, SENPI_CODING_AGENT_DIR: agentDir },
		stdout: "inherit",
		stderr: "inherit",
	});
	const startedAt = Date.now();
	void child.exited.then(async (code) => {
		if (shuttingDown) return;
		if (Date.now() - startedAt > 60_000) restartDelayMs = 1000;
		console.error(`omo rpc host exited with ${code}; restarting in ${restartDelayMs}ms`);
		await Bun.sleep(restartDelayMs);
		restartDelayMs = Math.min(restartDelayMs * 2, 60_000);
		if (!shuttingDown) omo = spawnOmo();
	});
	return child;
}

async function waitForSocket(child: Subprocess): Promise<void> {
	for (let i = 0; i < 600; i++) {
		if (existsSync(socketPath)) return;
		if (child.exitCode !== null) throw new Error(`omo rpc host exited with ${child.exitCode}`);
		await Bun.sleep(100);
	}
	throw new Error("omo rpc socket did not appear within 60s");
}

let omo = spawnOmo();
await waitForSocket(omo);

type Link = { upstream: Socket<undefined> | null; pending: string[]; out: Uint8Array[]; buffer: string; decoder: TextDecoder };

const encoder = new TextEncoder();

// Bun's Socket.write writes only what fits in the socket buffer (8 KB for macOS unix sockets) and returns that count.
// The rest must be queued and written on drain; otherwise a long line (a pasted text, a session handoff) is cut, omo
// cannot parse it, and the next command glued to the cut-off tail is lost too.
function flush(link: Link): void {
	const upstream = link.upstream;
	if (!upstream) return;
	while (link.out.length > 0) {
		const chunk = link.out[0] as Uint8Array;
		const written = Math.max(upstream.write(chunk), 0);
		if (written < chunk.length) {
			link.out[0] = chunk.subarray(written);
			return;
		}
		link.out.shift();
	}
}

function forward(link: Link, line: string): void {
	link.out.push(encoder.encode(`${line}\n`));
	flush(link);
}

const server = Bun.serve<Link>({
	port,
	hostname: "127.0.0.1",
	fetch(req, srv) {
		if (req.headers.get("authorization") !== `Bearer ${token}`) return new Response("unauthorized", { status: 401 });
		if (req.headers.get("origin")) return new Response("forbidden", { status: 403 });
		return srv.upgrade(req, { data: { upstream: null, pending: [], out: [], buffer: "", decoder: new TextDecoder() } })
			? undefined
			: new Response("upgrade required", { status: 426 });
	},
	websocket: {
		async open(ws: ServerWebSocket<Link>) {
			try {
				ws.data.upstream = await Bun.connect({
					unix: socketPath,
					socket: {
						data(_s, chunk) {
							ws.data.buffer += ws.data.decoder.decode(chunk, { stream: true });
							let at = ws.data.buffer.indexOf("\n");
							while (at >= 0) {
								const line = ws.data.buffer.slice(0, at).replace(/\r$/, "");
								ws.data.buffer = ws.data.buffer.slice(at + 1);
								if (line) ws.send(line);
								at = ws.data.buffer.indexOf("\n");
							}
						},
						drain() {
							flush(ws.data);
						},
						close() {
							ws.close(1011, "omo disconnected");
						},
						error() {
							ws.close(1011, "omo error");
						},
					},
				});
				for (const line of ws.data.pending.splice(0)) forward(ws.data, line);
			} catch {
				ws.close(1011, "omo unavailable");
			}
		},
		message(ws: ServerWebSocket<Link>, message) {
			let line = String(message).replace(/\n/g, "");
			try {
				const request: unknown = JSON.parse(line);
				// Multi-session RPC ignores --session-dir when open_session omits a path.
				// Supply one here so implicit opens cannot write into the shared CLI sessions.
				if (typeof request === "object" && request !== null && "type" in request && request.type === "open_session") {
					const context = "context" in request ? request.context : undefined;
					// Hub's existing registered conversation scope is the main role. Do this before runtime creation,
					// never pretend that reattaching changes an already-live extension's role.
					const mainContext = typeof context === "object" && context !== null && "zgw_conv" in context && !("zgw_role" in context)
						? { ...context, zgw_role: "main" } : context;
					line = JSON.stringify({ ...request, ...("sessionPath" in request ? {} : { sessionPath: join(sessionDir, `zgw-${randomUUID()}.jsonl`) }),
						...(mainContext === undefined ? {} : { context: mainContext }) });
				}
			} catch (error) {
				// Let omo return its normal protocol error for malformed JSON.
				if (!(error instanceof SyntaxError)) throw error;
			}
			if (ws.data.upstream) forward(ws.data, line);
			else ws.data.pending.push(line);
		},
		close(ws: ServerWebSocket<Link>) {
			ws.data.upstream?.end();
		},
	},
});

console.log(`omo bridge: ws://127.0.0.1:${port} -> ${socketPath} (agent dir ${agentDir})`);

function shutdown(): void {
	shuttingDown = true;
	server.stop(true);
	omo.kill();
	if (existsSync(pidFile) && readFileSync(pidFile, "utf8").trim() === String(process.pid)) rmSync(pidFile);
	process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
