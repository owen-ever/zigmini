import { expect, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, ROOT, runDeploy } from "./deploy-script.guards.ts";

const deploy = (env: Parameters<typeof runDeploy>[1] = {}) => runDeploy(join(ROOT, "deploy.sh"), env);

for (const guard of GUARDS) test(`bug 52 guard: ${guard.name}`, () => guard.run(join(ROOT, "deploy.sh")));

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
