import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as hs from "../../host/heavy-slot.ts";
import * as command from "../../src/heavy-command.ts";
import { readDurations } from "../../src/heavy-schedule.ts";
import * as use from "../../src/heavy-use.ts";
import * as tree from "../../src/runtime/tree-use.ts";
import { GUARDS } from "./heavy-use.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 741 use: ${guard.name}`, () => guard.run({ use, command, tree }));

const ROOT = join(import.meta.dir, "../..");
const EATER = join(ROOT, "test/fixtures/heavy-use-eater.ts"), RUN = join(ROOT, "test/fixtures/heavy-use-run.ts");
const MIB = 1024 ** 2;
const BUN = process.execPath;
/** Only macOS has a kernel reader; the guards show what other systems do. */
const onMac = test.skipIf(process.platform !== "darwin");

async function inDir(body: (dir: string) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-heavy-use-")));
	try {
		await body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Runs one command in a slot of its own folder and returns the history line it left. */
async function measured(dir: string, argv: readonly string[]) {
	const slots = join(dir, "slots");
	const status = await hs.runHeavy("test", argv, { env: { PATH: process.env.PATH }, dir: slots, cwd: dir, notice: () => {} });
	return { status, line: readDurations(slots).at(-1)! };
}

onMac("six commands of 200 MiB that start at once stay within 500 MiB (the six type checks of 2026-12-23)", () => inDir(async (dir) => {
	const slots = join(dir, "slots"), log = join(dir, "log");
	mkdirSync(slots);
	// Six slots are free, so only the memory can hold a command back.
	writeFileSync(join(slots, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total: 6, ceiling: 8, reason: "normal", at: new Date().toISOString(), pid: 1 }));
	const runs = ["a", "b", "c", "d", "e", "f"].map((name) =>
		Bun.spawn([BUN, RUN, slots, "500", "200", BUN, EATER, "200", "700", log, name], { cwd: dir, env: process.env, stdin: "ignore", stdout: "ignore", stderr: "inherit" }));
	try {
		expect(await Promise.all(runs.map((run) => run.exited))).toEqual([0, 0, 0, 0, 0, 0]);
	} finally {
		for (const run of runs) run.kill("SIGTERM");
		await Promise.all(runs.map((run) => run.exited));
	}
	let held = 0, most = 0;
	const events = readFileSync(log, "utf8").trim().split("\n");
	for (const event of events) most = Math.max(most, held += event.startsWith("+") ? 1 : -1);
	expect([events.length, held]).toEqual([12, 0]);
	expect(most * 200).toBeLessThanOrEqual(500);
	expect(readDurations(slots).every(({ mem }) => mem! >= 200 * MIB)).toBe(true);
}), 60_000);

onMac("the memory of a child, of a child that lost its parent and of a command shorter than a reading is measured", () => inDir(async (dir) => {
	const eat = (mib: number, ms: number) => `"${BUN}" "${EATER}" ${mib} ${ms} "${join(dir, "log")}" x`;
	const child = await measured(dir, ["sh", "-c", `${eat(150, 500)} & wait`]);
	expect([child.status, child.line.mem! >= 150 * MIB, child.line.mem! < 400 * MIB]).toEqual([0, true, true]);
	const both = await measured(dir, ["sh", "-c", `${eat(80, 900)} & ${eat(80, 900)} & wait`]);
	expect(both.line.mem!).toBeGreaterThanOrEqual(160 * MIB);
	const orphan = await measured(dir, ["sh", "-c", `(${eat(120, 500)} &); while [ "$(tail -c 3 "${join(dir, "log")}")" != "-x" ] || [ "$(grep -c -- - "${join(dir, "log")}")" -lt 4 ]; do sleep 0.05; done`]);
	expect(orphan.line.mem!).toBeGreaterThanOrEqual(120 * MIB);
	const short = await measured(dir, [BUN, EATER, "100", "0", join(dir, "log"), "x"]);
	expect(short.line.mem!).toBeGreaterThanOrEqual(100 * MIB);
}), 60_000);

onMac("the CPU of a command and its children is measured in cores", () => inDir(async (dir) => {
	const spin = `perl -e 'my $end = time + 3; 1 while time < $end'`;
	const { line } = await measured(dir, ["sh", "-c", `${spin} & ${spin} & wait`]);
	expect(line.cpu!).toBeGreaterThan(1);
	expect(line.cpu!).toBeLessThan(2.5);
}), 30_000);

onMac("CLI: check says no record, then light after a measured run, and a failed run changes nothing", () => inDir(async (dir) => {
	const run = async (...args: string[]) => {
		const proc = Bun.spawn(["bun", join(ROOT, "host/heavy-slot.ts"), "run", ...args], {
			cwd: dir, env: { PATH: process.env.PATH, HOME: dir, ZGW_HOME: dir, LANG: "en_US.UTF-8" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
		return [code, out.split(":")[0]!.trim()] as const;
	};
	expect(await run("check", "--", "ls", "missing")).toEqual([3, "no record"]);
	expect(existsSync(join(dir, "heavy-slots"))).toBe(false);
	expect((await run("test", "--", "ls", "missing"))[0]).not.toBe(0);
	expect(await run("check", "--", "ls", "missing")).toEqual([3, "no record"]);
	expect((await run("test", "--", "ls"))[0]).toBe(0);
	expect(await run("check", "--", "ls")).toEqual([0, "light"]);
}), 30_000);
