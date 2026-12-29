import { expect, test } from "bun:test";
import { join } from "node:path";

// Work 5417268e: while the talk to a work is closed, no tool of main names it. The lock is read when the bridge extension loads, so each state
// gets a process of its own.
const ROOT = join(import.meta.dir, "../..");
const TOOLS = `
	const lock = await import("./src/work-chat-lock.ts");
	if (process.argv.at(-1) === "open") lock.openWorkChatForTests();
	const { default: taskControl } = await import("./host/omo-bridge/task-control.ts");
	const tools = [];
	taskControl({ sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" }, rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } }, on() {},
		appendEntry() {}, registerTool({ name, description, parameters }) { tools.push({ name, description, parameters }); } });
	console.log("TOOLS " + JSON.stringify({ tools, hidden: ["/workchat.js", "/WorkChat.js", "/workchat.css", "/i18n/workchat.js", "/workstatus.js", "/app.js"].filter(lock.hiddenWorkChatFile) }));
`;

async function load(state: "shipped" | "open") {
	const child = Bun.spawn(["bun", "-e", TOOLS, state], { cwd: ROOT, env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(error);
	return JSON.parse(out.split("\n").find((line) => line.startsWith("TOOLS "))!.slice("TOOLS ".length)) as
		{ tools: { name: string; parameters: { properties: Record<string, unknown> } }[]; hidden: string[] };
}

test("the shipped build names the closed feature in no tool of main and serves none of its files", async () => {
	const { tools, hidden } = await load("shipped");
	expect(tools.map(({ name }) => name)).toContain("zgw_work_send");
	expect(JSON.stringify(tools)).not.toMatch(/user_note/);
	// The disk of a Mac and of Windows finds a file under any case of its name.
	expect(hidden).toEqual(["/workchat.js", "/WorkChat.js", "/workchat.css", "/i18n/workchat.js"]);
});

test("opened, exactly the three calls that change a work can answer the refusal, and the files are there", async () => {
	const { tools, hidden } = await load("open");
	expect(tools.filter(({ parameters }) => "read_user_note" in parameters.properties).map(({ name }) => name).sort()).toEqual(["zgw_work_cancel", "zgw_work_close", "zgw_work_send"]);
	expect(hidden).toEqual([]);
});
