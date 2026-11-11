import { expect, test } from "bun:test";
import { installQ03Bindings } from "../fixtures/attachments/runtime/live-q03-bootstrap.ts";

const origin = "http://127.0.0.1:43210/00000000-0000-4000-8000-000000000001";
const now = 2_000_000;
const sandboxSpawn = () => "sandboxed";
const credential = {
	type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
	expires: 4_102_444_800_000,
	accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 900_001 }],
};

test("Q03 bootstrap installs one in-memory credential and a restricted SDK query", async () => {
	const memory: { getStoragePath(): string | undefined } = { getStoragePath: () => undefined };
	const originalCreate = (): { getStoragePath(): string | undefined } => ({ getStoragePath: () => "file" });
	const auth = { create: originalCreate, inMemory: (_data: unknown) => memory };
	let lane: (() => unknown) | undefined;
	let laneOverride: unknown;
	let query: ((input: { prompt: unknown; options: Readonly<Record<string, unknown>> }) => unknown) | undefined;
	let createServer: ((options: unknown) => unknown) | undefined;
	const sdk = {
		getSdkBoundary: () => ({ query: (input: unknown) => input, createSdkMcpServer: (options: unknown) => options }),
		overrideSdkBoundary: (value: { query: typeof query; createSdkMcpServer: typeof createServer }) => {
			query = value.query; createServer = value.createSdkMcpServer;
		},
		resetSdkBoundary: () => { query = undefined; createServer = undefined; },
	};
	const binding = installQ03Bindings(auth, {
		overrideAuthLaneBoundary: (value) => { lane = value.createStore; laneOverride = value; },
		resetAuthLaneBoundary: () => { lane = undefined; },
	}, sdk, credential, origin, now, sandboxSpawn);
	try {
		expect(auth.create()).toBe(memory);
		expect(lane?.()).toBe(memory);
		expect(createServer?.({ name: "custom-tools", tools: [{ name: "other" }, { name: "zgw_attachment_read" }] }))
			.toEqual({ name: "custom-tools", tools: [{ name: "zgw_attachment_read" }] });
		const refresher: unknown = Reflect.get(laneOverride ?? {}, "refresher");
		expect(typeof refresher).toBe("function");
		if (typeof refresher !== "function") throw new Error("q03_refresher_missing");
		await expect(refresher()).rejects.toMatchObject({ code: "credential_unavailable" });
		expect(query?.({ prompt: "synthetic", options: { model: "claude-opus-5-5" } })).toEqual({
			prompt: "synthetic", options: {
				model: "claude-opus-5-5", tools: [], env: { ANTHROPIC_BASE_URL: origin, CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1", ENABLE_TOOL_SEARCH: "false" },
				spawnClaudeCodeProcess: sandboxSpawn,
			},
		});
		expect(() => query?.({ prompt: "", options: { model: "other" } })).toThrow();
	} finally { binding.restore(); }
	expect(auth.create).toBe(originalCreate);
	expect(query).toBeUndefined();
	expect(lane).toBeUndefined();
});

test("Q03 bootstrap rejects invalid credentials before changing engine bindings", () => {
	const originalCreate = (): { getStoragePath(): string | undefined } => ({ getStoragePath: () => "file" });
	const auth = { create: originalCreate, inMemory: (_data: unknown) => ({ getStoragePath: () => undefined }) };
	let changes = 0;
	const lane = { overrideAuthLaneBoundary: () => { changes += 1; }, resetAuthLaneBoundary: () => {} };
	const sdk = {
		getSdkBoundary: () => ({ query: (input: unknown) => input, createSdkMcpServer: (options: unknown) => options }),
		overrideSdkBoundary: () => { changes += 1; },
		resetSdkBoundary: () => {},
	};
	expect(() => installQ03Bindings(auth, lane, sdk, { ...credential, accounts: [] }, origin, now, sandboxSpawn)).toThrow();
	expect(auth.create).toBe(originalCreate);
	expect(changes).toBe(0);
});
