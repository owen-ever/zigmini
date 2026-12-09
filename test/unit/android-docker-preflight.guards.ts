import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Bug 568 guards for the Docker checks that android/build.sh runs before any slot or container: an unreachable daemon and
 * a missing toolchain image must give different messages. Each guard copies the given build.sh into a temporary android/
 * directory and puts a fake `docker` first on PATH (info and image inspect succeed unless FAKE_INFO_FAIL or
 * FAKE_IMAGE_MISSING is set, as the real client does; other image subcommands always succeed like `image ls`; any other
 * subcommand prints DOCKER_RAN), so no real image is touched and no Gradle runs.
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
	image) [ "$2" = inspect ] || exit 0; [ -z "$FAKE_IMAGE_MISSING" ]; exit ;;
	ps) exit 0 ;;
esac
echo "DOCKER_RAN $1"
`;

interface Outcome {
	readonly code: number;
	readonly stdout: string;
	readonly stderr: string;
}

function expectEqual(actual: unknown, expected: unknown, what: string) {
	if (actual !== expected) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

export async function runBuild(script: string, env: Record<string, string>): Promise<Outcome> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-docker-preflight-"));
	try {
		mkdirSync(join(dir, "android"));
		mkdirSync(join(dir, "bin"));
		copyFileSync(script, join(dir, "android/build.sh"));
		writeFileSync(join(dir, "bin/docker"), FAKE_DOCKER);
		chmodSync(join(dir, "bin/docker"), 0o755);
		const proc = Bun.spawn(["bash", join(dir, "android/build.sh"), "test"], {
			env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, ZGW_HEAVY_SLOTS: "off",
				ZGW_ANDROID_LOCK: join(dir, "gradle.lock"), ...env },
			stdin: "ignore", stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(20_000),
		});
		const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		return { code, stdout, stderr };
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
];

/** The Docker checks in android/build.sh that the mutation run targets. */
export const MUTATION_REGION = { file: "android/build.sh", from: "# 버그 568:", to: "# Gradle builds use android" };
