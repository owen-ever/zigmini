import { ok, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 52 (deploy.sh runs `bun install --frozen-lockfile` before the checks and stops when it fails)
// and Todo 55 (the health wait after a restart is HEALTH_WAIT_SECONDS, 600 s by default, with a progress line every 30 s,
// and the rollback waits as long).
// They take the deploy script path as a parameter so the mutation run can execute them against a mutated copy of deploy.sh.

export const ROOT = join(import.meta.dir, "..", "..");

export interface DeployRun {
	readonly exit: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly lines: string[];
	readonly step: (prefix: string) => number;
	readonly deployed: boolean;
}

export interface DeployEnv {
	STOP_EXIT?: string;
	RUN_EXIT?: string;
	INSTALL_EXIT?: string;
	HEALTH_WAIT_SECONDS?: string;
	/** One character per /api/health call: r = omo ready, p = up but omo connecting, - = no answer; the last one repeats. */
	CURL_PLAN?: string;
	/** 0 = the bridge port listens, so deploy.sh requires omo ready. */
	LSOF_EXIT?: string;
}

const REAL_DATE = Bun.which("date") ?? "/bin/date";

/**
 * Runs a deploy script with command doubles first on PATH: docker, bun and curl record every call into one log and answer
 * from env, so the order can be checked without touching a daemon, a container, node_modules or the production database.
 * `date +%s` reads a fake clock that only the fake `sleep` advances, so a 600 s health wait runs in about a second.
 * `runs: 2` runs the script twice with the same home (the second run sees the first run's deployed hash) and reports
 * the second run only.
 */
export function runDeploy(script: string, env: DeployEnv = {}, runs: 1 | 2 = 1): DeployRun {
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
		const clock = join(dir, "clock");
		const count = join(dir, "curl-count");
		writeFileSync(clock, "1000000\n");
		writeFileSync(count, "0\n");
		stub("curl", `echo "curl $*" >> "${calls}"
n=$(cat "${count}"); echo $((n + 1)) > "${count}"
plan="\${CURL_PLAN:-r}"
[ "$n" -lt "\${#plan}" ] || n=$((\${#plan} - 1))
case "\${plan:$n:1}" in
	r) echo '{"ok":true,"omo":"ready"}' ;;
	p) echo '{"ok":true,"omo":"connecting"}' ;;
	*) exit 7 ;;
esac`);
		stub("lsof", `exit "\${LSOF_EXIT:-1}"`);
		stub("sleep", `echo $(($(cat "${clock}") + \${1%.*})) > "${clock}"`);
		stub("date", `if [ "$*" = "+%s" ]; then cat "${clock}"; else exec "${REAL_DATE}" "$@"; fi`);
		const home = join(dir, "home");
		let result!: ReturnType<typeof Bun.spawnSync>;
		for (let run = 1; run <= runs; run++) {
			if (run > 1) writeFileSync(calls, "");
			result = Bun.spawnSync(["bash", script], {
				cwd: ROOT,
				env: { ...process.env, ...env, PATH: `${bin}:${process.env.PATH}`, ZGW_HOME: home, ZIGMINI_HOME: home },
				timeout: 60_000,
			});
		}
		const lines = existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").filter(Boolean) : [];
		const step = (prefix: string) => lines.findIndex((line) => line.startsWith(prefix));
		return { exit: result.exitCode ?? -1, stdout: result.stdout!.toString(), stderr: result.stderr!.toString(), lines, step,
			deployed: existsSync(join(home, "run", "deployed-source.sha256")) };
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
	{ name: "default-health-wait-outlasts-a-slow-recovery-with-progress", run: (script) => {
		// 99 answers with omo still connecting, then ready at 99 s: more than the old 60 s, less than the default 600 s.
		const run = runDeploy(script, { LSOF_EXIT: "0", CURL_PLAN: `${"p".repeat(99)}r` });
		strictEqual(run.exit, 0, run.stderr);
		strictEqual(run.deployed, true);
		const curls = run.lines.filter((line) => line.startsWith("curl "));
		strictEqual(curls.length, 100);
		ok(curls.every((line) => line.includes(" -m 10 ")), "curl timeout must be 10 s");
		const progress = run.stdout.split("\n").filter((line) => line.startsWith("  헬스체크 대기 중: "));
		strictEqual(progress.join("\n"), [30, 60, 90].map((s) => `  헬스체크 대기 중: ${s}초 / 600초 (최근 응답: omo=connecting)`).join("\n"));
	} },
	{ name: "health-wait-ends-at-the-limit-and-the-rollback-waits-as-long", run: (script) => {
		const run = runDeploy(script, { HEALTH_WAIT_SECONDS: "31", CURL_PLAN: "-" });
		strictEqual(run.exit, 1);
		strictEqual(run.deployed, false);
		const recreate = run.step("compose up -d --no-build --force-recreate");
		ok(recreate > -1, "rollback missing");
		const curlsIn = (from: number, to: number) => run.lines.slice(from, to).filter((line) => line.startsWith("curl ")).length;
		strictEqual(curlsIn(0, recreate), 32, "new container: one call per second from 0 s to 31 s");
		strictEqual(curlsIn(recreate, run.lines.length), 32, "rolled-back container: the same wait");
		ok(run.stderr.includes("  새 컨테이너가 31초 안에 준비되지 않았습니다."), run.stderr);
		ok(run.stderr.includes("  롤백한 컨테이너도 준비되지 않았습니다."), run.stderr);
		const progress = run.stdout.split("\n").filter((line) => line.startsWith("  헬스체크 대기 중: "));
		strictEqual(progress.join("\n"), Array(2).fill("  헬스체크 대기 중: 30초 / 31초 (최근 응답: 응답 없음)").join("\n"));
	} },
	{ name: "unchanged-deploy-checks-health-for-3-seconds-before-rebuilding", run: (script) => {
		// Run 1 deploys (call 1 ready). Run 2 has the same hash but no answer for 0..3 s, so it rebuilds; call 6 is ready.
		const run = runDeploy(script, { CURL_PLAN: "r----r" }, 2);
		strictEqual(run.exit, 0, run.stderr);
		const build = run.step("compose build");
		ok(build > -1, "an unhealthy unchanged deploy must rebuild");
		strictEqual(run.lines.slice(0, build).filter((line) => line.startsWith("curl ")).length, 4);
		ok(!run.stdout.includes("변경 없음"), run.stdout);
	} },
];
