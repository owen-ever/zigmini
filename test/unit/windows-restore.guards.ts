import { deepStrictEqual, match, ok, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { LaunchdContext } from "../../src/cli/launchd.ts";
import type * as OpenFiles from "../../src/runtime/open-files.ts";
import type * as Slots from "../../src/runtime/slots.ts";
import type * as Store from "../../src/update/engine-store.ts";
import type * as System from "../../src/update/handoff-system.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { load as loadServices, type Modules as ServiceModules, sent, world, type World } from "./windows-services.guards.ts";

// Improvement 700: how a failed update puts the engine's shared store back on Windows: which services stop, which engine still
// answers, and who has the store open. The fake supervisor of windows-services.guards.ts stands in for the system, and nothing
// here starts PowerShell.

export interface Modules extends ServiceModules {
	readonly files: typeof OpenFiles;
	readonly slots: typeof Slots;
	readonly store: typeof Store;
	readonly system: typeof System;
}

export const load = async (src: string): Promise<Modules> => ({
	...await loadServices(src),
	files: await import(join(src, "runtime/open-files.ts")),
	slots: await import(join(src, "runtime/slots.ts")),
	store: await import(join(src, "update/engine-store.ts")),
	system: await import(join(src, "update/handoff-system.ts")),
});

const OLD: Slots.SlotRecord = { slot: "a", state: "active", port: 4, version: "1", snapshot: "/g/1", engine: "old", since: "x" };
const NEW: Slots.SlotRecord = { ...OLD, slot: "b", state: "starting", port: 5, engine: "new" };

type Read = typeof OpenFiles.openFiles;
interface Options extends Omit<NonNullable<Parameters<typeof world>[1]>, "slots"> {
	readonly slots?: readonly Slots.SlotRecord[];
	/** The engines that answer at look n (from 1). */
	readonly answering?: (n: number) => string[];
	readonly read?: Read;
}

/** The world of windows-services.guards.ts with a home in a temp folder, both bridges running and a slot registry. */
async function pc(m: Modules, { slots, answering, read, ...options }: Options, body: (p: { w: World; ctx: LaunchdContext; logs: string[]; looks: () => number; dirs: string[];
	engines: ReturnType<typeof Store.windowsEngines> }) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-winback-"));
	try {
		const w = world(m, { up: true, ...options });
		const bridge = w.services.find((service) => service.name === "bridge");
		if (bridge !== undefined) w.services.push({ ...bridge, name: "bridge-b", pid: 2000 });
		const env = { HOME: dir, ZIGMINI_HOME: join(dir, ".zigmini"), ZGW_OMO_AGENT_DIR: join(dir, "agent") };
		const ctx: LaunchdContext = { ...w.ctx, env, userHome: dir, paths: m.paths.runtimePaths(env, () => false) };
		if (slots !== undefined) m.slots.writeRegistry(ctx.paths.slotsFile, { schema: 1, slots });
		const windows = await w.deps.windows!(ctx);
		const dirs: string[] = [];
		let looks = 0;
		w.deps = { ...w.deps, windows: async () => ({ ...windows, engines: async (agent) => {
			// Bug 990: a wait that misses its deadline would look, and log, without end.
			ok(dirs.length < 200, "the engines were asked without end");
			dirs.push(agent);
			return answering?.(++looks) ?? [];
		} }) };
		const logs: string[] = [];
		await body({ w, ctx, logs, looks: () => looks, dirs, engines: m.store.windowsEngines(w.deps, ctx, () => ({}), (line) => { logs.push(line); }, read) });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const base64 = (text: string) => Buffer.from(text).toString("base64");

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a-full-stop-asks-for-a-stop-of-both-bridges-and-keeps-them-for-a-later-start",
		run: (m) => pc(m, { slots: [OLD] }, async ({ w, ctx, engines, dirs }) => {
			strictEqual(await engines.stop(null), true);
			deepStrictEqual(sent(w).sort(), ["stop bridge", "stop bridge-b"]);
			deepStrictEqual(dirs, [ctx.env.ZGW_OMO_AGENT_DIR]);
		}),
	},
	{
		name: "the-stop-of-one-engine-reaches-only-the-slot-that-runs-it",
		run: async (m) => {
			await pc(m, { slots: [OLD, NEW], answering: () => ["engine (slot a)"] }, async ({ w, engines }) => {
				strictEqual(await engines.stop("new"), true, "the engine of the other slot keeps running");
				deepStrictEqual(sent(w), ["stop bridge-b"]);
			});
			// The handoff took the bridge away already, but its slot is still in the registry: the engine is asked all the same.
			await pc(m, { slots: [OLD, NEW], answering: () => ["engine (slot b)"] }, async ({ w, engines }) => {
				w.services = w.services.filter((service) => service.name !== "bridge-b");
				strictEqual(await engines.stop("new"), false);
				deepStrictEqual(sent(w), []);
			});
			for (const slots of [[OLD], undefined]) await pc(m, { up: false, ...(slots === undefined ? {} : { slots }) }, async ({ engines, looks }) => {
				deepStrictEqual([await engines.stop("new"), looks()], [true, 0]);
			});
		},
	},
	{
		name: "an-engine-that-still-answers-is-waited-for-as-long-as-on-a-mac-and-then-reported",
		run: async (m) => {
			await pc(m, { slots: [OLD], answering: (n) => n < 3 ? ["engine (slot a)"] : [] }, async ({ engines, looks }) => {
				deepStrictEqual([await engines.stop(null), looks()], [true, 3]);
			});
			await pc(m, { slots: [OLD], answering: () => ["engine (slot a)"] }, async ({ w, engines, logs }) => {
				strictEqual(await engines.stop(null), false);
				strictEqual(w.deps.now(), m.launchd.STOP_WAIT_MS + m.launchd.KILL_WAIT_MS);
				ok(logs.join().includes("engine (slot a)"), logs.join());
			});
		},
	},
	{
		name: "a-stop-that-the-supervisor-does-not-confirm-counts-as-an-engine-left",
		run: async (m) => {
			await pc(m, { slots: [OLD], answers: (request) => { if (request.action === "stop") throw new Error("refused"); return undefined; } }, async ({ engines, logs }) => {
				strictEqual(await engines.stop(null), false);
				ok(logs.join().includes("refused"), logs.join());
			});
			await pc(m, { up: false, slots: [OLD] }, async ({ w, engines }) => {
				strictEqual(await engines.stop(null), false);
				deepStrictEqual(w.launched, []);
			});
			// The file names a supervisor that is gone; its number may be another program's.
			await pc(m, { slots: [OLD] }, async ({ w, ctx }) => {
				const windows = await w.deps.windows!(ctx);
				const engines = m.store.windowsEngines({ ...w.deps, windows: async () => ({ ...windows, alive: () => false }) }, ctx, () => ({}), () => {});
				strictEqual(await engines.stop(null), false);
				deepStrictEqual(w.requests, []);
			});
		},
	},
	{
		name: "the-old-bridge-starts-again-from-its-own-copy-and-an-error-becomes-text",
		run: (m) => pc(m, { slots: [OLD] }, async ({ w, ctx, engines }) => {
			strictEqual(await engines.start(OLD), null);
			deepStrictEqual(sent(w), ["remove bridge", "start bridge"]);
			const request = w.requests.at(-1);
			ok(request?.action === "start" && request.spec.env.ZGW_RUNTIME_ENGINE === "old", JSON.stringify(request));
			const broken = m.store.windowsEngines(w.deps, ctx, () => { throw new Error("config.env line 3"); }, () => {});
			strictEqual(await broken.start(OLD), "config.env line 3");
		}),
	},
	{
		name: "a-holder-is-ours-when-its-parents-lead-to-a-bridge-of-this-install",
		run: async (m) => {
			const parents = new Map([[2000, 1], [30, 2000], [31, 30], [40, 1], [50, 51], [51, 50], [1006, 1], [60, 1007]]);
			const asked: (readonly string[])[] = [];
			const holders = [31, 2000, 1006, 40, 50, 60, 99].map((pid) => ({ pid, name: "p" + pid }));
			await pc(m, { read: (files) => { asked.push(files); return { holders, parents }; } }, async ({ engines }) => {
				// 1006 is the bridge of slot a, 1007 the gateway, 50 and 51 name each other (a reused number), 99 has ended meanwhile.
				deepStrictEqual(await engines.holders(["db"]), holders.map((holder) => ({ ...holder, ours: [31, 2000, 1006].includes(holder.pid) })));
				deepStrictEqual(asked, [["db"]]);
				deepStrictEqual(await engines.holders([]), []);
				strictEqual(asked.length, 1);
			});
		},
	},
	{
		name: "holders-that-cannot-be-told-are-unknown-and-never-nobody",
		run: async (m) => {
			await pc(m, { read: () => { throw new Error("CreateFileW 5"); } }, async ({ engines, logs }) => {
				strictEqual(await engines.holders(["db"]), null);
				ok(logs.join().includes("CreateFileW 5"), logs.join());
			});
			await pc(m, { up: false, read: () => ({ holders: [], parents: new Map() }) }, async ({ engines, logs }) => {
				strictEqual(await engines.holders(["db"]), null);
				strictEqual(logs.length, 1);
			});
		},
	},
	{
		name: "the-file-system-is-asked-with-the-paths-in-the-environment-only",
		run: ({ files }) => {
			const paths = ["C:\\Users\\it's $(x) \u00e9\\gateway.sqlite", "C:\\Users\\it's $(x) \u00e9\\gateway.sqlite-wal"];
			const ran: { command: readonly string[]; env: Readonly<Record<string, string>> }[] = [];
			const found = files.openFiles(paths, (command, env) => {
				ran.push({ command, env });
				return { code: 0, err: "", out: ["h 31 " + base64("\uc5d4\uc9c4 app"), "h 40 ", "p 31 30", "p 40 1", ""].join("\r\n") };
			});
			deepStrictEqual(found, { holders: [{ pid: 31, name: "\uc5d4\uc9c4 app" }, { pid: 40, name: "" }], parents: new Map([[31, 30], [40, 1]]) });
			strictEqual(ran.length, 1);
			const { command, env } = ran[0]!;
			match(command[0]!, /\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/);
			deepStrictEqual(env, { ZGW_OPEN_FILES: paths.join("|") });
			const script = command.at(-1)!;
			ok(!command.join(" ").includes("gateway.sqlite") && !script.includes('"'), "a double quote would depend on how the command line is quoted");
			for (const part of ["$env:ZGW_OPEN_FILES", "NtQueryInformationFile", "ZgwParents"]) ok(script.includes(part), part);
			// Windows takes no longer command line.
			ok(command.join(" ").length < 32_000);
		},
	},
	{
		name: "a-list-that-failed-or-came-without-parents-is-no-list",
		run: ({ files }) => {
			const read = (result: { code: number | null; out: string }) => files.openFiles(["C:\\a"], () => ({ ...result, err: "ask CreateFileW 5" }));
			for (const code of [1, null]) throws(() => read({ code, out: "p 1 0\n" }), { message: `open_files_failed:${code}:ask CreateFileW 5` });
			for (const out of ["", "h 3 \n"]) throws(() => read({ code: 0, out }), { message: "open_files_failed:no_parents" });
			deepStrictEqual(read({ code: 0, out: "p 1 0\n" }), { holders: [], parents: new Map([[1, 0]]) });
		},
	},
	{
		name: "a-path-below-the-home-folder-starts-with-a-tilde-on-windows-too",
		run: ({ store }) => {
			strictEqual(store.underHome("C:\\Users\\u", "C:\\Users\\u\\.omo\\omo.jsonc", "win32"), "~\\.omo\\omo.jsonc");
			strictEqual(store.underHome("C:\\Users\\u", "C:\\Users\\u2\\.omo\\omo.jsonc", "win32"), "C:\\Users\\u2\\.omo\\omo.jsonc");
			strictEqual(store.underHome("/h/u", "/h/u/.omo/omo.jsonc", "darwin"), "~/.omo/omo.jsonc");
			strictEqual(store.underHome("/h/u", "/x/omo.jsonc", "darwin"), "/x/omo.jsonc");
		},
	},
	{
		name: "the-handoff-on-windows-uses-the-supervisor-for-its-store-and-tells-where-the-copy-is",
		run: (m) => pc(m, { slots: [OLD, NEW], answering: () => ["engine (slot b)"] }, async ({ w, ctx }) => {
			mkdirSync(dirname(ctx.paths.omoTokenFile), { recursive: true });
			writeFileSync(ctx.paths.omoTokenFile, "t");
			const { store } = m.system.systemHandoffDeps(w.deps, ctx, { log: () => {} } as unknown as System.SystemHandoffOptions, "win32");
			strictEqual(await store.copy(OLD, "new"), null);
			const { note } = await store.putBack(OLD, "new", true);
			deepStrictEqual(sent(w), ["stop bridge-b"]);
			ok(note?.includes("did not stop") && note.includes("~" + join("/", ".zigmini", "update", "engine-store")) && !note.includes(ctx.userHome), String(note));
		}),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/update/engine-store.ts", anchor: "export function windowsEngines(" },
	{ file: "src/update/engine-store.ts", anchor: "export function underHome(" },
	{ file: "src/update/engine-store.ts", anchor: "...(isWindows(platform) ? windowsEngines(", lines: 1 },
	{ file: "src/runtime/open-files.ts", anchor: "export function openFiles(" },
	{ file: "src/runtime/open-files.ts", anchor: "export function descendsFrom(" },
];
