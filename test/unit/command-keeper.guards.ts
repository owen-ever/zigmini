import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ClientModule from "../../src/keeper/client.ts";
import type * as KeeperModule from "../../src/keeper/keeper.ts";
import type * as ProtocolModule from "../../src/keeper/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 704 guard tests of the command keeper: who may start and open a command, what the next engine gets, and when a command ends.
// Real sockets, a fake terminal and a hand-driven clock; test/contract/update-command-keeper runs it with the engine.

export interface Modules { readonly keeper: typeof KeeperModule; readonly client: typeof ClientModule; readonly protocol: typeof ProtocolModule }

const START = { command: "/bin/sh", args: ["-c", "x"], cwd: "/", cols: 80, rows: 24 };

class FakePty {
	readonly calls: string[] = [];
	readonly pid = 41;
	readonly processGroupId = 41;
	private readonly gone = Promise.withResolvers<ProtocolModule.Exit>();
	private readonly listeners: ((chunk: Uint8Array) => void)[] = [];
	private readonly waits: { text: string; resolve: () => void }[] = [];
	constructor(readonly options: ProtocolModule.StartOptions, private readonly fails = false) {}
	start() { if (this.fails) throw new Error("no such shell"); }
	onData(handler: (chunk: Uint8Array) => void) { this.listeners.push(handler); }
	waitExit() { return this.gone.promise; }
	write(data: string | Uint8Array) { this.called(`write ${Buffer.from(data as Uint8Array).toString()}`); }
	resize(cols: number, rows: number) { this.called(`resize ${cols}x${rows}`); }
	kill(signal: string) { this.called(`kill ${signal}`); }
	print(text: string) { for (const listener of this.listeners) listener(Buffer.from(text)); }
	exit(exitCode: number, more: ProtocolModule.Exit = {}) { this.gone.resolve({ exitCode, ...more }); }
	/** Resolves when the terminal got `text`; the order over the socket makes this the signal that every earlier message arrived. */
	got(text: string): Promise<void> {
		if (this.calls.includes(text)) return Promise.resolve();
		return new Promise((resolve) => { this.waits.push({ text, resolve }); });
	}
	private called(text: string) {
		this.calls.push(text);
		for (const wait of this.waits) if (wait.text === text) wait.resolve();
	}
}

/** What Windows holds of one command: `calls` in their order, and the end of its programs by hand. */
class FakeHold {
	readonly calls: string[] = ["open"];
	readonly gone = Promise.withResolvers<void>();
	take(pid: number) { this.calls.push(`take ${pid}`); }
	end(graceMs: number) { this.calls.push(`end ${graceMs}`); return this.gone.promise; }
	release() { this.calls.push("release"); }
}

interface Box {
	readonly ptys: FakePty[];
	/** One per command on Windows. */
	readonly holds: FakeHold[];
	readonly keeper: KeeperModule.CommandKeeper;
	readonly client: ClientModule.KeeperClient;
	readonly launched: string[];
	readonly secret: () => string;
	readonly socket: () => string;
	readonly timers: { ms: number; run: () => void; off: boolean }[];
	/** How many times the keeper said that it may end. */
	readonly idle: () => number;
}

/** A keeper on a real socket, and the engine's client of it. */
async function box(m: Modules, run: (b: Box) => Promise<void>, over: { fails?: boolean; launchFails?: number; windows?: boolean } = {}): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-keeper-"));
	const ptys: FakePty[] = [], holds: FakeHold[] = [], launched: string[] = [], timers: Box["timers"] = [];
	const servers: Server[] = [];
	let idle = 0, failures = over.launchFails ?? 0, own = "", path = "";
	let keeper!: KeeperModule.CommandKeeper;
	const client = new m.client.KeeperClient(dir, async (socket, secret, pty) => {
		launched.push(pty);
		own = secret;
		path = socket;
		if (failures-- > 0) throw new Error("no keeper");
		keeper = new m.keeper.CommandKeeper({ secret, onIdle: () => { idle++; },
			open: (options) => { const pty = new FakePty(options, over.fails); ptys.push(pty); return pty; },
			...(over.windows ? { hold: () => { const hold = new FakeHold(); holds.push(hold); return hold; } } : {}),
			after: (ms, call) => { const timer = { ms, run: call, off: false }; timers.push(timer); return () => { timer.off = true; }; } });
		const server = createServer((connection) => keeper.connect(connection));
		servers.push(server);
		await new Promise<void>((resolve) => { server.listen(socket, resolve); });
	});
	try {
		await run({ ptys, holds, client, launched, timers, secret: () => own, socket: () => path, idle: () => idle, get keeper() { return keeper; } });
	} finally {
		for (const each of servers) each.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Collects a command's output; `until` resolves when it ends with `text`. */
function reader() {
	let text = "";
	const waits: { text: string; resolve: () => void }[] = [];
	return {
		onData: (chunk: Uint8Array) => {
			text += Buffer.from(chunk).toString();
			for (const wait of waits) if (text.endsWith(wait.text)) wait.resolve();
		},
		text: () => text,
		until: (end: string) => text.endsWith(end) ? Promise.resolve() : new Promise<void>((resolve) => { waits.push({ text: end, resolve }); }),
	};
}

/** The first reply to one raw request. */
const ask = (path: string, line: string) => new Promise<string>((resolve, reject) => {
	const socket = connect(path, () => socket.write(line));
	let text = "";
	socket.on("data", (chunk) => {
		text += chunk;
		if (text.includes("\n")) { socket.destroy(); resolve(text.split("\n")[0]!); }
	});
	socket.on("error", reject);
	socket.on("close", () => resolve(text));
});

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "704 a kept command takes input, size and signals, and gives its output and its exit", run: (m) => box(m, async (b) => {
		const kept = await b.client.start(START, "/engine/pty.js");
		const pty = b.ptys[0]!;
		deepStrictEqual([b.launched, pty.options], [["/engine/pty.js"], START]);
		pty.print("early ");
		const out = reader();
		const handle = kept.handle(out.onData);
		deepStrictEqual([kept.keeperPid, handle.pid, handle.processGroupId, kept.cols, kept.rows], [process.pid, 41, 41, 80, 24]);
		pty.print("late");
		await out.until("early late");
		handle.write("typed");
		handle.resize(100, 30);
		handle.kill("SIGINT");
		handle.kill();
		await pty.got("kill SIGTERM");
		deepStrictEqual(pty.calls, ["write typed", "resize 100x30", "kill SIGINT", "kill SIGTERM"]);
		strictEqual(b.keeper.size, 1);
		pty.exit(7);
		deepStrictEqual(await handle.waitExit(), { exitCode: 7 });
		await holds(b, 0);
		strictEqual(b.idle(), 0, "the engine still holds the keeper");
		await b.client.start(START, "/engine/pty.js");
		strictEqual(b.launched.length, 1, "one keeper serves the engine");
	}) },
	{ name: "704 the next engine gets the kept output, the output that follows and the exit, and the old engine's end changes nothing", run: (m) => box(m, async (b) => {
		const first = await b.client.start(START, "p");
		const pty = b.ptys[0]!, before = reader(), after = reader(), third = reader();
		first.handle(before.onData);
		pty.print("one ");
		await before.until("one ");
		// The next engine attaches before the end of the old connection arrived.
		const second = (await b.client.attach(first.record))!;
		const handle = second.handle(after.onData);
		pty.print("two");
		await after.until("one two");
		strictEqual(before.text(), "one ");
		deepStrictEqual(second.record, first.record);
		handle.resize(100, 30);
		handle.write("mine");
		await pty.got("write mine");
		first.detach();
		// It ends at the very moment its engine leaves: the exit that went to that engine is not lost for the next one.
		second.detach();
		pty.print(" three");
		pty.exit(3);
		await pty.waitExit();
		strictEqual(b.keeper.size, 1);
		const last = (await b.client.attach(first.record))!;
		deepStrictEqual([last.cols, last.rows], [100, 30]);
		const end = last.handle(third.onData);
		deepStrictEqual([await end.waitExit(), third.text()], [{ exitCode: 3 }, "one two three"]);
		await holds(b, 0);
		strictEqual(await b.client.attach(first.record), null, "a finished command is gone");
	}) },
	{ name: "704 only the secret starts a command and only its token opens it", run: (m) => box(m, async (b) => {
		const kept = await b.client.start(START, "p");
		const { socket, token } = kept.record;
		ok(/^[0-9a-f]{64}$/.test(token), token);
		for (const request of [{ op: "start", options: START }, { op: "start", secret: "0".repeat(64), options: START }, { op: "hold", secret: "" }, { op: "list" }, { op: "write", data: "eA==" }]) {
			deepStrictEqual(JSON.parse(await ask(socket, `${JSON.stringify(request)}\n`)), { ok: false, error: "refused" }, JSON.stringify(request));
		}
		for (const wrong of [undefined, "", "bash_1", "41", token.slice(1), { token }]) {
			deepStrictEqual(JSON.parse(await ask(socket, `${JSON.stringify({ op: "attach", token: wrong })}\n`)), { ok: false, error: "unknown_command" }, String(wrong));
		}
		// One connection makes one request: what follows a refusal or a hold on the same connection starts nothing.
		const start = JSON.stringify({ op: "start", secret: b.secret(), options: START });
		for (const [request, taken] of [[{ op: "start", options: START }, false], [{ op: "attach", token: "" }, false], [{ op: "hold", secret: b.secret() }, true]] as const) {
			strictEqual(JSON.parse(await ask(socket, `${JSON.stringify(request)}\n${start}\n`)).ok, taken);
		}
		strictEqual(JSON.parse(await ask(socket, `not a message\n${JSON.stringify({ op: "attach", token })}\n`)).ok, true, "a line that is no message is skipped");
		deepStrictEqual([b.ptys.length, b.ptys[0]!.calls], [1, []]);
		strictEqual(await b.client.attach({ socket: `${socket}x`, token }), null);
	}) },
	{ name: "704 a command that nobody opens again is stopped after 15 minutes, and one that is opened is not", run: (m) => box(m, async (b) => {
		const left = await b.client.start(START, "p");
		const pty = b.ptys[0]!;
		left.detach();
		const again = (await b.client.attach(left.record))!;
		const out = reader();
		again.handle(out.onData);
		for (const timer of b.timers) ok(timer.off, "an opened command has no end set");
		again.detach();
		// The kept output of the next attach proves that the keeper saw the end of the one before.
		const probe = (await b.client.attach(left.record))!;
		probe.handle(reader().onData);
		probe.detach();
		const orphan = await armed(b, m.keeper.ORPHAN_MS);
		strictEqual(m.keeper.ORPHAN_MS, 900_000);
		orphan.run();
		deepStrictEqual(pty.calls, ["kill SIGTERM"]);
		const grace = b.timers.at(-1)!;
		deepStrictEqual([grace.ms, grace.off], [m.keeper.STOP_GRACE_MS, false]);
		grace.run();
		deepStrictEqual([pty.calls, b.keeper.size], [["kill SIGTERM", "kill SIGKILL"], 1]);
		await gone(b, 1);
		strictEqual(b.idle(), 0, "the keeper waits for the end of its command");
		pty.exit(137);
		await holds(b, 0);
	}) },
	{ name: "704 a stop of the keeper ends every command and waits for it", run: (m) => box(m, async (b) => {
		await b.client.start(START, "p");
		await b.client.start(START, "p");
		let stopped = false;
		const stop = b.keeper.stop().then(() => { stopped = true; });
		deepStrictEqual(b.ptys.map((pty) => pty.calls), [["kill SIGTERM"], ["kill SIGTERM"]]);
		b.ptys[0]!.exit(0);
		await Promise.resolve();
		strictEqual(stopped, false);
		b.ptys[1]!.exit(0);
		await stop;
		await Promise.resolve();
		for (const timer of b.timers) ok(timer.off, "a command that ended needs no SIGKILL");
	}) },
	{ name: "704 the keeper ends with its last command and its last engine, and the engine then starts another one", run: (m) => box(m, async (b) => {
		const kept = await b.client.start(START, "p");
		const lone = await b.client.start(START, "p");
		const handle = kept.handle(() => {});
		b.ptys[0]!.exit(0);
		await handle.waitExit();
		lone.detach();
		const orphan = await armed(b, m.keeper.ORPHAN_MS);
		drop(b);
		await gone(b);
		strictEqual(b.idle(), 0, "a command still runs");
		b.ptys[1]!.exit(0);
		await b.ptys[1]!.waitExit();
		strictEqual(b.keeper.size, 1, "its exit waits for the next engine");
		orphan.run();
		await holds(b, 0);
		deepStrictEqual([b.ptys[1]!.calls, b.idle()], [[], 1]);
		while ((b.client as unknown as { running: unknown }).running !== null) await turn();
		await b.client.start(START, "p");
		strictEqual(b.launched.length, 2);
	}) },
	{ name: "704 a keeper without commands ends with its engine", run: (m) => box(m, async (b) => {
		const kept = await b.client.start(START, "p");
		const handle = kept.handle(() => {});
		b.ptys[0]!.exit(0);
		await handle.waitExit();
		await holds(b, 0);
		drop(b);
		await gone(b);
		ok(b.idle() > 0);
	}) },
	{ name: "704 the kept output is bounded and keeps the newest", run: (m) => box(m, async (b) => {
		const kept = await b.client.start(START, "p");
		kept.detach();
		const part = "x".repeat(m.keeper.KEPT_BYTES / 2);
		for (const text of [`first${part}`, part, `${"y".repeat(10)}`]) b.ptys[0]!.print(text);
		b.ptys[0]!.print("end");
		const out = reader();
		(await b.client.attach(kept.record))!.handle(out.onData);
		await out.until("end");
		deepStrictEqual([out.text().length, out.text().includes("first")], [part.length + 13, false]);
	}) },
	{ name: "704 without a keeper the engine learns it, and the next command tries again", run: async (m) => {
		await box(m, async (b) => {
			await rejects(b.client.start(START, "p"), /no keeper/);
			await b.client.start(START, "p");
			strictEqual(b.launched.length, 2);
		}, { launchFails: 1 });
		await box(m, async (b) => {
			await rejects(b.client.start(START, "p"), /no such shell/);
			strictEqual(b.keeper.size, 0);
		}, { fails: true });
	} },
	{ name: "704 a socket path that is too long for a Mac is refused before a keeper starts", run: async (m) => {
		const long = new m.client.KeeperClient(join("/tmp", "x".repeat(100)), async () => { throw new Error("launched"); });
		await rejects(long.start(START, "p"), /keeper_socket_path_too_long/);
	} },
	{ name: "704 a keeper that is gone ends its commands for the engine", run: (m) => box(m, async (b) => {
		const kept = await b.client.start(START, "p");
		const left = await b.client.start(START, "p");
		const handle = kept.handle(() => {}), leftHandle = left.handle(() => {});
		left.detach();
		let leftEnded = false;
		void leftHandle.waitExit().then(() => { leftEnded = true; });
		drop(b);
		const exit = await handle.waitExit();
		deepStrictEqual([exit.exitCode, (exit.error as { code: string }).code, leftEnded], [null, "keeper_lost", false]);
		strictEqual(handle.write("after"), undefined);
	}) },
	{ name: "704 the keeper listens on a named pipe on Windows", run: ({ client }) => {
		strictEqual(client.keeperAddress("/z/run/keepers", "ab", "win32"), "\\\\.\\pipe\\zgw-keeper-ab");
	} },
	{ name: "704 the socket is the user's own, in a folder of the installation", run: (m) => box(m, async (b) => {
		const { socket } = (await b.client.start(START, "p")).record;
		strictEqual(statSync(join(socket, "..")).mode & 0o777, 0o700);
		ok(/\/[0-9a-f]{8}\.sock$/.test(socket), socket);
		strictEqual(m.client.keeperAddress("/z/run/keepers", "ab", "darwin"), "/z/run/keepers/ab.sock");
		strictEqual(m.protocol.keeperDir("/z/run"), "/z/run/keepers");
	}) },
	{ name: "747 a keeper that accepts and never answers counts as gone, so the session still opens", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-keeper-")), path = join(dir, "k.sock");
		const closed = Promise.withResolvers<void>();
		const server = createServer((connection) => { connection.resume(); connection.on("close", () => closed.resolve()); });
		try {
			await new Promise<void>((resolve) => { server.listen(path, resolve); });
			strictEqual(await new m.client.KeeperClient(dir).attach({ socket: path, token: "t" }, 20), null);
			await closed.promise;
		} finally {
			server.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "704 the engine skips a reply it does not know: only an exit ends the command for it", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-keeper-"));
		const path = join(dir, "k.sock");
		const reaped = Promise.withResolvers<string>();
		let asked = "";
		const server = createServer((connection) => {
			connection.on("data", (chunk) => {
				if (asked === "") connection.write(['{"ok":true,"token":"t"}', '{"later":1}', '{"exit":{"exitCode":3}}', ""].join("\n"));
				asked += chunk;
				if (asked.includes("reaped")) reaped.resolve(asked);
			});
		});
		try {
			await new Promise<void>((resolve) => { server.listen(path, resolve); });
			const kept = (await new m.client.KeeperClient(dir).attach({ socket: path, token: "t" }))!;
			deepStrictEqual(await kept.handle(() => {}).waitExit(), { exitCode: 3 });
			deepStrictEqual((await reaped.promise).trim().split("\n").map((line) => JSON.parse(line).op), ["attach", "reaped"]);
			kept.detach();
		} finally {
			server.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "833 a stopped command on Windows is told as ended only after every program of it is gone", run: (m) => box(m, async (b) => {
		const handle = (await b.client.start(START, "p")).handle(() => {});
		const pty = b.ptys[0]!, hold = b.holds[0]!;
		deepStrictEqual(hold.calls, ["open", "take 41"]);
		let told = false;
		const exit = handle.waitExit().then((value) => { told = true; return value; });
		handle.kill();
		handle.kill("SIGKILL");
		await pty.got("kill SIGKILL");
		strictEqual(m.keeper.LEAVE_MS, 2_000);
		deepStrictEqual(hold.calls.slice(2), [`end ${m.keeper.LEAVE_MS}`, "end 0"]);
		pty.exit(1);
		await pty.waitExit();
		// The answer to another request proves that nothing was sent before it.
		await b.client.attach({ socket: b.socket(), token: "" });
		deepStrictEqual([told, b.keeper.size], [false, 1]);
		hold.gone.resolve();
		deepStrictEqual(await exit, { exitCode: 1 });
		strictEqual(hold.calls.length, 4);
	}, { windows: true }) },
	{ name: "833 a command that ends by itself on Windows leaves its background programs running", run: (m) => box(m, async (b) => {
		const handle = (await b.client.start(START, "p")).handle(() => {});
		b.ptys[0]!.exit(0);
		deepStrictEqual(await handle.waitExit(), { exitCode: 0 });
		deepStrictEqual(b.holds[0]!.calls, ["open", "take 41", "release"]);
	}, { windows: true }) },
	{ name: "833 the time limit of a command ends its programs on Windows too", run: (m) => box(m, async (b) => {
		const handle = (await b.client.start(START, "p")).handle(() => {});
		b.holds[0]!.gone.resolve();
		b.ptys[0]!.exit(1, { timedOut: true });
		deepStrictEqual(await handle.waitExit(), { exitCode: 1, timedOut: true });
		deepStrictEqual(b.holds[0]!.calls, ["open", "take 41", `end ${m.keeper.LEAVE_MS}`]);
	}, { windows: true }) },
	{ name: "833 a stop of the keeper waits for the programs of its commands on Windows, not only for their shells", run: (m) => box(m, async (b) => {
		await b.client.start(START, "p");
		let stopped = false;
		const stop = b.keeper.stop().then(() => { stopped = true; });
		b.ptys[0]!.exit(1);
		await turn();
		deepStrictEqual([stopped, b.holds[0]!.calls.slice(2), b.timers.at(-1)!.off], [false, [`end ${m.keeper.LEAVE_MS}`], false]);
		b.holds[0]!.gone.resolve();
		await stop;
		strictEqual(b.timers.at(-1)!.off, true);
	}, { windows: true }) },
	{ name: "833 a command that does not start leaves nothing held on Windows", run: (m) => box(m, async (b) => {
		await rejects(b.client.start(START, "p"), /no such shell/);
		deepStrictEqual(b.holds[0]!.calls, ["open", "end 0"]);
	}, { fails: true, windows: true }) },
	{ name: "704 a message arrives whole, however its bytes are cut", run: ({ protocol }) => {
		const bytes = Buffer.from(`${protocol.encode({ op: "kill", signal: "한글" })}${protocol.encode({ op: "attach", token: "t" })}`);
		for (let cut = 0; cut <= bytes.length; cut++) {
			const seen: unknown[] = [];
			const read = protocol.decoder((message) => seen.push(message));
			read(bytes.subarray(0, cut));
			read(bytes.subarray(cut));
			deepStrictEqual(seen, [{ op: "kill", signal: "한글" }, { op: "attach", token: "t" }], String(cut));
		}
	} },
];

const connections = (b: Box) => (b.keeper as unknown as { connections: Set<{ destroy(): void }> }).connections;
/** Ends every connection from the keeper's side. */
const drop = (b: Box) => { for (const socket of connections(b)) socket.destroy(); };
const turn = () => new Promise<void>((resolve) => { setImmediate(resolve); });
/** Resolves when the keeper has at most `left` connections. */
async function gone(b: Box, left = 0): Promise<void> { while (connections(b).size > left) await turn(); }
/** Resolves when the keeper holds `count` commands. */
async function holds(b: Box, count: number): Promise<void> { while (b.keeper.size !== count) await turn(); }
/** The timer the keeper sets when it sees that a command's connection closed. */
async function armed(b: Box, ms: number): Promise<{ run: () => void }> {
	for (;;) {
		const timer = b.timers.find((each) => each.ms === ms && !each.off);
		if (timer) return timer;
		await turn();
	}
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/keeper/keeper.ts", anchor: "export const LEAVE_MS", lines: 1 },
	{ file: "src/keeper/keeper.ts", anchor: "export class CommandKeeper {" },
	{ file: "src/keeper/client.ts", anchor: "export class KeeperClient {" },
	{ file: "src/keeper/client.ts", anchor: "export function keeperAddress(" },
	{ file: "src/keeper/client.ts", anchor: "async function greet(" },
	{ file: "src/keeper/client.ts", anchor: "async function command(" },
	{ file: "src/keeper/protocol.ts", anchor: "export function decoder<T>(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	keeper: await import(join(src, "keeper", "keeper.ts")) as Modules["keeper"],
	client: await import(join(src, "keeper", "client.ts")) as Modules["client"],
	protocol: await import(join(src, "keeper", "protocol.ts")) as Modules["protocol"],
});
