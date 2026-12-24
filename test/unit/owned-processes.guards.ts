import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for improvement 517: the contract harness ends a fixture's engine with SIGKILL (test/fixtures/owned-processes.py --kill),
// so the script must never choose the installed gateway, its bridge, its engine or the run itself. The guards start harmless shells in temp
// folders and give the script a stand-in for launchctl on PATH; no real gateway process is used. They take the script's path as a
// parameter so the mutation run can execute them against a mutated copy. node:assert is used so a killed mutant does not fail the test.
// A mutated script can choose every process it knows of. So its ps and lsof are stand-ins, too: they show only what the guard itself
// started, and no mutant can learn the id of any other process on this Mac.

export interface Modules {
	readonly script: string;
}

const SCRIPT = "test/fixtures/owned-processes.py";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: SCRIPT, anchor: "def owned_pids(", lines: 18 },
	{ file: SCRIPT, anchor: "def installed_services(", lines: 6 },
	{ file: SCRIPT, anchor: "def ancestors(", lines: 9 },
	{ file: SCRIPT, anchor: "def refuse_foreign(", lines: 5 },
	{ file: SCRIPT, anchor: "def end(", lines: 28 },
	{ file: SCRIPT, anchor: "def main(", lines: 26 },
];

type Shell = Subprocess<"pipe", "pipe", "ignore">;
const alive = (shell: Shell) => shell.exitCode === null && shell.signalCode === null;
/** What --kill reports when it ended exactly these processes. */
const killed = (pids: readonly number[]) => ({ ok: true, remaining: [], stopped: [...pids].sort((a, b) => a - b), signals: ["SIGKILL"] });

/** True while the process runs; an ended one that nobody has collected yet (state Z) does not count. */
function running(pid: number): boolean {
	const state = Bun.spawnSync(["ps", "-o", "stat=", "-p", String(pid)]).stdout.toString().trim();
	return state !== "" && !state.startsWith("Z");
}

/** The first `count` lines a shell prints. */
async function lines(shell: Shell, count: number): Promise<string[]> {
	const reader = shell.stdout.getReader();
	const decoder = new TextDecoder();
	let text = "";
	while (text.split("\n").length <= count) {
		const { done, value } = await reader.read();
		if (done) throw new Error("guard_shell_ended");
		text += decoder.decode(value, { stream: true });
	}
	reader.releaseLock();
	return text.trimEnd().split("\n");
}

class World {
	readonly base = realpathSync(mkdtempSync(join(tmpdir(), "zgw-owned-")));
	readonly root = this.folder("zgw-contract-guard");
	private readonly shells: Shell[] = [];
	private readonly others: number[] = [];

	constructor(readonly script: string) {
		this.services([]);
		const real = (name: string) => Bun.which(name) ?? (() => { throw new Error(`guard_command_missing:${name}`); })();
		this.command("ps", `'${real("ps")}' -axo pid=,ppid= | awk -v top=${process.pid} '{ parent[$1] = $2 }
END { for (pid in parent) { up = parent[pid]; while (up > 1 && up != top) up = parent[up] + 0; if (up == top) print pid, parent[pid] } }'`);
		this.command("lsof", `own=" $(ps | awk '{ printf "%s ", $1 }')"
'${real("lsof")}' "$@" | awk -v own="$own" '/^p/ { shown = index(own, " " substr($0, 2) " ") } shown'`);
	}

	folder(name: string): string {
		const path = join(this.base, name);
		mkdirSync(path, { recursive: true });
		return path;
	}

	/** A stand-in for a system command, found before the real one. */
	command(name: string, body: string): void {
		const path = join(this.folder("bin"), name);
		writeFileSync(path, `#!/bin/sh\n${body}\n`);
		chmodSync(path, 0o755);
	}

	/** What `launchctl list` prints: its header, a job that does not run, and the given jobs. */
	services(jobs: readonly (readonly [pid: number, label: string])[]): void {
		const rows = ["PID\tStatus\tLabel", "-\t0\tcom.zigmini.updater", ...jobs.map(([pid, label]) => `${pid}\t0\t${label}`)];
		this.command("launchctl", `cat <<'ROWS'\n${rows.join("\n")}\nROWS`);
	}

	private get env() {
		return { ...process.env, PATH: `${join(this.base, "bin")}:${process.env.PATH}` };
	}

	/** A shell in `cwd`; without a body of its own it lives until its stdin closes. */
	start(cwd: string, body = "read line", ...args: readonly string[]): Shell {
		const shell = Bun.spawn(["/bin/sh", "-c", body, "guard", ...args], { cwd, env: this.env, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
		this.shells.push(shell);
		return shell;
	}

	/** A shell in `cwd` with a child that works in `childCwd`. */
	async withChild(cwd: string, childCwd: string): Promise<{ readonly shell: Shell; readonly child: number }> {
		const shell = this.start(cwd, `(cd "$1" && echo up && exec sleep 600) & echo $!; read line`, childCwd);
		const child = Number((await lines(shell, 2)).find((line) => line !== "up"));
		this.others.push(child);
		return { shell, child };
	}

	async run(root: string, ...args: readonly string[]): Promise<{ readonly ok: boolean; readonly why?: string; readonly remaining?: number[]; readonly stopped?: number[]; readonly signals?: string[] }> {
		const proc = Bun.spawn(["python3", "-I", this.script, root, ...args], { cwd: "/", env: this.env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 15_000, killSignal: "SIGKILL" });
		const [code, out, err] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
		if (proc.signalCode !== null) throw new Error("guard_script_hung");
		// The last line of a Python error: `[module.]Name: text`.
		if (code !== 0) return { ok: false, why: /^(?:\w+\.)*(\w+)/.exec(err.trimEnd().split("\n").at(-1)!)?.[1] };
		const { remaining, stopped, signals } = JSON.parse(out) as { remaining: number[]; stopped: number[]; signals: string[] };
		return { ok: true, remaining, stopped, signals };
	}

	async close(): Promise<void> {
		for (const pid of this.others) if (running(pid)) process.kill(pid, "SIGKILL");
		for (const shell of this.shells) shell.kill("SIGKILL");
		await Promise.all(this.shells.map((shell) => shell.exited));
		rmSync(this.base, { recursive: true, force: true });
	}
}

const inWorld = (use: (world: World) => Promise<void>) => async ({ script }: Modules): Promise<void> => {
	const world = new World(script);
	try {
		await use(world);
	} finally {
		await world.close();
	}
};

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "--kill ends every process of the root with SIGKILL, also one that ignores SIGTERM and a child that works elsewhere",
		run: inWorld(async (w) => {
			const deaf = w.start(w.root, `trap "" TERM; echo ready; read line`);
			await lines(deaf, 1);
			const { shell: parent, child } = await w.withChild(w.root, "/");
			const shells = [w.start(w.root), w.start(w.folder("zgw-contract-guard/work/deep")), deaf, parent];
			deepStrictEqual(await w.run(w.root, "--kill"), killed([...shells.map((shell) => shell.pid), child]));
			await Promise.all(shells.map((shell) => shell.exited));
			deepStrictEqual(shells.map((shell) => shell.signalCode), shells.map(() => "SIGKILL"));
			strictEqual(running(child), false);
		}),
	},
	{
		name: "processes of an installed gateway and of other folders live on, also when their command line names the root",
		run: inWorld(async (w) => {
			const home = w.folder("installed-home");
			const { shell: outsideParent, child } = await w.withChild(w.base, w.root);
			const others = [
				...["src/main.ts", "host/omo-bridge/bridge.ts", "node_modules/.bin/omo"].map((file) => w.start(home, "read line", join(home, file))),
				w.start(w.folder("zgw-contract-guard-other")), w.start(w.base, "read line", w.root), outsideParent,
			];
			deepStrictEqual(await w.run(w.root, "--kill"), killed([child]));
			deepStrictEqual(others.map(alive), others.map(() => true));
			deepStrictEqual(others.map((shell) => running(shell.pid)), others.map(() => true));
		}),
	},
	{
		name: "nothing is signalled when the selection holds a com.zigmini launchd job, or when the jobs cannot be read",
		run: inWorld(async (w) => {
			const service = w.start(w.root), beside = w.start(w.root);
			w.services([[service.pid, "com.zigmini.gateway"]]);
			for (const mode of ["--kill", "--stop"]) deepStrictEqual([mode, await w.run(w.root, mode)], [mode, { ok: false, why: "PermissionError" }]);
			w.command("launchctl", "exit 1");
			deepStrictEqual(await w.run(w.root, "--kill"), { ok: false, why: "CalledProcessError" });
			deepStrictEqual([running(service.pid), running(beside.pid)], [true, true]);
			w.services([[service.pid, "com.example.other"]]);
			deepStrictEqual(await w.run(w.root, "--kill"), killed([service.pid, beside.pid]));
		}),
	},
	{
		name: "nothing is signalled when the selection holds an ancestor of the script",
		run: inWorld(async (w) => {
			const beside = w.start(w.root);
			const run = `/bin/sh -c 'cd / && python3 -I "$1" "$2" --kill >/dev/null 2>&1; echo "code=$?"' inner "$1" "$2"; read line`;
			const ancestor = w.start(w.root, run, w.script, w.root);
			notStrictEqual((await lines(ancestor, 1))[0], "code=0");
			deepStrictEqual([running(ancestor.pid), running(beside.pid)], [true, true]);
		}),
	},
	{
		name: "nothing is signalled for a folder that is not a fixture root in a temp folder",
		run: inWorld(async (w) => {
			const kept = realpathSync(mkdtempSync(join(import.meta.dir, "../../node_modules/zgw-contract-")));
			try {
				const named = w.folder("some-folder"), missing = join(w.base, "zgw-contract-missing");
				const shells = [w.start(kept), w.start(named)];
				deepStrictEqual([await w.run(kept, "--kill"), await w.run(named, "--kill")], [{ ok: false, why: "PermissionError" }, { ok: false, why: "PermissionError" }]);
				deepStrictEqual(shells.map((shell) => running(shell.pid)), [true, true]);
				deepStrictEqual([await w.run(missing, "--kill"), await w.run(missing)], [{ ok: false, why: "FileNotFoundError" }, { ok: true, remaining: [], stopped: [], signals: [] }]);
				deepStrictEqual(await w.run(kept), { ok: true, remaining: [shells[0]!.pid], stopped: [], signals: [] });
			} finally {
				rmSync(kept, { recursive: true, force: true });
			}
		}),
	},
	{
		name: "a process that is no longer the root's when its watch is set is not signalled",
		run: inWorld(async (w) => {
			const moved = w.start(w.base);
			const seen = join(w.base, "seen");
			w.command("lsof", `[ -e "${seen}" ] || printf 'p%s\\nn%s\\n' ${moved.pid} "${w.root}"\ntouch "${seen}"`);
			deepStrictEqual(await w.run(w.root, "--kill"), { ok: true, remaining: [], stopped: [], signals: [] });
			strictEqual(running(moved.pid), true);
		}),
	},
	{
		name: "--stop asks with SIGTERM first and kills what is still there after the time",
		run: inWorld(async (w) => {
			const asked = w.start(w.root);
			deepStrictEqual(await w.run(w.root, "--stop"), { ok: true, remaining: [], stopped: [asked.pid], signals: ["SIGTERM"] });
			await asked.exited;
			strictEqual(asked.signalCode, "SIGTERM");
			const deaf = w.start(w.root, `trap "" TERM; echo ready; read line`);
			await lines(deaf, 1);
			deepStrictEqual(await w.run(w.root, "--stop", "0.3"), { ok: true, remaining: [], stopped: [deaf.pid], signals: ["SIGTERM", "SIGKILL"] });
		}),
	},
	{
		name: "--wait sends no signal: it fails while a process stays and passes when the process ended by itself",
		run: inWorld(async (w) => {
			const own = w.start(w.root);
			deepStrictEqual(await w.run(w.root, "--wait", "0.3"), { ok: false, why: "TimeoutError" });
			strictEqual(running(own.pid), true);
			// The script asks launchctl after it set its watch and before it waits, so the shell ends while the script waits.
			const asked = join(w.base, "asked");
			strictEqual(Bun.spawnSync(["mkfifo", asked]).exitCode, 0);
			w.command("launchctl", `echo asked > "${asked}"`);
			const waiting = w.run(w.root, "--wait", "10");
			await Bun.spawn(["cat", asked], { stdout: "ignore" }).exited;
			own.stdin.end();
			deepStrictEqual(await waiting, { ok: true, remaining: [], stopped: [own.pid], signals: [] });
			await own.exited;
			strictEqual(own.signalCode, null);
		}),
	},
];

export const load = async (_src: string, root: string): Promise<Modules> => ({ script: join(root, SCRIPT) });
