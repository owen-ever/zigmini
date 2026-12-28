import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import taskControl from "../../host/omo-bridge/task-control.ts";
import * as spec from "./work-check.guards.ts";

// The mutation guards also run here against the real code; the mutant run is test/mutation only.
const modules = spec.load(join(import.meta.dir, "../../src"));
for (const guard of spec.GUARDS) test(`guard (unmutated) work check: ${guard.name}`, async () => await guard.run(await modules));

type Tool = { name: string; parameters: { required: string[] }; execute: (...args: unknown[]) => Promise<{ details: unknown }> };
function tools(sessionKind: string, sessionContext: Record<string, string>): Tool[] {
	const registered: Tool[] = [];
	taskControl({ sessionKind, sessionContext, rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } }, on() {}, registerTool(tool: Tool) { registered.push(tool); }, appendEntry() {} } as never);
	return registered;
}

/** Runs `body` with a local server in place of the gateway. */
async function withGateway(answer: (body: Record<string, unknown>) => Response, body: () => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-check-bridge-"));
	writeFileSync(join(dir, "token"), "work-check-token");
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async (req) => answer(await req.json() as Record<string, unknown>) });
	const saved = { ZGW_WORK_URL: process.env.ZGW_WORK_URL, ZGW_OMO_TOKEN_FILE: process.env.ZGW_OMO_TOKEN_FILE };
	Object.assign(process.env, { ZGW_WORK_URL: `http://127.0.0.1:${server.port}`, ZGW_OMO_TOKEN_FILE: join(dir, "token") });
	try {
		await body();
	} finally {
		server.stop(true);
		for (const [key, value] of Object.entries(saved)) {
			if (value === undefined) delete process.env[key]; else process.env[key] = value;
		}
		rmSync(dir, { recursive: true, force: true });
	}
}

test("only main has zgw_work_check, and it posts the check operation", async () => {
	expect(tools("worker", { zgw_role: "work", zgw_work: "w1" }).map((tool) => tool.name)).not.toContain("zgw_work_check");
	const tool = tools("interactive", { zgw_role: "main", zgw_conv: "main" }).find(({ name }) => name === "zgw_work_check")!;
	expect(tool.parameters.required).toEqual(["work_id"]);
	const posted: unknown[] = [];
	await withGateway((body) => {
		posted.push([body.operation, body.payload]);
		return Response.json({ booked: true });
	}, async () => {
		const ctx = { sessionManager: { getSessionFile: () => "/sessions/main.jsonl", getEntries: () => [] } };
		expect((await tool.execute("call", { work_id: "w1", in_minutes: 30, reason: "look" }, undefined, undefined, ctx)).details).toEqual({ booked: true });
	});
	expect(posted).toEqual([["check", { work_id: "w1", in_minutes: 30, reason: "look" }]]);
});
