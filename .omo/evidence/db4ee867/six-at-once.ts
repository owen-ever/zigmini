/**
 * The incident of 2026-12-23 in small: six commands of 200 MiB start at once on a pretended Mac with 500 MiB for them and six
 * free slots. `bun six-at-once.ts <tree>` runs it with the engine of that source tree and prints how many held their memory
 * at the same time. The tree needs test/fixtures/heavy-use-run.ts, heavy-use-eater.ts and src/runtime/tree-use.ts; an engine
 * from before improvement 741 ignores the pretended memory, which is the point of the comparison.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tree = process.argv[2];
if (!tree) throw new Error("usage: bun six-at-once.ts <source tree>");
const dir = mkdtempSync(join(tmpdir(), "zgw-six-at-once-"));
try {
	const slots = join(dir, "slots"), log = join(dir, "log");
	mkdirSync(slots);
	writeFileSync(join(slots, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total: 6, ceiling: 8, reason: "normal", at: new Date().toISOString(), pid: 1 }));
	const started = performance.now();
	const runs = ["a", "b", "c", "d", "e", "f"].map((name) => Bun.spawn([process.execPath, join(tree, "test/fixtures/heavy-use-run.ts"), slots, "500", "200",
		process.execPath, join(tree, "test/fixtures/heavy-use-eater.ts"), "200", "700", log, name], { cwd: dir, env: process.env, stdin: "ignore", stdout: "ignore", stderr: "inherit" }));
	const exits = await Promise.all(runs.map((run) => run.exited));
	let held = 0, most = 0;
	for (const event of readFileSync(log, "utf8").trim().split("\n")) most = Math.max(most, held += event.startsWith("+") ? 1 : -1);
	console.log(JSON.stringify({ exits, mostAtOnce: most, mostMiB: most * 200, freeMiB: 500, within: most * 200 <= 500, ms: Math.round(performance.now() - started) }));
} finally {
	rmSync(dir, { recursive: true, force: true });
}
