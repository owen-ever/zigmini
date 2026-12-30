import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { closeSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { engine } from "../../src/engine/index.ts";
import { runtimeHome } from "../../src/runtime/paths.ts";
import type * as Control from "../../host/omo-bridge/agent-control.ts";
import type * as Core from "../../src/agent/file-core.ts";
import type * as Files from "../../src/agent/files.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeExtension, isBlocked, loadNativeSdk, promptEvent, promptOf, withAgent } from "../fixtures/agent-control.ts";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";
import { engineExports, exposeEngineNames } from "../fixtures/engine-exports.ts";
import { BASE, download, fixture as apiFixture, load as loadApi, removeFile, request, upload } from "./agent-api.guards.ts";

// Guards for plan agent-isolation-review-20261114 todo 4 (one file identity for knowledge and artifact I/O).
// Modules are parameters so the mutation run loads mutated copies of src/ and host/omo-bridge/. Agent file tools run through the
// tools agentControl really registers, with the pinned native SDK (AGENT_TOOL_ENGINE_SOURCE, else the installed engine), after the
// real tool_call admission. Barrier faults are injected right after the native filesystem policy allowed the call, i.e. between
// the check and the I/O, so the same fault applies to any I/O implementation.
export interface Modules {
	readonly core: typeof Core;
	readonly files: typeof Files;
	readonly control: typeof Control;
	readonly api: () => ReturnType<typeof loadApi>;
}

export async function load(src: string, root: string): Promise<Modules> {
	return {
		core: await import(join(src, "agent/file-core.ts")), files: await import(join(src, "agent/files.ts")),
		control: await import(join(root, "host/omo-bridge/agent-control.ts")), api: () => loadApi(src),
	};
}

const CONTROL = "host/omo-bridge/agent-control.ts";
const FILES = "src/agent/files.ts";
const CORE = "src/agent/file-core.ts";
const API = "src/agent/api.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: CONTROL, anchor: "export function knowledgeFiles(" },
	{ file: CONTROL, anchor: "export function patchTargets(" },
	{ file: CONTROL, anchor: 'if (event.toolName === "apply_patch")' },
	{ file: CONTROL, anchor: "function linkedFile(path: string): boolean {" },
	{ file: CONTROL, anchor: "let memoryFile: Buffer | undefined;", lines: 10 },
	{ file: CONTROL, anchor: "const files = knowledgeFiles(sdk, {", lines: 5 },
	{ file: CORE, anchor: "\tmove(input: {" },
	{ file: FILES, anchor: "core.mkdir(this.parts(destination));", lines: 5 },
	{ file: FILES, anchor: "let current: { readonly bytes: Buffer; readonly identity: ContentVersion } | undefined;", lines: 10 },
	{ file: FILES, anchor: "\tread(id: string)" },
	// D09: grep, find, glob and ls read a descriptor copy.
	{ file: CONTROL, anchor: "export function scanCopy(" },
	{ file: CONTROL, anchor: "const startScan = (event: ToolCall)" },
	{ file: CONTROL, anchor: "const endScan = (toolCallId: string) => {" },
	{ file: CONTROL, anchor: "if (scanned(canonicalPath)) return", lines: 1 },
	{ file: CONTROL, anchor: "const scan = endScan(event.toolCallId);", lines: 8 },
	{ file: CORE, anchor: "\tlist(parts: readonly string[]): ContentEntry[] {" },
	// D08: the owner download, delete and restore of src/agent/api.ts.
	{ file: API, anchor: 'if (target.area === "other") throw new AgentApiError(400, "file_not_readable");', lines: 4 },
	{ file: API, anchor: 'while (existsSync(this.path([".file-trash", id, entry])))', lines: 5 },
	{ file: API, anchor: 'const free = this.freePath([id, "knowledge", ...parent], target.parts.at(-1) ?? "");', lines: 5 },
];

type Sdk = Control.AgentSdk;
type Policy = (request: { readonly operation: string; readonly canonicalPath: string }) => Promise<{ allow: boolean; reason?: string }>;
let nativeSdk: Promise<Sdk> | undefined;
function native(): Promise<Sdk> {
	const source = process.env.AGENT_TOOL_ENGINE_SOURCE;
	return nativeSdk ??= source ? import(join(source, "node_modules/@code-yeongyu/senpi/dist/index.js")) : loadNativeSdk();
}

/** The native SDK with `fault` run once the native filesystem policy allowed a call, before that call's I/O. */
function barrier(sdk: Sdk, fault: (request: { readonly operation: string; readonly canonicalPath: string }) => void): Sdk {
	type Options = { readonly filesystemPolicy?: Policy } | undefined;
	const wrap = <T extends Options>(options: T): T => {
		const policy = options?.filesystemPolicy;
		if (!policy) return options;
		return { ...options, filesystemPolicy: async (request: Parameters<Policy>[0]) => {
			const decision = await policy(request);
			if (decision.allow) fault(request);
			return decision;
		} };
	};
	return {
		...sdk,
		createReadToolDefinition: (cwd, options) => sdk.createReadToolDefinition(cwd, wrap(options as Options) as never),
		createWriteToolDefinition: (cwd, options) => sdk.createWriteToolDefinition(cwd, wrap(options as Options) as never),
		createEditToolDefinition: (cwd, options) => sdk.createEditToolDefinition(cwd, wrap(options as Options) as never),
		createReadOnlyTools: (cwd, options) => sdk.createReadOnlyTools(cwd, options?.read ? { ...options, read: wrap(options.read as Options) as never } : options),
		withFileMutationQueue: sdk.withFileMutationQueue, createEditTool: sdk.createEditTool,
	};
}

let callId = 0;
type Outcome = { readonly blocked?: string; readonly error?: string; readonly text?: string };
/** One engine tool call: the tool_call admission, then the registered tool's execute with the admitted input, then tool_result. */
async function call(api: FakeExtension, cwd: string, toolName: string, input: Record<string, unknown>): Promise<Outcome> {
	const toolCallId = `t04-${++callId}`;
	const admitted = await api.emit("tool_call", { toolName, toolCallId, input });
	if (isBlocked(admitted)) return { blocked: (admitted as { reason: string }).reason };
	const tool = api.tools.get(toolName);
	if (!tool) throw new Error(`t04_tool_unregistered:${toolName}`);
	try {
		const result = await tool.execute(toolCallId, input, undefined, undefined, { cwd }) as { content?: { type: string; text?: string }[] };
		await api.emit("tool_result", { toolCallId, isError: false });
		return { text: (result.content ?? []).map((part) => part.text ?? "").join("\n") };
	} catch (error) {
		await api.emit("tool_result", { toolCallId, isError: true });
		return { error: error instanceof Error ? error.message : String(error) };
	}
}

const failed = (outcome: Outcome): boolean => outcome.blocked !== undefined || outcome.error !== undefined;
const SECRET = "SECRET_T04_OUTSIDE";
const outsideFile = (home: string): string => {
	const path = join(home, "outside-secret.txt");
	writeFileSync(path, SECRET);
	return path;
};
const agentOptions = async (extra = "", memory?: string, sdk?: Sdk) =>
	({ extra, ...(memory === undefined ? {} : { memory }), loadSdk: async () => sdk ?? await native() });
/** Exposes apply_patch as the engine registry reports it and as the owner granted it (an unmanaged session's push). */
function grantApplyPatch(api: FakeExtension): void {
	(api as unknown as { getAllTools: () => unknown[] }).getAllTools = () =>
		[{ name: "apply_patch", parameters: { type: "object", properties: {} }, sourceInfo: { source: "builtin", path: "<builtin:gpt-apply-patch>", scope: "system" } }];
	const push = api.rpcHandlers.get("zgw.agent_tool_tools");
	if (!push) throw new Error("t04_tool_push_missing");
	deepStrictEqual(push({ revision: 1, names: ["apply_patch"] }), { revision: 1, applied: true });
}
const patch = (...sections: string[]) => ({ input: ["*** Begin Patch", ...sections, "*** End Patch"].join("\n") });

type ScanTool = "grep" | "find" | "glob" | "ls";
type ScanDefinition = { execute(id: string, input: Record<string, unknown>, signal: undefined, update: undefined, ctx: { cwd: string }): Promise<{ content: { type: string; text?: string }[]; details?: unknown }> };
type ScanFactory = (cwd: string, options: { filesystemPolicy: Policy }) => ScanDefinition;
/** The engine's own public folder: the session builds grep, find, glob and ls from these factories (glob is not re-exported). */
let globTool: Promise<ScanFactory> | undefined;
/** The engine keeps its glob tool to its own chunk, so it comes from a copy of the engine that exports it. */
async function loadGlobTool(): Promise<ScanFactory> {
	const temp = mkdtempSync(join(tmpdir(), "zgw-t04-glob-"));
	try {
		const dist = join(buildEngineClone(temp), "node_modules/@code-yeongyu/senpi/dist");
		exposeEngineNames(dist, "createGlobToolDefinition");
		return (await engineExports(dist, "createGlobToolDefinition")).createGlobToolDefinition;
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}
function engineDist(): string {
	const source = process.env.AGENT_TOOL_ENGINE_SOURCE;
	return source ? join(source, "node_modules/@code-yeongyu/senpi/dist") : dirname(Bun.resolveSync("@code-yeongyu/senpi", realpathSync(engine.binPath(runtimeHome()))));
}
/**
 * The built-in definition the engine session registers for a scan tool, made the way the session makes it: with the filesystem
 * policy the extension registered (createAllToolDefinitions(..., { grep: { filesystemPolicy }, ... })). `fault` runs once that policy
 * allowed a path, before the tool's I/O.
 */
async function builtin(api: FakeExtension, cwd: string, name: ScanTool, fault?: (request: { readonly operation: string; readonly canonicalPath: string }) => void): Promise<ScanDefinition> {
	const registered = api.policy;
	if (!registered) throw new Error("t04_policy_unregistered");
	const filesystemPolicy: Policy = async (request) => {
		const decision = registered.check(request);
		if (decision.allow) fault?.(request);
		return decision;
	};
	const dist = engineDist();
	const factory: ScanFactory = name === "glob" ? await (globTool ??= loadGlobTool())
		: (await import(join(dist, "index.js")))[name === "grep" ? "createGrepToolDefinition" : name === "find" ? "createFindToolDefinition" : "createLsToolDefinition"];
	return factory(cwd, { filesystemPolicy });
}
/** Exposes `names` as the engine registry reports its built-in tools and as the owner granted them (an unmanaged session's push). */
function grantBuiltins(api: FakeExtension, names: readonly string[]): void {
	(api as unknown as { getAllTools: () => unknown[] }).getAllTools = () =>
		names.map((name) => ({ name, parameters: { type: "object", properties: {} }, sourceInfo: { source: "builtin", path: `builtin:${name}`, scope: "system" } }));
	const push = api.rpcHandlers.get("zgw.agent_tool_tools");
	if (!push) throw new Error("t04_tool_push_missing");
	deepStrictEqual(push({ revision: 1, names }), { revision: 1, applied: true });
}
const SCANS: readonly ScanTool[] = ["grep", "find", "glob", "ls"];
/** `text` is the tool's text when it ran without error, else empty. */
type ScanOutcome = { readonly blocked?: string; readonly error?: string; readonly text: string; readonly details?: unknown; readonly input: Record<string, unknown> };
/**
 * One engine call of a built-in scan tool: the tool_call admission (whose hooks may rewrite the input), the built-in execute with
 * that same input object, then tool_result, whose returned content/details replace the tool's own as the engine runner applies them.
 */
async function scan(api: FakeExtension, cwd: string, toolName: ScanTool, input: Record<string, unknown>, fault?: Parameters<typeof builtin>[3]): Promise<ScanOutcome> {
	const toolCallId = `t04-${++callId}`;
	const admitted = await api.emit("tool_call", { toolName, toolCallId, input });
	if (isBlocked(admitted)) return { blocked: (admitted as { reason: string }).reason, text: "", input };
	const definition = await builtin(api, cwd, toolName, fault);
	let result: { content: { type: string; text?: string }[]; details?: unknown }, isError = false;
	try { result = await definition.execute(toolCallId, input, undefined, undefined, { cwd }); }
	catch (error) { isError = true; result = { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], details: undefined }; }
	const override = await api.emit("tool_result", { toolName, toolCallId, input, content: result.content, details: result.details, isError }) as
		{ content?: { type: string; text?: string }[]; details?: unknown } | undefined;
	const content = override?.content ?? result.content, details = override && "details" in override ? override.details : result.details;
	const text = content.map((part) => part.text ?? "").join("\n");
	return isError ? { error: text, text: "", input } : { text, details, input };
}
const scanCopies = (): string[] => readdirSync(tmpdir()).filter((name) => name.startsWith("zgw-agent-scan-")).sort();

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T04 H: the registered native tools read source and write outputs, notes and MEMORY through the real admission", async run(m) {
		await withAgent(m.control, async (f) => {
			writeFileSync(join(f.knowledge, "source/a.txt"), "SOURCE_T04");
			ok((await call(f.api, f.knowledge, "read", { path: "source/a.txt" })).text?.includes("SOURCE_T04"));
			deepStrictEqual(await call(f.api, f.knowledge, "write", { path: "outputs/r.txt", content: "OUT_T04" }), { text: "Successfully wrote to " + join(f.knowledge, "outputs/r.txt") });
			strictEqual(readFileSync(join(f.knowledge, "outputs/r.txt"), "utf8"), "OUT_T04");
			ok(!failed(await call(f.api, f.knowledge, "write", { path: "notes/n/today.md", content: "NOTE_T04" })));
			strictEqual(readFileSync(join(f.knowledge, "notes/n/today.md"), "utf8"), "NOTE_T04");
			ok(!failed(await call(f.api, f.knowledge, "edit", { path: "MEMORY.md", edits: [{ oldText: "FIXTURE", newText: "T04" }] })));
			strictEqual(readFileSync(join(f.knowledge, "MEMORY.md"), "utf8"), "MEMORY_T04");
			ok(!failed(await call(f.api, f.knowledge, "edit", { path: "outputs/r.txt", edits: [{ oldText: "OUT", newText: "EDITED" }] })));
			strictEqual(readFileSync(join(f.knowledge, "outputs/r.txt"), "utf8"), "EDITED_T04");
			deepStrictEqual(await call(f.api, f.knowledge, "write", { path: "source/a.txt", content: "BAD" }), { blocked: "agent_source_read_only" });
			strictEqual(readFileSync(join(f.knowledge, "source/a.txt"), "utf8"), "SOURCE_T04");
			// A missing file keeps the native ENOENT report.
			ok((await call(f.api, f.knowledge, "read", { path: "source/none.txt" })).error?.includes("ENOENT"));
			ok((await call(f.api, f.knowledge, "edit", { path: "outputs/none.txt", edits: [{ oldText: "a", newText: "b" }] })).error?.includes("Error code: ENOENT"));
		}, await agentOptions());
	} },
	{ name: "T04 F: a write leaf swapped to an outside symlink after the policy check changes no outside bytes", async run(m) {
		let swap = (): void => undefined;
		const sdk = barrier(await native(), (request) => { if (request.operation === "write") { swap(); swap = () => undefined; } });
		await withAgent(m.control, async (f) => {
			const outside = outsideFile(f.home), leaf = join(f.knowledge, "outputs/w.txt");
			mkdirSync(join(f.knowledge, "outputs"), { recursive: true });
			writeFileSync(leaf, "OLD");
			swap = () => { rmSync(leaf); symlinkSync(outside, leaf); };
			ok(failed(await call(f.api, f.knowledge, "write", { path: "outputs/w.txt", content: "OVERWRITTEN" })));
			strictEqual(readFileSync(outside, "utf8"), SECRET);
		}, await agentOptions("", undefined, sdk));
	} },
	{ name: "T04 F: a write ancestor swapped to an outside folder after the policy check creates nothing outside", async run(m) {
		let swap = (): void => undefined;
		const sdk = barrier(await native(), (request) => { if (request.operation === "write") { swap(); swap = () => undefined; } });
		await withAgent(m.control, async (f) => {
			const outside = join(f.home, "outside-folder"), folder = join(f.knowledge, "outputs/sub");
			mkdirSync(outside);
			mkdirSync(folder, { recursive: true });
			swap = () => { renameSync(folder, `${folder}-moved`); symlinkSync(outside, folder); };
			ok(failed(await call(f.api, f.knowledge, "write", { path: "outputs/sub/w.txt", content: "ESCAPED" })));
			deepStrictEqual(readdirSync(outside), []);
		}, await agentOptions("", undefined, sdk));
	} },
	{ name: "T04 F: a read leaf swapped to a hardlink of an outside file after the policy check returns none of its bytes", async run(m) {
		let swap = (): void => undefined;
		const sdk = barrier(await native(), (request) => { if (request.operation === "read") { swap(); swap = () => undefined; } });
		await withAgent(m.control, async (f) => {
			const outside = outsideFile(f.home), leaf = join(f.knowledge, "source/r.txt");
			writeFileSync(leaf, "PLAIN");
			swap = () => { rmSync(leaf); linkSync(outside, leaf); };
			const outcome = await call(f.api, f.knowledge, "read", { path: "source/r.txt" });
			ok(failed(outcome) && !JSON.stringify(outcome).includes(SECRET));
		}, await agentOptions("", undefined, sdk));
	} },
	{ name: "T04 F: an ordinary read of a hardlinked knowledge file is refused", async run(m) {
		await withAgent(m.control, async (f) => {
			linkSync(outsideFile(f.home), join(f.knowledge, "source/linked.txt"));
			deepStrictEqual(await call(f.api, f.knowledge, "read", { path: "source/linked.txt" }), { error: "not_single_regular_file" });
		}, await agentOptions());
	} },
	{ name: "T04 A: another agent's file behind a symlink is neither admitted nor read by the tool itself", async run(m) {
		await withAgent(m.control, async (f) => {
			const other = join(f.home, "agents/other123/knowledge");
			mkdirSync(other, { recursive: true });
			writeFileSync(join(other, "MEMORY.md"), SECRET);
			symlinkSync(join(other, "MEMORY.md"), join(f.knowledge, "outputs-peer.md"));
			deepStrictEqual(await call(f.api, f.knowledge, "read", { path: "outputs-peer.md" }), { blocked: "agent_path_outside_knowledge" });
			const direct = await f.api.tools.get("read")!.execute("t04-direct", { path: join(f.knowledge, "outputs-peer.md") }, undefined, undefined, { cwd: f.knowledge })
				.then((value) => JSON.stringify(value), (error: unknown) => `error:${String(error)}`);
			ok(direct.startsWith("error:") && !direct.includes(SECRET));
			strictEqual(readFileSync(join(other, "MEMORY.md"), "utf8"), SECRET);
			// A path outside knowledge whose link the policy resolves inside is still refused by the I/O itself.
			writeFileSync(join(f.knowledge, "source/a.txt"), "A");
			symlinkSync(join(f.knowledge, "source/a.txt"), join(f.home, "into-knowledge.txt"));
			const outside = await f.api.tools.get("read")!.execute("t04-outside", { path: join(f.home, "into-knowledge.txt") }, undefined, undefined, { cwd: f.knowledge })
				.then(() => "read", (error: unknown) => error instanceof Error ? error.message : String(error));
			strictEqual(outside, m.control.OUTSIDE_KNOWLEDGE_REASON);
		}, await agentOptions());
	} },
	{ name: "T04 A: a granted apply_patch is admitted only when every target, both ends of a move included, may be written", async run(m) {
		await withAgent(m.control, async (f) => {
			grantApplyPatch(f.api);
			const ok1 = await f.api.emit("tool_call", { toolName: "apply_patch", toolCallId: "p1", input: patch("*** Add File: outputs/a.txt", "+A", "*** Update File: notes/n.md", "*** Move to: outputs/n.md", "@@", "-x", "+y") });
			strictEqual(ok1, undefined);
			deepStrictEqual(await f.api.emit("tool_call", { toolName: "apply_patch", toolCallId: "p2", input: patch("*** Add File: outputs/a.txt", "+A", "*** Delete File: source/b.txt") }),
				{ block: true, reason: "agent_source_read_only" });
			deepStrictEqual(await f.api.emit("tool_call", { toolName: "apply_patch", toolCallId: "p3", input: patch("*** Update File: outputs/a.txt", "*** Move to: ../../escape.txt", "@@", "-A", "+B") }),
				{ block: true, reason: m.control.WRITE_DOTDOT_REASON });
			deepStrictEqual(await f.api.emit("tool_call", { toolName: "apply_patch", toolCallId: "p4", input: patch("  *** Add File: outputs/c.txt", "+C", " *** Add File: .lock", "+X") }),
				{ block: true, reason: "agent_lock_protected" });
			deepStrictEqual(await f.api.emit("tool_call", { toolName: "apply_patch", toolCallId: "p5", input: patch("*** Update File: MEMORY.md", "@@", "-a", "+b") }),
				{ block: true, reason: m.control.MEMORY_PATCH_REASON });
			const refusal = async (input: unknown) => (await f.api.emit("tool_call", { toolName: "apply_patch", toolCallId: `p-${++callId}`, input }) as { reason?: string } | undefined)?.reason;
			for (const input of [{ input: "not a patch" }, { input: "*** Add File: outputs/x.txt\n+x" }, {}, { input: 5 }, patch("*** Add File: outputs/a\0b.txt", "+x")])
				strictEqual(await refusal(input), "agent_patch_invalid");
			const outputs = join(f.knowledge, "outputs");
			mkdirSync(outputs, { recursive: true });
			writeFileSync(join(outputs, "y.txt"), "Y");
			writeFileSync(join(f.knowledge, "source/z.txt"), "Z");
			linkSync(outsideFile(f.home), join(outputs, "hl.txt"));
			symlinkSync(join(outputs, "y.txt"), join(f.knowledge, "source/l.txt"));
			symlinkSync(join(f.knowledge, "source/z.txt"), join(outputs, "l2.txt"));
			symlinkSync(join(outputs, "y.txt"), join(f.knowledge, "rootlink.txt"));
			strictEqual(await refusal(patch("*** Update File: outputs/hl.txt", "@@", "-a", "+b")), "agent_linked_file_read_only");
			strictEqual(await refusal(patch("*** Update File: source/l.txt", "@@", "-Y", "+b")), "agent_source_read_only");
			strictEqual(await refusal(patch("*** Update File: outputs/l2.txt", "@@", "-Z", "+b")), "agent_source_read_only");
			strictEqual(await refusal(patch("*** Update File: rootlink.txt", "@@", "-Y", "+b")), m.control.PATCH_LINK_REASON);
		}, await agentOptions());
	} },
	{ name: "T04 A: MEMORY that grew after the size preview is never written past its cap", async run(m) {
		await withAgent(m.control, async (f) => {
			const memory = join(f.knowledge, "MEMORY.md");
			const input = { path: "MEMORY.md", edits: [{ oldText: "abc", newText: "abcdef" }] };
			const toolCallId = "t04-memory-race";
			strictEqual(await f.api.emit("tool_call", { toolName: "edit", toolCallId, input }), undefined);
			deepStrictEqual(await f.api.emit("tool_call", { toolName: "write", toolCallId: "t04-memory-second", input: { path: "MEMORY.md", content: "z" } }), { block: true, reason: "agent_memory_busy" });
			writeFileSync(memory, "abc 123456");
			const outcome = await f.api.tools.get("edit")!.execute(toolCallId, input, undefined, undefined, { cwd: f.knowledge })
				.then(() => "written", (error: unknown) => error instanceof Error ? error.message : String(error));
			await f.api.emit("tool_result", { toolCallId, isError: outcome !== "written" });
			strictEqual(outcome, m.control.MEMORY_CAP_MESSAGE);
			strictEqual(readFileSync(memory, "utf8"), "abc 123456");
		}, await agentOptions("memory: { maxBytes: 10 }", "abc"));
	} },
	{ name: "T04 A: another session's end never releases the owner's lock and that session's writes stay refused", async run(m) {
		await withAgent(m.control, async (f) => {
			const second = await f.start("session-b");
			ok(second.entries.some((entry) => entry.name === "zgw.agent_warning" && (entry.data as { code?: string }).code === "knowledge_locked"));
			deepStrictEqual(await call(second, f.knowledge, "write", { path: "outputs/b.txt", content: "B" }), { blocked: "agent_knowledge_locked" });
			await second.emit("session_shutdown");
			strictEqual(JSON.parse(readFileSync(join(f.knowledge, ".lock"), "utf8")).sessionId, "session-a");
			ok(!failed(await call(f.api, f.knowledge, "write", { path: "outputs/a.txt", content: "A" })));
			strictEqual(existsSync(join(f.knowledge, "outputs/b.txt")), false);
		}, await agentOptions());
	} },
	{ name: "T04 F: a writer lock taken by another live session after the policy check stops the write at the effect", async run(m) {
		let steal = (): void => undefined;
		const sdk = barrier(await native(), (request) => { if (request.operation === "write") { steal(); steal = () => undefined; } });
		await withAgent(m.control, async (f) => {
			steal = () => writeFileSync(join(f.knowledge, ".lock"), JSON.stringify({ sessionId: "intruder", pid: process.pid }));
			deepStrictEqual(await call(f.api, f.knowledge, "write", { path: "outputs/late.txt", content: "LATE" }), { error: "agent_knowledge_locked" });
			strictEqual(existsSync(join(f.knowledge, "outputs/late.txt")), false);
		}, await agentOptions("", undefined, sdk));
	} },
	{ name: "T04 F: an edit whose file changed after the edit read it is not written back over the change", async run(m) {
		await withAgent(m.control, async (f) => {
			const file = join(f.knowledge, "outputs/e.txt");
			mkdirSync(join(f.knowledge, "outputs"), { recursive: true });
			writeFileSync(file, "alpha");
			const original = m.core.AgentContentFiles.prototype.write;
			m.core.AgentContentFiles.prototype.write = function (input) {
				if (input.segments.at(-1) === "e.txt") writeFileSync(file, "alpha changed elsewhere");
				return original.call(this, input);
			};
			try {
				ok(failed(await call(f.api, f.knowledge, "edit", { path: "outputs/e.txt", edits: [{ oldText: "alpha", newText: "beta" }] })));
			} finally { m.core.AgentContentFiles.prototype.write = original; }
			strictEqual(readFileSync(file, "utf8"), "alpha changed elsewhere");
		}, await agentOptions());
	} },
	{ name: "T04 A: a collaboration peer's apply_patch is refused instead of writing the agent's public outputs", async run(m) {
		await withAgent(m.control, async (f) => {
			grantApplyPatch(f.api);
			const sessionPath = join(f.home, "session-a.jsonl");
			const definitionSha = (f.settings.definition as { sha: string }).sha;
			f.api.rpcHandlers.get("zgw.agent_collaboration_bind")?.({
				identity: { role: "agent", agentId: "fixture", convId: "conv", convEpoch: 1, lifecycleEpoch: 1, sessionPath, durableSessionId: "session-a",
					sessionIncarnation: "incarnation", gatewayGeneration: "generation", inputId: "input", toolCallId: "binding", logicalCallId: "binding", activationId: "activation" },
				binding: { convId: "conv", agentId: "fixture", lifecycleEpoch: 1, inputId: "input", activationId: "activation", sessionPath,
					durableSessionId: "session-a", gatewayGeneration: "generation", definitionSha, ownerInputRevision: 3 },
				requestId: "request", rootId: "root", secret: "c".repeat(64),
			});
			await f.api.emit("input", { text: "peer text", inputId: "input" });
			const admitted = await f.api.emit("tool_call", { toolName: "apply_patch", toolCallId: "peer-patch", input: patch("*** Add File: outputs/p.txt", "+P") });
			deepStrictEqual(admitted, { block: true, reason: "agent_patch_peer_unsupported" });
		}, await agentOptions());
	} },
	{ name: "T04 D06: a definition that changes while its history snapshot is read is not saved over", async run(m) {
		await files(m, (store) => {
			const id = store.create(BASE);
			const before = readFileSync(join(store.root, id, "agent.md"), "utf8");
			const original = m.core.AgentContentFiles.prototype.readWithIdentity;
			m.core.AgentContentFiles.prototype.readWithIdentity = function (parts) {
				if (parts.at(-1) === "agent.md") throw new m.core.AgentContentError("file_changed", 409);
				return original.call(this, parts);
			};
			let refused = false;
			try { store.save(id, BASE.replace("Interviewer", "Changed")); } catch { refused = true; }
			finally { m.core.AgentContentFiles.prototype.readWithIdentity = original; }
			ok(refused);
			strictEqual(readFileSync(join(store.root, id, "agent.md"), "utf8"), before);
		});
	} },
	{ name: "T04 F: a hardlinked MEMORY.md is not injected at session start and is reported", async run(m) {
		await withAgent(m.control, async (f) => {
			const memory = join(f.knowledge, "MEMORY.md");
			rmSync(memory);
			linkSync(outsideFile(f.home), memory);
			const second = await f.start("session-b");
			ok(!promptOf(await second.emit("before_agent_start", promptEvent())).includes(SECRET));
			ok(second.entries.some((entry) => entry.name === "zgw.agent_warning" && (entry.data as { code?: string }).code === "memory_unsafe"));
			// A fault that is not a file-identity refusal stops the session start instead of opening it without its memory.
			const original = m.core.AgentContentFiles.prototype.read;
			m.core.AgentContentFiles.prototype.read = function (parts) {
				if (parts.at(-1) === "MEMORY.md") throw new Error("t04_io_fault");
				return original.call(this, parts);
			};
			try { await rejects(f.start("session-c"), /t04_io_fault/); }
			finally { m.core.AgentContentFiles.prototype.read = original; }
		}, await agentOptions());
	} },
	{ name: "T04 D09: a move never replaces its destination, creates no missing source folder and refuses an entry swapped before the rename", async run(m) {
		await files(m, (store) => {
			const root = store.root;
			mkdirSync(join(root, "a"));
			mkdirSync(join(root, "b"));
			writeFileSync(join(root, "a/x"), "X");
			writeFileSync(join(root, "b/x"), "KEEP");
			using core = new m.core.AgentContentFiles(root);
			const code = (run: () => void) => { try { run(); return "moved"; } catch (error) { return error instanceof m.core.AgentContentError ? `${error.code}:${error.status}` : String(error); } };
			strictEqual(code(() => core.move({ from: ["a", "x"], to: ["b", "x"], kind: "file" })), "file_exists:409");
			deepStrictEqual([readFileSync(join(root, "a/x"), "utf8"), readFileSync(join(root, "b/x"), "utf8")], ["X", "KEEP"]);
			strictEqual(code(() => core.move({ from: ["missing", "x"], to: ["b", "y"], kind: "file" })), "unsafe_path:400");
			strictEqual(existsSync(join(root, "missing")), false);
			// The entry is swapped right after its identity was taken (the next descriptor open is the ancestry re-check).
			const proto = m.core.AgentContentFiles.prototype as unknown as { open(parent: number, name: string, flags: number): number };
			const open = proto.open;
			let leafOpened = false, swapped = false;
			proto.open = function (parent, name, flags) {
				if (leafOpened && !swapped) { swapped = true; renameSync(join(root, "a/x"), join(root, "a/x-original")); writeFileSync(join(root, "a/x"), "SWAPPED"); }
				const fd = open.call(this, parent, name, flags);
				if (name === "x") leafOpened = true;
				return fd;
			};
			try { strictEqual(code(() => core.move({ from: ["a", "x"], to: ["b", "z"], kind: "file" })), "file_changed:409"); }
			finally { proto.open = open; }
			ok(swapped);
			strictEqual(readFileSync(join(root, "a/x-original"), "utf8"), "X");
		});
	} },
	// Bug 600: a move given the identity the caller read refuses an entry that is no longer that file, and moves nothing.
	{ name: "T04 D09: a move with an expected identity refuses a replaced source and moves the one it names", async run(m) {
		await files(m, (store) => {
			const root = store.root;
			mkdirSync(join(root, "a"));
			mkdirSync(join(root, "b"));
			writeFileSync(join(root, "a/x"), "OLD");
			const read = m.core.contentIdentity(lstatSync(join(root, "a/x"), { bigint: true }));
			renameSync(join(root, "a/x"), join(root, "a/x-kept"));
			writeFileSync(join(root, "a/x"), "NEW");
			using core = new m.core.AgentContentFiles(root);
			const code = (run: () => void) => { try { run(); return "moved"; } catch (error) { return error instanceof m.core.AgentContentError ? `${error.code}:${error.status}` : String(error); } };
			strictEqual(code(() => core.move({ from: ["a", "x"], to: ["b", "x"], kind: "file", expected: read })), "file_changed:409");
			deepStrictEqual([readFileSync(join(root, "a/x"), "utf8"), existsSync(join(root, "b/x"))], ["NEW", false]);
			const current = m.core.contentIdentity(lstatSync(join(root, "a/x"), { bigint: true }));
			strictEqual(code(() => core.move({ from: ["a", "x"], to: ["b", "x"], kind: "file", expected: current })), "moved");
			strictEqual(readFileSync(join(root, "b/x"), "utf8"), "NEW");
		});
	} },
	// Todo 30 (fresh-seed survivor): an `unlocked` move takes the source's kernel lock; a free file moves, one a live holder locks is file_busy.
	{ name: "T04 D09: an unlocked move moves a free file and refuses one another descriptor holds locked", async run(m) {
		await files(m, (store) => {
			const root = store.root;
			mkdirSync(join(root, "a"));
			mkdirSync(join(root, "b"));
			writeFileSync(join(root, "a/free"), "F");
			writeFileSync(join(root, "a/held"), "H");
			using core = new m.core.AgentContentFiles(root);
			const code = (run: () => void) => { try { run(); return "moved"; } catch (error) { return error instanceof m.core.AgentContentError ? `${error.code}:${error.status}` : String(error); } };
			strictEqual(code(() => core.move({ from: ["a", "free"], to: ["b", "free"], kind: "file", unlocked: true })), "moved");
			strictEqual(readFileSync(join(root, "b/free"), "utf8"), "F");
			const holder = m.core.lockFile(join(root, "a/held"));
			ok(holder !== null);
			try { strictEqual(code(() => core.move({ from: ["a", "held"], to: ["b", "held"], kind: "file", unlocked: true })), "file_busy:409"); }
			finally { closeSync(holder!); }
			deepStrictEqual([existsSync(join(root, "a/held")), existsSync(join(root, "b/held"))], [true, false]);
		});
	} },
	{ name: "T04 D06: a definition read refuses a hardlinked agent.md and returns none of its bytes", async run(m) {
		await files(m, (store, home) => {
			const id = store.create(BASE);
			const definition = join(store.root, id, "agent.md");
			writeFileSync(join(home, "outside.md"), BASE.replace("Interviewer", "Hijacked"));
			rmSync(definition);
			linkSync(join(home, "outside.md"), definition);
			const read = (() => { try { return store.read(id).fields.name; } catch (error) { return error instanceof Error ? "refused" : "thrown"; } })();
			strictEqual(read, "refused");
			deepStrictEqual(store.list().map((agent) => agent.id), []);
		});
	} },
	{ name: "T04 D06: a save never writes through an agent.md symlink into another agent", async run(m) {
		await files(m, (store) => {
			const a = store.create(BASE), b = store.create(BASE);
			const before = readFileSync(join(store.root, b, "agent.md"), "utf8");
			rmSync(join(store.root, a, "agent.md"));
			symlinkSync(join(store.root, b, "agent.md"), join(store.root, a, "agent.md"));
			let refused = false;
			try { store.save(a, BASE.replace("Interviewer", "Changed")); } catch { refused = true; }
			ok(refused);
			strictEqual(readFileSync(join(store.root, b, "agent.md"), "utf8"), before);
			strictEqual(existsSync(join(store.root, b, "history")), false);
		});
	} },
	{ name: "T04 D06: a clone refuses a hardlinked source file before allocating, and a leaf swapped during the copy is refused", async run(m) {
		await files(m, (store, home) => {
			const id = store.create(BASE);
			const outside = join(home, "outside.txt");
			writeFileSync(outside, SECRET);
			linkSync(outside, join(store.root, id, "knowledge/source/linked.txt"));
			let refused = false;
			try { store.clone(id); } catch { refused = true; }
			ok(refused);
			deepStrictEqual(store.list().map((agent) => agent.id), [id]);
			rmSync(join(store.root, id, "knowledge/source/linked.txt"));
			const leaf = join(store.root, id, "knowledge/source/plain.txt");
			writeFileSync(leaf, "PLAIN");
			const original = m.core.AgentContentFiles.prototype.readWithIdentity;
			m.core.AgentContentFiles.prototype.readWithIdentity = function (parts) {
				if (parts.at(-1) === "plain.txt" && !existsSync(`${leaf}.swapped`)) { writeFileSync(`${leaf}.swapped`, ""); rmSync(leaf); linkSync(outside, leaf); }
				return original.call(this, parts);
			};
			try {
				let swapRefused = false;
				try { store.clone(id); } catch { swapRefused = true; }
				ok(swapRefused);
				for (const agent of readdirSync(store.root).filter((name) => /^[a-f0-9]{8}$/.test(name) && name !== id)) {
					const copied = join(store.root, agent, "knowledge/source/plain.txt");
					ok(!existsSync(copied) || readFileSync(copied, "utf8") !== SECRET);
				}
			} finally { m.core.AgentContentFiles.prototype.readWithIdentity = original; }
		});
	} },
	{ name: "T04 D06: trash and restore move only a real agent folder; a symlinked entry is refused at both ends", async run(m) {
		await files(m, (store) => {
			const a = store.create(BASE), b = store.create(BASE);
			const entry = store.trash(a);
			strictEqual(store.restore(entry), a);
			strictEqual(store.read(a).fields.name, "Interviewer");
			const link = "abcdef12";
			symlinkSync(join(store.root, b), join(store.root, link));
			let refused = false;
			try { store.trash(link); } catch { refused = true; }
			ok(refused);
			strictEqual(store.read(b).fields.name, "Interviewer");
			mkdirSync(join(store.root, ".trash"), { recursive: true });
			const archived = `${link}-2026-01-02T03:04:05.006Z`;
			renameSync(join(store.root, link), join(store.root, ".trash", archived));
			let restoreRefused = false;
			try { store.restore(archived); } catch { restoreRefused = true; }
			ok(restoreRefused);
			strictEqual(existsSync(join(store.root, link)), false);
		});
	} },
	{ name: "T04 H: granted grep, find, glob and ls search the knowledge folder and show knowledge paths; no copy outlives the call", async run(m) {
		await withAgent(m.control, async (f) => {
			grantBuiltins(f.api, SCANS);
			const before = scanCopies();
			writeFileSync(join(f.knowledge, "source/a.txt"), "NEEDLE_T04 source");
			writeFileSync(join(f.knowledge, "notes/n.md"), "NEEDLE_T04 note");
			writeFileSync(join(f.knowledge, ".gitignore"), "ignored.txt\n");
			writeFileSync(join(f.knowledge, "source/ignored.txt"), "NEEDLE_T04 ignored");
			const all = await scan(f.api, f.knowledge, "grep", { pattern: "NEEDLE_T04" });
			ok(all.text?.includes("source/a.txt\n1: NEEDLE_T04 source") && all.text.includes("notes/n.md\n1: NEEDLE_T04 note"), all.text);
			ok(!all.text.includes("ignored") && !all.text.includes("zgw-agent-scan") && !all.text.includes(".."), all.text);
			deepStrictEqual((all.details as { paths: string[] }).paths, [f.knowledge]);
			strictEqual("path" in all.input, false);
			const one = await scan(f.api, f.knowledge, "grep", { pattern: "NEEDLE_T04", path: "source/a.txt" });
			ok(one.text?.includes("NEEDLE_T04 source") && !one.text.includes("note"), one.text);
			strictEqual(one.input.path, "source/a.txt");
			const lines = await scan(f.api, f.knowledge, "grep", { pattern: "NEEDLE_T04", path: "source/a.txt:L1-L1" });
			ok(lines.text?.includes("NEEDLE_T04 source"), lines.text);
			const both = await scan(f.api, f.knowledge, "grep", { pattern: "NEEDLE_T04", path: ["source", "notes"] });
			ok(both.text?.includes("source/a.txt") && both.text.includes("notes/n.md") && !both.text.includes("ignored"), both.text);
			// The ignore file of a folder above the named one keeps its bytes in the copy.
			deepStrictEqual((await scan(f.api, f.knowledge, "glob", { pattern: "*.txt", path: "source" })).text?.split("\n"), ["a.txt"]);
			deepStrictEqual(both.input.path, ["source", "notes"]);
			const missing = await scan(f.api, f.knowledge, "grep", { pattern: "NEEDLE_T04", path: "source/none.txt" });
			strictEqual(missing.error, `Path not found: ${join(f.knowledge, "source/none.txt")}`);
			const found = await scan(f.api, f.knowledge, "find", { pattern: "*.md" });
			ok(found.text?.split("\n").includes("notes/n.md") && found.text.split("\n").includes("MEMORY.md"), found.text);
			const globbed = await scan(f.api, f.knowledge, "glob", { pattern: "source/*.txt" });
			deepStrictEqual(globbed.text?.split("\n"), ["source/a.txt"]);
			const listed = await scan(f.api, f.knowledge, "ls", {});
			for (const entry of ["source/", "notes/", "MEMORY.md", ".gitignore"]) ok(listed.text?.split("\n").includes(entry), listed.text);
			deepStrictEqual((await scan(f.api, f.knowledge, "ls", { path: "" })).text?.split("\n"), listed.text?.split("\n"));
			strictEqual((await scan(f.api, f.knowledge, "grep", { pattern: "x", path: "" })).blocked, "agent_path_required");
			const inside = await scan(f.api, f.knowledge, "ls", { path: "source" });
			deepStrictEqual(inside.text?.split("\n"), ["a.txt", "ignored.txt"]);
			strictEqual((await scan(f.api, f.knowledge, "ls", { path: "source/missing" })).error, `Path not found: ${join(f.knowledge, "source/missing")}`);
			deepStrictEqual(scanCopies(), before);
		}, await agentOptions());
	} },
	{ name: "T04 F: grep over a folder holding a hardlink of an outside file returns none of its bytes and reports the skip", async run(m) {
		await withAgent(m.control, async (f) => {
			grantBuiltins(f.api, SCANS);
			linkSync(outsideFile(f.home), join(f.knowledge, "source/linked.txt"));
			writeFileSync(join(f.knowledge, "source/plain.txt"), `PLAIN ${SECRET.slice(0, 6)}`);
			const outcome = await scan(f.api, f.knowledge, "grep", { pattern: SECRET.slice(0, 6) });
			ok(!JSON.stringify(outcome).includes(SECRET), JSON.stringify(outcome));
			ok(outcome.text?.includes("source/plain.txt") && outcome.text.includes(m.control.SCAN_SKIPPED_NOTE), outcome.text);
		}, await agentOptions());
	} },
	{ name: "T04 F: a scan naming a hardlinked, linked or special file is refused before any read", async run(m) {
		await withAgent(m.control, async (f) => {
			grantBuiltins(f.api, SCANS);
			linkSync(outsideFile(f.home), join(f.knowledge, "source/linked.txt"));
			const outcome = await scan(f.api, f.knowledge, "grep", { pattern: "SECRET", path: "source/linked.txt" });
			deepStrictEqual(outcome.blocked, "not_single_regular_file");
			for (const tool of ["find", "ls"] as const) deepStrictEqual((await scan(f.api, f.knowledge, tool, { pattern: "*", path: "source/linked.txt" })).blocked, "not_single_regular_file");
			symlinkSync(join(f.knowledge, "notes"), join(f.knowledge, "source/notes-link"));
			const loop = `unsafe_path (errno ${constants.errno.ELOOP})`;
			for (const tool of SCANS) deepStrictEqual((await scan(f.api, f.knowledge, tool, { pattern: "*", path: "source/notes-link" })).blocked, loop);
			for (const tool of SCANS) deepStrictEqual((await scan(f.api, f.knowledge, tool, { pattern: "*", path: "source/notes-link/daily" })).blocked, loop);
			for (const tool of SCANS) deepStrictEqual((await scan(f.api, f.knowledge, tool, { pattern: "*", path: "../" })).blocked, m.control.OUTSIDE_KNOWLEDGE_REASON);
			deepStrictEqual((await scan(f.api, f.knowledge, "grep", { pattern: "*", path: ["source", 5] })).blocked, "agent_path_required");
		}, await agentOptions());
	} },
	{ name: "T04 F: a grep target swapped to a hardlink of an outside file after the policy check returns none of its bytes", async run(m) {
		await withAgent(m.control, async (f) => {
			grantBuiltins(f.api, SCANS);
			const outside = outsideFile(f.home), leaf = join(f.knowledge, "source/r.txt");
			writeFileSync(leaf, "PLAIN SECRET_T04");
			let swapped = false;
			const swap = () => { if (swapped) return; swapped = true; rmSync(leaf); linkSync(outside, leaf); };
			const named = await scan(f.api, f.knowledge, "grep", { pattern: "SECRET_T04", path: "source/r.txt" }, swap);
			ok(swapped && !JSON.stringify(named).includes(SECRET), JSON.stringify(named));
			rmSync(leaf);
			writeFileSync(leaf, "PLAIN SECRET_T04");
			swapped = false;
			const folder = await scan(f.api, f.knowledge, "grep", { pattern: "SECRET_T04", path: "source" }, swap);
			ok(swapped && !JSON.stringify(folder).includes(SECRET), JSON.stringify(folder));
		}, await agentOptions());
	} },
	{ name: "T04 A: a listed folder swapped to a link into another agent after the policy check shows none of that agent's names", async run(m) {
		await withAgent(m.control, async (f) => {
			grantBuiltins(f.api, SCANS);
			const other = join(f.home, "agents/other123/knowledge");
			mkdirSync(other, { recursive: true });
			writeFileSync(join(other, "OTHER_AGENT_PRIVATE.md"), "x");
			const folder = join(f.knowledge, "outputs/sub");
			for (const tool of ["ls", "find", "glob"] as const) {
				mkdirSync(folder, { recursive: true });
				writeFileSync(join(folder, "mine.md"), "m");
				let swapped = false;
				const swap = () => { if (swapped) return; swapped = true; renameSync(folder, `${folder}-moved`); symlinkSync(other, folder); };
				const outcome = await scan(f.api, f.knowledge, tool, { pattern: "*.md", path: "outputs/sub" }, swap);
				ok(swapped && !JSON.stringify(outcome).includes("OTHER_AGENT_PRIVATE"), `${tool}: ${JSON.stringify(outcome)}`);
				ok(outcome.text?.includes("mine.md"), `${tool}: ${JSON.stringify(outcome)}`);
				rmSync(folder);
				rmSync(`${folder}-moved`, { recursive: true });
			}
			// A link inside a searched folder is never entered.
			symlinkSync(other, join(f.knowledge, "notes/peer"));
			for (const tool of SCANS) ok(!JSON.stringify(await scan(f.api, f.knowledge, tool, { pattern: "*" })).includes("OTHER_AGENT_PRIVATE"), tool);
			ok(!JSON.stringify(await scan(f.api, f.knowledge, "grep", { pattern: "x", path: "notes" })).includes("OTHER_AGENT_PRIVATE"));
		}, await agentOptions());
	} },
	{ name: "T04 F: a scan copy is admitted only to the scan tools for reading and is removed when the call never reports back", async run(m) {
		await withAgent(m.control, async (f) => {
			grantBuiltins(f.api, SCANS);
			const input: Record<string, unknown> = { pattern: "x", path: "notes" };
			strictEqual(await f.api.emit("tool_call", { toolName: "grep", toolCallId: "t04-orphan", input }), undefined);
			const copy = input.path;
			ok(typeof copy === "string" && copy !== "notes" && existsSync(copy), String(copy));
			const canonicalPath = realpathSync(copy as string);
			const check = (operation: string, toolName?: string) => f.api.policy!.check({ operation, canonicalPath, ...(toolName ? { toolName } : {}) } as never).allow;
			deepStrictEqual([check("enumerate", "grep"), check("read", "find"), check("enumerate", "ls"), check("write", "grep"), check("read", "read"), check("enumerate")],
				[true, true, true, false, false, false]);
			await f.api.emit("agent_end");
			strictEqual(existsSync(copy as string), false);
			strictEqual(input.path, "notes");
			strictEqual(check("enumerate", "grep"), false);
		}, await agentOptions());
	} },
	// Bug 600: a named path whose folder on the way is missing or a file copies nothing, not a same-named entry from the folder above.
	{ name: "T04 F: a scan path through a missing folder or a file is left out and never copies a same-named entry above it", async run(m) {
		await withAgent(m.control, async (f) => {
			const agents = dirname(dirname(f.knowledge));
			writeFileSync(join(f.knowledge, "source/a.txt"), "AAAA");
			for (const bytes of [true, false]) {
				for (const path of ["source/missing/a.txt", "source/a.txt/a.txt"]) {
					const into = join(f.home, `copy-${++callId}`);
					const result = m.control.scanCopy({ agents, knowledge: f.knowledge, into, paths: [join(f.knowledge, path)], bytes, limits: { bytes: 1000, entries: 1000 } });
					strictEqual(result.skipped, 0, path);
					deepStrictEqual(readdirSync(join(into, "source")), [], `${path}: nothing from the folder above`);
				}
			}
		});
	} },
	{ name: "T04 F: a scan copy over its entry or byte budget is refused and leaves nothing; copies keep only checked bytes", async run(m) {
		await withAgent(m.control, async (f) => {
			const agents = dirname(dirname(f.knowledge));
			writeFileSync(join(f.knowledge, "source/a.txt"), "AAAA");
			writeFileSync(join(f.knowledge, "source/b.txt"), "BBBB");
			linkSync(outsideFile(f.home), join(f.knowledge, "source/h.txt"));
			symlinkSync(join(f.knowledge, "notes"), join(f.knowledge, "source/l"));
			const copy = (paths: string[], bytes: boolean, limits = { bytes: 1000, entries: 1000 }) => {
				const into = join(f.home, `copy-${++callId}`);
				try { return { skipped: m.control.scanCopy({ agents, knowledge: f.knowledge, into, paths, bytes, limits }).skipped, into }; }
				catch (error) { return { error: error instanceof Error ? error.message : String(error), into }; }
			};
			const full = copy([join(f.knowledge, "source")], true);
			strictEqual(full.skipped, 2);
			deepStrictEqual(readdirSync(join(full.into, "source")).sort(), ["a.txt", "b.txt"]);
			strictEqual(readFileSync(join(full.into, "source/a.txt"), "utf8"), "AAAA");
			const names = copy([join(f.knowledge, "source")], false);
			strictEqual(readFileSync(join(names.into, "source/b.txt"), "utf8"), "");
			const atBytes = copy([join(f.knowledge, "source")], true, { bytes: 8, entries: 1000 });
			strictEqual(atBytes.skipped, 2);
			deepStrictEqual(copy([join(f.knowledge, "source")], true, { bytes: 7, entries: 1000 }), { error: m.control.SCAN_TOO_LARGE_REASON, into: join(f.home, `copy-${callId}`) });
			strictEqual(copy([join(f.knowledge, "source")], true, { bytes: 1000, entries: 3 }).skipped, 2);
			strictEqual(copy([join(f.knowledge, "source")], true, { bytes: 1000, entries: 2 }).error, m.control.SCAN_TOO_LARGE_REASON);
			// Two named paths that overlap copy each entry once.
			const overlap = copy([f.knowledge, join(f.knowledge, "source"), join(f.knowledge, "source/a.txt")], true);
			strictEqual(overlap.skipped, 2, JSON.stringify(overlap));
			strictEqual(readFileSync(join(overlap.into, "MEMORY.md"), "utf8"), "MEMORY_FIXTURE");
			strictEqual(copy([join(f.knowledge, "source/missing/x")], true).skipped, 0);
			strictEqual(copy([f.home], true).error, "invalid_path");
			// A folder named after a file inside it is still copied whole.
			const reversed = copy([join(f.knowledge, "source/a.txt"), join(f.knowledge, "source")], true);
			deepStrictEqual([reversed.skipped, readdirSync(join(reversed.into, "source")).sort()], [2, ["a.txt", "b.txt"]]);
		}, await agentOptions());
	} },
	{ name: "T04 D09: a folder listing names each entry by its own descriptor and never follows a link", async run(m) {
		await files(m, (_store, home) => {
			const root = join(home, "list");
			mkdirSync(join(root, "d/sub"), { recursive: true });
			writeFileSync(join(root, "d/f.txt"), "12345");
			writeFileSync(join(home, "outside.txt"), "o");
			linkSync(join(home, "outside.txt"), join(root, "d/h.txt"));
			symlinkSync(join(home, "outside.txt"), join(root, "d/l.txt"));
			using core = new m.core.AgentContentFiles(root);
			deepStrictEqual(core.list(["d"]).map((entry) => [entry.name, entry.kind, Number(entry.nlink), Number(entry.size)]),
				[["f.txt", "file", 1, 5], ["h.txt", "file", 2, 1], ["l.txt", "link", 0, 0], ["sub", "directory", Number(core.list(["d"])[3]!.nlink), Number(core.list(["d"])[3]!.size)]]);
			deepStrictEqual(core.list(["d"]).map((entry) => entry.name), ["f.txt", "h.txt", "l.txt", "sub"]);
			deepStrictEqual(core.list([]).map((entry) => entry.name), ["d"]);
			const code = (run: () => unknown) => { try { run(); return "listed"; } catch (error) { return error instanceof m.core.AgentContentError ? error.code : String(error); } };
			symlinkSync(join(root, "d"), join(root, "dl"));
			strictEqual(code(() => core.list(["dl"])), "unsafe_path");
			strictEqual(code(() => core.list(["d", "f.txt"])), "unsafe_path");
			strictEqual(code(() => core.list(["missing"])), "unsafe_path");
			strictEqual(existsSync(join(root, "missing")), false);
		});
	} },
	{ name: "T04 D08: owner upload, download, delete and restore keep the bytes; a hardlinked file is neither downloaded nor moved", async run(m) {
		const modules = await m.api();
		await apiFixture(modules, async ({ api, home, files: store, events }) => {
			const created = await api.handle(request("", "POST", { source: BASE }), true);
			const id = (await created.json() as { id: string }).id;
			strictEqual((await api.handle(upload(id, "ref.txt", "UPLOADED_T04"), true)).status, 201);
			strictEqual(await (await api.handle(download(id, "source/ref.txt"), true)).text(), "UPLOADED_T04");
			const removed = await api.handle(removeFile(id, "source/ref.txt"), true);
			strictEqual(removed.status, 200);
			const entry = (await removed.json() as { entry: string }).entry;
			const restored = await api.handle(request(`/${id}/files/trash/${encodeURIComponent(entry)}/restore`, "POST"), true);
			deepStrictEqual(await restored.json(), { path: "source/ref.txt" });
			strictEqual(readFileSync(join(store.root, id, "knowledge/source/ref.txt"), "utf8"), "UPLOADED_T04");
			mkdirSync(join(store.root, id, "knowledge/outputs"), { recursive: true });
			const outside = join(home, "outside.txt");
			writeFileSync(outside, SECRET);
			linkSync(outside, join(store.root, id, "knowledge/outputs/linked.txt"));
			const leaked = await api.handle(download(id, "outputs/linked.txt"), true);
			strictEqual(leaked.status, 400);
			ok(!(await leaked.text()).includes(SECRET));
			strictEqual((await api.handle(removeFile(id, "outputs/linked.txt"), true)).status, 400);
			ok(existsSync(join(store.root, id, "knowledge/outputs/linked.txt")));
			// The download keeps its own refusals ahead of the descriptor read; delete and restore announce the change.
			writeFileSync(join(store.root, id, "knowledge/other.txt"), "OTHER");
			const refusal = async (path: string) => { const response = await api.handle(download(id, path), true); return [response.status, await response.json()]; };
			deepStrictEqual(await refusal("other.txt"), [400, { error: "file_not_readable" }]);
			deepStrictEqual(await refusal("outputs"), [400, { error: "not_a_file" }]);
			deepStrictEqual(await refusal("source/none.txt"), [404, { error: "file_not_found" }]);
			const updates = () => events.filter((event) => JSON.stringify(event).includes("agent.updated")).length;
			const before = updates();
			const again = await api.handle(removeFile(id, "source/ref.txt"), true);
			strictEqual(again.status, 200);
			strictEqual(updates(), before + 1);
			const back = await api.handle(request(`/${id}/files/trash/${encodeURIComponent((await again.json() as { entry: string }).entry)}/restore`, "POST"), true);
			deepStrictEqual([back.status, updates()], [200, before + 2]);
		});
	} },
];

async function files(m: Modules, run: (store: InstanceType<typeof Files.AgentFileStore>, home: string) => void): Promise<void> {
	const { mkdtempSync, realpathSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t04-files-")));
	try { run(new m.files.AgentFileStore({ ZIGMINI_HOME: home }), home); }
	finally { rmSync(home, { recursive: true, force: true }); }
}
