import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import taskControl from "../../host/omo-bridge/task-control.ts";
import { handleMainGoalSetting, MAIN_GOAL_PATH } from "../../src/main-goal-setting.ts";

// Usage leak 12 (work 90f218a9, operator answer: "main에서 goal을 막는 옵션을 온오프로 추가"): one switch decides whether
// the main conversation may set a goal. On (the default) keeps today's behavior. Work 0f5a41be: off, main can still end an open goal.

const dir = mkdtempSync(join(tmpdir(), "zgw-main-goal-"));
const file = join(dir, "main-goal");
const saved = process.env.ZGW_MAIN_GOAL_FILE;
process.env.ZGW_MAIN_GOAL_FILE = file;
beforeEach(() => rmSync(file, { force: true }));
afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
	if (saved === undefined) delete process.env.ZGW_MAIN_GOAL_FILE; else process.env.ZGW_MAIN_GOAL_FILE = saved;
});

type Api = Parameters<typeof taskControl>[0];
type Handler = (event: { toolName: string; input?: unknown; toolCallId?: string }) => unknown;

function toolCallHooks(sessionKind: string, sessionContext: Record<string, string>): Handler[] {
	const hooks: Handler[] = [];
	taskControl({
		sessionKind, sessionContext,
		rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; }, emit() {} },
		on(name: string, handler: Handler) { if (name === "tool_call") hooks.push(handler); },
		registerTool() {}, appendEntry() {},
	} as unknown as Api);
	return hooks;
}
const call = async (hooks: Handler[], toolName: string) => {
	for (const hook of hooks) {
		const result = await hook({ toolName, input: {}, toolCallId: `c-${toolName}` });
		if (result !== undefined) return result;
	}
	return undefined;
};
const request = (method: string, body?: unknown) => new Request(`http://127.0.0.1${MAIN_GOAL_PATH}`, {
	method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
});

test("the main goal switch is on by default and an operator PUT stores it (usage leak 12)", async () => {
	const published: boolean[] = [];
	expect(await (await handleMainGoalSetting(request("GET"), true, file, (enabled) => published.push(enabled)))!.json()).toEqual({ enabled: true });
	const off = await handleMainGoalSetting(request("PUT", { enabled: false }), true, file, (enabled) => published.push(enabled));
	expect([off!.status, await off!.json()]).toEqual([200, { enabled: false }]);
	expect(readFileSync(file, "utf8")).toBe("off\n");
	expect(await (await handleMainGoalSetting(request("GET"), false, file, () => {}))!.json()).toEqual({ enabled: false });
	expect(published).toEqual([false]);
	expect((await handleMainGoalSetting(request("PUT", { enabled: true }), false, file, () => {}))!.status).toBe(403);
	expect((await handleMainGoalSetting(request("PUT", { enabled: "no" }), true, file, () => {}))!.status).toBe(400);
	expect(await handleMainGoalSetting(request("DELETE"), true, file, () => {})).toBeNull();
});

test("with the switch off, main can set no goal but can end one; on, and in work sessions, it can set one (usage leak 12, work 0f5a41be)", async () => {
	const main = toolCallHooks("interactive", { zgw_role: "main", zgw_conv: "main" });
	const work = toolCallHooks("worker", { zgw_role: "work", zgw_work: "w1" });
	expect(await call(main, "create_goal")).toBeUndefined();
	writeFileSync(file, "off\n");
	expect(await call(main, "create_goal")).toEqual({ block: true, reason: "main_goal_disabled" });
	expect(await call(main, "update_goal")).toBeUndefined();
	expect(await call(main, "read")).toBeUndefined();
	expect(await call(work, "create_goal")).toBeUndefined();
	writeFileSync(file, "on\n");
	expect(await call(main, "create_goal")).toBeUndefined();
});
