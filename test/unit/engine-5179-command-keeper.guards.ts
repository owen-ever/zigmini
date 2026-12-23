import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 704: the command-keeper patch. The engine starts a shell command in the gateway's keeper, leaves it there when its session moves to
// another engine, and takes it back under the same id. The keeper is test/unit/command-keeper; test/contract/update-command-keeper runs both.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-command-keeper.patch`;
const TERMINAL = `${SENPI}/core/extensions/builtin/terminal`;
const MANAGER = `${TERMINAL}/manager.js`, RUNTIME = `${TERMINAL}/runtime-session.js`, BUNDLE = `${TERMINAL}/session-bundle.js`;
const RESTORE = `${TERMINAL}/restore.js`, PARSE = `${TERMINAL}/terminal-manifest-parse.js`;
const KEEPER = Symbol.for("zgw.commandKeeper");

interface Runtime { readonly kept?: unknown; readonly exited: boolean; readonly session: { readonly pid?: number; kill(signal?: string): unknown }; identity(): Record<string, unknown> | undefined; readonly totalChars: number; readonly buffer: string; readonly screen: { readonly cols?: number } }
interface Manager {
	create(command: string, options: Record<string, unknown>): Promise<{ id: string; runtime: Runtime }>;
	attach(id: string, command: string, record: unknown, redactSecretsInOutput?: boolean): Promise<Runtime | null>;
	leave(id: string): void;
	get(id: string): Runtime | null;
	readonly size: number;
	stop(id: string): Promise<boolean>;
}
interface Bundle { manager: unknown; handOver(): void; notifyBackgroundStart(id: string, description: string): void; teardown(): Promise<void> }
export interface Modules {
	readonly Manager: new (options?: Record<string, unknown>) => Manager;
	readonly Bundle: new (options: Record<string, unknown>) => Bundle;
	readonly restore: (options: Record<string, unknown>) => Promise<{ backgroundSessions: unknown[]; lost: number }>;
	readonly parse: (raw: unknown, ref: unknown) => { backgroundSessions: { runtime?: Record<string, unknown> }[] };
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	// manager.js loads runtime-session.js at its first command, after the placed folder is gone, so both are loaded here.
	const placed = await importPlaced(patched, [RUNTIME, MANAGER, RESTORE, PARSE, BUNDLE]);
	return {
		Manager: placed[MANAGER]!.TerminalManager as Modules["Manager"],
		Bundle: placed[BUNDLE]!.TerminalSessionBundle as Modules["Bundle"],
		restore: placed[RESTORE]!.restoreTerminalState as Modules["restore"],
		parse: placed[PARSE]!.parseTerminalManifest as Modules["parse"],
		integrity: () => patched.integrity([
			`${SENPI}/core/agent-session-runtime.js`, `${SENPI}/core/session-spawn-attestation.js`, `${TERMINAL}/extension.js`, MANAGER, `${TERMINAL}/restore-session.js`, RESTORE, RUNTIME, BUNDLE, PARSE,
			`${TERMINAL}/tools/spawn.js`, `${SENPI}/modes/rpc/session-router-close.js`, `${SENPI}/modes/rpc/session-router-occupancy.js`,
		]),
	};
}

/** No process has this id, whatever a mutant does with it. */
const NOBODY = 9_999_999;
const RECORD = { socket: "/k/1a2b3c4d.sock", token: "t0" };

/** The gateway's keeper client as the engine sees it. */
function fakeKeeper(over: { refuses?: boolean; gone?: boolean } = {}) {
	const calls: unknown[] = [];
	const exit = Promise.withResolvers<Record<string, unknown>>();
	let print: (chunk: Buffer) => void = () => {};
	const kept = {
		record: RECORD,
		handle: (onData: (chunk: Buffer) => void) => {
			print = onData;
			return { pid: NOBODY, processGroupId: NOBODY, write() {}, resize() {}, kill: (signal: string) => { calls.push(["kill", signal]); }, waitExit: () => exit.promise };
		},
		detach: () => { calls.push(["detach"]); },
	};
	return {
		calls, exit, print: (text: string) => print(Buffer.from(text)),
		client: {
			start: async (options: unknown, pty: string) => { calls.push(["start", options, pty]); if (over.refuses) throw new Error("keeper_not_ready"); return kept; },
			attach: async (record: unknown) => { calls.push(["attach", record]); return over.gone ? null : kept; },
		},
	};
}

async function withKeeper(client: unknown, run: () => Promise<void>): Promise<void> {
	const host = globalThis as Record<symbol, unknown>;
	const before = host[KEEPER];
	host[KEEPER] = client;
	try {
		await run();
	} finally {
		host[KEEPER] = before;
	}
}

const COMMAND = { command: "/usr/bin/true", args: ["x"], cwd: "/", env: { PATH: "/usr/bin" }, cols: 90, rows: 20 };

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "704 a shell command starts in the keeper, and what the next engine needs is in its record", async run({ Manager }) {
		const keeper = fakeKeeper();
		await withKeeper(keeper.client, async () => {
			const { runtime } = await new Manager().create("true x", { ...COMMAND, timeoutMs: 5000, keep: true, redactSecretsInOutput: false });
			const [[op, options, pty]] = keeper.calls as [[string, unknown, string]];
			deepStrictEqual([op, options], ["start", { ...COMMAND, timeoutMs: 5000 }]);
			ok(/\/@earendil-works\/pi-pty\/dist\/session\.js$/.test(pty) && await Bun.file(pty).exists(), pty);
			keeper.print("out");
			strictEqual(runtime.totalChars, 3);
			const { kept, pid } = runtime.identity()!;
			deepStrictEqual([kept, pid], [RECORD, NOBODY]);
		});
	} },
	{ name: "704 a watch, and a command without a working keeper, run in the engine as before", async run({ Manager }) {
		const keeper = fakeKeeper(), refusing = fakeKeeper({ refuses: true });
		for (const [client, keep, asked] of [[keeper, false, 0], [keeper, undefined, 0], [refusing, true, 1], [undefined, true, 0]] as const) {
			await withKeeper(client?.client, async () => {
				const manager = new Manager();
				const { id, runtime } = await manager.create("true x", { ...COMMAND, ...(keep === undefined ? {} : { keep }) });
				deepStrictEqual([runtime.kept, "kept" in (runtime.identity() ?? {}), client?.calls.length ?? 0], [undefined, false, asked]);
				manager.leave(id);
				strictEqual(manager.get(id), runtime, "a command of this process stays");
			});
		}
	} },
	{ name: "704 the next engine takes a command back under its id, and a command that is gone stays gone", async run({ Manager }) {
		const keeper = fakeKeeper(), gone = fakeKeeper({ gone: true });
		await withKeeper(keeper.client, async () => {
			const manager = new Manager();
			const runtime = (await manager.attach("bash_4", "true x", RECORD))!;
			deepStrictEqual([keeper.calls, manager.get("bash_4") === runtime, manager.size], [[["attach", RECORD]], true, 1]);
			keeper.print("kept output");
			strictEqual(runtime.totalChars, 11);
			deepStrictEqual(runtime.identity()!.kept, RECORD);
			const { id } = await manager.create("true x", { ...COMMAND, keep: true });
			ok(id !== "bash_4", "a new command gets an id of its own");
			// What the engine hides in a command's output stays hidden after the move.
			const secret = ["sk", "ant", "api03", "x".repeat(24)].join("-");
			const hiding = (await new Manager().attach("bash_5", "true x", RECORD, true))!;
			keeper.print(`TOKEN=${secret}\n`);
			ok(hiding.totalChars > 0 && !hiding.buffer.includes(secret), hiding.buffer);
		});
		await withKeeper(gone.client, async () => strictEqual(await new Manager().attach("bash_4", "x", RECORD), null));
		await withKeeper(undefined, async () => strictEqual(await new Manager().attach("bash_4", "x", RECORD), null));
	} },
	{ name: "704 a command is left running for the next engine, and one that already ended is not", async run({ Manager }) {
		const running = fakeKeeper(), ended = fakeKeeper();
		await withKeeper(running.client, async () => {
			const manager = new Manager();
			const { id } = await manager.create("true x", { ...COMMAND, keep: true });
			manager.leave(id);
			deepStrictEqual([running.calls.slice(1), manager.get(id), manager.size], [[["detach"]], null, 0]);
			manager.leave("bash_99");
		});
		await withKeeper(ended.client, async () => {
			const manager = new Manager();
			const { id, runtime } = await manager.create("true x", { ...COMMAND, keep: true });
			ended.exit.resolve({ exitCode: 0, signal: null });
			while (!runtime.exited) await new Promise((resolve) => { setImmediate(resolve); });
			manager.leave(id);
			deepStrictEqual([ended.calls.slice(1), manager.get(id) === runtime], [[], true]);
		});
	} },
	{ name: "704 the session that moves leaves each of its background commands", async run({ Bundle }) {
		const left: string[] = [];
		const bundle = new Bundle({});
		bundle.manager = { leave: (id: string) => { left.push(id); }, teardown: async () => {} };
		bundle.notifyBackgroundStart("bash_1", "one");
		bundle.notifyBackgroundStart("bash_3", "three");
		bundle.handOver();
		deepStrictEqual(left, ["bash_1", "bash_3"]);
		await bundle.teardown();
	} },
	{ name: "704 a command that went on is not reported as ended, and one that did not is", async run({ restore }) {
		const session = (id: string, kept?: unknown) => ({ id, command: id, startedAtMs: 1, runtime: { pid: NOBODY, startedAtMs: 1, bootAtMs: 1, argv: [], ...(kept === undefined ? {} : { kept }) } });
		const asked: string[] = [];
		const digest = async (attachBackground?: unknown) => restore({
			manifest: { read: async () => ({ monitors: [], updatedAt: 1, backgroundSessions: [session("on", RECORD), session("gone", RECORD), session("own"), { id: "old", command: "old", startedAtMs: 1 }] }) },
			processStartedAtMs: 1, now: () => 2, isBackgroundAlive: async ({ id }: { id: string }) => id === "own", ...(attachBackground === undefined ? {} : { attachBackground }),
		});
		const { backgroundSessions, lost } = await digest(async ({ id }: { id: string }) => { asked.push(id); return id === "on"; });
		deepStrictEqual([asked, backgroundSessions, lost], [["on", "gone"], [
			{ id: "gone", command: "gone", outcome: "exited" }, { id: "own", command: "own", outcome: "running", pid: NOBODY }, { id: "old", command: "old", outcome: "exited" },
		], 3]);
		strictEqual((await digest()).lost, 4, "an engine without a keeper tells about all of them");
	} },
	{ name: "704 the manifest carries where a command is kept, and refuses half a record", async run({ parse }) {
		const read = (kept: unknown) => parse({ monitors: [], updatedAt: 1, backgroundSessions: [{ id: "bash_1", command: "x", startedAtMs: 1,
			runtime: { pid: 1, startedAtMs: 1, bootAtMs: 1, argv: ["x"], ...(kept === undefined ? {} : { kept }) } }] }, { sessionId: "s" }).backgroundSessions[0]!.runtime!;
		deepStrictEqual(read({ ...RECORD, more: 1 }).kept, RECORD);
		strictEqual("kept" in read(undefined), false);
		for (const wrong of [null, "x", {}, { socket: "/k" }, { token: "t" }, { socket: 1, token: "t" }, { socket: "/k", token: 1 }]) await rejects(async () => read(wrong), /kept/, JSON.stringify(wrong));
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "704 the patch and the manifest name the same files and hashes", run: (m) => m.integrity() },
	...BEHAVIOR_GUARDS,
];

const region = (file: string, lines: number): MutationRegion => ({ file: PATCH, anchor: `+++ b/${file}`, lines });
/** The added lines the guards above run; the contract tests run the lines of the other files. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [region(MANAGER, 76), region(RESTORE, 19), region(RUNTIME, 32), region(BUNDLE, 13), region(PARSE, 15)];
