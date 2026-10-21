import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as rules from "../../src/agent-rules.ts";
import * as setup from "../../src/cli/setup.ts";
import taskControl from "../../host/omo-bridge/task-control.ts";
import { BASE, withSandbox } from "./cli-setup.guards.ts";
import { GUARDS } from "./agent-rules.guards.ts";

const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) test(`improvement 117 guard: ${guard.name}`, () => guard.run(rules));

type Api = Parameters<typeof taskControl>[0];
type BeforeAgentStart = (event: { systemPrompt: string }) => Promise<{ systemPrompt: string }>;

function session(sessionKind: string, sessionContext: Record<string, string>): BeforeAgentStart | undefined {
	let handler: BeforeAgentStart | undefined;
	const api = {
		sessionKind, sessionContext,
		rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } },
		on(event: string, fn: unknown) { if (event === "before_agent_start") handler = fn as BeforeAgentStart; },
		registerTool() {}, appendEntry() {},
	} as unknown as Api;
	taskControl(api);
	return handler;
}

let root = "";
const saved = { home: process.env.ZIGMINI_HOME, url: process.env.ZGW_WORK_URL };
beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "zgw-agent-rules-session-"));
	process.env.ZIGMINI_HOME = root;
	process.env.ZGW_WORK_URL = "http://127.0.0.1:9";
});
afterAll(() => {
	rmSync(root, { recursive: true, force: true });
	for (const [key, value] of [["ZIGMINI_HOME", saved.home], ["ZGW_WORK_URL", saved.url]] as const) {
		if (value === undefined) delete process.env[key]; else process.env[key] = value;
	}
});

test("main and work sessions get the package rules and this install's rules after their role text", async () => {
	writeFileSync(join(root, rules.INSTALL_RULES_FILE), "install marker rule\n");
	for (const [kind, context, role] of [
		["interactive", { zgw_role: "main", zgw_conv: "main" }, "You are the gateway main assistant."],
		["worker", { zgw_role: "work", zgw_work: "w1", zgw_conv: "main" }, "You own gateway work w1."],
	] as const) {
		const { systemPrompt } = await session(kind, context)!({ systemPrompt: "base" });
		const roleAt = systemPrompt.indexOf(role);
		const packageAt = systemPrompt.indexOf(rules.PACKAGE_RULES_HEADING);
		const installAt = systemPrompt.indexOf(`${rules.INSTALL_RULES_HEADING}\n\ninstall marker rule`);
		expect(systemPrompt).toStartWith("base\n\n");
		expect([roleAt > 0, packageAt > roleAt, installAt > packageAt]).toEqual([true, true, true]);
	}
});

test("a session reads the files when it starts: a later edit reaches only new sessions", async () => {
	writeFileSync(join(root, rules.INSTALL_RULES_FILE), "first version\n");
	const open = session("worker", { zgw_role: "work", zgw_work: "w2", zgw_conv: "main" })!;
	writeFileSync(join(root, rules.INSTALL_RULES_FILE), "second version\n");
	expect((await open({ systemPrompt: "" })).systemPrompt).toContain("first version");
	const fresh = session("worker", { zgw_role: "work", zgw_work: "w3", zgw_conv: "main" })!;
	expect((await fresh({ systemPrompt: "" })).systemPrompt).toContain("second version");
});

test("sessions that are neither main nor work get no rules hook", () => {
	expect(session("worker", { zgw_role: "speech" })).toBeUndefined();
});

test("the package ships its rules file, with no personal values, under the cap", () => {
	const file = join(ROOT, "assets/agent/gateway-rules.md");
	const text = readFileSync(file, "utf8");
	expect(Buffer.byteLength(text)).toBeLessThan(rules.AGENT_RULES_MAX_BYTES);
	expect(rules.readRulesFile(file).status).toBe("used");
	expect(text).not.toMatch(/형님|redacted|owen(?!-ever\b)|redacted|share\.|@[a-z0-9-]+\.[a-z]/i);
	expect(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).files).toContain("assets/");
});

test("zigmini setup creates the comment-only rules.md once and keeps an existing one", async () => {
	await withSandbox({ auth: JSON.stringify({ fake: { type: "api_key", key: "k" } }) }, async (box) => {
		expect(await setup.runSetup(BASE, box.deps)).toBe(0);
		const file = join(box.home, rules.INSTALL_RULES_FILE);
		expect(readFileSync(file, "utf8")).toBe(rules.INSTALL_RULES_TEMPLATE);
		writeFileSync(file, "my rule\n");
		expect(await setup.runSetup(BASE, box.deps)).toBe(0);
		expect(readFileSync(file, "utf8")).toBe("my rule\n");
	});
});

test("an engine-only setup does not create rules.md", async () => {
	await withSandbox({}, async (box) => {
		mkdirSync(box.home, { recursive: true });
		await setup.runSetup({ ...BASE, engineOnly: true }, box.deps);
		expect(existsSync(join(box.home, rules.INSTALL_RULES_FILE))).toBe(false);
	});
});
