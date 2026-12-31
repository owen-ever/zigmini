import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import * as publisher from "../../src/heavy-capacity-publisher.ts";
import * as key from "../../src/heavy-command.ts";
import { readDurations } from "../../src/heavy-schedule.ts";
import * as hs from "../../src/heavy-slot.ts";
import * as slots from "../../src/heavy-slots.ts";
import * as sample from "../../src/runtime/resource-sample.ts";
import * as tree from "../../src/runtime/tree-use.ts";
import * as command from "../../src/runtime/windows-command.ts";
import { windowsKernel } from "../../src/runtime/windows-kernel.ts";
import { GUARDS } from "./windows-heavy.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 700 heavy slots: ${guard.name}`, () => guard.run({ tree, sample, command, slots, key, hs, publisher }));

const onWindows = test.skipIf(process.platform !== "win32");
const ROOT = join(import.meta.dir, "../..");
const CLI = join(ROOT, "src/cli/main.ts"), TREE = join(ROOT, "test/fixtures/windows-heavy-tree.ts"), EATER = join(ROOT, "test/fixtures/heavy-use-eater.ts");
const MIB = 1024 ** 2;
const LIMIT_MS = 60_000;
const homes: string[] = [];
afterAll(() => { for (const home of homes) rmSync(home, { recursive: true, force: true, maxRetries: 10 }); });

function newHome(): { home: string; folder: string } {
	const home = mkdtempSync(join(tmpdir(), "zgw-win-heavy-"));
	homes.push(home);
	const folder = join(home, "heavy-slots");
	mkdirSync(folder);
	writeFileSync(join(folder, ".switch"), "on\n");
	return { home, folder };
}

/** Starts the real `zigmini heavy` of this checkout; its output closes when the command and all it started have ended. */
function heavy(home: string, args: readonly string[]) {
	return Bun.spawn([process.execPath, CLI, "heavy", ...args], { cwd: home, env: { ...process.env, ZIGMINI_HOME: home, CI: undefined, ZGW_HEAVY_SLOT: undefined, ZGW_HEAVY_SLOTS: undefined },
		stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
}

/** Resolves when the command has said that its whole tree runs. */
async function ready(output: ReadableStream<Uint8Array>): Promise<ReadableStream<Uint8Array>> {
	const [now, rest] = output.tee();
	const reader = now.getReader();
	for (let text = ""; !text.includes("ready");) {
		const { value, done } = await reader.read();
		if (done) throw new Error(`the command ended before its tree ran: ${text}`);
		text += new TextDecoder().decode(value);
	}
	void reader.cancel();
	return rest;
}

const pidsOf = (file: string): number[] => JSON.parse(readFileSync(file, "utf8"));
const running = (pids: readonly number[]) => pids.filter((pid) => windowsKernel().process(pid) !== null);

onWindows("the kernel answers for a real child, for a pid that is gone and for the memory", async () => {
	const reader = tree.processReader()!;
	const child = Bun.spawn([process.execPath, "-e", "console.log(1); setInterval(() => {}, 1000)"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true });
	try {
		await child.stdout.getReader().read();
		expect([reader.children(process.pid).includes(child.pid), reader.name(child.pid)]).toEqual([true, "bun"]);
		const own = reader.use(process.pid)!, other = reader.use(child.pid)!;
		expect([own.bytes > MIB, own.peakBytes >= own.bytes, other.start > own.start]).toEqual([true, true, true]);
		const { user, system } = process.cpuUsage();
		expect(Math.abs(reader.use(process.pid)!.cpuMs - (user + system) / 1_000)).toBeLessThan(200);
		const host = await sample.sampleHost(tmpdir());
		expect([reader.availableBytes() > 0, host.memBytes, host.availableBytes < host.memBytes, host.swapUsedBytes >= 0, host.diskFreeBytes > 0, host.diskTotalBytes > host.diskFreeBytes, host.diskWrittenBytes! > 0]).toEqual([true, totalmem(), true, true, true, true, true]);
	} finally {
		child.kill();
		await child.exited;
	}
	expect(reader.use(child.pid)).toBeNull();
});

onWindows("a cancel ends the whole tree, also a grandchild without a parent, and no other process", async () => {
	const { home, folder } = newHome();
	const file = join(home, "pids");
	const stranger = Bun.spawn([process.execPath, TREE, "leaf"], { stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true, windowsHide: true });
	try {
		const run = heavy(home, ["test", "--", process.execPath, TREE, "root", file]);
		const rest = await ready(run.stdout);
		const pids = pidsOf(file);
		expect(running(pids)).toEqual(pids);
		expect(tree.childBytes(tree.processReader()!, run.pid)).toBeGreaterThan(20 * MIB);
		expect(await heavy(home, ["cancel", String(run.pid)]).exited).toBe(0);
		await new Response(rest).text();
		expect([await run.exited, running(pids), running([stranger.pid])]).toEqual([143, [], [stranger.pid]]);
		expect(readdirSync(folder).filter((name) => !name.startsWith("."))).toEqual([]);
		expect(slots.readHeavySlots(folder).ended.map(({ signal, exitCode }) => [signal, exitCode])).toEqual([["SIGTERM", null]]);
	} finally {
		stranger.kill();
		await stranger.exited;
	}
}, LIMIT_MS);

onWindows("the time limit ends the whole tree with status 124", async () => {
	const { home } = newHome();
	const file = join(home, "pids");
	const run = heavy(home, ["test", "--limit", "0.1", "--", process.execPath, TREE, "root", file]);
	expect(await new Response(run.stdout).text()).toContain("ready");
	expect([await run.exited, running(pidsOf(file))]).toEqual([124, []]);
}, LIMIT_MS);

onWindows("a closed console ends the whole tree, although the command may hear of it first", async () => {
	const { home, folder } = newHome();
	const file = join(home, "pids");
	const ran = Promise.withResolvers<void>();
	let text = "";
	const terminal = new Bun.Terminal({ cols: 200, rows: 30, data: (_terminal, data) => {
		text += new TextDecoder().decode(data);
		if (text.includes("ready")) ran.resolve();
	} });
	const run = Bun.spawn([process.execPath, CLI, "heavy", "test", "--", process.execPath, TREE, "root", file],
		{ cwd: home, env: { ...process.env, ZIGMINI_HOME: home, CI: undefined, ZGW_HEAVY_SLOT: undefined, ZGW_HEAVY_SLOTS: undefined }, terminal, windowsHide: true });
	await ran.promise;
	terminal.close();
	expect([await run.exited, running(pidsOf(file))]).toEqual([129, []]);
	expect(slots.readHeavySlots(folder).ended.map(({ signal }) => signal)).toEqual(["SIGHUP"]);
}, LIMIT_MS);

onWindows("a killed runner takes its command with it, and the next command gets its slot", async () => {
	const { home, folder } = newHome();
	const file = join(home, "pids");
	const run = heavy(home, ["test", "--", process.execPath, TREE, "root", file]);
	const rest = await ready(run.stdout);
	run.kill("SIGKILL");
	await run.exited;
	await new Response(rest).text();
	expect(running(pidsOf(file))).toEqual([]);
	expect(readdirSync(folder)).toContain("test-1");
	expect(await heavy(home, ["test", "--", process.execPath, "-e", "process.exit(7)"]).exited).toBe(7);
	expect(readdirSync(folder).filter((name) => !name.startsWith("."))).toEqual([]);
}, LIMIT_MS);

onWindows("what a command leaves running lives on when the command ends by itself", async () => {
	const { home } = newHome();
	const file = join(home, "pids");
	const run = heavy(home, ["test", "--", process.execPath, TREE, "leave", file]);
	expect(await run.exited).toBe(0);
	const [, ...left] = pidsOf(file);
	try {
		expect(running(left)).toEqual(left);
	} finally {
		for (const pid of left) process.kill(pid, "SIGKILL");
	}
	await new Response(run.stdout).text();
}, LIMIT_MS);

onWindows("a script of Git Bash runs with its words, and the memory of a command is measured", async () => {
	const { home, folder } = newHome();
	writeFileSync(join(home, "script"), "#!/bin/sh\necho \"[$1] [$2]\"\nexit 5\n");
	const script = heavy(home, ["build", "--", "./script", "a b", "/c%PATH%"]);
	expect([await new Response(script.stdout).text(), await script.exited]).toEqual(["[a b] [/c%PATH%]\n", 5]);
	expect(await heavy(home, ["test", "--", process.execPath, EATER, "300", "600", join(home, "log"), "a"]).exited).toBe(0);
	const { mem = 0 } = readDurations(folder).at(-1)!;
	expect([mem > 300 * MIB, mem < 600 * MIB]).toEqual([true, true]);
}, LIMIT_MS);
