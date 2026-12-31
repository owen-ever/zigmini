import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Bug 568 guards for the Docker checks that android/build.sh runs before any slot or container: an unreachable daemon and
 * a missing toolchain image must give different messages. Each guard copies the given build.sh into a temporary android/
 * directory and puts a fake `docker` first on PATH, so no real image is touched and no Gradle runs. As the real client does,
 * info fails with FAKE_INFO_FAIL, and with FAKE_IMAGE_MISSING inspect fails and `image ls` succeeds with an empty answer; any
 * other subcommand prints DOCKER_RAN and is listed in Outcome.ran.
 * Bug 740: with FAKE_IDLE the fake is a Docker Desktop whose VM sleeps: info succeeds, inspect says the image is missing, and
 * only `image ls` wakes the VM. FAKE_SCANNER_MISSING is FAKE_IMAGE_MISSING for the image of `build.sh scan`.
 * Bug 941: a container of the toolchain image runs its command here with a fake `gradle`, which lists its arguments in
 * Outcome.gradle; with FAKE_COMPILE_FAIL a Gradle without app tests ends with 3.
 */
export interface PreflightGuard {
	readonly name: string;
	readonly run: (script: string) => Promise<void>;
}

export const DAEMON_MESSAGE = "Docker가 꺼져 있거나 연결할 수 없습니다";
export const IMAGE_MESSAGE = "빌드 도구 이미지가 없습니다. ./android/toolchain/setup.sh";

const FAKE_DOCKER = `#!/bin/sh
case "$1" in
	info) [ -z "$FAKE_INFO_FAIL" ]; exit ;;
	image)
		missing="$FAKE_IMAGE_MISSING"
		case "$*" in *clamav*) missing="$FAKE_SCANNER_MISSING" ;; esac
		if [ "$2" = ls ]; then
			touch "$0.awake"
			[ -n "$missing" ] || echo 0123456789ab
			exit 0
		fi
		[ "$2" = inspect ] || exit 0
		[ -z "$missing" ] && { [ -z "$FAKE_IDLE" ] || [ -e "$0.awake" ]; }
		exit ;;
	ps) exit 0 ;;
esac
echo "$1" >>"$0.ran"
echo "DOCKER_RAN $1"
while [ $# -gt 0 ] && [ "$1" != zigmini-android-toolchain ]; do shift; done
[ $# -eq 0 ] || { shift; "$@"; }
`;

const FAKE_GRADLE = `#!/bin/sh
echo "$*" >>"$0.ran"
case "$*" in *" :app:testDebugUnitTest"*) ;; *) [ -z "$FAKE_COMPILE_FAIL" ] || exit 3 ;; esac
`;

interface Outcome {
	readonly code: number;
	readonly stdout: string;
	readonly stderr: string;
	/** The docker subcommands that would have touched an image or a container, in order. */
	readonly ran: readonly string[];
	readonly gradle: readonly string[];
}

function expectEqual(actual: unknown, expected: unknown, what: string) {
	if (actual !== expected) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

export async function runBuild(script: string, env: Record<string, string>, command = "test"): Promise<Outcome> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-docker-preflight-"));
	try {
		mkdirSync(join(dir, "android"));
		mkdirSync(join(dir, "bin"));
		copyFileSync(script, join(dir, "android/build.sh"));
		for (const [name, text] of [["docker", FAKE_DOCKER], ["gradle", FAKE_GRADLE]] as const) {
			writeFileSync(join(dir, "bin", name), text);
			chmodSync(join(dir, "bin", name), 0o755);
		}
		const proc = Bun.spawn(["bash", join(dir, "android/build.sh"), command], {
			env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, ZGW_HEAVY_SLOTS: "off",
				ZGW_ANDROID_LOCK: join(dir, "gradle.lock"), ...env },
			stdin: "ignore", stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(20_000),
		});
		const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		const lines = (name: string) => {
			const log = join(dir, "bin", name);
			return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
		};
		return { code, stdout, stderr, ran: lines("docker.ran"), gradle: lines("gradle.ran") };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly PreflightGuard[] = [
	{
		name: "an unreachable docker daemon is reported as such, not as a missing image",
		run: async (script) => {
			const out = await runBuild(script, { FAKE_INFO_FAIL: "1" });
			expectEqual(out.code, 1, "exit code");
			expectEqual(out.stderr.includes(DAEMON_MESSAGE), true, `daemon message in ${JSON.stringify(out.stderr)}`);
			expectEqual(out.stderr.includes("이미지가 없습니다"), false, "image message must not appear");
			expectEqual(out.stdout.includes("DOCKER_RAN"), false, "no container may start");
		},
	},
	{
		name: "a reachable daemon without the toolchain image points to setup.sh",
		run: async (script) => {
			const out = await runBuild(script, { FAKE_IMAGE_MISSING: "1" });
			expectEqual(out.code, 1, "exit code");
			expectEqual(out.stderr.includes(IMAGE_MESSAGE), true, `image message in ${JSON.stringify(out.stderr)}`);
			expectEqual(out.stderr.includes("연결할 수 없습니다"), false, "daemon message must not appear");
			expectEqual(out.stdout.includes("DOCKER_RAN"), false, "no container may start");
		},
	},
	{
		name: "a reachable daemon with the image runs the container as before",
		run: async (script) => {
			const out = await runBuild(script, {});
			expectEqual(out.code, 0, `exit code (stderr ${JSON.stringify(out.stderr)})`);
			expectEqual(out.stdout.includes("DOCKER_RAN run"), true, "container started");
			expectEqual(out.stderr.includes("이미지가 없습니다") || out.stderr.includes("연결할 수 없습니다"), false, "no preflight message");
		},
	},
	{
		name: "an idle docker desktop that has the image starts the container instead of pointing to setup.sh",
		run: async (script) => {
			const out = await runBuild(script, { FAKE_IDLE: "1" });
			expectEqual(out.stderr.includes("이미지가 없습니다"), false, `image message in ${JSON.stringify(out.stderr)}`);
			expectEqual(out.code, 0, `exit code (stderr ${JSON.stringify(out.stderr)})`);
			expectEqual(out.ran.join(), "run", "docker commands");
		},
	},
	{
		name: "scan builds its image only when it is missing, also on an idle docker desktop",
		run: async (script) => {
			expectEqual((await runBuild(script, { FAKE_IDLE: "1" }, "scan")).ran.join(), "run", "docker commands of an idle scan");
			expectEqual((await runBuild(script, { FAKE_SCANNER_MISSING: "1" }, "scan")).ran.join(), "build,run", "docker commands of a first scan");
		},
	},
	{
		name: "bug 941: every command with app tests compiles them in a Gradle that has ended before the tests start",
		run: async (script) => {
			for (const command of ["test", "screens", "app-test", "notification-test", "mutation"]) {
				const { gradle, ran } = await runBuild(script, {}, command);
				expectEqual(ran.join(), "run", `containers of ${command}`);
				expectEqual(gradle.length, 2, `Gradle runs of ${command}`);
				expectEqual(gradle[0], "--console=plain :core:testClasses :app:compileDebugUnitTestKotlin", `the first one of ${command}`);
				expectEqual(gradle[1]!.includes(" :app:testDebugUnitTest"), true, `the tests are in the second one of ${command}`);
			}
			expectEqual((await runBuild(script, {}, "apk")).gradle.join(), "--console=plain :app:assembleDebug", "a command without app tests has one Gradle run");
		},
	},
	{
		name: "bug 941: app tests that do not compile end the command with that exit code and never start",
		run: async (script) => {
			const out = await runBuild(script, { FAKE_COMPILE_FAIL: "1" });
			expectEqual(out.code, 3, "exit code");
			expectEqual(out.gradle.length, 1, "Gradle runs");
		},
	},
];

/** The Docker checks in android/build.sh that the mutation run targets. */
export const MUTATION_REGIONS = [
	{ file: "android/build.sh", from: "# 버그 568:", to: "# Gradle builds use android" },
	{ file: "android/build.sh", from: "\thas_image zigmini-clamav", to: "\tdocker run --rm -v zigmini-android-gradle:/scan" },
	{ file: "android/build.sh", from: "\t# 버그 941:", to: "\tacquire_lock" },
];
