import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { INSTALL_RULES_FILE, INSTALL_RULES_HEADING, PACKAGE_RULES_HEADING } from "../../src/agent-rules.ts";
import { type Harness, startHarness } from "./harness.ts";

setDefaultTimeout(60_000);

let h: Harness;
beforeAll(async () => { h = await startHarness(); }, 120_000);
afterAll(async () => h?.stop(), 180_000);

async function systemPromptOf(name: string, kind: "interactive" | "worker", context: Record<string, string>): Promise<string> {
	const opened = await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, `${name}.jsonl`), cwd: h.workDir, kind, retain_on_disconnect: true, context,
	});
	const before = h.fakeModelRequests().length;
	const idle = h.waitForEvent(`${name} idle`, (e) => e.type === "agent_idle" && e.sessionId === opened.sessionId);
	await h.omo.command("prompt", { sessionId: opened.sessionId, message: `rules probe ${name}` });
	await idle;
	const request = h.fakeModelRequests().slice(before).find((r) => r.userMessages.some((m) => m.includes(`rules probe ${name}`)));
	if (!request) throw new Error(`no model request for ${name}`);
	return request.system;
}

test("a real bridge appends the package rules and the home rules.md to main and work instructions", async () => {
	writeFileSync(join(h.home, INSTALL_RULES_FILE), "<!-- comment -->\nINSTALL-RULE-MARKER-1\n");
	const main = await systemPromptOf("rules-main", "interactive", { zgw_role: "main", zgw_conv: "main" });
	const work = await systemPromptOf("rules-work", "worker", { zgw_role: "work", zgw_work: "rules-work", zgw_conv: "main" });
	for (const prompt of [main, work]) {
		expect(prompt).toContain(`${PACKAGE_RULES_HEADING}\n\n1. `);
		expect(prompt).toContain(`${INSTALL_RULES_HEADING}\n\nINSTALL-RULE-MARKER-1`);
		expect(prompt).not.toContain("<!-- comment -->");
		expect(prompt).not.toContain("zigmini 패키지 공통 에이전트 규칙입니다");
	}
	expect(main).toContain("You are the gateway main assistant.");
	expect(work).toContain("You own gateway work rules-work.");
	await h.waitForOutput(/agent rules: package=used\(.+gateway-rules\.md\) install=used\(/, "rules log line");
});

test("an edited rules.md reaches the next new session", async () => {
	writeFileSync(join(h.home, INSTALL_RULES_FILE), "INSTALL-RULE-MARKER-2\n");
	const next = await systemPromptOf("rules-next", "worker", { zgw_role: "work", zgw_work: "rules-next", zgw_conv: "main" });
	expect(next).toContain("INSTALL-RULE-MARKER-2");
	expect(next).not.toContain("INSTALL-RULE-MARKER-1");
});
