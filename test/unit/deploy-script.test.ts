import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

/**
 * Runs the real deploy.sh with command doubles first on PATH: docker records every call and answers from env,
 * so the replacement order can be checked without touching a daemon, a container or the production database.
 */
function deploy(env: { STOP_EXIT?: string; RUN_EXIT?: string } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-deploy-"));
	dirs.push(dir);
	const bin = join(dir, "bin");
	const calls = join(dir, "docker.log");
	const stub = (name: string, body: string) => {
		writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
		chmodSync(join(bin, name), 0o755);
	};
	Bun.spawnSync(["mkdir", "-p", bin]);
	stub("docker", `echo "$*" >> "${calls}"
case "$*" in
	"compose ps -q gateway") echo running-container ;;
	"image inspect"*) echo sha256:old ;;
	"compose stop gateway") exit "\${STOP_EXIT:-0}" ;;
	"compose run "*) exit "\${RUN_EXIT:-0}" ;;
esac
exit 0`);
	stub("bun", "exit 0");
	stub("curl", `echo '{"ok":true}'`);
	stub("lsof", "exit 1");
	stub("sleep", "exit 0");
	const home = join(dir, "home");
	const result = Bun.spawnSync(["bash", join(ROOT, "deploy.sh")], {
		cwd: ROOT,
		env: { ...process.env, ...env, PATH: `${bin}:${process.env.PATH}`, ZGW_HOME: home },
	});
	const lines = existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [];
	const step = (prefix: string) => lines.findIndex((line) => line.startsWith(prefix));
	return { exit: result.exitCode, lines, step, deployed: existsSync(join(home, "run", "deployed-source.sha256")) };
}

test("a successful backup runs between stopping the old gateway and starting the new one, in a removed one-off container", () => {
	const run = deploy();
	expect(run.exit).toBe(0);
	expect(run.step("compose stop gateway")).toBeGreaterThan(-1);
	expect(run.step("compose stop gateway")).toBeLessThan(run.step("compose run "));
	expect(run.step("compose run ")).toBeLessThan(run.step("compose up -d --no-build"));
	expect(run.lines.find((line) => line.startsWith("compose run "))).toStartWith("compose run --rm --no-deps -T --entrypoint bun gateway -e");
	expect(run.step("compose start gateway")).toBe(-1);
	expect(run.deployed).toBe(true);
});

test("a failed backup restarts the old gateway, never replaces it, and exits 1", () => {
	const run = deploy({ RUN_EXIT: "3" });
	expect(run.exit).toBe(1);
	expect(run.lines.find((line) => line.startsWith("compose run "))).toStartWith("compose run --rm ");
	expect(run.step("compose start gateway")).toBeGreaterThan(run.step("compose run "));
	expect(run.step("compose up -d")).toBe(-1);
	expect(run.deployed).toBe(false);
});

test("a failed stop runs no backup and replaces nothing", () => {
	const run = deploy({ STOP_EXIT: "4" });
	expect(run.exit).not.toBe(0);
	expect(run.step("compose stop gateway")).toBeGreaterThan(-1);
	expect(run.step("compose run ")).toBe(-1);
	expect(run.step("compose up -d")).toBe(-1);
	expect(run.deployed).toBe(false);
});
