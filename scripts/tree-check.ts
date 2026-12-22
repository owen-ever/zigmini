#!/usr/bin/env bun
/**
 * bun scripts/tree-check.ts <command> [args...] (bug 405). `bun run test:all` runs its steps through this script. It
 * records the checkout's state, runs the command in the repository root, records the state again and fails when the run
 * changed the checkout: a tracked file changed, a new untracked file appeared, or a file that was already changed or
 * untracked got new content. Ignored files do not count. Each changed path is printed on its own TREE_CHECK line.
 * Exit code: the command's own code when it failed, 1 when it passed but changed the checkout, 0 otherwise.
 */
import { join } from "node:path";
import type { Subprocess } from "bun";
import { take, type Snapshot } from "../src/runtime/tree-state.ts";

// Improvement 514 todo 8: the snapshot itself is in src/runtime/tree-state.ts, which the heavy-slot runner uses too.
export { digest, parseStatus, snapshot, take, type Snapshot, type StatusRow } from "../src/runtime/tree-state.ts";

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
