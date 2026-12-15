import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as setup from "../../src/cli/setup.ts";
import * as accounts from "../../src/model-accounts.ts";
import { BASE, GUARDS, MAC, withSandbox } from "./cli-setup.guards.ts";

const modules = { setup, accounts };
const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));

test("zigmini setup with a bad option exits 2 through the real CLI entry", () => {
	const out = Bun.spawnSync([process.execPath, join(ROOT, "src/cli/main.ts"), "setup", "--access", "wifi"], { stdout: "pipe", stderr: "pipe" });
	expect(out.exitCode).toBe(2);
	expect(out.stderr.toString()).toContain("--access");
});

test("the injected x64 platform prints the refusal and exit code 2", async () => {
	await withSandbox({ platform: { ...MAC, arch: "x64" } }, async (box) => {
		expect(await setup.runSetup(BASE, box.deps)).toBe(2);
		expect(box.err.join("")).toContain("arm64");
	});
});

// Web onboarding todo 7 removed the text notice that followed `providers` of /api/health (it counted signed-out entries, plan
// GAP-3); work c9818246 removed the header notice that replaced it. test/unit/accounts-web.test.ts guards the header.
test("the web page starts without a sign-in notice in its header", () => {
	const html = readFileSync(join(ROOT, "web/index.html"), "utf8");
	const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
	for (const id of ["accounts-open", "accounts-attention", "login-notice"]) expect(html).not.toContain(`id="${id}"`);
	expect(app).not.toContain("health?.providers");
});

test("setup writes nothing to the user's shared agent folder or auth.json", async () => {
	await withSandbox({ auth: '{"fake":{"type":"api_key","key":"k"}}' }, async (box) => {
		const before = readFileSync(join(box.agent, "auth.json"), "utf8");
		expect(await setup.runSetup({ ...BASE, agentDir: box.agent }, box.deps)).toBe(0);
		expect(readFileSync(join(box.agent, "auth.json"), "utf8")).toBe(before);
		expect(box.out.join("")).not.toContain("api_key");
	});
});
