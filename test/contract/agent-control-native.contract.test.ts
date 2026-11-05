import { expect, test } from "bun:test";
import { existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { access, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import * as control from "../../host/omo-bridge/agent-control.ts";
import { isBlocked, loadNativeSdk, promptEvent, promptOf, withAgent } from "../fixtures/agent-control.ts";

test("QA real native write creates the daily note while the home symlink is denied before I/O", async () => {
	const sdk = await loadNativeSdk();
	await withAgent(control, async f => {
		// Given: native write, the actual extension hooks, and an escape symlink.
		const write = sdk.createWriteTool(f.knowledge);
		symlinkSync(homedir(), join(f.knowledge, "x"));
		const input = { path: "notes/daily/2026-10-30.md", content: "DAILY_QA_FIXTURE\n" };
		// When: admit then execute the real file tool.
		const allowed = await f.api.emit("tool_call", { toolName: "write", toolCallId: "qa-write", input });
		expect(allowed).toBeUndefined();
		await write.execute("qa-write", input);
		await f.api.emit("tool_result", { toolCallId: "qa-write", isError: false });
		// Then: the daily file exists; the escape never reaches the writer.
		expect(readFileSync(join(f.knowledge, "notes/daily/2026-10-30.md"), "utf8")).toBe("DAILY_QA_FIXTURE\n");
		const denied = await f.api.emit("tool_call", { toolName: "write", toolCallId: "qa-denied", input: { path: "x/agent-escape.txt", content: "BAD" } });
		expect(isBlocked(denied)).toBe(true);
		console.log("AGENT_QA happy=notes/daily/2026-10-30.md:written failure=knowledge/x->~:blocked native-write=executed");
	}, { loadSdk: async () => sdk });
	console.log("AGENT_QA cleanup=fixture-server-stopped,temp-home-removed,lock-released");
});

test("QA a failed native daily edit keeps the reminder and a real native write clears it", async () => {
	const sdk = await loadNativeSdk();
	const clock = Date.parse("2026-11-05T03:00:00Z");
	await withAgent(control, async f => {
		// Given: the pinned native edit and write tools on the real file system.
		const edit = sdk.createEditTool(f.knowledge, { operations: { readFile: path => readFile(path), writeFile: (path, content) => writeFile(path, content), access: path => access(path) } });
		const write = sdk.createWriteTool(f.knowledge);
		const daily = join(f.knowledge, "notes/daily/2026-11-05.md");
		// When: a user turn's admitted edit of the absent daily note fails in the native tool.
		await f.api.emit("input", { text: "hello" });
		await f.api.emit("before_agent_start", promptEvent());
		const editInput = { path: "notes/daily/2026-11-05.md", edits: [{ oldText: "absent", newText: "new" }] };
		expect(await f.api.emit("tool_call", { toolName: "edit", toolCallId: "qa-edit", input: editInput })).toBeUndefined();
		const failure = await edit.execute("qa-edit", editInput).then(() => "no error", (error: unknown) => error instanceof Error ? error.message : String(error));
		await f.api.emit("tool_result", { toolCallId: "qa-edit", isError: true });
		await f.api.emit("agent_end");
		// Then: the note does not exist and the next turn reminds.
		expect(failure).toContain("ENOENT");
		expect(existsSync(daily)).toBe(false);
		await f.api.emit("input", { text: "hello" });
		expect(promptOf(await f.api.emit("before_agent_start", promptEvent())).endsWith(control.dailyReminder("2026-11-05"))).toBe(true);
		// When: the native write of today's note succeeds in that turn.
		const writeInput = { path: "notes/daily/2026-11-05.md", content: "DAILY_QA_FIXTURE\n" };
		expect(await f.api.emit("tool_call", { toolName: "write", toolCallId: "qa-write", input: writeInput })).toBeUndefined();
		await write.execute("qa-write", writeInput);
		await f.api.emit("tool_result", { toolCallId: "qa-write", isError: false });
		await f.api.emit("agent_end");
		// Then: the note exists and the following turn has no reminder.
		expect(readFileSync(daily, "utf8")).toBe("DAILY_QA_FIXTURE\n");
		await f.api.emit("input", { text: "hello" });
		expect(promptOf(await f.api.emit("before_agent_start", promptEvent()))).not.toContain("Reminder:");
		console.log(`AGENT_QA daily failed-native-edit=${JSON.stringify(failure.replaceAll(f.home, "<temp-home>"))} reminder=next-turn native-write=written reminder-after=none`);
	}, { loadSdk: async () => sdk, now: () => clock });
});

test("MEMORY's BOM, CRLF, fuzzy and multi-edit output use the pinned native byte count", async () => {
	const sdk = await loadNativeSdk();
	await withAgent(control, async f => {
		// Given: a BOM and Windows line endings.
		writeFileSync(join(f.knowledge, "MEMORY.md"), "\uFEFFa\r\nb\r\n");
		// When/Then: native output is exactly ten bytes, then eleven.
		expect(await f.call(f.api, "edit", { path: "MEMORY.md", edits: [{ oldText: "a", newText: "ab" }] })).toBeUndefined();
		expect(isBlocked(await f.call(f.api, "edit", { path: "MEMORY.md", edits: [{ oldText: "a", newText: "abc" }] }))).toBe(true);
		writeFileSync(join(f.knowledge, "MEMORY.md"), "“a”\n");
		expect(await f.call(f.api, "edit", { path: "MEMORY.md", edits: [{ oldText: '"a"', newText: "1234567890" }] })).toEqual({ block: true, reason: control.MEMORY_CAP_MESSAGE });
		writeFileSync(join(f.knowledge, "MEMORY.md"), "ab cd");
		expect(await f.call(f.api, "edit", { path: "MEMORY.md", edits: [{ oldText: "ab", newText: "1234" }, { oldText: "cd", newText: "56789" }] })).toBeUndefined();
		expect(isBlocked(await f.call(f.api, "edit", { path: "MEMORY.md", edits: [{ oldText: "ab", newText: "12345" }, { oldText: "cd", newText: "56789" }] }))).toBe(true);
	}, { extra: "memory: { maxBytes: 10 }", memory: "", loadSdk: async () => sdk });
});
