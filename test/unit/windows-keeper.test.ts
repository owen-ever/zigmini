import { dlopen, FFIType } from "bun:ffi";
import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KeeperClient, type KeptHandle, type KeptRecord } from "../../src/keeper/client.ts";
import { endKeepers } from "../../src/keeper/record.ts";
import { isWindows } from "../../src/runtime/platform.ts";
import { windowsKernel } from "../../src/runtime/windows-kernel.ts";
import { endTree } from "../../src/runtime/windows-process.ts";
import { systemDeps } from "../../src/supervisor/main.ts";
import { GUARDS, load } from "./windows-keeper.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(`windows keeper: ${guard.name}`, () => guard.run(modules));

const FIXTURES = join(import.meta.dir, "../fixtures");
const system = systemDeps("");

/** An engine with one command in a keeper that was started the Windows way; the engine is then ended with everything below it. */
async function leftByEngine(dir: string, script: string) {
	const engine = Bun.spawn([process.execPath, join(FIXTURES, "keeper-engine.ts"), dir, join(FIXTURES, "keeper-pty.ts"), script],
		{ env: { ...process.env, ZGW_KEEPER_TEST: "session", KEEPER_TEST: "system" }, stdin: "ignore", stdout: "pipe", stderr: "inherit", windowsHide: true });
	let text = "";
	for await (const chunk of engine.stdout) {
		text += Buffer.from(chunk).toString();
		if (text.includes("\n")) break;
	}
	const started = JSON.parse(text) as { readonly record: KeptRecord; readonly keeper: number; readonly pid: number };
	const records = readdirSync(dir).filter((name) => name.endsWith(".keeper"));
	// taskkill finds a tree by its parents, so the engine must not be the keeper's. A Mac can read the parent; Windows shows it by the end of the tree.
	if (isWindows()) endTree(engine.pid);
	else {
		const parent = Bun.spawnSync(["ps", "-o", "ppid=", "-p", String(started.keeper)]).stdout.toString().trim();
		expect(parent).not.toBe(String(engine.pid));
		engine.kill("SIGKILL");
	}
	await engine.exited;
	return { ...started, records };
}

const SYNCHRONIZE = 0x0010_0000;
/**
 * Waits for the full end of a Windows process. `alive` is false as soon as a process has an exit code, and it still holds its working
 * folder for a moment then; its handle is signaled after it has let go of everything.
 */
function windowsEnd(pid: number): void {
	const kernel = dlopen("kernel32.dll", {
		OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.u64 },
		WaitForSingleObject: { args: [FFIType.u64, FFIType.u32], returns: FFIType.u32 },
		CloseHandle: { args: [FFIType.u64], returns: FFIType.i32 },
	});
	try {
		const handle = kernel.symbols.OpenProcess(SYNCHRONIZE, 0, pid);
		// No handle: Windows has already forgotten the process.
		if (BigInt(handle) === 0n) return;
		const waited = kernel.symbols.WaitForSingleObject(handle, 30_000);
		kernel.symbols.CloseHandle(handle);
		expect(waited).toBe(0);
	} finally {
		kernel.close();
	}
}

/** Resolves when the process is gone; the limit of the test bounds it. */
async function ended(pid: number): Promise<void> {
	if (isWindows()) return windowsEnd(pid);
	while (system.alive(pid)) await new Promise<void>((resolve) => { setImmediate(resolve); });
}

test("windows keeper: a command goes on after its engine's tree was ended, sees no setting of the session, and a stop ends it", async () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-keepers-")));
	try {
		const script = "console.log(JSON.stringify([process.env.ZGW_KEEPER_TEST ?? null, process.env.KEEPER_TEST, process.cwd()])); process.stdin.on('data', (text) => process.stdout.write(text));";
		const { record, keeper, pid, records } = await leftByEngine(dir, script);
		expect(records).toEqual([`${keeper}.keeper`]);
		const kept = (await new KeeperClient(dir).attach(record))!;
		let output = "";
		const echoed = Promise.withResolvers<void>();
		const handle = kept.handle((chunk) => {
			output += chunk;
			if (output.endsWith("still here\n")) echoed.resolve();
		});
		handle.write("still here\n");
		await echoed.promise;
		expect(output).toBe(`${JSON.stringify([null, "system", dir])}\nstill here\n`);
		expect(await endKeepers(dir, system)).toEqual({ ended: [keeper], left: [] });
		await ended(keeper);
		await ended(pid);
		expect(readdirSync(dir).filter((name) => name.endsWith(".keeper"))).toEqual([]);
	} finally {
		await endKeepers(dir, system);
		rmSync(dir, { recursive: true, force: true });
	}
}, 60_000);

const onWindows = test.skipIf(!isWindows());
const TREE = join(FIXTURES, "windows-heavy-tree.ts");

/** A command with a detached child and a grandchild without a parent, in a keeper of its own; `pids` are the command, the child and the grandchild. */
async function tree(mode: "root" | "leave", use: (kept: { readonly dir: string; readonly pids: readonly number[]; readonly handle: KeptHandle; running(): number[] }) => Promise<void>) {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-keepers-"))), dir = join(home, "keepers"), file = join(home, "pids");
	let pids: number[] = [];
	const running = () => pids.filter((pid) => windowsKernel().process(pid) !== null);
	try {
		const kept = await new KeeperClient(dir).start({ command: process.execPath, args: [TREE, mode, file], cols: 80, rows: 24 }, join(FIXTURES, "keeper-pty.ts"));
		const ready = Promise.withResolvers<void>();
		let output = "";
		const handle = kept.handle((chunk) => {
			output += chunk;
			if (output.includes("ready")) ready.resolve();
		});
		await ready.promise;
		pids = JSON.parse(readFileSync(file, "utf8"));
		await use({ dir, pids, handle, running });
	} finally {
		await endKeepers(dir, system);
		for (const pid of running()) process.kill(pid, "SIGKILL");
		rmSync(home, { recursive: true, force: true, maxRetries: 10 });
	}
}

for (const signal of ["SIGTERM", "SIGKILL"]) onWindows(`windows keeper: 833 when a stop (${signal}) is told, nothing that the command started runs`, () => tree("root", async ({ pids, handle, running }) => {
	expect(running()).toEqual([...pids]);
	handle.kill(signal);
	await handle.waitExit();
	expect(running()).toEqual([]);
}), 60_000);

onWindows("windows keeper: 833 what a command left running goes on when it ended by itself", () => tree("leave", async ({ pids, handle, running }) => {
	expect(await handle.waitExit()).toMatchObject({ exitCode: 0 });
	expect(running()).toEqual(pids.slice(1));
}), 60_000);

onWindows("windows keeper: 834 a stop is taken by the keeper itself, which ends the programs of its commands and lets go of its folder", () => tree("root", async ({ dir, running }) => {
	const keeper = Number.parseInt(readdirSync(dir).find((name) => name.endsWith(".keeper"))!, 10);
	const forced: number[] = [];
	expect(await endKeepers(dir, { ...system, forceEnd: (pid) => { forced.push(pid); } })).toEqual({ ended: [keeper], left: [] });
	await ended(keeper);
	expect([forced, running(), readdirSync(dir)]).toEqual([[], [], []]);
	renameSync(dir, `${dir}-moved`);
}), 60_000);

test("windows keeper: a keeper that ends by itself takes its record along", async () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-keepers-")));
	try {
		const { record, keeper, records } = await leftByEngine(dir, "process.stdin.once('data', () => process.exit(3));");
		expect(records).toHaveLength(1);
		const handle = (await new KeeperClient(dir).attach(record))!.handle(() => {});
		handle.write("end\n");
		expect(await handle.waitExit()).toMatchObject({ exitCode: 3 });
		await ended(keeper);
		expect(readdirSync(dir).filter((name) => name.endsWith(".keeper"))).toEqual([]);
	} finally {
		await endKeepers(dir, system);
		rmSync(dir, { recursive: true, force: true });
	}
}, 60_000);
