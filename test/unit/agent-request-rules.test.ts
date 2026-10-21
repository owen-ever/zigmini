import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as requestRules from "../../src/agent-request-rules.ts";
import { PACKAGE_RULES_FILE, readRulesFile } from "../../src/agent-rules.ts";
import taskControl from "../../host/omo-bridge/task-control.ts";
import { GUARDS } from "./agent-request-rules.guards.ts";

for (const guard of GUARDS) test(`request rules guard: ${guard.name}`, () => guard.run(requestRules));

test("packaged base and request rules are separate shipped sources", () => {
	expect(requestRules.PACKAGE_REQUEST_RULES_FILE).not.toBe(PACKAGE_RULES_FILE);
	const file = readRulesFile(requestRules.PACKAGE_REQUEST_RULES_FILE);
	expect(file.status).toBe("used");
	expect(requestRules.loadRequestRules()).toBe(file.text);
	expect(readRulesFile(PACKAGE_RULES_FILE).text).not.toContain(requestRules.REQUEST_RULES_TAG);
	expect(Buffer.byteLength(readFileSync(requestRules.PACKAGE_REQUEST_RULES_FILE))).toBeLessThan(32 * 1024);
});

test("only gateway main and work extensions register the final request hook", () => {
	type Api = Parameters<typeof taskControl>[0];
	const home = mkdtempSync(join(tmpdir(), "zgw-request-hook-"));
	const previousHome = process.env.ZIGMINI_HOME;
	process.env.ZIGMINI_HOME = home;
	try {
		for (const [sessionKind, sessionContext, count] of [
		["interactive", { zgw_role: "main", zgw_conv: "main" }, 1],
		["worker", { zgw_role: "work", zgw_work: "fixture", zgw_conv: "main" }, 1],
		["worker", { zgw_role: "speech" }, 0],
		["interactive", {}, 0],
		["worker", { zgw_role: "main", zgw_conv: "main" }, 0],
		] as const) {
			const hooks: string[] = [];
			const api: Api = {
				sessionKind, sessionContext,
				rpc: { handle() {}, emit() {} },
				events: { on() { return () => {}; } },
				on(event) { hooks.push(event); },
				registerTool() {}, appendEntry() {},
			};
			taskControl(api);
			expect(hooks.filter((name) => name === "before_provider_request")).toHaveLength(count);
		}
	} finally {
		if (previousHome === undefined) delete process.env.ZIGMINI_HOME;
		else process.env.ZIGMINI_HOME = previousHome;
		rmSync(home, { recursive: true, force: true });
	}
});
