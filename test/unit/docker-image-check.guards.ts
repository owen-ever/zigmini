import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Guards for scripts/docker-image-check.sh (plan Todo 39). Each guard copies the given script into a temporary
 * repository and puts fake docker, curl and sleep first on PATH, so no image is built, no container runs and no
 * production resource is touched. The fake docker appends every call to one log and keeps a "container exists" marker
 * that only `docker rm` clears, so a script that skips its cleanup shows up as a leftover.
 */
export interface Guard {
	readonly name: string;
	readonly run: (script: string) => void;
}

export const REPO_SCRIPT = join(import.meta.dir, "../../scripts/docker-image-check.sh");
export const MUTATION_REGIONS = [{ file: "scripts/docker-image-check.sh", from: "STAMP=", to: "# endregion checks" }] as const;

const FAKE_DOCKER = `#!/bin/sh
echo "$*" >>"$FAKE_DIR/calls"
case "$1" in
	info) exit "\${FAKE_INFO_EXIT:-0}" ;;
	build) exit "\${FAKE_BUILD_EXIT:-0}" ;;
	run) touch "$FAKE_DIR/container"; exit "\${FAKE_RUN_EXIT:-0}" ;;
	exec) for a; do last=$a; done; printf '%s' "$last" >"$FAKE_DIR/exec-code"; printf '%s\\n' "$FAKE_REPORT"; exit "\${FAKE_EXEC_EXIT:-0}" ;;
	rm) [ -n "$FAKE_RM_FAIL" ] || rm -f "$FAKE_DIR/container"; exit 0 ;;
	rmi) exit 0 ;;
	ps) [ -f "$FAKE_DIR/container" ] && echo abc123; exit 0 ;;
	images) [ -n "$FAKE_IMAGE_LEFT" ] && echo deadbeef; exit 0 ;;
esac
exit 0
`;

const FAKE_CURL = `#!/bin/sh
out=""
while [ $# -gt 0 ]; do
	if [ "$1" = "-o" ]; then out="$2"; shift; fi
	shift
done
echo x >>"$FAKE_DIR/curl-calls"
n=$(wc -l <"$FAKE_DIR/curl-calls")
[ "$n" -le "\${FAKE_HEALTH_FAIL_FIRST:-0}" ] && { printf 000; exit 7; }
[ -n "$out" ] && printf '%s' "\${FAKE_HEALTH_BODY:-{\\"ok\\":true}}" >"$out"
printf '%s' "\${FAKE_HEALTH_CODE:-200}"
`;

const GOOD_REPORT = (version: string, omo: string) =>
	`Version information\n· Gateway: ${version} (Build commit qa-1)\n· Engine: check failed (engine connection status disconnected) · Repository-pinned engine ${omo} / senpi 1\n· Latest engine: check failed (offline)`;
let runSequence = 0;

export interface Result {
	readonly exit: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly calls: string[];
	readonly leftover: boolean;
	readonly curls: number;
	readonly execCode: string;
	readonly dataLeft: boolean;
}

interface Options {
	readonly env?: Record<string, string>;
	readonly pinnedOmo?: string;
	readonly packageJson?: string;
}

function run(script: string, options: Options = {}): Result {
	const dir = mkdtempSync(join(tmpdir(), "zgw-docker-check-"));
	try {
		const stamp = `${String(process.pid).padStart(6, "0")}${String(++runSequence).padStart(8, "0")}`;
		const repo = join(dir, "repo");
		const bin = join(dir, "bin");
		const fake = join(dir, "fake");
		for (const path of [join(repo, "scripts"), join(repo, "src/engine"), bin, fake]) mkdirSync(path, { recursive: true });
		copyFileSync(script, join(repo, "scripts/docker-image-check.sh"));
		writeFileSync(join(repo, "Dockerfile"), "FROM scratch\n");
		writeFileSync(join(repo, "package.json"), options.packageJson ?? `${JSON.stringify({ name: "x", version: "9.9.9-test" }, null, 2)}\n`);
		const pinnedOmo = options.pinnedOmo ?? "7.7.7";
		writeFileSync(join(repo, "src/engine/compat.json"), `${JSON.stringify({ omo: pinnedOmo, senpi: "1" }, null, 2)}\n`);
		for (const [name, body] of [
			["date", `#!/bin/sh\nprintf '%s\\n' '${stamp}'\n`],
			["docker", FAKE_DOCKER],
			["curl", FAKE_CURL],
			["sleep", "#!/bin/sh\nexit 0\n"],
		] as const) {
			writeFileSync(join(bin, name), body);
			chmodSync(join(bin, name), 0o755);
		}
		const proc = Bun.spawnSync(["bash", join(repo, "scripts/docker-image-check.sh")], {
			cwd: dir,
			env: { PATH: `${bin}:/usr/bin:/bin`, FAKE_DIR: fake, FAKE_REPORT: GOOD_REPORT("9.9.9-test", pinnedOmo), ...options.env },
			timeout: 30_000,
		});
		const callsFile = join(fake, "calls");
		const curlFile = join(fake, "curl-calls");
		const dataDir = /\/tmp\/zigmini-qa-39-\d{14}/.exec(existsSync(callsFile) ? readFileSync(callsFile, "utf8") : "")?.[0];
		const dataLeft = dataDir !== undefined && existsSync(dataDir);
		if (dataDir !== undefined) rmSync(dataDir, { recursive: true, force: true });
		return {
			execCode: existsSync(join(fake, "exec-code")) ? readFileSync(join(fake, "exec-code"), "utf8") : "",
			curls: existsSync(curlFile) ? readFileSync(curlFile, "utf8").split("\n").filter(Boolean).length : 0,
			dataLeft,
			exit: proc.exitCode ?? -1,
			stdout: proc.stdout.toString(),
			stderr: proc.stderr.toString(),
			calls: existsSync(callsFile) ? readFileSync(callsFile, "utf8").split("\n").filter(Boolean) : [],
			leftover: existsSync(join(fake, "container")),
		};
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const verbs = (result: Result, verb: string) => result.calls.filter((call) => call.startsWith(`${verb} `) || call === verb);

function stampOf(result: Result): string {
	const build = verbs(result, "build")[0] ?? "";
	const found = /-t zigmini-gateway:qa-(\d{14}) /.exec(build);
	ok(found, `build must tag zigmini-gateway:qa-<14 digit time>: ${build}`);
	return found[1]!;
}

function expectCleanFailure(result: Result, text: RegExp): void {
	strictEqual(result.exit, 1, `exit code (stderr: ${result.stderr})`);
	match(result.stderr, text);
	strictEqual(result.leftover, false, "container left behind");
}

export const GUARDS: readonly Guard[] = [
	{
		name: "happy path builds and runs only qa-named resources on the test ports with the compose settings",
		run(script) {
			const result = run(script);
			strictEqual(result.exit, 0, result.stderr);
			const stamp = stampOf(result);
			const runCall = verbs(result, "run")[0] ?? "";
			ok(runCall.includes(`--name zigmini-qa-${stamp} `), runCall);
			ok(runCall.includes("-p 127.0.0.1:18780:8700"), runCall);
			ok(runCall.includes("-p 127.0.0.1:18781:8701"), runCall);
			ok(runCall.includes("-e ZGW_OMO_PERMISSION_PRESET=full-access"), runCall);
			ok(runCall.includes(`-v /tmp/zigmini-qa-39-${stamp}:/data `), runCall);
			ok(runCall.includes(`-v /tmp/zigmini-qa-39-${stamp}/secrets/omo-ws-token:/run/secrets/omo-ws-token:ro`), runCall);
			ok(runCall.includes("-e ZGW_OMO_TOKEN_FILE=/run/secrets/omo-ws-token"), runCall);
			ok(runCall.trimEnd().endsWith(`zigmini-gateway:qa-${stamp}`), runCall);
			for (const call of result.calls) {
				ok(!call.includes("compose"), call);
				ok(!/zigmini-gateway:(dev|previous)\b/.test(call), call);
				ok(!call.includes("zigmini-gateway-gateway-1"), call);
			}
			deepStrictEqual(verbs(result, "rm"), [`rm -f zigmini-qa-${stamp}`]);
			deepStrictEqual(verbs(result, "rmi"), [`rmi -f zigmini-gateway:qa-${stamp}`]);
			strictEqual(result.dataLeft, false, "temporary data folder left behind");
			strictEqual(result.curls, 1);
			ok(runCall.includes("-e ZGW_TTS_MODEL=Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit"), runCall);
			match(result.stdout, /통과: 패키지 버전 9\.9\.9-test, 엔진 고정 버전 7\.7\.7/);
			strictEqual(result.leftover, false);
		},
	},
	{
		name: "a failing docker build exits 1 without starting a container and still cleans up",
		run(script) {
			const result = run(script, { env: { FAKE_BUILD_EXIT: "1" } });
			expectCleanFailure(result, /docker build/);
			strictEqual(verbs(result, "run").length, 0);
			strictEqual(verbs(result, "rm").length, 1);
			strictEqual(verbs(result, "rmi").length, 1);
		},
	},
	{
		name: "a health answer other than 200 exits 1 and still cleans up",
		run(script) {
			const result = run(script, { env: { FAKE_HEALTH_CODE: "503" } });
			expectCleanFailure(result, /\/api\/health.*503/);
			strictEqual(verbs(result, "rm").length, 1);
			strictEqual(verbs(result, "rmi").length, 1);
		},
	},
	{
		name: "health is retried until it answers: three failed probes then 200 passes after exactly four probes",
		run(script) {
			const result = run(script, { env: { FAKE_HEALTH_FAIL_FIRST: "3" } });
			strictEqual(result.exit, 0, result.stderr);
			strictEqual(result.curls, 4);
		},
	},
	{
		name: "a health endpoint that never answers is probed exactly 40 times, then exit 1 with cleanup",
		run(script) {
			const result = run(script, { env: { FAKE_HEALTH_FAIL_FIRST: "999" } });
			expectCleanFailure(result, /\/api\/health.*000/);
			strictEqual(result.curls, 40);
			strictEqual(verbs(result, "rm").length, 1);
		},
	},
	{
		name: "a 200 health body without an ok field exits 1",
		run(script) {
			expectCleanFailure(run(script, { env: { FAKE_HEALTH_BODY: '{"status":"fine"}' } }), /\/api\/health/);
		},
	},
	{
		name: "a version answer without the package version exits 1",
		run(script) {
			expectCleanFailure(run(script, { env: { FAKE_REPORT: GOOD_REPORT("0.0.1", "7.7.7") } }), /패키지 버전 9\.9\.9-test/);
		},
	},
	{
		name: "a version answer without the pinned OMO version exits 1",
		run(script) {
			expectCleanFailure(run(script, { env: { FAKE_REPORT: GOOD_REPORT("9.9.9-test", "0.0.1") } }), /엔진 고정 버전 7\.7\.7/);
		},
	},
	{
		name: "the bun -e code passed to docker exec parses and calls createVersionReport",
		run(script) {
			const result = run(script);
			strictEqual(result.exit, 0, result.stderr);
			ok(result.execCode.includes("createVersionReport"), result.execCode);
			new Bun.Transpiler({ loader: "ts" }).transformSync(result.execCode);
		},
	},
	{
		name: "a failing docker exec exits 1",
		run(script) {
			expectCleanFailure(run(script, { env: { FAKE_EXEC_EXIT: "1" } }), /createVersionReport/);
		},
	},
	{
		name: "the pin is read from src/engine/compat.json once that file exists",
		run(script) {
			const moved = run(script, { pinnedOmo: "8.8.8" });
			strictEqual(moved.exit, 0, moved.stderr);
			match(moved.stdout, /엔진 고정 버전 8\.8\.8/);
			const stale = run(script, { pinnedOmo: "8.8.8", env: { FAKE_REPORT: GOOD_REPORT("9.9.9-test", "7.7.7") } });
			expectCleanFailure(stale, /엔진 고정 버전 8\.8\.8/);
		},
	},
	{
		name: "a cleanup that leaves the container behind turns a green run into exit 1",
		run(script) {
			const result = run(script, { env: { FAKE_RM_FAIL: "1" } });
			strictEqual(result.exit, 1);
			match(result.stderr, /정리 뒤에도/);
		},
	},
	{
		name: "a leftover image turns a green run into exit 1",
		run(script) {
			const result = run(script, { env: { FAKE_IMAGE_LEFT: "1" } });
			strictEqual(result.exit, 1);
			match(result.stderr, /정리 뒤에도/);
		},
	},
	{
		name: "an unreachable docker daemon or an unreadable package version stops before any build",
		run(script) {
			const down = run(script, { env: { FAKE_INFO_EXIT: "1" } });
			expectCleanFailure(down, /Docker 데몬/);
			strictEqual(verbs(down, "build").length, 0);
			const noVersion = run(script, { packageJson: "{}\n" });
			expectCleanFailure(noVersion, /package\.json/);
			strictEqual(verbs(noVersion, "build").length, 0);
		},
	},
];
