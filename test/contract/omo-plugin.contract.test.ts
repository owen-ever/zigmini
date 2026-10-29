import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_MODEL, FAKE_PROVIDER, type Harness, installedVersions, SECOND_FAKE_MODEL, startHarness, within } from "./harness.ts";

setDefaultTimeout(60_000);

let h: Harness;
let defaultH: Harness;
beforeAll(async () => {
	h = await startHarness();
	defaultH = await startHarness({ agentDirMode: "default" });
}, 180_000);
afterAll(async () => {
	await defaultH?.stop();
	await h?.stop();
}, 180_000);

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
	test("ZGW_OMO_AGENT_DIR overrides the default agent config while sessions remain under ZGW_HOME", async () => {
		const sessionPath = join(h.sessionDir, "zgw-isolation.jsonl");
		const open = await h.omo.command<{ sessionId: string; state: { model?: { provider: string; id: string } } }>("open_session", {
			sessionPath,
			cwd: h.workDir,
			kind: "interactive",
		});
		expect(open.state.model).toMatchObject({ provider: FAKE_PROVIDER, id: FAKE_MODEL });
		const mark = h.events.length;
		const idle = h.waitForEvent("agent_idle", (e) => e.type === "agent_idle" && e.sessionId === open.sessionId && h.events.indexOf(e) >= mark);
		await h.omo.command("prompt", { sessionId: open.sessionId, message: "hello" });
		await idle;
		expect(existsSync(sessionPath)).toBe(true);
	});

	test("the default agent directory uses HOME config without importing legacy gateway config", async () => {
		const open = await defaultH.omo.command<{ state: { model?: { provider: string; id: string } } }>("open_session", {
			sessionPath: join(defaultH.sessionDir, "zgw-default-config.jsonl"),
			cwd: defaultH.workDir,
			kind: "interactive",
		});
		expect(open.state.model).toMatchObject({ provider: FAKE_PROVIDER, id: FAKE_MODEL });
		expect(JSON.parse(readFileSync(join(defaultH.agentDir, "settings.json"), "utf8"))).toMatchObject({
			defaultProvider: FAKE_PROVIDER,
			defaultModel: FAKE_MODEL,
		});
		expect(readFileSync(join(defaultH.agentDir, "auth.json"), "utf8")).toBe(defaultH.canonicalAuth);
		expect(readFileSync(join(defaultH.legacyAgentDir, "settings.json"), "utf8")).toBe(defaultH.legacySettings);
		expect(readFileSync(join(defaultH.legacyAgentDir, "auth.json"), "utf8")).toBe(defaultH.legacyAuth);
	});

	test("a gateway session model switch leaves the canonical default model unchanged", async () => {
		const open = await defaultH.omo.command<{ sessionId: string; state: { model?: { provider: string; id: string } } }>("open_session", {
			sessionPath: join(defaultH.sessionDir, "zgw-model-switch.jsonl"),
			cwd: defaultH.workDir,
			kind: "interactive",
		});
		expect(open.state.model).toMatchObject({ provider: FAKE_PROVIDER, id: FAKE_MODEL });
		const switched = await defaultH.omo.command("extension_request", {
			sessionId: open.sessionId,
			name: "zgw.set_model",
			data: { provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL },
		});
		expect(switched).toEqual({ provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL,
			current: { provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL }, pending: null, applied: true });
		const state = await defaultH.omo.command<{ model?: { provider: string; id: string } }>("get_state", { sessionId: open.sessionId });
		expect(state.model).toMatchObject({ provider: FAKE_PROVIDER, id: SECOND_FAKE_MODEL });
		const history = await defaultH.omo.command<{ entries: { type: string; provider?: string; modelId?: string }[] }>("get_entries", { sessionId: open.sessionId });
		expect(history.entries).toContainEqual(expect.objectContaining({ type: "model_change", provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL }));
		expect(JSON.parse(readFileSync(join(defaultH.agentDir, "settings.json"), "utf8"))).toMatchObject({
			defaultProvider: FAKE_PROVIDER,
			defaultModel: FAKE_MODEL,
		});
		expect(readFileSync(join(defaultH.agentDir, "auth.json"), "utf8")).toBe(defaultH.canonicalAuth);
		const fresh = await defaultH.omo.command<{ state: { model?: { provider: string; id: string } } }>("open_session", {
			sessionPath: join(defaultH.sessionDir, "zgw-after-model-switch.jsonl"),
			cwd: defaultH.workDir,
			kind: "interactive",
		});
		expect(fresh.state.model).toMatchObject({ provider: FAKE_PROVIDER, id: FAKE_MODEL });
	});

	test("an unknown gateway model switch fails without changing session or canonical defaults", async () => {
		const open = await defaultH.omo.command<{ sessionId: string; state: { model?: { provider: string; id: string } } }>("open_session", {
			sessionPath: join(defaultH.sessionDir, "zgw-unknown-model.jsonl"),
			cwd: defaultH.workDir,
			kind: "interactive",
		});
		await expect(
			defaultH.omo.command("extension_request", {
				sessionId: open.sessionId,
				name: "zgw.set_model",
				data: { provider: FAKE_PROVIDER, modelId: "missing" },
			}),
		).rejects.toThrow(/unknown_model:fake\/missing/);
		const state = await defaultH.omo.command<{ model?: { provider: string; id: string } }>("get_state", { sessionId: open.sessionId });
		expect(state.model).toMatchObject({ provider: FAKE_PROVIDER, id: FAKE_MODEL });
		expect(JSON.parse(readFileSync(join(defaultH.agentDir, "settings.json"), "utf8"))).toMatchObject({
			defaultProvider: FAKE_PROVIDER,
			defaultModel: FAKE_MODEL,
		});
	});

	test("the default session directory stays under ZGW_HOME and outside the global agent directory", async () => {
		const open = await defaultH.omo.command<{ sessionId: string; state: { sessionFile?: string } }>("open_session", {
			cwd: defaultH.workDir,
			kind: "interactive",
		});
		const sessionFile = open.state.sessionFile;
		expect(sessionFile?.startsWith(`${defaultH.sessionDir}/`)).toBe(true);
		expect(sessionFile?.startsWith(`${defaultH.agentDir}/`)).toBe(false);
		const idle = defaultH.waitForEvent("agent_idle", (e) => e.type === "agent_idle" && e.sessionId === open.sessionId);
		await defaultH.omo.command("prompt", { sessionId: open.sessionId, message: "hello" });
		await idle;
		expect(sessionFile === undefined ? false : existsSync(sessionFile)).toBe(true);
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

	test("an extension command delivers its status notice to the requesting session", async () => {
		// Given: a test-owned producer, session and correlation token.
		const root = mkdtempSync(join(tmpdir(), "zgw-notify-proof-"));
		let probeHarness: Harness | undefined;
		try {
			const probe = join(root, "notify.ts");
			writeFileSync(probe, `
export default function (pi) {
	pi.registerCommand("zgw-notify-probe", {
		handler: async (args, ctx) => { ctx.ui.notify(args, "warning"); },
	});
}
`);
			const fixture = await startHarness({ extensions: [probe] });
			probeHarness = fixture;
			const open = await fixture.omo.command<{ sessionId: string }>("open_session", {
				sessionPath: join(fixture.sessionDir, "notify.jsonl"), cwd: fixture.workDir, kind: "interactive",
			});
			const token = crypto.randomUUID();
			const mark = fixture.events.length;
			const requests = fixture.fakeModelRequests().length;
			const notice = fixture.waitForEvent("explicit extension notice", (event) =>
				fixture.events.indexOf(event) >= mark && event.sessionId === open.sessionId &&
				event.type === "extension_ui_request" && event.method === "notify" && event.message === token, 10_000);
			// When: subscribe first, then invoke the real extension command.
			const [notify, receipt] = await within(Promise.all([
				notice,
				fixture.omo.command<{ disposition: string }>("prompt", {
					sessionId: open.sessionId, message: `/zgw-notify-probe ${token}`,
				}),
			]), "extension notification", 15_000);
			// Then: the exact notice arrives without a model request.
			expect(receipt.disposition).toBe("handled");
			expect(notify.sessionId).toBe(open.sessionId);
			expect(typeof notify.id).toBe("string");
			expect(String(notify.id).length).toBeGreaterThan(0);
			expect(typeof notify.message).toBe("string");
			expect(notify.message).toBe(token);
			expect(["info", "warning", "error"]).toContain(String(notify.notifyType));
			expect(notify.notifyType).toBe("warning");
			expect(fixture.fakeModelRequests().length).toBe(requests);
		} finally {
			try { await probeHarness?.stop(); }
			finally { rmSync(root, { recursive: true, force: true }); }
		}
	}, 180_000);
});
