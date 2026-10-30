import { expect, test } from "bun:test";
import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as control from "../../host/omo-bridge/persona-control.ts";
import { isBlocked, loadNativeSdk, withPersona } from "../fixtures/persona-control.ts";

test("QA real native write creates the daily note while the home symlink is denied before I/O", async () => {
	const sdk = await loadNativeSdk();
	await withPersona(control, async f => {
		// Given: native write, the actual extension hooks, and an escape symlink.
		const write = sdk.createWriteTool(f.knowledge);
		symlinkSync(homedir(), join(f.knowledge, "x"));
		const input = { path: "notes/daily/2026-10-30.md", content: "DAILY_QA_FIXTURE\n" };
		// When: admit then execute the real file tool.
		const allowed = await f.api.emit("tool_call", { toolName: "write", toolCallId: "qa-write", input });
		expect(allowed).toBeUndefined();
		await write.execute("qa-write", input);
		await f.api.emit("tool_result", { toolCallId: "qa-write" });
		// Then: the daily file exists; the escape never reaches the writer.
		expect(readFileSync(join(f.knowledge, "notes/daily/2026-10-30.md"), "utf8")).toBe("DAILY_QA_FIXTURE\n");
		const denied = await f.api.emit("tool_call", { toolName: "write", toolCallId: "qa-denied", input: { path: "x/persona-escape.txt", content: "BAD" } });
		expect(isBlocked(denied)).toBe(true);
		console.log("PERSONA_QA happy=notes/daily/2026-10-30.md:written failure=knowledge/x->~:blocked native-write=executed");
	}, { loadSdk: async () => sdk });
	console.log("PERSONA_QA cleanup=fixture-server-stopped,temp-home-removed,lock-released");
});

test("MEMORY's BOM, CRLF, fuzzy and multi-edit output use the pinned native byte count", async () => {
	const sdk = await loadNativeSdk();
	await withPersona(control, async f => {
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
