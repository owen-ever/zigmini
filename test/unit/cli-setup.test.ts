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

// Web onboarding todo 7 replaced the text notice that followed `providers` of /api/health (it counted signed-out entries, plan
// GAP-3) with a button and a notice that follow the accounts status; test/unit/accounts-web.test.ts guards that behavior.
test("the web page starts without a sign-in notice: its header button and notice stay hidden until the accounts status shows them", () => {
	const html = readFileSync(join(ROOT, "web/index.html"), "utf8");
	const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
	expect(html).toMatch(/<button[^>]* id="accounts-open"[^>]* hidden><\/button>/);
	expect(html).toMatch(/id="accounts-attention"[^>]* hidden>/);
	expect(html).not.toContain('id="login-notice"');
	expect(app).not.toContain("health?.providers");
	expect(app).toContain('mountAccountsHead({ notice: $("accounts-attention"), button: $("accounts-open")');
});

test("setup writes nothing to the user's shared agent folder or auth.json", async () => {
	await withSandbox({ auth: '{"fake":{"type":"api_key","key":"k"}}' }, async (box) => {
		const before = readFileSync(join(box.agent, "auth.json"), "utf8");
		expect(await setup.runSetup({ ...BASE, agentDir: box.agent }, box.deps)).toBe(0);
		expect(readFileSync(join(box.agent, "auth.json"), "utf8")).toBe(before);
		expect(box.out.join("")).not.toContain("api_key");
	});
});
