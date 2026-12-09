import { expect, test } from "bun:test";
import { join } from "node:path";
import { DAEMON_MESSAGE, GUARDS } from "./android-docker-preflight.guards.ts";

const REPO_SCRIPT = join(import.meta.dir, "../../android/build.sh");

for (const guard of GUARDS) test(`bug 568: ${guard.name}`, () => guard.run(REPO_SCRIPT), 30_000);

test("bug 568: the real docker client against a missing daemon socket gets the daemon message", async () => {
	const proc = Bun.spawn(["bash", REPO_SCRIPT, "test"], {
		env: { ...process.env, DOCKER_HOST: `unix:///tmp/zgw-no-docker-${process.pid}.sock`, ZGW_HEAVY_SLOTS: "off" },
		stdin: "ignore", stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(20_000),
	});
	const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
	expect(code).toBe(1);
	expect(stderr).toContain(DAEMON_MESSAGE);
	expect(stderr).not.toContain("이미지가 없습니다");
}, 30_000);
