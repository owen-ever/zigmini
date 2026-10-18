import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, ROOT, runDeploy } from "./deploy-script.guards.ts";

// Bug 103: each run spawns deploy.sh with up to ~100 fake curl/sleep processes; 3.5-4.3 s on a quiet Mac went past
// bun's default 5 s under a load average of 10-13. The assertions check the script's output, not its speed.
setDefaultTimeout(30_000);

const deploy = (env: Parameters<typeof runDeploy>[1] = {}) => runDeploy(join(ROOT, "deploy.sh"), env);

for (const guard of GUARDS) test(`deploy.sh guard: ${guard.name}`, () => guard.run(join(ROOT, "deploy.sh")));

test("a rolled-back container that becomes ready inside the wait reports the rollback as done and still exits 1", () => {
	// The new container never answers in 0..5 s (6 calls); the rolled-back one answers on its second call.
	const run = deploy({ HEALTH_WAIT_SECONDS: "5", CURL_PLAN: "-------r" });
	expect(run.exit).toBe(1);
	expect(run.deployed).toBe(false);
	expect(run.stderr).toContain("  새 컨테이너가 5초 안에 준비되지 않았습니다.");
	expect(run.stderr).toContain("  롤백 완료");
	expect(run.stderr).not.toContain("롤백한 컨테이너도");
});

test("an unchanged deploy with a healthy container is a no-op after one health call", () => {
	const run = runDeploy(join(ROOT, "deploy.sh"), {}, 2);
	expect(run.exit).toBe(0);
	expect(run.stdout).toContain("변경 없음");
	expect(run.lines.filter((line) => line.startsWith("curl "))).toHaveLength(1);
	expect(run.step("compose build")).toBe(-1);
	expect(run.step("compose up -d")).toBe(-1);
});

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
