import { lstatSync, readlinkSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";
import type { InstallKind } from "../../runtime/install-kind.ts";
import { say, type Text } from "../../server-text.ts";
import type { ActResult, Candidate, Collector, Verdict } from "../types.ts";

/**
 * Orphaned test processes (bug 65 type: fake docker and other helpers a test left running after its temp root was removed).
 * A candidate is a process of the current user, not pid 1, whose command line names a `$TMPDIR/zgw-*` or `$TMPDIR/zigmini-*`
 * folder. It is acted on only when its parent is launchd (ppid 1), every named temp folder is gone (stat ENOENT), and it is
 * not the gateway, bridge or OMO of this home. ps, stat or launchctl failure -> keep. npm installs only. SIGTERM only.
 */

export const NAME = "orphan-test-process";
const REASON: Text = { en: "Test process with no parent whose temp folder is gone", ko: "부모가 없고 임시 폴더가 사라진 시험 프로세스" };
export const LAUNCHD_LABELS = ["com.zigmini.gateway", "com.zigmini.bridge"] as const;

type MaybeAsync<T> = T | Promise<T>;
export interface OrphanProcess { readonly pid: number; readonly ppid: number; readonly user: string; readonly args: string }
export interface OrphanDeps {
	readonly kind: InstallKind;
	readonly tmp: string;
	readonly user: string;
	/** Every process, or null when ps failed. */
	readonly processes: () => MaybeAsync<readonly OrphanProcess[] | null>;
	/** false only for ENOENT; null when stat failed otherwise. */
	readonly exists: (path: string) => MaybeAsync<boolean | null>;
	/** Gateway, bridge and OMO pids of this home (and this process), or null when they cannot be read. */
	readonly protectedPids: () => MaybeAsync<readonly number[] | null>;
	/** Sends SIGTERM; throws when the signal fails. */
	readonly terminate: (pid: number) => void;
}

function escape(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Temp folders (`<tmp>/zgw-*`, `<tmp>/zigmini-*`, also through /private on macOS) named in a command line. */
export function tempPaths(args: string, tmp: string): string[] {
	const root = tmp.endsWith(sep) ? tmp : tmp + sep;
	const roots = root.startsWith("/var/") || root.startsWith("/tmp/") ? [root, `/private${root}`] : [root];
	const found = new Set<string>();
	for (const prefix of roots) {
		const pattern = new RegExp(`(?:^|[\\s='"])(${escape(prefix)}(?:zgw-|zigmini-)[^/\\s'"]+)`, "g");
		for (const match of args.matchAll(pattern)) if (match[1] !== undefined) found.add(match[1]);
	}
	return [...found];
}

function pidOf(c: Candidate): number {
	return Number(c.id.slice(NAME.length + 1));
}

function keep(why: string): Verdict {
	return { kind: "keep", why };
}

export const orphanTestProcess: Collector<OrphanDeps> = {
	name: NAME,
	role: "gc",
	triggers: ["start", "update_end", "web_open", "doctor"],
	confirmation: "auto",
	reversibility: "process_none",

	async find(deps) {
		if (deps.kind !== "npm") return [];
		const processes = await deps.processes();
		if (processes === null) return [];
		const out: Candidate[] = [];
		for (const p of processes) {
			if (p.pid <= 1 || p.user !== deps.user) continue;
			const paths = tempPaths(p.args, deps.tmp);
			if (paths.length === 0) continue;
			out.push({ id: `${NAME}:${p.pid}`, collector: NAME, target: `pid ${p.pid}: ${p.args.slice(0, 200)}`, reason: say(REASON), ageMs: null, bytes: null, details: { pid: p.pid, ppid: p.ppid, args: p.args, paths } });
		}
		return out;
	},

	async judge(c, deps) {
		if (deps.kind !== "npm") return keep("not_npm_install");
		const pid = pidOf(c);
		const processes = await deps.processes();
		if (processes === null) return keep("ps_unreadable");
		const live = processes.find((p) => p.pid === pid);
		if (live === undefined) return keep("gone");
		if (live.args !== c.details?.args) return keep("pid_reused");
		if (live.user !== deps.user) return keep("other_user");
		if (live.ppid !== 1) return keep("has_parent");
		const paths = tempPaths(live.args, deps.tmp);
		if (paths.length === 0) return keep("no_temp_path");
		const guarded = await deps.protectedPids();
		if (guarded === null) return keep("protected_unreadable");
		if (guarded.includes(pid)) return keep("protected");
		for (const path of paths) {
			const exists = await deps.exists(path);
			if (exists === null) return keep("stat_failed");
			if (exists) return keep("temp_path_exists");
		}
		return { kind: "act", why: "orphaned_test_process", evidence: { pid, ppid: live.ppid, user: live.user, args: live.args, missing: paths } };
	},

	async act(c, deps): Promise<ActResult> {
		try {
			deps.terminate(pidOf(c));
			return { ok: true, method: "sigterm" };
		} catch (error) {
			return { ok: false, method: "sigterm", error: error instanceof Error ? error.message : String(error) };
		}
	},
};

/** `ps -o pid=,ppid=,user=,args=` output; any line that does not parse makes the whole list unreadable (null). */
export function parseProcesses(text: string): OrphanProcess[] | null {
	const out: OrphanProcess[] = [];
	for (const line of text.split("\n")) {
		if (line.trim() === "") continue;
		const match = /^\s*(\d+)\s+(\d+)\s+(\S+)(?:\s+(.*))?$/.exec(line);
		if (match === null) return null;
		out.push({ pid: Number(match[1]), ppid: Number(match[2]), user: match[3] ?? "", args: match[4] ?? "" });
	}
	return out;
}

/** The `"PID" = N;` entry of `launchctl list <label>`; null when the job is not running. */
export function parseLaunchctlPid(text: string): number | null {
	const match = /"PID"\s*=\s*(\d+);/.exec(text);
	return match === null ? null : Number(match[1]);
}

export type Run = (argv: readonly string[]) => Promise<{ code: number; out: string }>;

async function spawnRun(argv: readonly string[]): Promise<{ code: number; out: string }> {
	const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	const out = await new Response(child.stdout).text();
	return { code: await child.exited, out };
}

function systemReadlink(path: string): string | null {
	try {
		return readlinkSync(path);
	} catch {
		return null;
	}
}

/** Real process access: ps and launchctl as argument arrays (no shell), lstat for temp folders, SIGTERM only. */
export function systemOrphanDeps(options: {
	home: string;
	kind: InstallKind;
	tmp?: string;
	user?: string;
	run?: Run;
	readlink?: (path: string) => string | null;
	selfPid?: number;
}): OrphanDeps {
	const run = options.run ?? spawnRun;
	const readlink = options.readlink ?? systemReadlink;
	const omo = join(options.home, "omo");
	const processes = async (): Promise<OrphanProcess[] | null> => {
		try {
			const ps = await run(["ps", "-axww", "-o", "pid=,ppid=,user=,args="]);
			return ps.code === 0 ? parseProcesses(ps.out) : null;
		} catch {
			return null;
		}
	};
	return {
		kind: options.kind,
		tmp: options.tmp ?? process.env.TMPDIR ?? tmpdir(),
		user: options.user ?? userInfo().username,
		processes,
		exists: (path) => {
			try {
				lstatSync(path);
				return true;
			} catch (error) {
				return (error as NodeJS.ErrnoException).code === "ENOENT" ? false : null;
			}
		},
		protectedPids: async () => {
			const pids = [options.selfPid ?? process.pid];
			try {
				for (const label of LAUNCHD_LABELS) {
					// launchctl exits non-zero when the job is not loaded: then it has no pid to protect.
					const listed = await run(["launchctl", "list", label]);
					const pid = listed.code === 0 ? parseLaunchctlPid(listed.out) : null;
					if (pid !== null) pids.push(pid);
				}
			} catch {
				return null;
			}
			const all = await processes();
			if (all === null) return null;
			const markers = [`${join(omo, "current")}${sep}`];
			const target = readlink(join(omo, "current"));
			if (target !== null) markers.push(`${isAbsolute(target) ? target : resolve(omo, target)}${sep}`);
			for (const p of all) if (markers.some((marker) => p.args.includes(marker))) pids.push(p.pid);
			return pids;
		},
		terminate: (pid) => {
			process.kill(pid, "SIGTERM");
		},
	};
}
