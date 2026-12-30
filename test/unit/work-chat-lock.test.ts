import { expect, test } from "bun:test";
import { hiddenWorkFile, workChatLocked, workTodoLocked } from "../../src/work-chat-lock.ts";
import taskControl from "../../host/omo-bridge/task-control.ts";

// Work 5417268e: talking to a work in its own conversation and the todo list of a work are open. What a user wrote to a work stands in the
// way of the four calls with which main changes that work, until main has read it; no other tool of main knows of it.
test("exactly the four calls that change a work can answer that a note of the user is unread, and the files of both views are served", () => {
	const tools: { name: string; parameters: { properties: Record<string, unknown> } }[] = [];
	taskControl({ sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" }, rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } }, on() {}, appendEntry() {},
		registerTool: (tool: never) => void tools.push(tool) } as never);
	expect(tools.filter(({ parameters }) => "read_user_note" in parameters.properties).map(({ name }) => name).sort()).toEqual(["zgw_work_cancel", "zgw_work_close", "zgw_work_hold", "zgw_work_send"]);
	expect([workChatLocked(), workTodoLocked()]).toEqual([false, false]);
	expect(["/workchat.js", "/workchat.css", "/i18n/workchat.js", "/worktodo.js", "/worktodo.css", "/i18n/worktodo.js"].filter(hiddenWorkFile)).toEqual([]);
});
