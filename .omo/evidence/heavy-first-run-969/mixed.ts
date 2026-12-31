/**
 * Improvement 969, real commands in one slot folder: the tool of 4.0.1-beta and the tool of this branch wait for the same slots.
 *
 *   bun mixed.ts --old OLD --new <this repository>        (OLD: git archive v4.0.1-beta src host | tar x)
 *
 * The slots, the processes, their memory and the clock are real. The free memory is pretended (2 GiB plus what the case gives, less what
 * the commands in the folder really use), and so are the minutes: aloneMs is 12 s here and settledMs 4 s, a fifteenth of the real ones.
 * Every command holds 100 to 400 MiB, and never more than 1.2 GiB together. The slot folder is a new temp folder that is removed.
 */
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const MIB = 1024 ** 2, GIB = 1024 ** 3;
if (process.argv[2] === "run") {
	// One command with the tool of one tree: run <tree> <slots> <free MiB> <log> <name> <first MiB> <then MiB> <grow after ms> <length ms>
	const [tree = "", slots = "", free = "", log = "", name = "", ...rest] = process.argv.slice(3);
	const { runHeavy } = await import(join(tree, "host/heavy-slot.ts"));
	const { readHeavySlots } = await import(join(tree, "src/heavy-slots.ts"));
	const { FIRST_RUN } = await import(join(tree, "src/heavy-use.ts"));
	const { childBytes, processReader } = await import(join(tree, "src/runtime/tree-use.ts"));
	const real = processReader();
	const availableBytes = () => 2 * GIB + Number(free) * MIB - readHeavySlots(slots).holders.reduce((sum: number, { pid }: { pid: number }) => sum + childBytes(real, pid), 0);
	// The share of a slot is 400 MiB instead of 4 GiB, so that the case needs little memory.
	const firstRun = { ...FIRST_RUN, aloneMs: 12_000, besideBytes: 400 * MIB, ...("settledMs" in FIRST_RUN ? { settledMs: 4_000 } : {}) };
	process.exit(await runHeavy("test", [process.execPath, import.meta.path, "eat", log, name, ...rest], { dir: slots, reader: { ...real, availableBytes }, firstRun, pollMs: 100, lang: "en",
		notice: (text: string) => appendFileSync(log, `${Date.now()} ${name} ${text}\n`), env: { PATH: process.env.PATH, HOME: process.env.HOME } }));
}
if (process.argv[2] === "eat") {
	const [log = "", name = "", from = "", to = "", after = "", length = ""] = process.argv.slice(3);
	const held = [Buffer.alloc(Number(from) * MIB, 1)];
	appendFileSync(log, `${Date.now()} ${name} START\n`);
	await Bun.sleep(Number(after));
	held.push(Buffer.alloc((Number(to) - Number(from)) * MIB, 1));
	await Bun.sleep(Number(length) - Number(after));
	appendFileSync(log, `${Date.now()} ${name} END\n`);
	if (held.some((part) => part.length > 0 && part.at(-1) !== 1)) throw new Error("the memory was not held");
	process.exit(0);
}

const { values: opt } = parseArgs({ options: { old: { type: "string" }, new: { type: "string" } } });
const trees = { old: resolve(opt.old!), new: resolve(opt.new!) };
type Which = keyof typeof trees;
interface Job { readonly tool: Which; readonly from?: number; readonly to?: number; readonly after?: number; readonly ms?: number }

/** Runs the jobs, asked half a second apart, and returns when each started, in seconds after the first start. */
async function play(name: string, free: number, jobs: readonly Job[], records: number): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-969-mixed-")));
	const slots = join(dir, "slots"), log = join(dir, "log");
	mkdirSync(slots);
	writeFileSync(join(slots, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total: 6, ceiling: 8, reason: "normal", at: new Date().toISOString(), pid: process.pid }));
	writeFileSync(join(slots, ".durations.jsonl"), Array.from({ length: records }, (_, i) => `${JSON.stringify({ v: 1, kind: "test", key: `k${i}`, ms: 1000, waitMs: 0, exit: 0, at: new Date().toISOString(), cmd: `c${i}`, mem: 160 * MIB, cpu: 1 })}\n`).join(""));
	const children: Bun.Subprocess[] = [];
	try {
		for (const [i, { tool, from = 100, to = from, after = 0, ms = 20_000 }] of jobs.entries()) {
			children.push(Bun.spawn([process.execPath, import.meta.path, "run", trees[tool], slots, String(free), log, `${i + 1}:${tool}`, String(from), String(to), String(after), String(ms)], { cwd: dir, stdin: "ignore", stdout: "inherit", stderr: "inherit" }));
			await Bun.sleep(500);
		}
		const codes = await Promise.all(children.map((child) => child.exited));
		const lines = readFileSync(log, "utf8").trim().split("\n").map((line) => { const [at, who, ...text] = line.split(" "); return { at: Number(at), who: who!, text: text.join(" ") }; });
		const zero = Math.min(...lines.filter(({ text }) => text === "START").map(({ at }) => at));
		const orders = lines.filter(({ text }) => text === "START").map(({ at, who }) => `${who} +${((at - zero) / 1000).toFixed(1)} s`);
		const why = [...new Set(lines.flatMap(({ who, text }) => /\((?:in use .*?, normal, )(.*), no estimate\)/.exec(text)?.[1] === undefined ? [] : [`${who}: ${/normal, (.*), no estimate/.exec(text)![1]}`]))];
		const kept = readFileSync(join(slots, ".durations.jsonl"), "utf8").trim().split("\n").length - records;
		console.log(`${name}\n  started: ${orders.join(", ")}\n  waited for: ${why.join("; ") || "nothing"}\n  exit codes ${codes.join(",")}, history lines ${kept}\n`);
	} finally {
		for (const child of children) child.kill("SIGTERM");
		await Promise.all(children.map((child) => child.exited));
		rmSync(dir, { recursive: true, force: true });
	}
}

// One minute of the rule is 4 s here, three are 12 s.
await play("A. three first runs of the released tool, memory stands still", 1200, [{ tool: "old" }, { tool: "old" }, { tool: "old", ms: 1000 }], 0);
await play("B. the same with the new tool", 1200, [{ tool: "new" }, { tool: "new" }, { tool: "new", ms: 1000 }], 0);
await play("C. the released tool runs, the new one waits", 1200, [{ tool: "old" }, { tool: "new", ms: 1000 }], 0);
await play("D. the new tool runs, the released one waits", 1200, [{ tool: "new" }, { tool: "old", ms: 1000 }], 0);
await play("E. new tool, the first grows again after 3 s", 1200, [{ tool: "new", from: 100, to: 250, after: 3_000 }, { tool: "new", ms: 1000 }], 0);
await play("F. twenty records of 160 MiB: a first run needs 200 MiB, and 400 while it runs; 650 MiB free", 650, [{ tool: "new", ms: 14_000 }, { tool: "new", ms: 1000 }, { tool: "old", ms: 1000 }], 20);
