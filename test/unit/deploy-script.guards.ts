import { ok, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 52 (deploy.sh runs `bun install --frozen-lockfile` before the checks and stops when it fails).
// They take the deploy script path as a parameter so the mutation run can execute them against a mutated copy of deploy.sh.

export const ROOT = join(import.meta.dir, "..", "..");

export interface DeployRun {
	readonly exit: number;
	readonly stderr: string;
	readonly lines: string[];
	readonly step: (prefix: string) => number;
	readonly deployed: boolean;
}

/**
 * Runs a deploy script with command doubles first on PATH: docker and bun record every call into one log and answer
 * from env, so the order can be checked without touching a daemon, a container, node_modules or the production database.
 */
export function runDeploy(script: string, env: { STOP_EXIT?: string; RUN_EXIT?: string; INSTALL_EXIT?: string } = {}): DeployRun {
	const dir = mkdtempSync(join(tmpdir(), "zgw-deploy-"));
	try {
		const bin = join(dir, "bin");
		const calls = join(dir, "calls.log");
		mkdirSync(bin);
		const stub = (name: string, body: string) => {
			writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
			chmodSync(join(bin, name), 0o755);
		};
		stub("docker", `echo "$*" >> "${calls}"
case "$*" in
	"compose ps -q gateway") echo running-container ;;
	"image inspect"*) echo sha256:old ;;
	"compose stop gateway") exit "\${STOP_EXIT:-0}" ;;
	"compose run "*) exit "\${RUN_EXIT:-0}" ;;
esac
exit 0`);
		stub("bun", `echo "bun $*" >> "${calls}"
[ "$1" = install ] && exit "\${INSTALL_EXIT:-0}"
exit 0`);
		stub("curl", `echo '{"ok":true}'`);
		stub("lsof", "exit 1");
		stub("sleep", "exit 0");
		const home = join(dir, "home");
		const result = Bun.spawnSync(["bash", script], {
			cwd: ROOT,
			env: { ...process.env, ...env, PATH: `${bin}:${process.env.PATH}`, ZGW_HOME: home, ZIGMINI_HOME: home },
		});
		const lines = existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [];
		const step = (prefix: string) => lines.findIndex((line) => line.startsWith(prefix));
		return { exit: result.exitCode, stderr: result.stderr.toString(), lines, step, deployed: existsSync(join(home, "run", "deployed-source.sha256")) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<string>[] = [
	{ name: "frozen-install-runs-before-checks", run: (script) => {
		const run = runDeploy(script);
		strictEqual(run.exit, 0);
		const install = run.step("bun install --frozen-lockfile");
		ok(install > -1, "frozen install missing");
		strictEqual(run.lines.filter((line) => line.startsWith("bun install")).length, 1);
		ok(install < run.step("bun run typecheck"), "install must precede typecheck");
		ok(run.step("bun run typecheck") < run.step("bun test test/unit"), "typecheck must precede unit tests");
		strictEqual(run.deployed, true);
	} },
	{ name: "failed-install-stops-before-checks-and-docker", run: (script) => {
		const run = runDeploy(script, { INSTALL_EXIT: "5" });
		strictEqual(run.exit, 1);
		strictEqual(run.lines.join("\n"), "bun install --frozen-lockfile");
		ok(run.stderr.includes("bun install --frozen-lockfile"), "failure message missing");
		strictEqual(run.deployed, false);
	} },
];
