import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CAPACITY_FILE } from "../../src/heavy-capacity.ts";
import { heavySwitchFile } from "../../src/heavy-switch.ts";
import * as spec from "./heavy-order.guards.ts";

// The mutation guards also run here against the real code; the mutant run is test/mutation only.
const SRC = join(import.meta.dir, "../../src");
const modules = spec.load(SRC, join(SRC, ".."));
for (const guard of spec.GUARDS) test(`guard (unmutated) heavy order: ${guard.name}`, async () => await guard.run(await modules));

const withRig = async (body: (r: spec.Rig) => Promise<void>) => spec.inHome(await modules, body);

test("an adjustment changes only the order: the published total, the switch and the slots stay", () => withRig(async (r) => {
	const work = r.work("작업");
	r.snapshot = { holders: [], waiting: [spec.waiter(31, work.sessionPath.split("/").at(-1)!)], ended: [] };
	const capacity = spec.fileText(join(r.dir, CAPACITY_FILE));
	const switchText = spec.fileText(heavySwitchFile(r.dir));
	const names = readdirSync(r.dir).filter((name) => name !== ".work-order.json").sort();
	r.userTurn();
	expect((await r.call({ action: "front", work_id: work.id })).status).toBe(200);
	expect([spec.fileText(join(r.dir, CAPACITY_FILE)), spec.fileText(heavySwitchFile(r.dir))]).toEqual([capacity, switchText]);
	expect(readdirSync(r.dir).filter((name) => name !== ".work-order.json").sort()).toEqual(names);
}));

test("a gateway restart keeps the entry", async () => {
	const m = await modules;
	const home = mkdtempSync(join(tmpdir(), "zgw-heavy-order-restart-"));
	try {
		const first = await spec.open(m, home);
		const work = first.work("작업");
		first.userTurn();
		expect((await first.call({ action: "front", work_id: work.id })).status).toBe(200);
		first.close();
		const second = await spec.open(m, home);
		try {
			expect([...second.order.priorities()]).toEqual([[work.id, 0]]);
		} finally {
			second.close();
		}
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

let server: ReturnType<typeof Bun.serve> | null = null;
const posted: unknown[] = [];
const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-order-tool-"));
const saved = { url: process.env.ZGW_WORK_URL, token: process.env.ZGW_OMO_TOKEN_FILE };
beforeAll(() => {
	server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
		posted.push(await req.json());
		return Response.json({ action: "front", work_id: "w1", prioritized: true, queue: [] });
	} });
	writeFileSync(join(dir, "token"), "tool-token\n");
	process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
	process.env.ZGW_OMO_TOKEN_FILE = join(dir, "token");
});
afterAll(() => {
	server?.stop(true);
	rmSync(dir, { recursive: true, force: true });
	for (const [key, value] of [["ZGW_WORK_URL", saved.url], ["ZGW_OMO_TOKEN_FILE", saved.token]] as const) {
		if (value === undefined) delete process.env[key]; else process.env[key] = value;
	}
});

test("the tool posts heavy_order with the session's call key and tells main to act only on the operator's words", async () => {
	const m = await modules;
	const registered: { name: string; description: string; execute: (...args: unknown[]) => Promise<{ details: unknown }> }[] = [];
	m.bridge.default({ sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" }, rpc: { handle() {}, emit() {} },
		events: { on() { return () => {}; } }, on() {}, registerTool(tool: (typeof registered)[number]) { registered.push(tool); }, appendEntry() {} } as never);
	const tool = registered.find((entry) => entry.name === "zgw_heavy_order")!;
	const main = "/sessions/main.jsonl";
	const result = await tool.execute("call-7", { action: "front", work_id: "w1" }, undefined, undefined, { sessionManager: { getSessionFile: () => main, getEntries: () => [] } });
	expect(posted).toEqual([{ operation: "heavy_order", requestKey: JSON.stringify([main, "call-7"]), sourceSessionPath: main, payload: { action: "front", work_id: "w1" } }]);
	expect(result.details).toEqual({ action: "front", work_id: "w1", prioritized: true, queue: [] });
	expect(tool.description).toContain("only when the operator asked for it in this chat turn");
});
