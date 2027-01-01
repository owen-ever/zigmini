import { expect } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Bug 324 watchers. Each guard runs a fake docker script (never the real Docker) and is shared by the unit
// test (real module) and the mutation test (mutated copies of src/housekeeping/collectors/docker-image.ts).
type Module = typeof import("../../src/housekeeping/collectors/docker-image.ts");

async function withFakeDocker(body: string, run: (bin: string, dir: string) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-fake-docker-")));
	const bin = join(dir, "docker");
	writeFileSync(bin, `#!/bin/sh\n${body}\n`);
	chmodSync(bin, 0o755);
	try { await run(bin, dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** A SIGKILLed child may stay a zombie until launchd reaps it; both mean it no longer runs. */
function running(pid: number): boolean {
	const ps = Bun.spawnSync(["ps", "-o", "stat=", "-p", String(pid)]);
	const stat = ps.stdout.toString().trim();
	return stat !== "" && !stat.startsWith("Z");
}

// The hung docker starts a grandchild that holds the output pipe, like a stuck docker CLI helper.
const HUNG = 'sleep 600 &\necho $! > "$(dirname "$0")/child.pid"\nwait';

export const GUARDS: readonly { name: string; run: (module: Module) => Promise<void> }[] = [
	{ name: "hung_docker_times_out_and_kills_the_group", run: async ({ dockerRunner, DOCKER_TIMEOUT_CODE }) => {
		await withFakeDocker(HUNG, async (bin, dir) => {
		const started = performance.now();
		const out = await dockerRunner(bin, 1_000)(["info"]);
		expect(performance.now() - started).toBeLessThan(10_000);
		expect(out).toEqual({ code: DOCKER_TIMEOUT_CODE, stdout: "", stderr: "docker_timeout" });
		expect(DOCKER_TIMEOUT_CODE).not.toBe(0);
		// If the limit fired before sh forked the grandchild, no grandchild exists to leak.
		const pidFile = join(dir, "child.pid");
		if (existsSync(pidFile)) expect(running(Number(readFileSync(pidFile, "utf8")))).toBe(false);
		});
	} },
	{ name: "normal_docker_answers_its_output", run: async ({ dockerRunner }) => {
		await withFakeDocker('echo "out $*"\necho err >&2\nexit 3', async (bin) => {
			expect(await dockerRunner(bin, 5_000)(["images", "x"])).toEqual({ code: 3, stdout: "out images x\n", stderr: "err\n" });
		});
	} },
	{ name: "missing_docker_is_null", run: async ({ dockerRunner }) => {
		await withFakeDocker("exit 0", async (_bin, dir) => {
			expect(await dockerRunner(join(dir, "absent"), 5_000)(["info"])).toBeNull();
		});
	} },
	{ name: "hung_docker_is_unusable", run: async ({ dockerRunner, dockerUsable }) => {
		await withFakeDocker(HUNG, async (bin) => {
			expect(await dockerUsable({ installKind: "npm", run: dockerRunner(bin, 300), now: Date.now })).toBe(false);
		});
	} },
	{ name: "windows_docker_keeps_the_hidden_console_and_its_limit", run: async ({ dockerRunner, DOCKER_TIMEOUT_CODE }) => {
		await withFakeDocker("ps -o pgid= -p $$", async (bin) => {
			const own = Bun.spawnSync(["ps", "-o", "pgid=", "-p", String(process.pid)]).stdout.toString().trim();
			const groupOn = async (platform: string) => (await dockerRunner(bin, 5_000, platform)([]))?.stdout.trim();
			expect(await groupOn("win32")).toBe(own);
			expect(await groupOn("darwin")).not.toBe(own);
		});
		await withFakeDocker("exec sleep 6", async (bin) => {
			const started = performance.now();
			expect((await dockerRunner(bin, 300, "win32")(["info"]))?.code).toBe(DOCKER_TIMEOUT_CODE);
			expect(performance.now() - started).toBeLessThan(5_000);
		});
	} },
	{ name: "default_limit_is_short", run: async ({ DOCKER_TIMEOUT_MS }) => {
		expect(DOCKER_TIMEOUT_MS).toBe(5_000);
	} },
];
