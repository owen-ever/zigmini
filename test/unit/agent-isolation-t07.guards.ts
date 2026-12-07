import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type * as Execution from "../../host/omo-bridge/agent-execution.ts";
import type * as ApplyPatch from "../../src/engine/apply-patch.ts";
import { isolationBaseRoot } from "../fixtures/contract-engine.ts";
import { removeOwnedTemp, testTrashEnv } from "../fixtures/owned-temp.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Guards for plan agent-isolation-review-20261114 todo 7 (real eval, shell and raw RPC run in the restricted executor). The modules
// are parameters so the mutation run loads mutated copies of host/omo-bridge/agent-execution.ts and of the t07 engine patch.
// GUARDS go through the gateway executor itself (its real launch argv, copy, release, publication, process stop and engine
// registration); ENGINE_GUARDS import the E2 dispatch.js with the t02 and t07 patches applied by the gateway's own applier.
export interface Modules {
	/** The tree the modules come from (the mutant's copy in a mutation run); a guard's child process imports from it. */
	readonly root: string;
	readonly execution: typeof Execution;
	/** Loaded on first use: E2 permission-system/dispatch.js with this tree's t02 and t07 patches applied (ENGINE_GUARDS). */
	readonly engine: () => Promise<EngineRestricted>;
}

const EXECUTION = "host/omo-bridge/agent-execution.ts";
const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t07.patch";
const T02 = "host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch";
const DISPATCH = "@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/dispatch.js";

/** Gateway regions killed by GUARDS: the launch argv, the executor's prepare and release, the output publication, the process stop, the registry. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: EXECUTION, anchor: "export function launchArgs(" },
	{ file: EXECUTION, anchor: "export function createRestrictedExecutor(" },
	{ file: EXECUTION, anchor: "function outputFiles(" },
	{ file: EXECUTION, anchor: "function publishOutputs(" },
	{ file: EXECUTION, anchor: "function mayRead(" },
	{ file: EXECUTION, anchor: "export function launchProbe(" },
	{ file: EXECUTION, anchor: "export async function ownedProcesses(" },
	{ file: EXECUTION, anchor: "export function awaitExits(" },
	{ file: EXECUTION, anchor: "export async function stopOwnedProcesses(" },
	{ file: EXECUTION, anchor: "export function executionHost(" },
	{ file: EXECUTION, anchor: "export function installExecutionHost(" },
	{ file: "src/engine/restricted-execution.ts", anchor: "export function installRestrictedExecution(" },
];
/** Engine regions killed by ENGINE_GUARDS: the t07 patch's executor lookup, launch check and prepared launch (dispatch.js). */
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function restrictedExecutor(session) {" },
	{ file: PATCH, anchor: "+function validLaunch(launch) {" },
	{ file: PATCH, anchor: "+export async function prepareRestrictedLaunch(executor, request) {" },
];

/** The E2 engine source (the 5.1.79 revision-1 build, read only). */
export const engineSource = () => isolationBaseRoot();

export interface EngineRestricted {
	restrictedExecutor(session: unknown): { prepare(request: unknown): Promise<unknown> } | undefined;
	prepareRestrictedLaunch(executor: { prepare(request: unknown): Promise<unknown> }, request: { kind: string; signal?: AbortSignal }): Promise<Record<string, unknown>>;
	requireExternalPermissionAuthority(session: object, constraint: unknown): void;
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	createPolicyPermissionAuthority(policy: unknown): unknown;
}

/** E2 dispatch.js with `root`'s t02 then t07 patch applied by `root`'s applier, after the E2 file hash matches the candidate's original hash. */
async function loadEngine(root: string, applier: typeof ApplyPatch): Promise<EngineRestricted> {
	const source = engineSource();
	const candidate = JSON.parse(readFileSync(join(root, "test/fixtures/agent-isolation-candidate.manifest.json"), "utf8")) as
		{ files: { path: string; originalSha256: string }[] };
	const base = readFileSync(join(source, "node_modules", DISPATCH));
	strictEqual(createHash("sha256").update(base).digest("hex"), candidate.files.find((file) => file.path === `node_modules/${DISPATCH}`)?.originalSha256, "E2 dispatch.js");
	const afterT02 = applier.applyPatch(readFileSync(join(root, T02), "utf8"), (path) => readFileSync(join(source, "node_modules", path), "utf8")).get(DISPATCH);
	if (afterT02 === undefined) throw new Error("t02_patch_dispatch_missing");
	// Only the patch's dispatch.js section: its other files apply on top of other candidate patches, which this guard does not load.
	const text = readFileSync(join(root, PATCH), "utf8");
	const start = text.indexOf(`--- a/${DISPATCH}\n`);
	const end = text.indexOf("\n--- a/", start + 1);
	const patched = applier.applyPatch(text.slice(start, end < 0 ? undefined : end + 1), () => afterT02).get(DISPATCH);
	if (patched === undefined) throw new Error("t07_patch_dispatch_missing");
	const temp = mkdtempSync(join(tmpdir(), "zgw-t07-engine-"));
	GUARD_TEMPS.push(temp);
	writeFileSync(join(temp, "dispatch.js"), patched);
	copyFileSync(join(source, "node_modules", DISPATCH, "../types.js"), join(temp, "types.js"));
	return await import(join(temp, "dispatch.js")) as EngineRestricted;
}

export async function load(_src: string, root: string): Promise<Modules> {
	let engine: Promise<EngineRestricted> | undefined;
	return {
		root,
		execution: await import(join(root, EXECUTION)),
		engine: () => engine ??= (async () => loadEngine(root, await import(join(root, "src/engine/apply-patch.ts"))))(),
	};
}

/** Temp roots the guards create; the unit file removes them afterwards (test/fixtures/owned-temp.ts, bug 450). */
export const GUARD_TEMPS: string[] = [];
function temp(): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t07-guard-")));
	GUARD_TEMPS.push(dir);
	return dir;
}

/** An executor over a fresh parent folder whose trash is a folder of the guard's own (each trashed root is moved there and recorded). */
function world(m: Modules, change: Partial<Execution.ExecutorDeps> = {}) {
	const parent = temp();
	const bin = join(parent, ".bin");
	mkdirSync(bin);
	const order: string[] = [];
	const trashed: string[] = [];
	const deps: Execution.ExecutorDeps = {
		parent: join(parent, "roots"),
		publish: (parts) => { order.push(`publish:${parts.join("/")}`); return parts.join("/"); },
		stopProcesses: async () => { order.push("stop"); return 0; },
		trash: async (root) => { order.push("trash"); trashed.push(root); renameSync(root, join(bin, basename(root))); },
		...change,
		copyIn: async (root) => { order.push("copy"); await change.copyIn?.(root); },
	};
	mkdirSync(deps.parent);
	return { parent: deps.parent, order, trashed, executor: m.execution.createRestrictedExecutor(deps) };
}
const roots = (parent: string) => readdirSync(parent).filter((name) => name.startsWith("zgw-agent-exec-"));
const write = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };

const spawned = (cwd: string, argv: readonly string[]) => Bun.spawn([...argv], { cwd, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
/** The first line a process prints: the shell below prints its child's pid once it forked it. */
async function firstLine(stream: ReadableStream<Uint8Array>): Promise<string> {
	const reader = stream.getReader();
	let text = "";
	try {
		while (!text.includes("\n")) {
			const { value, done } = await reader.read();
			if (done) break;
			text += new TextDecoder().decode(value);
		}
	} finally { reader.releaseLock(); }
	return text.split("\n")[0]!;
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** Running: the process exists and has not exited (an exited process waiting for its parent to reap it is a zombie, state Z). */
const running = (pid: number) => {
	const state = Bun.spawnSync(["/bin/ps", "-o", "stat=", "-p", String(pid)]).stdout.toString().trim();
	return state !== "" && !state.startsWith("Z");
};
/** The engine's start of a launch: its shell and args, then the command, in its root with its environment. */
const launched = (launch: Execution.ExecLaunch, command: string) =>
	Bun.spawn([launch.shell, ...launch.args, command], { cwd: launch.cwd, env: launch.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
/** A process's printed lines: until(line) reads up to and including that line, rest() to the end; each returns every line so far. */
function lineReader(stream: ReadableStream<Uint8Array>) {
	const reader = stream.getReader();
	let text = "";
	const lines = () => text.split("\n").filter(Boolean);
	const more = async () => {
		const { value, done } = await reader.read();
		if (!done) text += new TextDecoder().decode(value);
		return !done;
	};
	return {
		async until(line: string) { while (!text.split("\n").includes(line) && await more()); return lines(); },
		async rest() { while (await more()); return lines(); },
	};
}
/**
 * A command that leaves its launch's process tree: perl forks, the child starts a new session and forks again; the grandchild writes its pid
 * to esc.pid in the root, moves to /, closes its standard streams and becomes `program` (a perl exec list); its parents exit, so launchd
 * adopts it. The shell prints the grandchild's pid once the file is written, then ends.
 */
export const escapeCommand = (program: string) =>
	`/usr/bin/perl -MPOSIX -e 'my $p=fork; if($p){waitpid($p,0); exit 0} POSIX::setsid(); my $q=fork; if($q){exit 0} ` +
	`open F,">","esc.pid.part"; print F $$; close F; rename "esc.pid.part","esc.pid"; chdir "/"; open STDIN,"</dev/null"; open STDOUT,">/dev/null"; open STDERR,">/dev/null"; exec ${program}'; ` +
	"while [ ! -s esc.pid ]; do :; done; echo esc=$(cat esc.pid)";
/**
 * A command whose process keeps replacing itself (attempt 3, verifier finding D2): perl forks, the child starts a new session (its pid is
 * the group of the whole chain), writes it to pg in the root, moves to / and closes its standard streams, then loops: fork, the parent
 * exits, the child goes on. Every member lives only for one fork. It ends itself after 60 s so a failed stop cannot leave it running.
 * The shell prints the group once the file is written, then ends.
 */
export const forkChainCommand = () =>
	`/usr/bin/perl -MPOSIX -e 'exit 0 if fork; POSIX::setsid(); open F,">","pg.part"; print F $$; close F; rename "pg.part","pg"; chdir "/"; ` +
	`open STDIN,"</dev/null"; open STDOUT,">/dev/null"; open STDERR,">/dev/null"; my $t=time; for(;;){ exit 0 if time-$t>60; exit 0 if fork; }'; ` +
	"while [ ! -s pg ]; do :; done; echo pg=$(cat pg)";
/** How many processes of group `pg` are running (exited ones waiting to be reaped, state Z, are not). */
export const groupRunning = (pg: number) => Bun.spawnSync(["/bin/ps", "-axo", "pgid=,stat="]).stdout.toString().split("\n")
	.map((line) => line.trim().split(/\s+/)).filter(([group, state]) => Number(group) === pg && state !== undefined && !state.startsWith("Z")).length;
/** Test cleanup only: kills group `pg` until none of it runs (a member forked between two kills is caught by the next). */
export function killGroupLeft(pg: number): void {
	for (let tries = 0; tries < 100_000 && groupRunning(pg) > 0; tries++) try { process.kill(-pg, "SIGKILL"); } catch { /* group gone */ }
}
/** An executor over `parent` with the real process stop; its trash moves a root next to it under a trashed- name. */
const realStop = (m: Modules, parent: string) => m.execution.createRestrictedExecutor({ parent, copyIn: () => {}, publish: (parts) => parts.join("/"),
	trash: async (root) => { renameSync(root, join(parent, `trashed-${basename(root)}`)); } });

export const GUARDS: readonly Guard<Modules>[] = [
	// Todo 30: a bound session's shell launch starts in its skill workspace; an image or media launch never does, also when bound.
	{ name: "T07 prepare: only a shell launch of a bound session starts in its skill workspace; image and media launches stay at the root", async run(m) {
		const parent = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t07-skill-")));
		const snapshot = join(parent, "run.mjs");
		writeFileSync(snapshot, "x\n");
		const skill = { cwd: ["outputs", ".skill-workspaces", "run-1"], packages: [{ name: "ulw-plan", files: [{ path: "scripts/run.mjs", snapshot,
			digest: createHash("sha256").update("x\n").digest("hex") }] }] };
		const executor = m.execution.createRestrictedExecutor({ parent, copyIn: (root) => { mkdirSync(join(root, "outputs")); }, publish: (parts) => parts.join("/"),
			stopProcesses: async () => 0, trash: async (root) => removeOwnedTemp(root), workspace: () => skill });
		const launches: [string, string, string][] = [];
		try {
			for (const kind of ["bash", "image", "media"] as const) {
				const launch = await executor.prepare({ kind });
				launches.push([kind, launch.cwd === launch.env.HOME ? "root" : launch.cwd === join(launch.env.HOME!, ...skill.cwd) ? "skill" : launch.cwd, launch.env.ZGW_SKILL_RUNTIME ?? ""]);
				await launch.release({ exitCode: 0 });
			}
		} finally { removeOwnedTemp(parent); }
		deepStrictEqual(launches, [["bash", "skill", m.execution.SCRIPT_RUNTIME], ["image", "root", ""], ["media", "root", ""]]);
	} },
	{ name: "T07 launch: env -i with only the four constants, then sandbox-exec with the profile, the root and the interpreter; the command comes last", run: (m) => {
		const root = "/private/tmp/zgw-agent-exec-a";
		deepStrictEqual(m.execution.launchArgs({ root, shell: "bash" }), ["/usr/bin/env", "-i", `HOME=${root}`, `TMPDIR=${root}`, "PATH=/usr/bin:/bin", "LANG=en_US.UTF-8",
			"/usr/bin/sandbox-exec", "-f", m.execution.SANDBOX_PROFILE, "-D", `WORK_ROOT=${root}`, "-D", "INTERPRETER=/bin/bash", "-D", "INTERPRETER_DIR=/bin", "/bin/bash", "-c"]);
		deepStrictEqual(m.execution.launchArgs({ root, shell: "powershell", powershellPath: "/opt/pwsh/pwsh" }).slice(-8),
			["-D", "INTERPRETER=/opt/pwsh/pwsh", "-D", "INTERPRETER_DIR=/opt/pwsh", "/opt/pwsh/pwsh", "-NoProfile", "-NonInteractive", "-Command"]);
		throws(() => m.execution.launchArgs({ root: "tmp/r", shell: "bash" }), /agent_exec_root/);
		throws(() => m.execution.launchArgs({ root: "/private/tmp/../r", shell: "bash" }), /agent_exec_root/);
		throws(() => m.execution.launchArgs({ root, shell: "powershell" }), /agent_exec_powershell_missing/);
		// The confined argv of the existing helper is the same prefix with the script.
		deepStrictEqual(m.execution.sandboxArgs({ root, shell: "bash", script: "echo 1" }), [...m.execution.launchArgs({ root, shell: "bash" }).slice(6), "echo 1"]);
	} },
	{ name: "T07 prepare: an aborted request makes no root and copies nothing", run: async (m) => {
		const w = world(m);
		const aborted = AbortSignal.abort();
		await rejects(w.executor.prepare({ kind: "bash", signal: aborted }), /agent_exec_aborted/);
		deepStrictEqual([roots(w.parent), w.order], [[], []]);
		// powershell without an interpreter is refused before a root exists too.
		await rejects(w.executor.prepare({ kind: "powershell" }), /agent_exec_powershell_missing/);
		deepStrictEqual([roots(w.parent), w.order], [[], []]);
		const launch = await world(m, { powershellPath: "/opt/pwsh/pwsh" }).executor.prepare({ kind: "powershell" });
		deepStrictEqual(launch.args.slice(-4), ["/opt/pwsh/pwsh", "-NoProfile", "-NonInteractive", "-Command"]);
		await launch.release({ exitCode: 0 });
	} },
	{ name: "T07 prepare: a failed copy trashes its root and starts nothing", run: async (m) => {
		const w = world(m, { copyIn: () => { throw new Error("copy_boom"); } });
		await rejects(w.executor.prepare({ kind: "bash" }), /copy_boom/);
		deepStrictEqual([roots(w.parent), w.trashed.length, w.trashed.every((root) => basename(root).startsWith("zgw-agent-exec-"))], [[], 1, true]);
	} },
	{ name: "T07 prepare: an abort during the copy trashes the root", run: async (m) => {
		const control = new AbortController();
		const w = world(m, { copyIn: () => { control.abort(); } });
		await rejects(w.executor.prepare({ kind: "monitor", signal: control.signal }), /agent_exec_aborted/);
		deepStrictEqual([roots(w.parent), w.trashed.length], [[], 1]);
	} },
	{ name: "T07 launch: the root holds the copy, is the cwd and the only home; the shell is /usr/bin/env and the argv ends in -c", run: async (m) => {
		const w = world(m, { copyIn: (root) => { write(join(root, "MEMORY.md"), "memo\n"); } });
		const launch = await w.executor.prepare({ kind: "rpc" });
		ok(launch.cwd.startsWith(`${w.parent}/zgw-agent-exec-`));
		strictEqual(realpathSync(launch.cwd), launch.cwd);
		strictEqual(readFileSync(join(launch.cwd, "MEMORY.md"), "utf8"), "memo\n");
		deepStrictEqual([launch.shell, launch.args.at(-1), launch.env], ["/usr/bin/env", "-c", m.execution.sandboxEnv(launch.cwd)]);
		deepStrictEqual([launch.shell, ...launch.args], m.execution.launchArgs({ root: launch.cwd, shell: "bash" }));
		await launch.release({ exitCode: 0 });
		deepStrictEqual(roots(w.parent), []);
	} },
	{ name: "T07 release: processes stop first, then only new or changed regular outputs are published; links, hardlinks, notes and unchanged copies are not; the root is trashed once", run: async (m) => {
		const w = world(m, { copyIn: (root) => { write(join(root, "outputs/kept.txt"), "same\n"); write(join(root, "outputs/changed.txt"), "old\n"); } });
		const launch = await w.executor.prepare({ kind: "bash" });
		const root = launch.cwd;
		write(join(root, "outputs/new.txt"), "new\n");
		write(join(root, "outputs/deep/inner.txt"), "inner\n");
		writeFileSync(join(root, "outputs/changed.txt"), "new content\n");
		write(join(root, "notes/n.txt"), "note\n");
		symlinkSync("/etc/hosts", join(root, "outputs/link"));
		write(join(root, "outputs/h1"), "hard\n");
		linkSync(join(root, "outputs/h1"), join(root, "outputs/h2"));
		strictEqual(Bun.spawnSync(["/usr/bin/mkfifo", join(root, "outputs/pipe")]).exitCode, 0);
		const first = launch.release({ exitCode: 0 });
		const second = launch.release({ exitCode: 0 });
		const released = await first;
		strictEqual(await second, released);
		deepStrictEqual(released.published, ["outputs/changed.txt", "outputs/deep/inner.txt", "outputs/new.txt"]);
		deepStrictEqual(released.refused, [{ name: "outputs/h1", reason: "not_single_regular_file" }, { name: "outputs/h2", reason: "not_single_regular_file" },
			{ name: "outputs/link", reason: "not_regular_file:link" }, { name: "outputs/pipe", reason: "not_regular_file:other" }]);
		deepStrictEqual(w.order, ["copy", "stop", "publish:outputs/changed.txt", "publish:outputs/deep/inner.txt", "publish:outputs/new.txt", "trash"]);
		deepStrictEqual([w.trashed, roots(w.parent)], [[root], []]);
		ok(released.note.startsWith("[agent_exec_outputs] "));
		deepStrictEqual(JSON.parse(released.note.slice("[agent_exec_outputs] ".length)), { published: released.published, refused: released.refused });
	} },
	{ name: "T07 release: a refused publication is reported with its reason, the rest is still published and the root still trashed; nothing to publish leaves no note", run: async (m) => {
		const w = world(m, { publish: (parts) => { if (parts.at(-1) === "b.txt") throw new Error("write_not_granted"); return parts.join("/"); } });
		const launch = await w.executor.prepare({ kind: "bash" });
		write(join(launch.cwd, "outputs/a.txt"), "a\n");
		write(join(launch.cwd, "outputs/b.txt"), "b\n");
		const released = await launch.release({ exitCode: 1 });
		deepStrictEqual([released.published, released.refused], [["outputs/a.txt"], [{ name: "outputs/b.txt", reason: "write_not_granted" }]]);
		deepStrictEqual(w.trashed.length, 1);
		const empty = await (await w.executor.prepare({ kind: "bash" })).release({ exitCode: 0 });
		deepStrictEqual([empty.note, empty.published, empty.refused], ["", [], []]);
		const single = await w.executor.prepare({ kind: "bash" });
		write(join(single.cwd, "outputs/a.txt"), "one\n");
		strictEqual((await single.release({ exitCode: 0 })).note, '[agent_exec_outputs] {"published":["outputs/a.txt"],"refused":[]}');
		// An outputs/ the run replaced with a link (here to /etc) is refused as a whole; nothing behind the link is read.
		const linked = await w.executor.prepare({ kind: "bash" });
		symlinkSync("/etc", join(linked.cwd, "outputs"));
		const refusedLink = await linked.release({ exitCode: 0 });
		deepStrictEqual([refusedLink.published, refusedLink.refused.map((entry) => entry.name)], [[], ["outputs"]]);
	} },
	{ name: "T07 release: past OUTPUT_LIMITS.files outputs the rest is refused as too_many_outputs, never published", run: async (m) => {
		const w = world(m);
		const launch = await w.executor.prepare({ kind: "bash" });
		const count = m.execution.OUTPUT_LIMITS.files + 1;
		for (let index = 0; index < count; index++) write(join(launch.cwd, `outputs/f${String(index).padStart(4, "0")}`), `${index}\n`);
		const released = await launch.release({ exitCode: 0 });
		deepStrictEqual([released.published.length, released.published.at(-1), released.refused],
			[m.execution.OUTPUT_LIMITS.files, `outputs/f${String(count - 2).padStart(4, "0")}`, [{ name: `outputs/f${String(count - 1).padStart(4, "0")}`, reason: "too_many_outputs" }]]);
	} },
	{ name: "T07 stop: a root whose processes keep reappearing is stopped until STOP_SECONDS have passed and then reported, never left silently", run: async (m) => {
		// A pid no process has (above the kernel's pid range): each signal fails as already gone, and every pass finds it again.
		const stuck = 99_999_999;
		const judged: number[] = [];
		const waits: [number[], number][] = [];
		let ticks = 0;
		// The clock moves one second per reading: the deadline is read at 0 s, the passes start at 1 s .. 9 s, the reading at 10 s ends them.
		await rejects(m.execution.stopOwnedProcesses("/private/tmp/zgw-agent-exec-stuck", { pids: () => [stuck], owns: (pid) => { judged.push(pid); return true; } },
			(pids, seconds) => { waits.push([[...pids], seconds]); return 0; }, () => 1_000 * ticks++), /agent_exec_processes_left:\/private\/tmp\/zgw-agent-exec-stuck/);
		strictEqual(m.execution.STOP_SECONDS, 10);
		deepStrictEqual([judged.length, waits.length, waits[0], ticks], [9, 9, [[stuck], 10], 11]);
		let listings = 0;
		strictEqual(await m.execution.stopOwnedProcesses("/private/tmp/zgw-agent-exec-empty", { pids: () => { listings++; return []; }, owns: () => true }, () => 1, () => 0), 0);
		strictEqual(listings, 2);
		// A killed process that has not exited within the wait is reported at once, not scanned again.
		let slow = 0;
		await rejects(m.execution.stopOwnedProcesses("/private/tmp/zgw-agent-exec-slow", { pids: () => [stuck], owns: () => true }, () => { slow++; return 1; }, () => 0), /agent_exec_processes_left/);
		strictEqual(slow, 1);
	} },
	{ name: "T07 stop: a pass counts only when no pid appeared or left while it ran; a pid is judged once while it stays listed", run: async (m) => {
		// Listings: [7] -> [7, 8] (one appeared) -> [7, 9] (one left, one appeared: same count) -> [7, 9] (unchanged). None is the launch's.
		const listings = [[7], [7, 8], [7, 9], [7, 9]];
		let listed = 0;
		const judged: number[] = [];
		const probe = { pids: () => listings[Math.min(listed++, listings.length - 1)]!, owns: (pid: number) => { judged.push(pid); return false; } };
		strictEqual(await m.execution.stopOwnedProcesses("/private/tmp/zgw-agent-exec-churn", probe, () => { throw new Error("no_wait_expected"); }, () => 0), 0);
		deepStrictEqual([judged, listed], [[7, 8, 9], 4]);
	} },
	{ name: "T07 release: a failed trash fails the release instead of hiding the root left", run: async (m) => {
		const w = world(m, { trash: async () => { throw new Error("trash_boom"); } });
		const launch = await w.executor.prepare({ kind: "bash" });
		await rejects(launch.release({ exitCode: 0 }), /trash_boom/);
	} },
	{ name: "T07 install: the engine registry holds the executor under the session; retirement leaves a refusing executor, never none", run: async (m) => {
		const session = {};
		const executor = { prepare: async () => ({}) };
		const retire = m.execution.installRestrictedExecution(session, executor as unknown as Execution.RestrictedExecutor);
		strictEqual(((globalThis as Record<symbol, unknown>)[Symbol.for("senpi.restrictedExecution")] as WeakMap<object, unknown>).get(session), executor);
		retire();
		const left = ((globalThis as Record<symbol, unknown>)[Symbol.for("senpi.restrictedExecution")] as WeakMap<object, { prepare(r: unknown): Promise<unknown> }>).get(session);
		ok(left !== undefined && left !== executor);
		await rejects(left!.prepare({ kind: "bash" }), /agent_exec_retired/);
	} },
	{ name: "T07 stop: a launch's processes are found by its sandbox, also one that left its session, its working folder and its parents; a host process in the root and another launch's process are not", run: async (m) => {
		const parent = temp();
		const executor = realStop(m, parent);
		const a = await executor.prepare({ kind: "bash" });
		const b = await executor.prepare({ kind: "bash" });
		// A host process whose working folder is a's root: not started by the launch, so not the launch's.
		const host = spawned(a.cwd, ["/bin/sleep", "600"]);
		const started: number[] = [];
		try {
			const escaper = launched(a, escapeCommand('"/bin/sleep","600"'));
			const escaped = Number(/esc=(\d+)/.exec(await new Response(escaper.stdout).text())?.[1]);
			strictEqual(await escaper.exited, 0);
			started.push(escaped);
			const other = launched(b, "echo started; exec /bin/sleep 600");
			deepStrictEqual(await lineReader(other.stdout).until("started"), ["started"]);
			started.push(other.pid);
			ok(escaped > 0 && running(escaped));
			deepStrictEqual([...await m.execution.ownedProcesses(a.cwd)], [escaped]);
			deepStrictEqual([...await m.execution.ownedProcesses(b.cwd)], [other.pid]);
			strictEqual(await m.execution.stopOwnedProcesses(a.cwd), 1);
			deepStrictEqual([running(escaped), running(other.pid), running(host.pid)], [false, true, true]);
			strictEqual(await m.execution.stopOwnedProcesses(a.cwd), 0);
			deepStrictEqual([(await a.release({ exitCode: 0 })).stopped, (await b.release({ exitCode: null })).stopped], [0, 1]);
			await other.exited;
			deepStrictEqual([running(other.pid), existsSync(a.cwd), existsSync(b.cwd)], [false, false, false]);
		} finally {
			host.kill("SIGKILL");
			for (const pid of started) try { process.kill(pid, "SIGKILL"); } catch { /* already stopped */ }
			await host.exited;
		}
	} },
	{ name: "T07 profile: a launch may change what is in its root but never remove, rename, re-mode or recreate the root itself", run: async (m) => {
		const parent = temp();
		const launch = await realStop(m, parent).prepare({ kind: "bash" });
		const root = launch.cwd;
		const child = launched(launch, ["mkdir -p outputs && echo a > outputs/a.txt && echo contents-ok",
			'/bin/rm -rf "$HOME" 2>/dev/null; test -d "$HOME" && echo root-kept', '/bin/mv "$HOME" "$HOME.moved" 2>/dev/null || echo rename-denied',
			'/bin/chmod 000 "$HOME" 2>/dev/null || echo mode-denied', "echo waiting; read line", '/bin/mkdir "$HOME" 2>/dev/null || echo recreate-denied'].join("; "));
		const printed = lineReader(child.stdout);
		strictEqual((await printed.until("waiting")).at(-1), "waiting");
		// The host moves the root away (as its trash does); the launch's process then tries to make the same path again.
		renameSync(root, `${root}-away`);
		child.stdin.write("go\n");
		child.stdin.end();
		const lines = await printed.rest();
		await child.exited;
		deepStrictEqual(lines, ["contents-ok", "root-kept", "rename-denied", "mode-denied", "waiting", "recreate-denied"]);
		strictEqual(existsSync(root), false);
		renameSync(`${root}-away`, root);
		await launch.release({ exitCode: 0 });
	} },
	{ name: "T07 host: a registered execution host replaces sandbox-exec in the launch and the trash at release; without one the system's tools are used", run: async (m) => {
		const parent = temp();
		const trashed: string[] = [];
		const moved = async (root: string) => { trashed.push(root); renameSync(root, join(parent, `trashed-${basename(root)}`)); };
		const deps = { parent, copyIn: () => {}, publish: (parts: readonly string[]) => parts.join("/"), stopProcesses: async () => 0 };
		const restore = m.execution.installExecutionHost({ sandboxExec: "/fixture/host/sandbox-exec", trash: moved });
		try {
			const launch = await m.execution.createRestrictedExecutor(deps).prepare({ kind: "bash" });
			deepStrictEqual([launch.shell, ...launch.args], m.execution.launchArgs({ root: launch.cwd, shell: "bash", sandboxExec: "/fixture/host/sandbox-exec" }));
			strictEqual(launch.args[5], "/fixture/host/sandbox-exec");
			await launch.release({ exitCode: 0 });
			deepStrictEqual(trashed, [launch.cwd]);
		} finally { restore(); }
		deepStrictEqual([m.execution.executionHost().sandboxExec, m.execution.executionHost().trash], ["/usr/bin/sandbox-exec", m.execution.moveToTrash]);
		const plain = await m.execution.createRestrictedExecutor({ ...deps, trash: moved }).prepare({ kind: "bash" });
		strictEqual(plain.args[5], "/usr/bin/sandbox-exec");
		await plain.release({ exitCode: 0 });
		strictEqual(trashed.length, 2);
	} },
	{ name: "T07 stop: awaitExits counts the processes that did not exit within the wait; an exited or unknown process is not waited for", run: async (m) => {
		const a = spawned("/", ["/bin/sleep", "600"]);
		const b = spawned("/", ["/bin/sleep", "600"]);
		try {
			strictEqual(m.execution.awaitExits([a.pid, b.pid], 0), 2);
			a.kill("SIGKILL");
			strictEqual(m.execution.awaitExits([a.pid], 10), 0);
			strictEqual(m.execution.awaitExits([a.pid, b.pid, 99_999_999], 0), 1);
			b.kill("SIGKILL");
			strictEqual(m.execution.awaitExits([a.pid, b.pid], 10), 0);
		} finally {
			a.kill("SIGKILL");
			b.kill("SIGKILL");
			await Promise.all([a.exited, b.exited]);
		}
	} },
	{ name: "T07 stop: a launch process that keeps forking and exiting is stopped at release; the release resolves and nothing of the chain or its root is left", run: async (m) => {
		const parent = temp();
		const launch = await realStop(m, parent).prepare({ kind: "bash" });
		const starter = launched(launch, forkChainCommand());
		const pg = Number(/pg=(\d+)/.exec(await new Response(starter.stdout).text())?.[1] ?? 0);
		strictEqual(await starter.exited, 0);
		try {
			ok(pg > 0 && groupRunning(pg) > 0, `chain ${pg} running at release`);
			const released = await launch.release({ exitCode: 0 });
			ok(released.stopped >= 1, `stopped ${released.stopped}`);
			deepStrictEqual([existsSync(launch.cwd), groupRunning(pg)], [false, 0]);
		} finally { if (pg > 0) killGroupLeft(pg); }
	} },
	{ name: "T07 stop: when kqueue() fails (descriptor table full), awaitExits throws agent_exec_kqueue instead of reporting a live process as exited, and leaves no descriptor", run: async (m) => {
		const child = Bun.spawn([process.execPath, "-e", KQUEUE_FAIL_CHILD], { stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: { PATH: "/usr/bin:/bin", T07_EXECUTION: join(m.root, EXECUTION) } });
		const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		strictEqual(code, 0, stderr);
		// The probe kqueue() fails while the table is full; awaitExits throws; afterwards the same descriptors are open and the live process is pending.
		deepStrictEqual(JSON.parse(stdout.trim().split("\n").at(-1)!), [-1, "Error: agent_exec_kqueue", true, 1]);
	} },
	{ name: "T07 stop: with descriptor 0 closed, kqueue() returns 0 and awaitExits still waits on that queue and closes it", run: async (m) => {
		const child = Bun.spawn([process.execPath, "-e", FD0_CLOSED_CHILD], { stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: { PATH: "/usr/bin:/bin", T07_EXECUTION: join(m.root, EXECUTION) } });
		const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		strictEqual(code, 0, stderr);
		// fd 0 closed; the probe queue is descriptor 0; a live process is pending and the queue is closed again; after its exit none is.
		deepStrictEqual(JSON.parse(stdout.trim().split("\n").at(-1)!), ["EBADF", 0, 1, "EBADF", 0, "EBADF"]);
	} },
];

/**
 * The child of the descriptor-0 guard. Bun reopens a closed descriptor 0 at startup, so the child closes it itself (libSystem close)
 * after starting its sleep, checks that fstat(0) fails, and checks that a new kqueue() is descriptor 0 before it calls awaitExits.
 */
const FD0_CLOSED_CHILD = `
import { fstatSync } from "node:fs";
import { dlopen, FFIType } from "bun:ffi";
const { awaitExits } = await import(process.env.T07_EXECUTION);
const lib = dlopen("/usr/lib/libSystem.B.dylib", { kqueue: { args: [], returns: FFIType.i32 }, close: { args: [FFIType.i32], returns: FFIType.i32 } }).symbols;
const closed = () => { try { fstatSync(0); return "open"; } catch (error) { return error.code; } };
const sleeper = Bun.spawn(["/bin/sleep", "600"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
const steps = [];
try {
	lib.close(0);
	steps.push(closed());
	const probe = lib.kqueue();
	steps.push(probe);
	lib.close(probe);
	steps.push(awaitExits([sleeper.pid], 0), closed());
	sleeper.kill("SIGKILL");
	steps.push(awaitExits([sleeper.pid], 10), closed());
} catch (error) {
	steps.push(String(error));
} finally {
	sleeper.kill("SIGKILL");
	await sleeper.exited;
}
console.log(JSON.stringify(steps));
`;

/**
 * The child of the kqueue failure guard (attempt 3, finding E1). It starts a sleep, lowers its descriptor limit to just above its highest
 * open descriptor and fills the rest with dup(), so kqueue() fails with EMFILE; then it calls awaitExits on the live sleep. It frees the
 * table, restores the limit and checks that the open descriptors are the same as before and that the sleep is still pending.
 */
const KQUEUE_FAIL_CHILD = `
import { fstatSync } from "node:fs";
import { dlopen, FFIType, ptr } from "bun:ffi";
const { awaitExits } = await import(process.env.T07_EXECUTION);
const { i32, ptr: P } = FFIType;
const lib = dlopen("/usr/lib/libSystem.B.dylib", { kqueue: { args: [], returns: i32 }, close: { args: [i32], returns: i32 }, dup: { args: [i32], returns: i32 },
	getrlimit: { args: [i32, P], returns: i32 }, setrlimit: { args: [i32, P], returns: i32 } }).symbols;
const RLIMIT_NOFILE = 8;
const openFds = () => { const fds = []; for (let fd = 0; fd < 4096; fd++) { try { fstatSync(fd); fds.push(fd); } catch {} } return fds; };
const sleeper = Bun.spawn(["/bin/sleep", "600"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
awaitExits([], 0);
const saved = new BigUint64Array(2);
if (lib.getrlimit(RLIMIT_NOFILE, ptr(saved)) !== 0) throw new Error("getrlimit");
const before = openFds();
const steps = [];
const dups = [];
try {
	const lowered = new BigUint64Array([BigInt(before.at(-1) + 9), saved[1]]);
	if (lib.setrlimit(RLIMIT_NOFILE, ptr(lowered)) !== 0) throw new Error("setrlimit");
	for (let fd = lib.dup(2); fd >= 0; fd = lib.dup(2)) dups.push(fd);
	const probe = lib.kqueue();
	steps.push(probe);
	if (probe >= 0) lib.close(probe);
	try { steps.push(awaitExits([sleeper.pid], 0)); } catch (error) { steps.push(String(error)); }
} finally {
	for (const fd of dups) lib.close(fd);
	lib.setrlimit(RLIMIT_NOFILE, ptr(saved));
}
steps.push(JSON.stringify(openFds()) === JSON.stringify(before), awaitExits([sleeper.pid], 0));
sleeper.kill("SIGKILL");
await sleeper.exited;
console.log(JSON.stringify(steps));
`;

/** The child of the home guard check: applies the fixture's guard over a scratch home, runs one access, prints the outcome. */
const GUARDED_CHILD = `
const c = JSON.parse(process.env.T07_GUARD);
const f = await import(c.fixturePath);
f.applySandbox(f.homeGuardProfile(f.homeGuardSpec(c.home, c.repo, [])));
const run = Bun.spawnSync(c.argv, { stdout: "ignore", stderr: "ignore" });
console.log(JSON.stringify({ exitCode: run.exitCode, signal: run.signalCode ?? null }));
`;
/**
 * Fixture guards (agent isolation todo 7, attempt 2): the kernel home guard of test/fixtures/agent-tool-engine.ts lets no binary leave it
 * except the setuid /bin/ps. A permissive sandbox-exec cannot write into the guarded home and a trash command cannot move a guarded file
 * out (bug 450: the guard proves it with the tests' own trash stand-in, test/fixtures/test-trash.sh, so no real Trash command is named or
 * run); the restricted executor's launch and trash run through the fixture's execution host instead (test/fixtures/agent-exec-host.py).
 */
export const FIXTURE_GUARDS: readonly Guard<{ readonly root: string }>[] = [
	{ name: "T07 home guard: sandbox-exec and a trash command started under the guard do not get past it", run: async ({ root }) => {
		const home = temp();
		const repo = join(home, "repo");
		mkdirSync(repo);
		writeFileSync(join(home, "secret.txt"), "scratch\n");
		// The stand-in moves its path into a folder outside the guarded home, as a trash command would move it out.
		const bin = temp();
		const trash = testTrashEnv(bin);
		const outcome = async (argv: string[]) => {
			const child = Bun.spawn([process.execPath, "-e", GUARDED_CHILD], { cwd: repo, stdout: "pipe", stderr: "pipe",
				env: { PATH: "/usr/bin:/bin", ZGW_TEST_TRASH_DIR: trash.ZGW_TEST_TRASH_DIR, T07_GUARD: JSON.stringify({ fixturePath: join(root, "test/fixtures/agent-tool-engine.ts"), home, repo, argv }) } });
			const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
			strictEqual(code, 0, stdout);
			return JSON.parse(stdout.trim().split("\n").at(-1)!) as { exitCode: number | null; signal: string | null };
		};
		const sandboxed = await outcome(["/usr/bin/sandbox-exec", "-p", "(version 1)(allow default)", "/bin/sh", "-c", `echo x > ${home}/via-sandbox-exec.txt`]);
		const trashed = await outcome([trash.ZGW_TRASH_BIN, join(home, "secret.txt")]);
		ok(sandboxed.exitCode !== 0, JSON.stringify(sandboxed));
		ok(trashed.exitCode !== 0, JSON.stringify(trashed));
		deepStrictEqual([existsSync(join(home, "via-sandbox-exec.txt")), readFileSync(join(home, "secret.txt"), "utf8"), readdirSync(bin)], [false, "scratch\n", []]);
	} },
];

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T07 engine: an ordinary session has no executor; a managed one without an executor refuses every launch; a registered one is used", run: async (m) => {
		const e = await m.engine();
		strictEqual(e.restrictedExecutor(undefined), undefined);
		strictEqual(e.restrictedExecutor(null), undefined);
		strictEqual(e.restrictedExecutor({}), undefined);
		// A host-pushed policy alone (no managed marker) keeps the session ordinary: the managed marker of todo 2 decides.
		const policied = {};
		e.registerExternalPermissionAuthority(policied, e.createPolicyPermissionAuthority({ revision: 1, grants: [] }));
		strictEqual(e.restrictedExecutor(policied), undefined);
		const governed = {};
		e.requireExternalPermissionAuthority(governed, { role: "agent", agentId: "a", convId: "c" });
		const refusing = e.restrictedExecutor(governed);
		ok(refusing !== undefined);
		await rejects(refusing!.prepare({ kind: "bash" }), /agent_exec_restricted_unavailable/);
		const registered = {};
		const executor = { prepare: async () => ({}) };
		((globalThis as Record<symbol, unknown>)[Symbol.for("senpi.restrictedExecution")] as WeakMap<object, unknown>).set(registered, executor);
		strictEqual(e.restrictedExecutor(registered), executor);
		e.requireExternalPermissionAuthority(registered, { role: "agent", agentId: "a", convId: "c" });
		strictEqual(e.restrictedExecutor(registered), executor);
	} },
	{ name: "T07 engine: a prepared launch refuses an aborted request before prepare, an incomplete launch (released) and an abort during prepare (released)", run: async (m) => {
		const e = await m.engine();
		let prepared = 0;
		const released: unknown[] = [];
		const good = () => ({ shell: "/usr/bin/env", args: ["-i", "-c"], cwd: "/private/tmp/zgw-agent-exec-x", env: { HOME: "/private/tmp/zgw-agent-exec-x" },
			release: async (outcome: unknown) => { released.push(outcome); return { note: "" }; } });
		const executor = (make: () => unknown, during?: () => void) => ({ prepare: async () => { prepared++; during?.(); return make(); } });
		await rejects(e.prepareRestrictedLaunch(executor(good), { kind: "bash", signal: AbortSignal.abort() }), /agent_exec_aborted/);
		strictEqual(prepared, 0);
		const launch = await e.prepareRestrictedLaunch(executor(good), { kind: "bash" });
		deepStrictEqual([launch.shell, launch.cwd, prepared, released], ["/usr/bin/env", "/private/tmp/zgw-agent-exec-x", 1, []]);
		// The executor gets the kind and the caller's signal (it stops a copy when the call is aborted), and no signal when there is none.
		const asked: unknown[] = [];
		const recording = { prepare: async (request: unknown) => { asked.push(request); return good(); } };
		const signal = new AbortController().signal;
		await e.prepareRestrictedLaunch(recording, { kind: "monitor", signal });
		await e.prepareRestrictedLaunch(recording, { kind: "rpc" });
		deepStrictEqual(asked, [{ kind: "monitor", signal }, { kind: "rpc" }]);
		ok((asked[0] as { signal: unknown }).signal === signal);
		for (const broken of [{ shell: "env" }, { shell: "" }, { args: "-c" }, { args: ["-i", 1] }, { args: ["a\0b"] }, { cwd: "tmp" }, { cwd: "" },
			{ env: { HOME: 1 } }, { env: null }]) {
			released.length = 0;
			await rejects(e.prepareRestrictedLaunch(executor(() => ({ ...good(), ...broken })), { kind: "bash" }), /agent_exec_launch_invalid/, JSON.stringify(broken));
			deepStrictEqual(released, [{ exitCode: null }], JSON.stringify(broken));
		}
		await rejects(e.prepareRestrictedLaunch(executor(() => ({ ...good(), release: undefined })), { kind: "bash" }), /agent_exec_launch_invalid/);
		await rejects(e.prepareRestrictedLaunch(executor(() => null), { kind: "bash" }), /agent_exec_launch_invalid/);
		released.length = 0;
		const control = new AbortController();
		await rejects(e.prepareRestrictedLaunch(executor(good, () => control.abort()), { kind: "monitor", signal: control.signal }), /agent_exec_aborted/);
		deepStrictEqual(released, [{ exitCode: null }]);
	} },
];

