import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as requestRules from "../../src/agent-request-rules.ts";
import { PACKAGE_RULES_FILE, readRulesFile } from "../../src/agent-rules.ts";
import * as control from "../../host/omo-bridge/agent-control.ts";
import taskControl from "../../host/omo-bridge/task-control.ts";
import { promptEvent, promptOf, withAgent } from "../fixtures/agent-control.ts";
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
				events: { emit() {}, on() { return () => {}; } }, sendMessage() {},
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

const PAYLOAD = Object.freeze({ instructions: "ENGINE_PROMPT_FIXTURE" });
const MAIN_REQUEST: requestRules.ProviderRequestEvent = { payload: PAYLOAD, streamKind: "main", model: { api: "openai-responses" } };
const REFUSED = { name: "ProviderRequestRefusedError", message: requestRules.INSTRUCTIONS_MISSING };
const withRules = (instructions: string) => requestRules.applyRequestRules({ ...MAIN_REQUEST, payload: { instructions } }, requestRules.loadRequestRules());

/** The hooks of a main or work session; the gateway's profile answer, which before_agent_start waits for, comes with `release`. */
async function withSession(role: "main" | "work", run: (session: {
	start(event?: { preview?: boolean }): Promise<unknown>; request(systemPrompt: string): Promise<unknown>; asked: Promise<void>; release(): void;
}) => Promise<void>): Promise<void> {
	type Api = Parameters<typeof taskControl>[0];
	const home = mkdtempSync(join(tmpdir(), "zgw-turn-instructions-"));
	const saved = { ZIGMINI_HOME: process.env.ZIGMINI_HOME, ZGW_WORK_URL: process.env.ZGW_WORK_URL };
	const asked = Promise.withResolvers<void>(), released = Promise.withResolvers<void>();
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch() {
		asked.resolve();
		await released.promise;
		return Response.json({ nickname: "PROFILE_FIXTURE", agentName: "MAIN_FIXTURE" });
	} });
	process.env.ZIGMINI_HOME = home;
	process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
	try {
		const hooks = new Map<string, (event: unknown, ctx: unknown) => unknown>();
		const api: Api = {
			sessionKind: role === "main" ? "interactive" : "worker", sessionContext: { zgw_role: role, zgw_conv: "main", ...(role === "work" ? { zgw_work: "WORK_FIXTURE" } : {}) },
			rpc: { handle() {}, emit() {} }, events: { emit() {}, on() { return () => {}; } }, sendMessage() {},
			on(event: string, handler: unknown) { hooks.set(event, handler as (event: unknown, ctx: unknown) => unknown); },
			registerTool() {}, appendEntry() {},
		};
		taskControl(api);
		await run({
			start: async (event = {}) => await hooks.get("before_agent_start")!({ systemPrompt: PAYLOAD.instructions, ...event }, {}),
			request: async (systemPrompt) => hooks.get("before_provider_request")!(MAIN_REQUEST, { getSystemPrompt: () => systemPrompt }),
			asked: asked.promise, release: released.resolve,
		});
	} finally {
		released.resolve();
		await server.stop(true);
		for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
		rmSync(home, { recursive: true, force: true });
	}
}

for (const [role, text] of [["main", "You are the gateway main assistant."], ["work", "You own gateway work WORK_FIXTURE."]] as const) {
	test(`a ${role} turn is refused until its rules are made, and keeps them when the model changes on the way`, async () => withSession(role, async (session) => {
		// Given: a call of before_agent_start that still waits, which engine 5.1.188 leaves behind after 60 s.
		const started = session.start();
		await session.asked;
		// When/Then: the model is not asked.
		await expect(session.request(PAYLOAD.instructions)).rejects.toMatchObject(REFUSED);
		// When: the rules are made. Then: the request carries them once, also when the engine wrote the prompt anew for another model.
		session.release();
		const prompt = promptOf(await started);
		const added = prompt.slice(`${PAYLOAD.instructions}\n\n`.length);
		expect(added.startsWith(text)).toBe(true);
		expect(await session.request(prompt)).toEqual(withRules(PAYLOAD.instructions));
		expect(await session.request("OTHER_MODEL_PROMPT_FIXTURE")).toEqual(withRules(`${PAYLOAD.instructions}\n\n${added}`));
	}));
}

test("the prompt preview of a new session starts no turn", async () => withSession("main", async (session) => {
	session.release();
	await session.start({ preview: true });
	expect(await session.request(PAYLOAD.instructions)).toEqual(withRules(PAYLOAD.instructions));
}));

test("an agent turn keeps its role when the model changes on the way", async () => withAgent(control, async (f) => {
	const prompt = promptOf(await f.api.emit("before_agent_start", promptEvent()));
	const added = prompt.slice(promptEvent().systemPrompt.length).trimStart();
	f.api.systemPrompt = "OTHER_MODEL_PROMPT_FIXTURE";
	expect(await f.api.emit("before_provider_request", MAIN_REQUEST)).toEqual(withRules(`${PAYLOAD.instructions}\n\n${added}`));
	f.api.systemPrompt = prompt;
	expect(await f.api.emit("before_provider_request", MAIN_REQUEST)).toEqual(withRules(PAYLOAD.instructions));
}));

test("an agent turn whose role could not be made is refused", async () => withAgent(control, async (f) => {
	f.settings.status = 404;
	await expect(f.api.emit("session_start")).rejects.toThrow("agent_definition_http_404");
	await expect(f.api.emit("before_agent_start", promptEvent())).rejects.toThrow("agent_not_ready");
	await expect(f.api.emit("before_provider_request", MAIN_REQUEST)).rejects.toMatchObject(REFUSED);
}));
