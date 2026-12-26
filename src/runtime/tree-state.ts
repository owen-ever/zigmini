/**
 * The state of a git work tree as `git status` lists it, with a content digest per listed file (bug 405). scripts/tree-check.ts
 * compares it before and after a test run; the heavy-slot runner compares it while a command runs (improvement 514 todo 8),
 * which is why it ships in the package. git runs without optional locks (`--no-optional-locks`, GIT_OPTIONAL_LOCKS=0), so
 * a snapshot never takes the index lock that a commit in the same work tree needs.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface StatusRow { readonly code: string; readonly path: string }
/** path -> "<status letters> <content digest>" */
export type Snapshot = ReadonlyMap<string, string>;

/** Parses `git status --porcelain=v1 -z --no-renames` output: NUL-separated "XY path" rows. */
export function parseStatus(output: string): StatusRow[] {
	const rows: StatusRow[] = [];
	for (const entry of output.split("\0")) {
		if (entry === "") continue;
		if (entry.length < 4 || entry[2] !== " ") throw new Error(`tree_check_status_invalid:${entry}`);
		rows.push({ code: entry.slice(0, 2), path: entry.slice(3) });
	}
	return rows;
}

/** Each row with a digest of the file's current content, so a new change to an already changed file still counts. */
export function snapshot(rows: readonly StatusRow[], digest: (path: string) => string): Snapshot {
	return new Map(rows.map((row) => [row.path, `${row.code} ${digest(row.path)}`]));
}

/** sha256 of the file; a deleted path or a directory row (a nested repository) has a fixed marker instead. */
export function digest(root: string, path: string): string {
	try {
		return createHash("sha256").update(readFileSync(join(root, path))).digest("hex");
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT" || code === "EISDIR") return code.toLowerCase();
		throw error;
	}
}

/**
 * Runs git in `cwd` without optional locks and returns its output; a failed call throws `tree_check_git_failed`. With
 * `limitMs` a git still running then is killed and the call fails (improvement 514 review F2: the heavy-slot input check must
 * not leave a git that never answers behind); scripts/tree-check.ts passes none and waits as before.
 */
export async function git(cwd: string, args: readonly string[], limitMs?: number): Promise<string> {
	const child = Bun.spawn(["git", "--no-optional-locks", "-C", cwd, ...args], {
		env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		...(limitMs === undefined ? {} : { timeout: limitMs, killSignal: "SIGKILL" as const }), windowsHide: true,
	});
	const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
	if (code !== 0) throw new Error(`tree_check_git_failed:${code}:${err.trim()}`);
	return out;
}

/**
 * The snapshot of the work tree that holds `root`: paths from the top of the work tree, also when `root` is a sub folder.
 * Paths under the folders in `exclude` (relative to the top) are left out.
 */
export async function take(root: string, exclude: readonly string[] = [], limitMs?: number): Promise<Snapshot> {
	const top = (await git(root, ["rev-parse", "--show-toplevel"], limitMs)).trim();
	const out = await git(top, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--", ":(top)",
		...exclude.map((path) => `:(top,exclude)${path}`)], limitMs);
	return snapshot(parseStatus(out), (path) => digest(top, path));
}
