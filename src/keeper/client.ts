import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { type Accepted, decoder, encode, type Exit, type Reply, type Request, type StartOptions } from "./protocol.ts";

/**
 * Bug 704: the engine's side of the command keeper. The engine patch finds this client at `globalThis[KEEPER]` and gives the handle
 * to pi-pty's TerminalSession as its backend, so output, screen, exit and stop work as with a command the engine started itself.
 */
export const KEEPER = Symbol.for("zgw.commandKeeper");
const HOST = join(import.meta.dir, "../../host/omo-bridge");
const READY_MS = 10_000;
/** A Unix socket path has room for 104 bytes on macOS. */
const SOCKET_PATH_MAX = 103;

/** What the session's terminal manifest keeps to attach again; the manifest is readable by its user only. */
export interface KeptRecord {
	readonly socket: string;
	readonly token: string;
}

/** The backend handle pi-pty's TerminalSession takes (TerminalSessionHandle). */
export interface KeptHandle {
	readonly pid?: number;
	readonly processGroupId?: number;
	write(data: string | Uint8Array): undefined;
	resize(cols: number, rows: number): undefined;
	kill(signal?: string): undefined;
	waitExit(): Promise<Exit>;
}

export interface KeptCommand {
	readonly record: KeptRecord;
	/** The parent process of the command. */
	readonly keeperPid?: number;
	readonly cols?: number;
	readonly rows?: number;
	handle(onData: (chunk: Buffer) => void): KeptHandle;
	/** Leaves the command running for the next engine; its exit is not reported here any more. */
	detach(): void;
}

/** The path a keeper listens on; a named pipe on Windows. */
export function keeperAddress(dir: string, id: string, platform: NodeJS.Platform = process.platform): string {
	return platform === "win32" ? `\\\\.\\pipe\\zgw-keeper-${id}` : join(dir, `${id}.sock`);
}

export class KeeperClient {
	private running: Promise<{ readonly socket: string; readonly secret: string }> | null = null;

	constructor(private readonly dir: string, private readonly launch: typeof launchKeeper = launchKeeper) {}

	/** Starts a command in this engine's keeper, which the first command starts. `pty` is the engine's pi-pty module. */
	async start(options: StartOptions, pty: string): Promise<KeptCommand> {
		const { socket, secret } = await (this.running ??= this.begin(pty));
		return command(socket, { op: "start", secret, options });
	}

	/**
	 * Attaches to a command an earlier engine left; null when it is gone. The engine opens the session after this (bug 747), so a keeper
	 * that accepts and never answers counts as gone after `limitMs`.
	 */
	async attach(record: KeptRecord, limitMs = READY_MS): Promise<KeptCommand | null> {
		return command(record.socket, { op: "attach", token: record.token }, limitMs).catch(() => null);
	}

	private async begin(pty: string): Promise<{ socket: string; secret: string }> {
		try {
			const socket = keeperAddress(this.dir, randomBytes(4).toString("hex"));
			const secret = randomBytes(32).toString("hex");
			if (Buffer.byteLength(socket) > SOCKET_PATH_MAX) throw new Error("keeper_socket_path_too_long");
			mkdirSync(this.dir, { recursive: true, mode: 0o700 });
			await this.launch(socket, secret, pty, this.dir);
			const { connection } = await greet(socket, { op: "hold", secret });
			// The next command starts a new keeper when this one is gone; its commands ended with it.
			connection.on("close", () => { this.running = null; });
			connection.unref();
			return { socket, secret };
		} catch (error) {
			this.running = null;
			throw error;
		}
	}
}

/**
 * What starts a keeper. A Mac runs it with four variables. On Windows a launcher starts it (command-keeper-launch.ts), which drops the
 * session's settings and keeps the system's variables; the working folder is the keepers' own, which no update removes.
 */
export function keeperProgram(socket: string, pty: string, dir: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env) {
	if (platform === "win32") return { args: [join(HOST, "command-keeper-launch.ts"), socket, pty, dir], cwd: dir, env };
	return { args: [join(HOST, "command-keeper.ts"), socket, pty], cwd: "/", env: { PATH: env.PATH, HOME: env.HOME, TMPDIR: env.TMPDIR, LANG: env.LANG } };
}

/**
 * A process of its own session, so launchd's stop of the bridge's process group does not reach it. Its arguments name the engine
 * folder: the cleanup keeps an engine folder that a running process names. The secret goes over stdin, never into the arguments.
 */
export async function launchKeeper(socket: string, secret: string, pty: string, dir: string, platform: NodeJS.Platform = process.platform): Promise<void> {
	const { args, cwd, env } = keeperProgram(socket, pty, dir, platform);
	const child = spawn(process.execPath, args, { detached: true, windowsHide: true, stdio: ["pipe", "pipe", "ignore"], cwd, env });
	const ready = Promise.withResolvers<void>();
	const timeout = setTimeout(() => ready.reject(new Error("keeper_not_ready")), READY_MS);
	child.on("error", ready.reject);
	const exited = (code: number | null) => ready.reject(new Error(`keeper_exited:${code}`));
	// The launcher ends before the keeper is ready; the keeper's own end closes the pipe it got.
	child.on("exit", (code) => { if (platform !== "win32" || code !== 0) exited(code); });
	if (platform === "win32") child.stdout.on("end", () => exited(null));
	child.stdout.on("data", () => ready.resolve());
	child.stdin.end(`${secret}\n`);
	try {
		await ready.promise;
	} finally {
		clearTimeout(timeout);
		child.stdout.destroy();
		child.unref();
	}
}

async function greet(path: string, request: Request, onReply: (reply: Reply, connection: Socket) => void = () => {}, limitMs?: number): Promise<{ connection: Socket; first: Accepted }> {
	const connection = connect(path);
	const answered = Promise.withResolvers<Accepted>();
	let first = true;
	connection.on("data", decoder<Reply>((reply) => {
		if (!first) return onReply(reply, connection);
		first = false;
		if ("ok" in reply && reply.ok) answered.resolve(reply);
		else answered.reject(new Error("ok" in reply ? reply.error : "keeper_protocol"));
	}));
	connection.on("error", answered.reject);
	connection.on("close", () => answered.reject(new Error("keeper_closed")));
	connection.write(encode(request));
	// Only an attach has a limit: a start that is given up may still have started, and the engine would run the command twice.
	const limit = limitMs === undefined ? undefined : setTimeout(() => connection.destroy(new Error("keeper_silent")), limitMs);
	try {
		return { connection, first: await answered.promise };
	} finally {
		clearTimeout(limit);
	}
}

async function command(path: string, request: Request, limitMs?: number): Promise<KeptCommand> {
	const waiting: Buffer[] = [];
	const exited = Promise.withResolvers<Exit>();
	let deliver = (chunk: Buffer): void => { waiting.push(chunk); };
	let detached = false;
	const { connection, first } = await greet(path, request, (reply, connection) => {
		if ("data" in reply) deliver(Buffer.from(reply.data, "base64"));
		else if ("exit" in reply && !detached) {
			exited.resolve(reply.exit);
			connection.write(encode({ op: "reaped" }));
		}
	}, limitMs);
	// The keeper ended without an exit: its terminals are gone, and the commands with them.
	connection.on("close", () => { if (!detached) exited.resolve({ exitCode: null, signal: null, error: { code: "keeper_lost", message: "The command keeper ended" } }); });
	const send = (message: Request): undefined => { if (!connection.destroyed) connection.write(encode(message)); };
	return {
		record: { socket: path, token: first.token! },
		keeperPid: first.keeper, cols: first.cols, rows: first.rows,
		handle(onData) {
			for (const chunk of waiting.splice(0)) onData(chunk);
			deliver = onData;
			return {
				pid: first.pid, processGroupId: first.processGroupId,
				write: (data) => send({ op: "write", data: Buffer.from(data as string).toString("base64") }),
				resize: (cols, rows) => send({ op: "resize", cols, rows }),
				kill: (signal = "SIGTERM") => send({ op: "kill", signal }),
				waitExit: () => exited.promise,
			};
		},
		detach() {
			detached = true;
			deliver = () => {};
			connection.end();
		},
	};
}
