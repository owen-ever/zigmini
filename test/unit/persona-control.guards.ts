import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { existsSync, linkSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type * as Control from "../../host/omo-bridge/persona-control.ts";
import { definition, isBlocked, withPersona } from "../fixtures/persona-control.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Modules = typeof Control;
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/persona-control.ts", anchor: 'return part === ""', lines: 1 },
	{ file: "host/omo-bridge/persona-control.ts", anchor: 'if (!ready || !tools.includes', lines: 1 },
	{ file: "host/omo-bridge/persona-control.ts", anchor: 'if (!claimLock(root, sessionId)) return', lines: 1 },
	{ file: "host/omo-bridge/persona-control.ts", anchor: 'if (held && !ours && live(held.pid))', lines: 1 },
	{ file: "host/omo-bridge/persona-control.ts", anchor: 'if (bytes > maxBytes)', lines: 1 },
	{ file: "host/omo-bridge/persona-control.ts", anchor: 'if (inside(join(root, "source")', lines: 1 },
];
export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "tool allowlist is exact with web disabled and enabled", run: m => withPersona(m, async f => {
		// Given: the package-default tool configuration.
		deepStrictEqual(f.api.active, ["read", "write", "edit", "ask_user_question", "zgw_persona_history_search"]);
		// When: disallowed tool names are dispatched, including deferred/nested names.
		for (const name of ["bash", "eval", "task", "apply_patch", "zgw_work_start", "zgw_precomment", "web_search", "webfetch"]) {
			strictEqual(isBlocked(await f.call(f.api, name, {})), true);
		}
		f.settings.definition = definition("tools: { web: true }");
		await f.api.emit("session_shutdown");
		const web = await f.start("web");
		// Then: web adds exactly two tools.
		deepStrictEqual(web.active, ["read", "write", "edit", "ask_user_question", "zgw_persona_history_search", "web_search", "webfetch"]);
		for (const name of web.active.slice(3)) strictEqual(await f.call(web, name, {}), undefined);
	}) },
	{ name: "new daily files are allowed but traversal and symlink escapes are blocked", run: m => withPersona(m, async f => {
		// Given: an outside link and an allowed notes directory.
		symlinkSync(homedir(), join(f.knowledge, "x"));
		// When/Then: the same guard processes valid and escaping tool arguments.
		strictEqual(await f.call(f.api, "write", { path: "notes/daily/2026-10-30.md", content: "FACT" }), undefined);
		for (const path of ["../outside.md", "../../other/knowledge/a", "x/escape.md", "x/new/escape.md", `${f.knowledge}-sibling/a`]) {
			for (const name of ["read", "write", "edit"]) strictEqual(isBlocked(await f.call(f.api, name, { path, content: "BAD" })), true);
		}
	}) },
	{ name: "source and lock files cannot be changed through direct paths or aliases", run: m => withPersona(m, async f => {
		// Given: source and lock aliases inside the allowed root.
		writeFileSync(join(f.knowledge, "source/original"), "SOURCE");
		symlinkSync(join(f.knowledge, "source"), join(f.knowledge, "alias"));
		symlinkSync(join(f.knowledge, ".lock"), join(f.knowledge, "lock-alias"));
		linkSync(join(f.knowledge, "source/original"), join(f.knowledge, "hard-alias"));
		// When/Then: read-only source remains readable; every write route is denied.
		strictEqual(await f.call(f.api, "read", { path: "source/original" }), undefined);
		for (const path of ["source/new", "source/original", "alias/new", ".lock", ".lock.claim/owner", "lock-alias", "hard-alias"]) {
			for (const name of ["write", "edit"]) strictEqual(isBlocked(await f.call(f.api, name, { path, content: "BAD" })), true);
		}
	}) },
	{ name: "MEMORY writes enforce UTF-8 bytes including the exact cap", run: m => withPersona(m, async f => {
		// Given: cap is six bytes, and a symlink alias names MEMORY.
		symlinkSync(join(f.knowledge, "MEMORY.md"), join(f.knowledge, "memory-alias"));
		// When/Then: equality is allowed; one extra byte is rejected without truncation.
		for (const path of ["MEMORY.md", "memory-alias"]) {
			strictEqual(await f.call(f.api, "write", { path, content: "가가" }), undefined);
			strictEqual(isBlocked(await f.call(f.api, "write", { path, content: "가가x" })), true);
		}
		strictEqual(readFileSync(join(f.knowledge, "MEMORY.md"), "utf8"), "before");
	}, { extra: "memory: { maxBytes: 6 }", memory: "before" }) },
	{ name: "MEMORY edits measure the native multi-edit result not replacement size", run: m => withPersona(m, async f => {
		// Given: two distinct replacements in the same original file.
		// When/Then: total final size, rather than an individual replacement, determines admission.
		strictEqual(await f.call(f.api, "edit", { path: "MEMORY.md", edits: [{ oldText: "ab", newText: "123" }, { oldText: "cd", newText: "456" }] }), undefined);
		strictEqual(isBlocked(await f.call(f.api, "edit", { path: "MEMORY.md", edits: [{ oldText: "ab", newText: "1234" }, { oldText: "cd", newText: "456" }] })), true);
		strictEqual(readFileSync(join(f.knowledge, "MEMORY.md"), "utf8"), "ab cd");
	}, { extra: "memory: { maxBytes: 7 }", memory: "ab cd" }) },
	{ name: "only the live lock owner writes and shutdown never releases another owner", run: m => withPersona(m, async f => {
		// Given: two interactive sessions in the same live process.
		const other = await f.start("session-b");
		// When/Then: the non-owner reads but cannot write or remove the owner's lock.
		strictEqual(isBlocked(await f.call(other, "write", { path: "notes/new", content: "B" })), true);
		strictEqual(await f.call(other, "read", { path: "MEMORY.md" }), undefined);
		await other.emit("session_shutdown");
		strictEqual(existsSync(join(f.knowledge, ".lock")), true);
		strictEqual(await f.call(f.api, "write", { path: "notes/new", content: "A" }), undefined);
		await f.api.emit("session_shutdown");
		strictEqual(existsSync(join(f.knowledge, ".lock")), false);
		const next = await f.start("session-c");
		strictEqual(await f.call(next, "write", { path: "notes/new", content: "C" }), undefined);
	}) },
	{ name: "a waiting session acquires knowledge when the previous owner releases it", run: m => withPersona(m, async f => {
		// Given: session-b started while session-a owned the knowledge lock.
		const next = await f.start("session-b");
		await f.api.emit("session_shutdown");
		// When/Then: the same waiting session can now write without a new session.
		strictEqual(await f.call(next, "write", { path: "notes/new", content: "B" }), undefined);
	}) },
];
export async function load(_src: string, root: string): Promise<Modules> { return import(join(root, "host/omo-bridge/persona-control.ts")); }
