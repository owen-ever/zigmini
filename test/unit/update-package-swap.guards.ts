import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 970: the update helper puts another version's files under its own feet. A file it first loads after that asks the old files in
// its memory for names they do not have, and the step fails. These guards run the real helper in a Bun process of its own, as Windows,
// from a package in a temp folder. `bun` is a shell script that replaces that whole package, and the new one is made so that every
// file of it asks src/cli/launchd.ts for a name only the new version has: whatever the helper loads late fails, whichever file it is.
// The supervisor and the gateway are stand-ins inside that process, so no service, engine or port of this computer is touched.

export interface Modules { readonly src: string }

const FROM = "1.0.0";
const TO = "2.0.0";
const NEW_NAME = "onlyInTheNewVersion";
const WAIT_MS = 20_000;
/** Used in a function, as real code does: Bun drops an import that nothing needs, and the file would then load after all. */
const askFor = (launchd: string) => `\nimport { ${NEW_NAME} } from ${JSON.stringify(launchd)};\nexport const useOfTheNewName = () => ${NEW_NAME}();\n`;

interface Ended { readonly code: number; readonly out: string }

async function runBun(args: readonly string[], cwd: string): Promise<Ended> {
	const child = Bun.spawn([process.execPath, ...args], { cwd, env: { HOME: cwd, PATH: process.env.PATH, TMPDIR: process.env.TMPDIR }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		signal: AbortSignal.timeout(WAIT_MS) });
	const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	return { code: await child.exited, out: out + err };
}

/** The helper's process: src/cli/main.ts is what the update job starts, so its files are the ones in memory. */
const DRIVER = `
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
Object.defineProperty(process, "platform", { value: "win32" });
const { pkg, home, bun, said, startFails, stopFails, supervisorStays, only } = JSON.parse(process.argv[2]);
await import(join(pkg, "src/cli/main.ts"));
const { runtimePaths } = await import(join(pkg, "src/runtime/paths.ts"));
const update = await import(join(pkg, "src/update/cli.ts"));
const version = () => JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version;
const say = (line) => appendFileSync(said, line + "\\n");
let server = null;
const port = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
const web = port.port;
await port.stop(true);
const up = () => { server ??= Bun.serve({ hostname: "127.0.0.1", port: web, fetch: () => Response.json({ omo: "ready", current: version() }) }); };
const down = async () => { await server?.stop(true); server = null; };
up();
const env = { ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "test.zigmini.swap", ZGW_PORT: String(web) };
const ctx = { packageRoot: pkg, bunPath: bun, paths: runtimePaths(env, () => false), env, userHome: home, uid: 0 };
let supervisor = 700;
const windows = {
	control: () => ({ pid: supervisor, port: 1, token: "t", protocol: 1 }),
	alive: (pid) => pid === supervisor,
	request: async (_record, request) => {
		if (request.action === "status") return { services: [] };
		say(request.action + " " + request.name);
		if (request.name !== "gateway") return null;
		if (request.action === "stop" && stopFails) throw new Error("the new gateway does not stop");
		if (request.action === "stop") await down();
		else if (startFails && version() !== ${JSON.stringify(FROM)}) throw new Error("the new gateway does not start");
		else up();
		return null;
	},
	launch: (args) => { say("supervisor " + args.join(" ")); if (!supervisorStays) supervisor++; },
	saved: () => [{ spec: { name: "gateway", env: { ZGW_PORT: String(web) } }, process: null, stopped: false, lastExit: null }],
};
const launchd = { readText: () => null, out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text), sleep: (ms) => Bun.sleep(Math.min(ms, 5)),
	now: (() => { let clock = 0; return () => (clock += 1000); })(), windows: async () => windows };
if (only === "prepare") {
	await update.systemHelperDeps(launchd, ctx).prepare();
	await down();
	console.log("LOADED " + JSON.stringify(Object.keys(require.cache)));
	process.exit(0);
}
process.exit(await update.helperCommand(launchd, ctx));
`;

interface Install {
	readonly pkg: string;
	/** Runs one update from FROM to TO to its end. */
	readonly update: (options?: { readonly startFails?: boolean; readonly stopFails?: boolean; readonly supervisorStays?: boolean }) => Promise<Ended>;
	/** The files in memory once the helper has prepared itself, named from src/. */
	readonly prepared: () => Promise<ReadonlySet<string>>;
	readonly result: () => Record<string, unknown> | null;
	/** The commands `bun` got and what the supervisor was asked for, since the start. */
	readonly said: () => string[];
	readonly version: () => string;
}

const sources = (src: string) => readdirSync(src, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
	.map((entry) => join(entry.parentPath, entry.name));

function writePackage(folder: string, src: string, version: string, strategies: readonly string[]): void {
	cpSync(src, join(folder, "src"), { recursive: true });
	writeFileSync(join(folder, "package.json"), JSON.stringify({ name: "zigmini", version, zigmini: { updateStrategies: strategies } }));
}

async function withInstall(m: Modules, strategies: readonly string[], body: (install: Install) => Promise<void>): Promise<void> {
	const base = realpathSync(mkdtempSync(join(tmpdir(), "zgw-package-swap-")));
	const pkg = join(base, "bun/install/global/node_modules/zigmini");
	const [home, old, next, said, bun, driver] = ["home", "old", "next", "said", "bun.sh", "driver.ts"].map((name) => join(base, name)) as [string, string, string, string, string, string];
	try {
		writePackage(old, m.src, FROM, strategies);
		writePackage(next, m.src, TO, strategies);
		const launchd = join(next, "src/cli/launchd.ts");
		for (const file of sources(join(next, "src"))) {
			if (file !== launchd) appendFileSync(file, askFor(`./${relative(dirname(file), launchd)}`));
		}
		appendFileSync(launchd, `\nexport function ${NEW_NAME}(): void {}\n`);
		mkdirSync(dirname(pkg), { recursive: true });
		cpSync(old, pkg, { recursive: true });
		for (const folder of ["data", "omo", "update"]) mkdirSync(join(home, folder), { recursive: true });
		writeFileSync(join(home, "language"), "ko\n");
		writeFileSync(join(home, "data", "gateway.sqlite"), "after the backup");
		writeFileSync(join(home, "backup.sqlite"), "the backup");
		writeFileSync(join(home, "update", "request.json"), JSON.stringify({ id: "u1", from: FROM, to: TO, source: `zigmini@${TO}`, noticeChanged: false, engineChanged: false,
			backup: join(home, "backup.sqlite"), origin: "cli", requestedAt: new Date().toISOString() }));
		writeFileSync(said, "");
		writeFileSync(bun, `#!/bin/sh
put() { rm -rf '${pkg}' && cp -R "$1" '${pkg}'; }
case "$1 $3" in
	"pm --filename") echo "bun pack" >> '${said}'; echo packed > "$4" ;;
	"add "*.tgz) echo "bun add old" >> '${said}'; put '${old}' ;;
	"add "*) echo "bun add new" >> '${said}'; put '${next}' ;;
	*) echo "bun $2" >> '${said}'; echo "ZGW_HANDOFF PROMOTED" ;;
esac
`);
		chmodSync(bun, 0o755);
		writeFileSync(driver, DRIVER);
		const run = (options: object) => runBun([driver, JSON.stringify({ pkg, home, bun, said, ...options })], base);
		await body({
			pkg,
			update: (options = {}) => run(options),
			prepared: async () => {
				const { code, out } = await run({ only: "prepare" });
				strictEqual(code, 0, out);
				const line = out.split("\n").find((text) => text.startsWith("LOADED "))!;
				return new Set((JSON.parse(line.slice("LOADED ".length)) as string[]).map((file) => relative(join(pkg, "src"), file)));
			},
			result: () => {
				const state = join(home, "update", "state.json");
				return existsSync(state) ? (JSON.parse(readFileSync(state, "utf8")) as { result: Record<string, unknown> | null }).result : null;
			},
			said: () => readFileSync(said, "utf8").split("\n").filter(Boolean),
			version: () => (JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")) as { version: string }).version,
		});
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
}

const HANDOFF = ["generationHandoff"];
const transpiler = new Bun.Transpiler({ loader: "ts" });

/** Every file the modules of `entries` bring in at their own load, and what each loads later. Paths are named from src/. */
function loads(src: string, entries: readonly string[]) {
	const files = new Set<string>();
	const late: { readonly from: string; readonly to: string }[] = [];
	const computed: string[] = [];
	for (const todo = [...entries]; todo.length > 0;) {
		const file = todo.pop()!;
		if (files.has(file)) continue;
		files.add(file);
		if (!file.endsWith(".ts")) continue;
		const text = readFileSync(join(src, file), "utf8");
		const imports = transpiler.scanImports(text);
		for (const { kind, path } of imports) {
			if (!path.startsWith(".")) continue;
			const to = relative(src, join(src, dirname(file), path));
			if (kind === "import-statement") todo.push(to);
			else late.push({ from: file, to });
		}
		// An import() of a computed path is in no list of the transpiler.
		const calls = transpiler.transformSync(text).match(/\bimport\(/g)?.length ?? 0;
		if (calls > imports.filter(({ kind }) => kind === "dynamic-import").length) computed.push(file);
	}
	return { late, computed };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an update to a version with other names goes to its last step: the new version's supervisor", run: async (m) => {
		for (const [strategies, restarts] of [[HANDOFF, ["bun _update-handoff"]], [[], ["restart bridge", "restart gateway"]]] as const) {
			await withInstall(m, strategies, async (install) => {
				const ended = await install.update();
				strictEqual(ended.code, 0, ended.out);
				deepStrictEqual(install.said(), ["bun pack", "bun add new", ...restarts, "supervisor --take-over"], ended.out);
				const result = install.result();
				deepStrictEqual([result?.ok, result?.supervisorError, install.version()], [true, undefined, TO], ended.out);
				// The version it changed to is whole: a process that starts from it loads the same files.
				const fresh = await runBun(["-e", `await import(${JSON.stringify(join(install.pkg, "src/supervisor/commands.ts"))}); console.log("whole")`], install.pkg);
				strictEqual(fresh.out, "whole\n");
			});
		}
	} },
	{ name: "an update whose new gateway does not start is rolled back to the end, on the files of the old version", run: (m) => withInstall(m, [], async (install) => {
		const ended = await install.update({ startFails: true });
		strictEqual(ended.code, 1, ended.out);
		deepStrictEqual(install.said(), ["bun pack", "bun add new", "restart bridge", "restart gateway", "stop gateway", "stop bridge", "bun add old", "restart bridge", "restart gateway"], ended.out);
		const result = install.result();
		deepStrictEqual([result?.ok, result?.rolledBack, result?.omo, install.version()], [false, true, "ready", FROM], ended.out);
		ok(String(result?.message).includes("the new gateway does not start"), String(result?.message));
	}) },
	{ name: "a way back whose gateway did not stop says so and still brings the old version up", run: (m) => withInstall(m, [], async (install) => {
		const ended = await install.update({ startFails: true, stopFails: true });
		strictEqual(ended.code, 1, ended.out);
		const result = install.result();
		deepStrictEqual([result?.ok, result?.rolledBack, result?.omo, install.version()], [false, false, "ready", FROM], ended.out);
		ok(String(result?.message).includes("정지: the new gateway does not stop"), String(result?.message));
	}) },
	{ name: "a helper that cannot load the files of its later steps changes nothing and says why", run: (m) => withInstall(m, HANDOFF, async (install) => {
		appendFileSync(join(install.pkg, "src/supervisor/services.ts"), askFor("../cli/launchd.ts"));
		const ended = await install.update();
		strictEqual(ended.code, 1, ended.out);
		deepStrictEqual([install.said(), install.version()], [[], FROM]);
		const result = install.result();
		deepStrictEqual([result?.ok, result?.rolledBack], [false, false]);
		ok(String(result?.message).includes(NEW_NAME), String(result?.message));
	}) },
	{ name: "a supervisor that stays the old version's is told in the result of an update that worked", run: (m) => withInstall(m, HANDOFF, async (install) => {
		const ended = await install.update({ supervisorStays: true });
		strictEqual(ended.code, 0, ended.out);
		const result = install.result();
		deepStrictEqual([result?.ok, result?.rolledBack, install.version()], [true, false, TO], ended.out);
		ok(String(result?.supervisorError).includes("supervisor.log"), String(result?.supervisorError));
		ok(String(result?.message).includes(String(result?.supervisorError)), String(result?.message));
	}) },
	{ name: "every file the helper's code loads later is in memory before the package changes", run: (m) => withInstall(m, HANDOFF, async (install) => {
		const loaded = await install.prepared();
		const { late, computed } = loads(m.src, ["update/cli.ts", "supervisor/commands.ts"]);
		// A process of its own: launchd starts src/cli/launchd.ts with an argument for it, and the helper never does.
		const missing = late.filter(({ from, to }) => !loaded.has(to) && !(from === "cli/launchd.ts" && to === "cli/service-watch.ts"));
		deepStrictEqual(missing, [], "load these in windowsServices().prepare (src/update/cli.ts), or the update breaks when their names change");
		// These load files of the engine, from the folder of its version, which an update leaves as it is.
		deepStrictEqual(computed.sort(), ["engine/rpc-socket.ts", "engine/sdk.ts"]);
		ok(late.some(({ to }) => to === "supervisor/commands.ts"), "the search still finds the file of bug 970");
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/update/cli.ts", anchor: "function windowsServices(" },
	// The rest of helperCommand is watched by updater-rerun.guards.ts.
	{ file: "src/update/cli.ts", anchor: "const result = await runHelper(request, systemHelperDeps(", lines: 1 },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({ src });
