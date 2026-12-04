#!/usr/bin/env bun
/**
 * Reproduction for the heavy-slot leftover bug (work 2e120493). It runs the real CLI the way a tree kill stops it:
 *
 *   bun host/heavy-slot.ts run mutation -- sh -c 'echo started; exec sleep 60'
 *
 * The runner is its own process group. The script sends SIGTERM to the group (the runner's handler releases the slots)
 * and SIGKILL to the group a random 0-3 ms later. Then it lists the slot folder. A slot name (total-N, mutation-1,
 * exclusive-wait) whose folder has no pid file is the bug: reap() skips it and every later mutation waits forever.
 * After that it runs reap() of the tested copy once (as a later waiter would) and lists what is left.
 *
 *   bun repro-kill-release.ts <heavy-slot.ts of the tree under test> [iterations]
 *
 * Every slot folder is a fresh temp folder. It never touches the runtime slot folder.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = process.argv[2];
const iterations = Number(process.argv[3] ?? 300);
if (!script || !existsSync(script)) throw new Error("usage: bun repro-kill-release.ts <host/heavy-slot.ts> [iterations]");
const hs = await import(script) as typeof import("../../../host/heavy-slot.ts");

const SLOT = /^(?:android|test|mutation|omo-check|total)-\d+$|^exclusive-wait$/;
const states = new Map<string, number>();
let pidless = 0;
let pidlessAfterReap = 0;
let leftAfterReap = 0;
const sample: string[] = [];

function listing(dir: string): string {
	if (!existsSync(dir)) return "(no folder)";
	return readdirSync(dir).sort().map((name) => {
		try {
			return `${name.replace(/^(\.(?:claim|gone)-.+-)\d+$/, "$1<pid>")}[${readdirSync(join(dir, name)).sort().join(",")}]`;
		} catch {
			return name;
		}
	}).join(" ") || "(empty)";
}

function pidlessSlots(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir).filter((name) => SLOT.test(name) && !existsSync(join(dir, name, "pid")));
}

for (let i = 0; i < iterations; i++) {
	const home = mkdtempSync(join(tmpdir(), "zgw-heavy-repro-"));
	const dir = join(home, "heavy-slots");
	try {
		const runner = Bun.spawn(["bun", script, "run", "mutation", "--", "sh", "-c", "echo started; exec sleep 60"], {
			env: { PATH: process.env.PATH, HOME: home, ZGW_HOME: home }, stdin: "ignore", stdout: "pipe", stderr: "ignore", detached: true,
		});
		const reader = runner.stdout.getReader();
		const first = await reader.read();
		if (!new TextDecoder().decode(first.value).includes("started")) throw new Error(`iteration ${i}: command did not start`);
		const delayUs = Math.floor(Math.random() * 3000);
		process.kill(-runner.pid, "SIGTERM");
		const until = performance.now() + delayUs / 1000;
		while (performance.now() < until) { /* spin: Bun.sleep has millisecond resolution */ }
		try { process.kill(-runner.pid, "SIGKILL"); } catch { /* the group already exited */ }
		await runner.exited;
		const state = listing(dir);
		states.set(state, (states.get(state) ?? 0) + 1);
		const bad = pidlessSlots(dir);
		if (bad.length > 0) {
			pidless++;
			hs.reap(dir, hs.isAlive, Date.now() + 3_600_000);
			if (sample.length < 8) sample.push(`iteration ${i} delay ${delayUs}us: ${state} -> after one reap: ${listing(dir)}`);
			if (pidlessSlots(dir).length > 0) pidlessAfterReap++;
		} else {
			hs.reap(dir, hs.isAlive, Date.now() + 3_600_000);
		}
		if (existsSync(dir) && readdirSync(dir).length > 0) leftAfterReap++;
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

console.log(`REPRO script=${script.replace(process.env.HOME ?? "\u0000", "~")} iterations=${iterations}`);
for (const [state, count] of [...states].sort((a, b) => b[1] - a[1])) console.log(`STATE ${count}\t${state}`);
for (const line of sample) console.log(`PIDLESS ${line}`);
console.log(`RESULT pidless_slot_after_kill=${pidless} pidless_slot_after_one_reap=${pidlessAfterReap} entries_left_after_one_reap=${leftAfterReap}`);
