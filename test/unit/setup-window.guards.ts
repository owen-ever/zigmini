import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type * as MessagesModule from "../../src/cli/messages.ts";
import type * as WindowModule from "../../src/cli/setup-window.ts";
import type * as LaunchModule from "../../src/supervisor/launch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { context } from "./cli-launchd.guards.ts";
import { BASE, type Sandbox, sandbox } from "./cli-setup.guards.ts";

// Improvement 1026: the window of `zigmini setup` (src/cli/setup-window.ts), which starts the setup as a program of its own and only shows
// its output. The guards take the modules as parameters so test/mutation/setup-window.test.ts runs them against mutated copies of src/.

export interface Modules {
	readonly window: typeof WindowModule;
	readonly launch: typeof LaunchModule;
	readonly messages: typeof MessagesModule;
}

const OPTIONS = { ...BASE, nonInteractive: false, acceptLicense: false } as const;
const RUNNING = { pid: 41, port: 18300, key: "k" } as const;
const address = (token: string) => `http://127.0.0.1:${RUNNING.port}/start?token=${token}`;

async function withBox(body: (box: Sandbox) => Promise<void>): Promise<void> {
	const box = sandbox({});
	try {
		await body(box);
	} finally {
		box.cleanup();
	}
}

/** What the setup program does while the window waits; the milliseconds that pass meanwhile, or nothing for one ordinary wait. */
type Step = (files: WindowModule.SetupFiles) => number | void;
const state = (value: object): Step => ({ state: file }) => writeFileSync(file, JSON.stringify(value));
const says = (text: string): Step => ({ log }) => appendFileSync(log, text);
const both = (...steps: readonly Step[]): Step => (files) => { for (const step of steps) step(files); };

/** One window over its own files. Every wait of the window runs the next step; a wait without a step is a window that waits for nothing. */
function scene(m: Modules, box: Sandbox, steps: readonly Step[], overrides: Partial<WindowModule.WindowDeps> = {}) {
	const files = m.window.setupFiles(box.root, box.home);
	const calls = { launched: [] as (readonly string[])[], asked: [] as string[], interrupted: [] as number[] };
	let at = 0;
	let clock = 0;
	const window: WindowModule.WindowDeps = {
		files,
		page: () => null,
		ask: async (_page, action) => { calls.asked.push(action); return null; },
		launch: (command) => { calls.launched.push(command); },
		alive: () => true,
		interrupt: (pid) => { calls.interrupted.push(pid); },
		sleep: async (ms) => {
			const step = steps[at++];
			if (step === undefined) throw new Error("window_waits_for_nothing");
			clock += step(files) ?? ms;
		},
		now: () => clock,
		...overrides,
	};
	return { files, calls, window };
}

const follow = (m: Modules, box: Sandbox, window: WindowModule.WindowDeps, options: object = {}, argv: readonly string[] = []) =>
	m.window.followSetup(argv, { ...OPTIONS, ...options }, { ...box.deps, lang: "en" }, window);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the window starts the setup program with the same arguments, shows its output once and ends with its exit code", run: async (m) => withBox(async (box) => {
		const { files, calls, window } = scene(m, box, [both(state({ pid: 7 }), says("one\n")), says("two\n"), both(says("three\n"), state({ pid: 7, code: 3 }))]);
		strictEqual(await follow(m, box, window, {}, ["--lang", "en", "--agent-dir", "relative"]), 3);
		deepStrictEqual(calls.launched, [["_setup", "--lang", "en", "--agent-dir", resolve("relative")]]);
		strictEqual(box.out.join(""), "one\ntwo\nthree\n");
		deepStrictEqual([existsSync(files.log), existsSync(files.state), box.calls.interrupts.length], [false, false, 0]);
		strictEqual(files.log.startsWith(box.root) && !files.log.startsWith(box.home), true);
	}) },
	{ name: "what an earlier setup left behind is not taken for this one", run: async (m) => withBox(async (box) => {
		const { files, window } = scene(m, box, [both(state({ pid: 8 }), says("new\n")), state({ pid: 8, code: 0 })]);
		writeFileSync(files.log, "old\n");
		writeFileSync(files.state, JSON.stringify({ pid: 7, code: 9 }));
		strictEqual(await follow(m, box, window), 0);
		strictEqual(box.out.join(""), "new\n");
	}) },
	{ name: "--detach ends the command once the page has an address, not before, and leaves the setup its files", run: async (m) => withBox(async (box) => {
		const steps = [both(state({ pid: 7 }), says("home\n")), says(`open ${address("a")}\n`)];
		const detached = scene(m, box, steps);
		strictEqual(await follow(m, box, detached.window, { detach: true }), 0);
		strictEqual(box.out.join(""), `home\nopen ${address("a")}\n`);
		deepStrictEqual([existsSync(detached.files.log), existsSync(detached.files.state)], [true, true]);
		await rejects(follow(m, box, scene(m, box, steps).window), /window_waits_for_nothing/);
	}) },
	{ name: "while a setup runs, the window opens its page again instead of starting a second one", run: async (m) => withBox(async (box) => {
		const { files, calls, window } = scene(m, box, [both(says("later\n"), state({ pid: RUNNING.pid, code: 0 }))], { page: () => RUNNING, ask: async (page, action) => {
			deepStrictEqual([page, action], [RUNNING, "reopen"]);
			return address("b");
		} });
		writeFileSync(files.log, "earlier\n");
		writeFileSync(files.state, JSON.stringify({ pid: RUNNING.pid }));
		strictEqual(await follow(m, box, window, { noOpen: false }), 0);
		deepStrictEqual(calls.launched, []);
		deepStrictEqual(box.calls.opened, [address("b")]);
		strictEqual(box.out.join(""), `${m.messages.message("en", "pageOpen", { url: address("b") })}later\n`);
		const other = scene(m, box, [], { page: () => RUNNING, ask: async () => address("c") });
		writeFileSync(other.files.log, "earlier\n");
		writeFileSync(other.files.state, JSON.stringify({ pid: RUNNING.pid }));
		strictEqual(await follow(m, box, other.window, { noOpen: true, detach: true }), 0);
		deepStrictEqual(box.calls.opened, [address("b")]);
	}) },
	{ name: "a page that does not answer any more is no reason to start nothing", run: async (m) => withBox(async (box) => {
		const { calls, window } = scene(m, box, [state({ pid: 7, code: 0 })], { page: () => RUNNING });
		strictEqual(await follow(m, box, window), 0);
		deepStrictEqual(calls.launched, [["_setup"]]);
	}) },
	{ name: "a setup program that is gone without a result, or never came, ends the window with 1 and says so", run: async (m) => withBox(async (box) => {
		const lost = m.messages.message("en", "setupLost");
		const died = scene(m, box, [both(state({ pid: 7 }), says("last words\n"))], { alive: (pid) => pid !== 7 });
		strictEqual(await follow(m, box, died.window), 1);
		deepStrictEqual([box.out.join(""), box.err.join("")], ["last words\n", lost]);
		const never = scene(m, box, [() => 60_000, () => 1]);
		strictEqual(await follow(m, box, never.window), 1);
		strictEqual(box.err.join(""), lost + lost);
		deepStrictEqual([existsSync(never.files.log), existsSync(never.files.state)], [false, false]);
	}) },
	{ name: "Ctrl+C stops the setup: through its page when that is up, else by its process", run: async (m) => withBox(async (box) => {
		const press = () => { for (const handler of [...box.calls.interrupts]) handler(); };
		const early = scene(m, box, [press, both(state({ pid: 7 }), press), state({ pid: 7, code: 130 })]);
		strictEqual(await follow(m, box, early.window), 130);
		deepStrictEqual([early.calls.asked, early.calls.interrupted], [[], [7]]);
		let up = false;
		const late = scene(m, box, [() => { up = true; press(); }, state({ pid: 7, code: 130 })], { page: () => up ? RUNNING : null });
		strictEqual(await follow(m, box, late.window), 130);
		deepStrictEqual([late.calls.asked, late.calls.interrupted], [["stop"], []]);
	}) },
	{ name: "only an interactive setup gets a program of its own", run: async (m) => withBox(async (box) => {
		const none = () => { throw new Error("program_must_not_start"); };
		const deps = () => box.deps;
		strictEqual(await m.window.setupEntry(["--non-interactive", "--accept-license", "--lang", "en"], deps, "", none), 0);
		strictEqual(await m.window.setupEntry(["--engine-only", "--non-interactive", "--accept-license"], deps, "", none), 0);
		strictEqual(await m.window.setupEntry(["--bogus"], deps, "", none), 2);
		const { calls, window } = scene(m, box, [state({ pid: 7, code: 0 })]);
		strictEqual(await m.window.setupEntry(["--lang", "ko", "--no-open"], deps, "", () => window), 0);
		deepStrictEqual(calls.launched, [["_setup", "--lang", "ko", "--no-open"]]);
	}) },
	{ name: "the setup program tells its process while it runs and its exit code at the end, also when it fails", run: async (m) => withBox(async (box) => {
		const { state: file } = m.window.setupFiles(box.root, box.home);
		const read = () => JSON.parse(readFileSync(file, "utf8")) as unknown;
		const argv = ["--non-interactive", "--accept-license", "--lang", "en"];
		let during: unknown;
		strictEqual(await m.window.setupProgram(argv, () => ({ ...box.deps, start: async () => { during = read(); return 0; } }), ""), 0);
		deepStrictEqual([during, read()], [{ pid: process.pid }, { pid: process.pid, code: 0 }]);
		await rejects(m.window.setupProgram(argv, () => ({ ...box.deps, start: async () => { throw new Error("boom"); } }), ""), /boom/);
		deepStrictEqual(read(), { pid: process.pid, code: 1 });
	}) },
	{ name: "on Windows the setup program starts outside the window's job, in the folder of its log, before there is an install home", run: async (m) => {
		const ctx = context({ HOME: "/u", ZIGMINI_HOME: "/z" });
		const log = join("/t", "setup.log");
		const marked = ["setup", log, "_setup", "--lang", "ko"];
		const outside: [readonly string[], string][] = [];
		const started: (readonly string[])[] = [];
		for (const allowed of [true, false]) {
			m.launch.launchSetup(ctx, log, ["_setup", "--lang", "ko"], (command, cwd) => { outside.push([command, cwd]); return allowed; }, (_ctx, args) => { started.push(args); });
		}
		const launcher = [ctx.bunPath, join(ctx.packageRoot, "src/supervisor/launch.ts"), ...marked];
		deepStrictEqual(outside, [[launcher, "/t"], [launcher, "/t"]]);
		deepStrictEqual(started, [marked]);
		deepStrictEqual(m.launch.programOf(ctx, marked), { command: [ctx.bunPath, join(ctx.packageRoot, "src/cli/main.ts"), "_setup", "--lang", "ko"], log });
		ok(!log.startsWith(ctx.paths.home));
		// The two that were there before keep their program and their log in the install home.
		deepStrictEqual(m.launch.programOf(ctx, ["command", "x.log", "_run"]), { command: [ctx.bunPath, join(ctx.packageRoot, "src/cli/main.ts"), "_run"], log: join(ctx.paths.logs, "x.log") });
		deepStrictEqual(m.launch.programOf(ctx, ["--take-over"]), { command: [ctx.bunPath, join(ctx.packageRoot, "src/supervisor/main.ts"), "--take-over"], log: join(ctx.paths.logs, "supervisor.log") });
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/setup-window.ts", anchor: "export function setupFiles(" },
	{ file: "src/cli/setup-window.ts", anchor: "function readState(" },
	{ file: "src/cli/setup-window.ts", anchor: "function absolute(" },
	{ file: "src/cli/setup-window.ts", anchor: "export async function followSetup(" },
	{ file: "src/cli/setup-window.ts", anchor: "export async function setupEntry(" },
	{ file: "src/cli/setup-window.ts", anchor: "export async function setupProgram(" },
	{ file: "src/supervisor/launch.ts", anchor: "export function programOf(" },
	{ file: "src/supervisor/launch.ts", anchor: "const folderOf = ", lines: 1 },
	{ file: "src/supervisor/launch.ts", anchor: "export function launchSetup(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	window: await import(join(src, "cli/setup-window.ts")),
	launch: await import(join(src, "supervisor/launch.ts")),
	messages: await import(join(src, "cli/messages.ts")),
});
