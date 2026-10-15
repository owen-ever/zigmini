import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { GUARDS, REPO_SCRIPT } from "./docker-image-check.guards.ts";

const source = readFileSync(REPO_SCRIPT, "utf8");
const code = source.split("\n").filter((line) => !line.trim().startsWith("#")).join("\n");

test("docker-image-check.sh is valid bash", () => {
	const result = Bun.spawnSync(["bash", "-n", REPO_SCRIPT]);
	expect(result.exitCode).toBe(0);
});

test("docker-image-check.sh never runs docker compose and never names a production tag or container", () => {
	expect(code).not.toMatch(/docker compose|docker-compose/);
	expect(code).not.toMatch(/zigmini-gateway:(dev|previous)\b/);
	expect(code).not.toContain("zigmini-gateway-gateway-1");
});

test("docker-image-check.sh stays on the test ports and the temporary data folder", () => {
	expect(code).toMatch(/WEB_PORT=18780\b/);
	expect(code).toMatch(/APP_PORT=18781\b/);
	expect(code).toContain('DATA="/tmp/zigmini-qa-39-$STAMP"');
	expect(code).not.toMatch(/127\.0\.0\.1:(8700|8701|18990|8787|23244|23245):|^(WEB|APP|UNUSED)_PORT=(8700|8701|18990|8787|23244|23245)$/m);
});

test("docker-image-check.sh reads no production home", () => {
	expect(code).not.toContain(".zigmini-gateway");
	expect(code).not.toContain("$HOME");
});

for (const guard of GUARDS) {
	test(`guard: ${guard.name}`, () => guard.run(REPO_SCRIPT));
}
