import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { FAKE_MODEL, FAKE_PROVIDER, type Harness, installedVersions, startHarness } from "./harness.ts";

setDefaultTimeout(60_000);

let h: Harness;
beforeAll(async () => {
	h = await startHarness();
}, 120_000);
afterAll(async () => {
	await h?.stop();
}, 60_000);

describe("omo CLI", () => {
	test("`omo --version` names both the omo version and the senpi engine version", () => {
		const v = installedVersions();
		expect(v.omo).toMatch(/^\d+\.\d+\.\d+/);
		expect(v.senpi).toMatch(/^\d{4}\.\d+\.\d+/);
	});

	test("`omo --mode rpc --listen unix://` (started by the bridge) serves the engine version omo reports", async () => {
		const info = await h.omo.command<{ engineVersion: string }>("get_protocol_info");
		expect(info.engineVersion).toBe(installedVersions().senpi);
	});
});

describe("omo agent directory isolation", () => {
	test("OMO_CODING_AGENT_DIR supplies models.json/settings.json and receives the session files", async () => {
		const sessionPath = join(h.sessionDir, "zgw-isolation.jsonl");
		const open = await h.omo.command<{ sessionId: string; state: { model?: { provider: string; id: string } } }>("open_session", {
			sessionPath,
			cwd: h.workDir,
			kind: "interactive",
		});
		expect(open.state.model).toMatchObject({ provider: FAKE_PROVIDER, id: FAKE_MODEL });
		const mark = h.events.length;
		await h.omo.command("prompt", { sessionId: open.sessionId, message: "hello" });
		await h.waitForEvent("agent_idle", (e) => e.type === "agent_idle" && e.sessionId === open.sessionId && h.events.indexOf(e) >= mark);
		expect(existsSync(sessionPath)).toBe(true);
	});
});

describe("omo plugin in RPC mode", () => {
	test("the launch profile loads the omo plugin as an extension", async () => {
		const info = await h.omo.command<{ launch_profile?: { core?: { extensions?: string[] } } }>("get_protocol_info");
		expect(info.launch_profile?.core?.extensions?.some((p) => /omo-ai\/plugin\/?$/.test(p))).toBe(true);
	});

	test("sessions offer the omo tool set to the model (delegation, eval, memory, todo)", () => {
		const offered = new Set(h.fakeModelRequests().flatMap((r) => r.tools));
		for (const tool of ["read", "write", "edit", "todo", "eval", "task", "memory"]) expect(offered.has(tool)).toBe(true);
	});

	test("status notices arrive as extension_ui_request notify events with a message (shown as gateway notices)", () => {
		const notify = h.events.find((e) => e.type === "extension_ui_request" && e.method === "notify");
		expect(typeof notify?.message).toBe("string");
		expect(["info", "warning", "error"]).toContain(String(notify?.notifyType));
	});
});
