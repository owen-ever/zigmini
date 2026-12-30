import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as rules from "../../src/agent-rules.ts";
import * as formal from "../../src/formal-verification.ts";
import * as repo from "../../src/repo-security-setting.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { GUARDS } from "./formal-verification.guards.ts";

for (const guard of GUARDS) test(`improvement 250 guard: ${guard.name}`, () => guard.run({ formal, repo, rules }));

test("the package rules mark the whole repository security check duty", () => {
	const raw = readFileSync(rules.PACKAGE_RULES_FILE, "utf8");
	const section = raw.match(rules.REPO_SECURITY_SECTION)?.[0] ?? "";
	expect(section).toContain("zigmini scan");
	expect(raw.replace(rules.REPO_SECURITY_SECTION, "")).not.toContain("zigmini scan");
});

test("the new settings files default under the data dir and the tools under the home", () => {
	const paths = runtimePaths({ ZIGMINI_HOME: "/nonexistent-home" });
	expect(paths.repoSecurityCheckFile).toBe("/nonexistent-home/data/repo-security-check");
	expect(paths.formalVerificationFile).toBe("/nonexistent-home/data/formal-verification.json");
	expect(paths.formalToolsDir).toBe("/nonexistent-home/formal-tools");
});

test("the web settings name the message check and the repository check apart, and the formal tools install only through their own Install button", async () => {
	const html = readFileSync(join(import.meta.dir, "../../web/index.html"), "utf8");
	for (const id of ["toggle-security", "toggle-repo-security", "formal-tools"]) expect(html).toContain(`id="${id}"`);
	// Bug 259: no overall formal verification switch (no toggle-* id names formal); the group is a title over the per-tool rows app.js draws.
	expect(html.match(/ id="toggle-[^"]*formal[^"]*"/g)).toBeNull();
	// The labels are the dictionary's (web/i18n/main.js); index.html names them by key.
	const strings = (await import("../../web/i18n/main.js")).default;
	expect(html).toContain('data-i18n="settings.security.message.title"');
	expect(html).toContain('data-i18n="settings.security.repo.title"');
	expect(strings.ko["settings.security.message.title"]).toBe("엔진으로 가는 메시지 검사");
	expect(strings.ko["settings.security.repo.title"]).toBe("결과물 검사");
	expect(strings.en["settings.security.message.title"]).not.toBe(strings.en["settings.security.repo.title"]);
	const app = readFileSync(join(import.meta.dir, "../../web/app.js"), "utf8");
	expect(app).toContain(repo.REPO_SECURITY_CHECK_PATH);
	expect(app).toContain(formal.FORMAL_VERIFICATION_PATH);
	expect(app).toContain("/install");
	expect(app).not.toContain("changeFormal(FORMAL_PATH");
	expect(app).toContain('case "formal-verification.updated"');
});

test("bug 377: the web settings hide the formal verification group while the gateway keeps answering its API", async () => {
	const html = readFileSync(join(import.meta.dir, "../../web/index.html"), "utf8");
	const css = readFileSync(join(import.meta.dir, "../../web/style.css"), "utf8");
	const section = html.match(/<section[^>]*id="formal-verification"[^>]*>/)?.[0] ?? "";
	expect(section).toMatch(/ hidden(?=[ >])/);
	// .settings-section sets display:flex, which would beat the user-agent [hidden] rule without the page's own rule.
	expect(css).toContain("[hidden] { display: none !important; }");
	const dir = mkdtempSync(join(tmpdir(), "zgw-formal-hidden-"));
	try {
		const verification = new formal.FormalVerification(join(dir, "formal.json"), join(dir, "tools"), formal.defaultFormalDeps({}));
		const res = await formal.handleFormalVerification(new Request(`http://127.0.0.1${formal.FORMAL_VERIFICATION_PATH}`), new URL(`http://127.0.0.1${formal.FORMAL_VERIFICATION_PATH}`), false, verification);
		expect(res?.status).toBe(200);
		const body = await res!.json() as { tools: { id: string }[] };
		expect(body.tools.map((tool) => tool.id)).toEqual(["tla-tlc"]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the default runner finds brew through ZGW_BREW_BIN and runs it as a real process", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-formal-brew-"));
	try {
		const brew = join(dir, "brew");
		writeFileSync(brew, '#!/bin/sh\necho "args:$*"; echo "warn" >&2; exit 3\n');
		chmodSync(brew, 0o755);
		const deps = formal.defaultFormalDeps({ ZGW_BREW_BIN: brew });
		expect(deps.brew()).toBe(brew);
		expect(await deps.run(brew, ["install", "openjdk@21"])).toEqual({ code: 3, stdout: "args:install openjdk@21\n", stderr: "warn\n" });
		expect(formal.findBrew({ ZGW_BREW_BIN: join(dir, "none") })).toBeNull();
		expect(formal.findBrew({}, (path) => path === "/usr/local/bin/brew")).toBe("/usr/local/bin/brew");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
