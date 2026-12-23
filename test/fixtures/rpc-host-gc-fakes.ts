import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Fake OMO RPC host daemon pairs for the bug 62 tests. Every process runs a script inside a temp directory, so its command
// line names that directory and never a real install; the cleanup kills only PIDs this rig started. Each fake also exits on
// its own after LIFETIME_MS, so a crashed test run cannot leave one behind.

const LIFETIME_MS = 120_000;
const SENPI = "node_modules/@code-yeongyu/senpi/dist";

const HOST = `import net from "node:net";
import { spawn } from "node:child_process";
import { join } from "node:path";
setTimeout(() => process.exit(0), ${LIFETIME_MS});
const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
const internal = arg("--internal");
const child = spawn(process.execPath, [join(import.meta.dir, "..", "..", "cli-main.js"), "--mode", "rpc", "--multi-session", "--listen", internal], { stdio: ["ignore", "pipe", "ignore"] });
child.on("exit", () => process.exit(0));
process.on("SIGTERM", () => {
	if (process.argv.includes("--orphan-child")) process.exit(0);
	child.kill("SIGTERM");
	setTimeout(() => process.exit(0), 3000);
});
let buffer = "";
child.stdout.on("data", (data) => {
	buffer += data;
	if (!buffer.includes("READY")) return;
	child.stdout.removeAllListeners("data");
	const link = net.createConnection(internal, () => {
		const work = arg("--work");
		net.createServer((client) => {
			client.on("error", () => {});
			client.write("hi\\n");
			// The two reads the cleanup makes: which sessions the host has, and what each one does. Without observe the engine would count the
			// question as a client, and without include_workers it does not name the session of a child task.
			client.on("data", (data) => {
				for (const line of String(data).split("\\n").filter(Boolean)) {
					const { id, type, observe, include_workers } = JSON.parse(line);
					const answer = type === "list_sessions" ? { sessions: include_workers ? [{ sessionId: "rpc-1" }] : [] } : { isStreaming: work === "turn", isCompacting: work === "compaction" };
					if (work !== "silent" && observe) client.write(JSON.stringify({ id, type: "response", success: true, data: answer }) + "\\n");
				}
			});
		})
			.listen(arg("--socket"), () => process.stdout.write("READY " + process.pid + " " + child.pid + "\\n"));
	});
	link.on("error", () => {});
});
`;

const CHILD = `import net from "node:net";
setTimeout(() => process.exit(0), ${LIFETIME_MS});
process.on("SIGTERM", () => process.exit(0));
net.createServer((socket) => socket.on("error", () => {}))
	.listen(process.argv[process.argv.indexOf("--listen") + 1], () => process.stdout.write("READY\\n"));
`;

// Spawns the host detached and exits once the host is ready, so the host is reparented to PID 1 like a real daemon.
const LAUNCHER = `import { spawn } from "node:child_process";
const [script, socket, internal, ...extra] = process.argv.slice(2);
const host = spawn(process.execPath, [script, "--socket", socket, "--internal", internal, ...extra], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
setTimeout(() => process.exit(2), 15000);
host.on("exit", (code) => { process.stdout.write("EXIT " + code + "\\n"); process.exit(1); });
let buffer = "";
host.stdout.on("data", (data) => {
	buffer += data;
	if (!buffer.includes("\\n")) return;
	process.stdout.write(buffer.split("\\n")[0] + "\\n");
	process.exit(0);
});
`;

const CLIENT = `import net from "node:net";
setTimeout(() => process.exit(0), ${LIFETIME_MS});
const socket = net.createConnection(process.argv[2]);
socket.once("data", () => process.stdout.write("CONNECTED\\n"));
socket.on("error", () => process.exit(1));
`;

export interface FakePair { readonly host: number; readonly child: number; readonly socket: string }

async function firstLine(stream: ReadableStream<Uint8Array>, timeoutMs: number): Promise<string> {
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	let text = "";
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`fake_timeout:${text}`)), timeoutMs); });
	try {
		while (!text.includes("\n")) {
			const { done, value } = await Promise.race([reader.read(), timeout]);
			if (done) break;
			text += decoder.decode(value);
		}
		return text.split("\n")[0]!;
	} finally {
		clearTimeout(timer);
		reader.releaseLock();
	}
}

export class FakeRig {
	// Real path: the fake host builds its child's path from import.meta.dir, which Bun resolves (/var -> /private/var on macOS).
	readonly dir = realpathSync(mkdtempSync(join(tmpdir(), "zgwgc-")));
	readonly home = join(this.dir, "home");
	readonly omoRoot = join(this.home, "omo");
	private readonly pids = new Set<number>();
	private sockets = 0;

	constructor(current: string) {
		mkdirSync(this.omoRoot, { recursive: true });
		symlinkSync(current, join(this.omoRoot, "current"));
		writeFileSync(join(this.dir, "launcher.js"), LAUNCHER);
		writeFileSync(join(this.dir, "client.js"), CLIENT);
	}

	/**
	 * With orphanChild the fake host exits on SIGTERM without stopping its child, like a supervisor that died mid-shutdown.
	 * `work` is what its session does; a silent host accepts connections and never answers.
	 */
	async startPair(installRoot: string, version: string, orphanChild = false, work: "idle" | "turn" | "compaction" | "silent" = "idle"): Promise<FakePair> {
		const dist = join(installRoot, version, SENPI);
		const hostScript = join(dist, "modes/rpc/host-lifecycle.js");
		mkdirSync(dirname(hostScript), { recursive: true });
		writeFileSync(hostScript, HOST);
		mkdirSync(join(installRoot, version, "node_modules/.bin"), { recursive: true });
		writeFileSync(join(installRoot, version, "node_modules/.bin/omo"), "");
		writeFileSync(join(dist, "cli-main.js"), CHILD);
		const n = this.sockets++;
		const socket = join(this.dir, `p${n}.sock`);
		const launcher = Bun.spawn([process.execPath, join(this.dir, "launcher.js"), hostScript, socket, join(this.dir, `i${n}.sock`), "--work", work, ...(orphanChild ? ["--orphan-child"] : [])], { stdout: "pipe", stderr: "ignore" });
		const line = await firstLine(launcher.stdout, 15_000);
		await launcher.exited;
		const match = /^READY (\d+) (\d+)$/.exec(line);
		if (match === null) throw new Error(`fake_pair_failed:${line}`);
		const pair = { host: Number(match[1]), child: Number(match[2]), socket };
		this.pids.add(pair.host);
		this.pids.add(pair.child);
		return pair;
	}

	async connectClient(socket: string): Promise<number> {
		const client = Bun.spawn([process.execPath, join(this.dir, "client.js"), socket], { stdout: "pipe", stderr: "ignore" });
		this.pids.add(client.pid);
		const line = await firstLine(client.stdout, 10_000);
		if (line !== "CONNECTED") throw new Error(`fake_client_failed:${line}`);
		return client.pid;
	}

	startIdle(): number {
		const idle = Bun.spawn([process.execPath, "-e", `setTimeout(() => process.exit(0), ${LIFETIME_MS})`], { stdout: "ignore", stderr: "ignore" });
		this.pids.add(idle.pid);
		return idle.pid;
	}

	/** Bug 239: async, so guards that run together are not blocked behind one synchronous child. */
	async runGc(script: string, mode: "list" | "stop", ...flags: readonly string[]): Promise<{ readonly exitCode: number; readonly out: string }> {
		const child = Bun.spawn([process.execPath, script, mode, "--wait-ms", "5000", ...flags], { env: { ...process.env, ZGW_HOME: this.home, ZIGMINI_HOME: this.home }, stdout: "pipe", stderr: "pipe" });
		const [out, err, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		return { exitCode, out: out + err };
	}

	cleanup(): void {
		for (const pid of this.pids) {
			try {
				process.kill(pid, "SIGKILL");
			} catch {
				// Already gone.
			}
		}
		rmSync(this.dir, { recursive: true, force: true });
	}
}

export function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

export function psLine(pid: number): string {
	return Bun.spawnSync(["ps", "-ww", "-o", "pid=,ppid=,rss=,etime=,command=", "-p", String(pid)]).stdout.toString();
}

export function parentOf(pid: number): number {
	return Number(Bun.spawnSync(["ps", "-o", "ppid=", "-p", String(pid)]).stdout.toString().trim());
}
