import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { compileCacheDir } from "../../src/runtime/compile-cache.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Bug 452: the bridge gives the engine the gateway's compile cache folder (bug 451), and the engine passes it on to the
// daemons it starts (the sub-host of tasks and managed agents). The engine's own `host ensure` uses the same daemon spawn
// path (host-ensure-start.js, daemonEnvironment) as a task does. Stock 5.1.79 dropped NODE_COMPILE_CACHE there, so the
// daemon's engine wrote its cache into $TMPDIR/node-compile-cache instead.
// /tmp keeps the engine's internal socket ($TMPDIR/senpi-rpc-host-internal-<id>/host.sock) under the unix socket path limit.
const root = mkdtempSync("/tmp/zgw-b452-");
const home = join(root, "home");
const temp = join(root, "tmp");
const cache = compileCacheDir(join(root, "zigmini"));
const socket = join(root, "h.sock");
for (const dir of [home, temp, cache]) mkdirSync(dir, { recursive: true });
const cli = join(dirname(dirname(dirname(omoUnderTest()))), "node_modules/@code-yeongyu/senpi/dist/bundle/cli.js");
const DEADLINE_MS = 60_000;

function baseEnv(): Record<string, string> {
	const env: Record<string, string> = { HOME: home, TMPDIR: `${temp}/`, LANG: "en_US.UTF-8" };
	for (const name of ["PATH", "USER", "LOGNAME", "SHELL"]) if (process.env[name]) env[name] = process.env[name]!;
	return env;
}

async function host(args: readonly string[], env: Record<string, string>): Promise<{ code: number; out: string }> {
	const child = Bun.spawn(["bun", cli, "host", ...args, "--socket", socket], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const timer = setTimeout(() => child.kill("SIGKILL"), DEADLINE_MS);
	const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]).finally(() => clearTimeout(timer));
	return { code, out };
}

function ownProcesses(): number[] {
	const found = Bun.spawnSync(["pgrep", "-f", root], { stdout: "pipe" }).stdout.toString().trim();
	return found === "" ? [] : found.split("\n").map(Number);
}

function startEnvHas(pid: number, entry: string): boolean {
	return Bun.spawnSync(["ps", "eww", "-o", "command=", "-p", String(pid)], { stdout: "pipe" }).stdout.toString().split(" ").includes(entry);
}

function entries(dir: string): number {
	return existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length : 0;
}

async function daemonsGone(): Promise<boolean> {
	const end = Date.now() + DEADLINE_MS;
	while (ownProcesses().length > 0) {
		if (Date.now() > end) return false;
		await Bun.sleep(100);
	}
	return true;
}

afterAll(async () => {
	if (ownProcesses().length > 0) await host(["stop"], baseEnv());
	if (!(await daemonsGone())) for (const pid of ownProcesses()) process.kill(pid, "SIGKILL");
	removeOwnedTemp(root);
});

test("an engine daemon writes its compile cache into the folder the gateway gave the engine, never into $TMPDIR", async () => {
	const ensured = await host(["ensure"], { ...baseEnv(), NODE_COMPILE_CACHE: cache });
	expect(ensured.code).toBe(0);
	expect(JSON.parse(ensured.out)).toMatchObject({ action: "start", lifecycle: "ready" });
	const daemons = ownProcesses();
	expect(daemons.length).toBeGreaterThan(0);
	expect(daemons.filter((pid) => !startEnvHas(pid, `NODE_COMPILE_CACHE=${cache}`))).toEqual([]);
	// The ensuring process has exited and written its own entries; the stop runs without a cache, so it adds none.
	const beforeStop = entries(cache);
	expect((await host(["stop"], baseEnv())).code).toBe(0);
	expect(await daemonsGone()).toBe(true);
	expect(entries(join(temp, "node-compile-cache"))).toBe(0);
	expect(entries(cache)).toBeGreaterThan(beforeStop);
}, 180_000);
