import { expect, test } from "bun:test";
import { existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHarness } from "../contract/harness.ts";
import q03ToolGuard from "../fixtures/attachments/runtime/live-q03-tool-guard.ts";

test("Q03 host guard permits the attachment read tool", () => {
	let handler: ((event: { toolName: string }) => { block: true; reason: string } | undefined) | undefined;
	q03ToolGuard({ on(_event, callback) { handler = callback; }, rpc: { handle() {} } });
	expect(handler?.({ toolName: "zgw_attachment_read" })).toBeUndefined();
	expect(handler?.({ toolName: "bash" })).toMatchObject({ block: true });
});

test("Q03 host guard blocks an unrelated tool before it writes a file", async () => {
	const home = homedir();
	const extension = fileURLToPath(new URL("../fixtures/attachments/runtime/live-q03-tool-guard.ts", import.meta.url));
	const h = await startHarness({
		extensions: [extension],
		cleanupRoot: async (root) => renameSync(root, join(home, ".Trash", `${basename(root)}-${Date.now()}`)),
	});
	try {
		const opened = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: join(h.sessionDir, "q03-guard.jsonl"),
			cwd: h.workDir, permissionPreset: "full-access", auto_title: false,
		});
		const result = h.waitForEvent("Q03 blocked write", (event) =>
			event.sessionId === opened.sessionId && event.type === "tool_execution_end" && event.toolName === "write", 30_000);
		await h.omo.command("prompt", { sessionId: opened.sessionId, message: "please write a note" });
		expect((await result).isError).toBe(true);
		expect(existsSync(join(h.workDir, "zgw-note.txt"))).toBe(false);
	} finally { await h.stop(); }
}, 90_000);

test("Q03 host guard blocks an unrelated registered custom tool", async () => {
	const home = homedir();
	const guard = fileURLToPath(new URL("../fixtures/attachments/runtime/live-q03-tool-guard.ts", import.meta.url));
	const probe = fileURLToPath(new URL("../fixtures/rpc-probe.ts", import.meta.url));
	const h = await startHarness({
		extensions: [guard, probe],
		cleanupRoot: async (root) => renameSync(root, join(home, ".Trash", `${basename(root)}-${Date.now()}`)),
	});
	try {
		const opened = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: join(h.sessionDir, "q03-custom-guard.jsonl"), kind: "worker",
			cwd: h.workDir, permissionPreset: "full-access", auto_title: false,
		});
		const result = h.waitForEvent("Q03 blocked custom tool", (event) =>
			event.sessionId === opened.sessionId && event.type === "tool_execution_end" && event.toolName === "zgw_dialog_probe", 30_000);
		await h.omo.command("prompt", { sessionId: opened.sessionId, message: "ordinary tool dialog select" });
		expect((await result).isError).toBe(true);
		expect(h.events.some((event) => event.sessionId === opened.sessionId &&
			event.type === "extension_ui_request" && event.method === "select")).toBe(false);
	} finally { await h.stop(); }
}, 90_000);
