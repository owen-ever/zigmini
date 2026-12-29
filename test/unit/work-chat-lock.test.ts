import { expect, test } from "bun:test";
import { join } from "node:path";

// Work 5417268e: while the talk to a work is closed, no tool of main names it. The lock is read when the bridge extension loads, so each state
// gets a process of its own.
const ROOT = join(import.meta.dir, "../..");
const TOOLS = `
	const lock = await import("./src/work-chat-lock.ts");
	if (process.argv.at(-1) === "chat") lock.openWorkChatForTests();
	if (process.argv.at(-1) === "todo") lock.openWorkTodoForTests();
	const { default: taskControl } = await import("./host/omo-bridge/task-control.ts");
	const tools = [];
	taskControl({ sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" }, rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } }, on() {},
		appendEntry() {}, registerTool({ name, description, parameters }) { tools.push({ name, description, parameters }); } });
	console.log("TOOLS " + JSON.stringify({ tools, hidden: ["/workchat.js", "/WorkChat.js", "/workchat.css", "/i18n/workchat.js", "/worktodo.js", "/WorkTodo.css", "/i18n/worktodo.js", "/workstatus.js", "/app.js"]
		.filter(lock.hiddenWorkFile), locked: [lock.workChatLocked(), lock.workTodoLocked()] }));
`;

const CHAT = ["/workchat.js", "/WorkChat.js", "/workchat.css", "/i18n/workchat.js"], TODO = ["/worktodo.js", "/WorkTodo.css", "/i18n/worktodo.js"];

async function load(state: "shipped" | "chat" | "todo") {
	const child = Bun.spawn(["bun", "-e", TOOLS, state], { cwd: ROOT, env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(error);
	return JSON.parse(out.split("\n").find((line) => line.startsWith("TOOLS "))!.slice("TOOLS ".length)) as
		{ tools: { name: string; parameters: { properties: Record<string, unknown> } }[]; hidden: string[]; locked: [boolean, boolean] };
}

test("the shipped build names the closed feature in no tool of main and serves none of its files", async () => {
	const { tools, hidden, locked } = await load("shipped");
	expect(locked).toEqual([true, true]);
	expect(tools.map(({ name }) => name)).toContain("zgw_work_send");
	expect(JSON.stringify(tools)).not.toMatch(/user_note/);
	// The disk of a Mac and of Windows finds a file under any case of its name.
	expect(hidden).toEqual([...CHAT, ...TODO]);
});

test("opened, exactly the three calls that change a work can answer the refusal, and the files are there", async () => {
	const { tools, hidden, locked } = await load("chat");
	expect(tools.filter(({ parameters }) => "read_user_note" in parameters.properties).map(({ name }) => name).sort()).toEqual(["zgw_work_cancel", "zgw_work_close", "zgw_work_send"]);
	expect([hidden, locked]).toEqual([TODO, [false, true]]);
});

test("the todo list of a work opens without the conversation and changes no tool of main", async () => {
	const { tools, hidden, locked } = await load("todo");
	expect([hidden, locked]).toEqual([CHAT, [true, false]]);
	expect(JSON.stringify(tools)).not.toMatch(/user_note/);
});
