import { expect, test } from "bun:test";
import { restrictQ03McpServer, restrictQ03Sdk } from "../fixtures/attachments/runtime/live-q03-sdk.ts";

const origin = "http://127.0.0.1:43210/00000000-0000-4000-8000-000000000001";
const input = { prompt: "synthetic", options: {
	model: "claude-opus-5-5", env: { EXISTING: "kept", CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "0" }, tools: ["Read"], mcpServers: { "custom-tools": {} },
} };
const sandboxSpawn = () => "sandboxed";

test("Q03 SDK custom server exposes only the attachment read tool", () => {
	const attachment = { name: "zgw_attachment_read", inputSchema: { type: "object" } };
	const other = { name: "zgw_work_report", inputSchema: { type: "object" } };
	const create = (options: unknown) => options;
	expect(restrictQ03McpServer(create, { name: "custom-tools", version: "1", tools: [other, attachment] }))
		.toEqual({ name: "custom-tools", version: "1", tools: [attachment] });
	for (const value of [
		{ name: "other", tools: [attachment] }, { name: "custom-tools", tools: [other] },
		{ name: "custom-tools", tools: [attachment, attachment] }, { name: "custom-tools", tools: null },
	]) expect(() => restrictQ03McpServer(create, value)).toThrow();
});

test("Q03 SDK wrapper disables built-in tools and routes the approved model to the local relay", () => {
	const received: unknown[] = [];
	const shapes: unknown[] = [];
	const wrapped = restrictQ03Sdk((request) => { received.push(request); return "result"; }, origin, sandboxSpawn, (shape) => shapes.push(shape));
	expect(wrapped(input)).toBe("result");
	expect(received).toEqual([{ ...input, options: { ...input.options, tools: [], env: {
		EXISTING: "kept", CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1", ANTHROPIC_BASE_URL: origin, ENABLE_TOOL_SEARCH: "false",
	}, spawnClaudeCodeProcess: sandboxSpawn } }]);
	expect(shapes).toEqual([{ toolCount: 0, customServer: true }]);
});

test("Q03 SDK wrapper rejects an unapproved model before starting the SDK", () => {
	let starts = 0;
	const wrapped = restrictQ03Sdk(() => { starts += 1; }, origin, sandboxSpawn);
	expect(() => wrapped({ ...input, options: { model: "claude-sonnet-5-5" } })).toThrow();
	for (const env of [null, [], "invalid"]) {
		expect(() => wrapped({ ...input, options: { ...input.options, env } })).toThrow();
	}
	expect(starts).toBe(0);
});

test("Q03 SDK wrapper rejects a fourth start before starting the SDK", () => {
	let starts = 0;
	const wrapped = restrictQ03Sdk(() => { starts += 1; }, origin, sandboxSpawn);
	for (let index = 0; index < 3; index++) wrapped(input);
	expect(() => wrapped(input)).toThrow();
	expect(starts).toBe(3);
});

test("Q03 SDK wrapper rejects non-loopback and malformed relay origins", () => {
	expect(() => restrictQ03Sdk(() => {}, "http://127.0.0.1:1/00000000-0000-4000-8000-000000000001", sandboxSpawn)).not.toThrow();
	for (const value of [
		"https://example.test/v1",
		"http://127.0.0.1:1234/",
		"http://127.0.0.1:0/00000000-0000-4000-8000-000000000001",
		"http://u@127.0.0.1:1234/00000000-0000-4000-8000-000000000001",
		"http://:p@127.0.0.1:1234/00000000-0000-4000-8000-000000000001",
		"http://127.0.0.1:1234/00000000-0000-4000-8000-000000000001?other=1",
		"http://127.0.0.1:1234/00000000-0000-4000-8000-000000000001#other",
		"http://127.0.0.1@other.test:1234/00000000-0000-4000-8000-000000000001",
	]) expect(() => restrictQ03Sdk(() => {}, value, sandboxSpawn)).toThrow();
});

test("Q03 SDK wrapper observes initialized tool status without changing SDK messages", async () => {
	const shapes: unknown[] = [];
	const message = {
		type: "system", subtype: "init", tools: ["mcp__custom-tools__zgw_attachment_read"],
		mcp_servers: [{ name: "custom-tools", status: "connected" }],
	};
	const sdk = { async *[Symbol.asyncIterator]() { yield message; }, close() {} };
	const wrapped = restrictQ03Sdk(() => sdk, origin, sandboxSpawn, (shape) => shapes.push(shape));
	const received: unknown[] = [];
	for await (const value of wrapped(input)) received.push(value);
	expect(received).toEqual([message]);
	expect(shapes).toEqual([
		{ toolCount: 0, customServer: true },
		{ toolCount: 1, customServer: true, phase: "init", attachmentTool: true, customStatus: "connected" },
	]);
});
