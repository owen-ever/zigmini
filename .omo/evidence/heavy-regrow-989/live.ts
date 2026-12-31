/**
 * Bug 989, real commands in one slot folder: the total is cut from 4 to 1 while two commands run, and the memory comes back.
 *
 *   bun live.ts --tree BEFORE --tree <this repository>      (BEFORE: git archive <commit before the fix> src host | tar x)
 *
 * The publisher, the tool, the slots and the processes are those of the tree. The samples are given: the figures of 2026-12-31 around
 * 16:00 KST. The free memory is given too, 13.1 GiB, and one waiting command has a record of 20 GiB, so it must never start beside
 * another one. A sample comes every second instead of every 15, or every 4 after the total has changed, so that every start is seen
 * before the next sample. The folder is a new temp folder that is removed; the commands only sleep.
 */
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const GIB = 1024 ** 3, FREE = 13.1;
const env = { PATH: process.env.PATH, HOME: process.env.HOME };
const commandOf = (log: string, name: string) => [process.execPath, import.meta.path, "hold", log, name];

if (process.argv[2] === "hold") {
	const [log = "", name = ""] = process.argv.slice(3);
	appendFileSync(log, `${name}\n`);
	await Bun.sleep(170_000);
	process.exit(0);
}
if (process.argv[2] === "run") {
	const [tree = "", slots = "", log = "", name = ""] = process.argv.slice(3);
	const { runHeavy } = await import(join(tree, "host/heavy-slot.ts"));
	const { processReader } = await import(join(tree, "src/runtime/tree-use.ts"));
	process.exit(await runHeavy("test", commandOf(log, name), { dir: slots, reader: { ...processReader(), availableBytes: () => FREE * GIB }, pollMs: 100, lang: "en", notice: () => {}, env }));
}

const { values: opt } = parseArgs({ options: { tree: { type: "string", multiple: true } } });
const RECORDS = { A: 0.5, B: 0.5, big: 20, C: 0.5, D: 0.5, E: 0.5 };

async function play(title: string, tree: string): Promise<void> {
	const { HeavyCapacityPublisher } = await import(join(tree, "src/heavy-capacity-publisher.ts"));
	const { readHeavySlots, commandText } = await import(join(tree, "src/heavy-slots.ts"));
	const { useKey } = await import(join(tree, "src/heavy-command.ts"));
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-989-live-")));
	const slots = join(dir, "slots"), log = join(dir, "log");
	mkdirSync(slots);
	writeFileSync(log, "");
	const started = () => readFileSync(log, "utf8").split("\n").filter(Boolean);
	const children: Bun.Subprocess[] = [];
	const ask = async (name: string) => {
		const before = readHeavySlots(slots);
		children.push(Bun.spawn([process.execPath, import.meta.path, "run", tree, slots, log, name], { cwd: dir, stdin: "ignore", stdout: "ignore", stderr: "inherit", env }));
		const count = ({ holders, waiting }: typeof before) => holders.length + waiting.length;
		await until(() => count(readHeavySlots(slots)) > count(before), `${name} holds or waits`);
	};
	const until = async (ready: () => boolean, what: string) => {
		for (const end = Date.now() + 15_000; !ready(); await Bun.sleep(50)) if (Date.now() > end) throw new Error(`not within 15 s: ${what}`);
	};
	try {
		const lines = await Promise.all(Object.entries(RECORDS).map(async ([name, gib]) => ({ v: 1, kind: "test", key: name, ms: 60_000, waitMs: 0, exit: 0, at: new Date().toISOString(),
			cmd: await useKey(commandText(commandOf(log, name), env), dir, env.HOME), mem: Math.round(gib * GIB), cpu: 1 })));
		writeFileSync(join(slots, ".durations.jsonl"), lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
		writeFileSync(join(slots, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total: 4, ceiling: 4, reason: "normal", at: new Date().toISOString(), pid: process.pid }));
		let sample = { gib: 2.5, swap: 1.5, pressure: 2 }, cpuMs = 0;
		const publisher = new HeavyCapacityPublisher({
			dir: slots, snapshot: () => readHeavySlots(slots), works: () => [], priorities: () => new Map(), now: Date.now, log: () => {}, published: () => {}, platform: "darwin",
			pid: process.pid, every: () => () => {},
			sample: async () => {
				cpuMs += 15_000 * 14;
				return { logicalCores: 14, cpu: { idleMs: cpuMs * 0.7, totalMs: cpuMs }, memBytes: 24 * GIB, pressureLevel: sample.pressure, availableBytes: sample.gib * GIB,
					swapUsedBytes: sample.swap * GIB, diskFreeBytes: 109 * GIB };
			},
		});
		await ask("A");
		await ask("B");
		await until(() => started().length === 2, "A and B run");
		const rows: string[] = [];
		let last = 4;
		const samples = [sample, { gib: 5, swap: 3, pressure: 1 }, { gib: 9, swap: 3.9, pressure: 1 }, ...Array(18).fill({ gib: FREE, swap: 3.9, pressure: 1 })];
		for (const [i, next] of samples.entries()) {
			sample = next;
			await publisher.tick();
			const { total, reason } = JSON.parse(readFileSync(join(slots, ".capacity.json"), "utf8"));
			if (i === 2) for (const name of ["big", "C", "D", "E"]) await ask(name);
			await Bun.sleep(total === last ? 1_000 : 4_000);
			last = total;
			const { holders, waiting } = readHeavySlots(slots);
			rows.push(`| ${i + 1} | ${i * 15} s | ${reason} | ${total} | ${holders.length} | ${waiting.length} | ${started().slice(2).join(", ") || "-"} |`);
		}
		console.log(`### ${title}\n\n| sample | time at 15 s each | reason | total | running | waiting | started since the cut |\n| ---: | ---: | --- | ---: | ---: | ---: | --- |\n${rows.join("\n")}\n`);
	} finally {
		for (const child of children) child.kill("SIGTERM");
		await Promise.all(children.map((child) => child.exited));
		rmSync(dir, { recursive: true, force: true });
	}
}

const [before, after] = opt.tree!.map((tree) => resolve(tree));
await play("before", before!);
await play("after", after!);
