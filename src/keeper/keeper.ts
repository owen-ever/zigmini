import { randomBytes, timingSafeEqual } from "node:crypto";
import type { Socket } from "node:net";
import type { HeldCommand } from "../runtime/windows-command.ts";
import { decoder, encode, type Exit, type Reply, type Request, type StartOptions } from "./protocol.ts";

/**
 * Bug 704: the command keeper owns the pseudo-terminals of one engine's shell commands, so a command goes on when an update ends that
 * engine. The next engine attaches with the command's token, gets the output it kept and the output that follows, and the exit.
 * A command nobody attaches to for ORPHAN_MS is stopped: its work was cancelled, or its engine never came back.
 */
export interface PtySession {
	readonly pid?: number;
	readonly processGroupId?: number;
	start(): unknown;
	onData(handler: (chunk: Uint8Array) => void): unknown;
	waitExit(): Promise<Exit>;
	write(data: string | Uint8Array): unknown;
	resize(cols: number, rows: number): unknown;
	kill(signal: string): unknown;
}

export interface KeeperDeps {
	readonly secret: string;
	readonly open: (options: StartOptions) => PtySession;
	/** The keeper has no command and no connection left. */
	readonly onIdle: () => void;
	/** Bug 833, Windows only: holds the programs of a command that is about to start, so a stop reaches those without a console too. */
	readonly hold?: () => HeldCommand;
	readonly after?: (ms: number, run: () => void) => () => void;
}

export const ORPHAN_MS = 15 * 60_000;
/** A stopped command gets this long after SIGTERM. */
export const STOP_GRACE_MS = 5000;
/**
 * On Windows a stop closes the console; the programs of the command get this long to clean up and leave, a heavy command to write how it
 * ended. The engine sends SIGKILL 5 seconds after its SIGTERM.
 */
export const LEAVE_MS = 2000;
/** Output kept for the next attach; the engine's own buffer holds one million characters. */
export const KEPT_BYTES = 2_000_000;

interface Kept {
	readonly token: string;
	readonly session: PtySession;
	readonly held: HeldCommand | undefined;
	/** A stop of the held programs; null while the command may still end by itself. */
	ending: Promise<void> | null;
	/** Resolves when `exit` is set. */
	readonly over: ReturnType<typeof Promise.withResolvers<void>>;
	readonly output: Uint8Array[];
	bytes: number;
	size: { readonly cols: number; readonly rows: number };
	exit: Exit | null;
	client: Socket | null;
	disarm: () => void;
}

const timer = (ms: number, run: () => void) => {
	const id = setTimeout(run, ms);
	return () => clearTimeout(id);
};

export class CommandKeeper {
	private readonly commands = new Map<string, Kept>();
	private readonly connections = new Set<Socket>();

	constructor(private readonly deps: KeeperDeps) {}

	get size(): number {
		return this.commands.size;
	}

	connect(socket: Socket): void {
		this.connections.add(socket);
		let command: Kept | undefined;
		let greeted = false;
		socket.on("data", decoder<Request>((request) => {
			if (command !== undefined) return this.act(command, request);
			if (greeted) return;
			greeted = true;
			command = this.greet(socket, request);
		}));
		socket.on("error", () => socket.destroy());
		socket.on("close", () => {
			this.connections.delete(socket);
			if (command?.client === socket && this.commands.has(command.token)) this.leave(command);
			this.checkIdle();
		});
	}

	/** Ends every command (`zigmini stop`); resolves when they are gone. */
	async stop(): Promise<void> {
		await Promise.all([...this.commands.values()].map((command) => this.end(command)));
	}

	private greet(socket: Socket, request: Request): Kept | undefined {
		if (request.op === "attach") return this.attach(socket, request.token);
		if ((request.op !== "hold" && request.op !== "start") || !this.trusted(request.secret)) return this.refuse(socket, "refused");
		if (request.op === "hold") {
			this.send(socket, { ok: true });
			return;
		}
		return this.start(socket, request.options);
	}

	private trusted(secret: unknown): boolean {
		const given = Buffer.from(String(secret)), own = Buffer.from(this.deps.secret);
		return given.length === own.length && timingSafeEqual(given, own);
	}

	private start(socket: Socket, options: StartOptions): Kept | undefined {
		const session = this.deps.open(options);
		const held = this.deps.hold?.();
		const command: Kept = { token: randomBytes(32).toString("hex"), session, held, ending: null, over: Promise.withResolvers(), output: [], bytes: 0, size: { cols: options.cols, rows: options.rows }, exit: null, client: socket, disarm: () => {} };
		session.onData((chunk) => {
			if (command.client !== null) this.send(command.client, { data: Buffer.from(chunk).toString("base64") });
			this.keep(command, chunk);
		});
		try {
			session.start();
			// In the same step as the start: what the command starts from here on is held as well.
			held?.take(session.pid!);
		} catch (error) {
			void held?.end(0);
			return this.refuse(socket, error instanceof Error ? error.message : String(error));
		}
		this.commands.set(command.token, command);
		this.send(socket, greeting(command));
		void session.waitExit().then((exit) => {
			const over = () => {
				command.exit = exit;
				if (command.client !== null) this.send(command.client, { exit });
				command.over.resolve();
			};
			// The time limit ends the shell inside the terminal, without a kill() from here.
			if (exit.timedOut === true) command.ending = held?.end(LEAVE_MS) ?? null;
			if (command.ending !== null) return void command.ending.then(over);
			held?.release();
			over();
		});
		return command;
	}

	/** Every signal ends a Windows command: there it closes the console. */
	private kill(command: Kept, signal: string): void {
		command.session.kill(signal);
		command.ending = command.held?.end(signal === "SIGKILL" ? 0 : LEAVE_MS) ?? null;
	}

	private attach(socket: Socket, token: unknown): Kept | undefined {
		const command = typeof token === "string" ? this.commands.get(token) : undefined;
		if (command === undefined) return this.refuse(socket, "unknown_command");
		command.disarm();
		// The next engine can come before the end of the previous connection arrived; the token says who owns the command.
		const previous = command.client;
		command.client = socket;
		previous?.destroy();
		this.send(socket, greeting(command));
		for (const chunk of command.output) this.send(socket, { data: Buffer.from(chunk).toString("base64") });
		if (command.exit !== null) this.send(socket, { exit: command.exit });
		return command;
	}

	private act(command: Kept, request: Request): void {
		if (request.op === "reaped") {
			this.commands.delete(command.token);
			command.client?.end();
		} else if (command.exit !== null) return;
		else if (request.op === "write") command.session.write(Buffer.from(request.data, "base64"));
		else if (request.op === "resize") {
			command.size = { cols: request.cols, rows: request.rows };
			command.session.resize(request.cols, request.rows);
		}
		else if (request.op === "kill") this.kill(command, request.signal);
	}

	private keep(command: Kept, chunk: Uint8Array): void {
		command.output.push(Uint8Array.from(chunk));
		command.bytes += chunk.length;
		while (command.bytes > KEPT_BYTES && command.output.length > 1) command.bytes -= command.output.shift()!.length;
	}

	private leave(command: Kept): void {
		command.client = null;
		command.disarm = this.after(ORPHAN_MS, () => {
			void this.end(command).then(() => {
				this.commands.delete(command.token);
				this.checkIdle();
			});
		});
	}

	/** Resolves when the command is gone. */
	private async end(command: Kept): Promise<void> {
		if (command.exit !== null) return;
		this.kill(command, "SIGTERM");
		const disarm = this.after(STOP_GRACE_MS, () => this.kill(command, "SIGKILL"));
		await command.over.promise;
		disarm();
	}

	private refuse(socket: Socket, error: string): undefined {
		this.send(socket, { ok: false, error });
		socket.end();
	}

	private send(socket: Socket, reply: Reply): void {
		if (!socket.destroyed) socket.write(encode(reply));
	}

	private after(ms: number, run: () => void): () => void {
		return (this.deps.after ?? timer)(ms, run);
	}

	private checkIdle(): void {
		if (this.commands.size === 0 && this.connections.size === 0) this.deps.onIdle();
	}
}

function greeting({ token, session, size }: Kept): Reply {
	return { ok: true, token, keeper: process.pid, ...size, ...(session.pid === undefined ? {} : { pid: session.pid }), ...(session.processGroupId === undefined ? {} : { processGroupId: session.processGroupId }) };
}
