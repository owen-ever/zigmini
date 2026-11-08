import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import taskControl from "../../host/omo-bridge/task-control.ts";
import * as list from "../../src/agent/list.ts";
import { GUARDS } from "./agent-list-tool.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`agent list guard: ${guard.name}`, () => guard.run(list));

type Api = Parameters<typeof taskControl>[0];
interface Tool { name: string; parameters: unknown; execute(id: string, params: object, signal?: AbortSignal): Promise<{ content: { text: string }[]; details: unknown }> }

function tools(sessionKind: string, sessionContext: Record<string, string>): Tool[] {
	const registered: Tool[] = [];
	taskControl({
		sessionKind, sessionContext,
		rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } },
		on() {}, registerTool(tool: Tool) { registered.push(tool); }, appendEntry() {},
	} as unknown as Api);
	return registered;
}

const LIST_AUTH = "Bearer list-token";
const seen: { path: string; authorization: string | null }[] = [];
const server = Bun.serve({
	hostname: "127.0.0.1", port: 0,
	fetch(req) {
		seen.push({ path: new URL(req.url).pathname, authorization: req.headers.get("authorization") });
		return Response.json([{ id: "aaaaaaaa", name: "Interviewer", description: "Practice", convId: "c1", link: "/#conv=c1" }]);
	},
});
const dir = mkdtempSync(join(tmpdir(), "zgw-agent-list-"));
const saved = { url: process.env.ZGW_WORK_URL, token: process.env.ZGW_OMO_TOKEN_FILE };
beforeAll(() => {
	writeFileSync(join(dir, "token"), "list-token\n");
	process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
	process.env.ZGW_OMO_TOKEN_FILE = join(dir, "token");
});
afterAll(() => {
	server.stop(true);
	rmSync(dir, { recursive: true, force: true });
	for (const [key, value] of [["ZGW_WORK_URL", saved.url], ["ZGW_OMO_TOKEN_FILE", saved.token]] as const) {
		if (value === undefined) delete process.env[key]; else process.env[key] = value;
	}
});

test("zgw_agent_list is registered for main only, with no parameters", () => {
	const main = tools("interactive", { zgw_role: "main", zgw_conv: "main" }).find((tool) => tool.name === "zgw_agent_list");
	expect(main?.parameters).toEqual({ type: "object", properties: {}, additionalProperties: false });
	expect(tools("worker", { zgw_role: "work", zgw_work: "w1" }).map((tool) => tool.name)).not.toContain("zgw_agent_list");
	expect(tools("interactive", { zgw_role: "agent", zgw_conv: "c1", zgw_agent: "aaaaaaaa" }).map((tool) => tool.name)).toEqual([]);
	expect(tools("worker", { zgw_role: "main", zgw_conv: "main" }).map((tool) => tool.name)).toEqual([]);
});

test("execute reads the trusted internal endpoint with the bearer token and returns its list unchanged", async () => {
	const tool = tools("interactive", { zgw_role: "main", zgw_conv: "main" }).find((entry) => entry.name === "zgw_agent_list");
	const result = await tool!.execute("call-1", {});
	expect(seen).toEqual([{ path: "/internal/agent-list", authorization: LIST_AUTH }]);
	expect(JSON.parse(result.content[0]!.text)).toEqual([{ id: "aaaaaaaa", name: "Interviewer", description: "Practice", convId: "c1", link: "/#conv=c1" }]);
});
