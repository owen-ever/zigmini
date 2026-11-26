#!/usr/bin/env bun
/**
 * bun scripts/tree-check.ts <command> [args...] (bug 405). `bun run test:all` runs its steps through this script. It
 * records the checkout's state, runs the command in the repository root, records the state again and fails when the run
 * changed the checkout: a tracked file changed, a new untracked file appeared, or a file that was already changed or
 * untracked got new content. Ignored files do not count. Each changed path is printed on its own TREE_CHECK line.
 * Exit code: the command's own code when it failed, 1 when it passed but changed the checkout, 0 otherwise.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Subprocess } from "bun";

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

export function changedPaths(before: Snapshot, after: Snapshot): string[] {
	return [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path)).sort();
}

/** "clean": git listed no row for the path. */
export function report(before: Snapshot, after: Snapshot): string[] {
	const state = (shot: Snapshot, path: string) => shot.get(path)?.slice(0, 2).replaceAll(" ", ".") ?? "clean";
	const changed = changedPaths(before, after);
	const lines = changed.map((path) => `TREE_CHECK changed ${path} before=${state(before, path)} after=${state(after, path)}`);
	lines.push(changed.length === 0 ? "TREE_CHECK result clean" : `TREE_CHECK result changed=${changed.length}`);
	return lines;
}

export function exitCode(command: number, changed: readonly string[]): number {
	if (command !== 0) return command;
	return changed.length === 0 ? 0 : 1;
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

export async function take(root: string): Promise<Snapshot> {
	const git = Bun.spawn(["git", "-C", root, "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { stdout: "pipe", stderr: "pipe" });
	const [code, out, err] = await Promise.all([git.exited, new Response(git.stdout).text(), new Response(git.stderr).text()]);
	if (code !== 0) throw new Error(`tree_check_git_failed:${code}:${err.trim()}`);
	return snapshot(parseStatus(out), (path) => digest(root, path));
}

let current: Subprocess | null = null;

export async function run(root: string, command: readonly string[], log: (line: string) => void, output: "inherit" | "ignore" = "inherit"): Promise<number> {
	const before = await take(root);
	log(`TREE_CHECK before rows=${before.size}`);
	current = Bun.spawn([...command], { cwd: root, stdio: ["inherit", output, output] });
	const code = await current.exited;
	current = null;
	const after = await take(root);
	for (const line of report(before, after)) log(line);
	return exitCode(code, changedPaths(before, after));
}

if (import.meta.main) {
	const command = process.argv.slice(2);
	if (command.length === 0) {
		console.error("usage: bun scripts/tree-check.ts <command> [args...]");
		process.exit(2);
	}
	for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const) {
		process.on(signal, () => {
			current?.kill(signal);
			process.exit(code);
		});
	}
	process.exit(await run(join(import.meta.dir, ".."), command, (line) => console.log(line)));
}
