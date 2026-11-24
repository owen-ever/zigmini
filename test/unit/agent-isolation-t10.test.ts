import { afterAll, expect, test } from "bun:test";
import childProcess from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as adapters from "../../host/omo-bridge/agent-tool-adapters.ts";
import * as execution from "../../host/omo-bridge/agent-execution.ts";
import * as control from "../../host/omo-bridge/agent-control.ts";
import * as catalog from "../../src/agent/tool-catalog.ts";
import * as delivery from "../../src/agent/tool-delivery.ts";
import { moveToTrash } from "../../host/omo-bridge/agent-execution.ts";
import { GUARD_ROOTS, GUARDS } from "./agent-isolation-t10.guards.ts";

const roots: string[] = [];
afterAll(async () => { for (const root of [...roots, ...GUARD_ROOTS]) await moveToTrash(root); });
for (const guard of GUARDS) test(guard.name, () => guard.run({ adapters, execution, control, catalog, delivery }));

// The mutation control times the guard module against a fixed ceiling, so the module itself must start no process (its temp roots are
// this file's to remove; under the mutation runner they go with the child's TMPDIR).
test("T10 the guard module starts no process: every guard runs with each process API counting its calls", async () => {
	const started: string[] = [];
	const targets: [Record<string, unknown>, string[]][] = [[Bun as unknown as Record<string, unknown>, ["spawn", "spawnSync"]],
		[childProcess as unknown as Record<string, unknown>, ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]]];
	const saved = targets.flatMap(([owner, names]) => names.map(name => [owner, name, owner[name]] as const));
	for (const [owner, name, real] of saved) owner[name] = (...args: unknown[]) => { started.push(`${name}:${JSON.stringify(args[0])}`); return (real as (...a: unknown[]) => unknown)(...args); };
	try {
		for (const guard of GUARDS) await guard.run({ adapters, execution, control, catalog, delivery });
	} finally {
		for (const [owner, name, real] of saved) owner[name] = real;
	}
	expect(started).toEqual([]);
});

function project() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t10-unit-")));
	roots.push(root);
	const knowledge = join(root, "knowledge"), copy = join(root, "copy");
	for (const dir of [knowledge, copy, join(knowledge, "outputs"), join(knowledge, "source")]) mkdirSync(dir);
	writeFileSync(join(knowledge, "outputs/a.ts"), "export const value = 1;\n");
	writeFileSync(join(knowledge, "source/b.ts"), "export const other = 2;\n");
	let active = true;
	const check = (path: string, write: boolean) => {
		if (!active) throw new Error("revoked");
		if (write && path.includes("/source/")) throw new Error("source_read_only");
	};
	return { root, knowledge, copy, check, revoke: () => { active = false; } };
}

test("T10 admits every changed target before any project file is written", async () => {
	const p = project();
	const snapshot = new adapters.CodeProject({ knowledge: p.knowledge, check: p.check, queue: async (_path, action) => action() });
	snapshot.copy(p.copy);
	writeFileSync(join(p.copy, "outputs/a.ts"), "changed first\n");
	writeFileSync(join(p.copy, "source/b.ts"), "forbidden second\n");
	await expect(snapshot.apply(p.copy, true)).rejects.toThrow("source_read_only");
	expect(readFileSync(join(p.knowledge, "outputs/a.ts"), "utf8")).toBe("export const value = 1;\n");
	expect(readFileSync(join(p.knowledge, "source/b.ts"), "utf8")).toBe("export const other = 2;\n");
});

test("T10 rejects a replaced target with the same bytes before applying changes", async () => {
	const p = project();
	const snapshot = new adapters.CodeProject({ knowledge: p.knowledge, check: p.check, queue: async (_path, action) => action() });
	snapshot.copy(p.copy);
	writeFileSync(join(p.copy, "outputs/a.ts"), "changed\n");
	renameSync(join(p.knowledge, "outputs/a.ts"), join(p.knowledge, "outputs/old.ts"));
	writeFileSync(join(p.knowledge, "outputs/a.ts"), "export const value = 1;\n");
	await expect(snapshot.apply(p.copy, true)).rejects.toThrow("file_changed");
	expect(readFileSync(join(p.knowledge, "outputs/a.ts"), "utf8")).toBe("export const value = 1;\n");
});

test("T10 rechecks authority after execution and never publishes a revoked result", async () => {
	const p = project();
	const snapshot = new adapters.CodeProject({ knowledge: p.knowledge, check: p.check, queue: async (_path, action) => action() });
	snapshot.copy(p.copy);
	writeFileSync(join(p.copy, "outputs/a.ts"), "changed\n");
	p.revoke();
	await expect(snapshot.apply(p.copy, true)).rejects.toThrow("revoked");
	expect(readFileSync(join(p.knowledge, "outputs/a.ts"), "utf8")).toBe("export const value = 1;\n");
});

test("T10 publishes an approved edit using the original descriptor version", async () => {
	const p = project();
	const snapshot = new adapters.CodeProject({ knowledge: p.knowledge, check: p.check, queue: async (_path, action) => action() });
	snapshot.copy(p.copy);
	writeFileSync(join(p.copy, "outputs/a.ts"), "export const renamed = 1;\n");
	expect(await snapshot.apply(p.copy, true)).toEqual(["outputs/a.ts"]);
	expect(readFileSync(join(p.knowledge, "outputs/a.ts"), "utf8")).toBe("export const renamed = 1;\n");
});

test("T10 one-call LSP launches always ask the semantic server and keep the host's other options", () => {
	const server = { command: [], readRoots: [], executables: [] };
	expect(execution.codeInitialization("lsp", { ...server, initialization: { tsserver: { path: "/ts/lib/tsserver.js", useSyntaxServer: "auto" }, other: 1 } }))
		.toEqual({ tsserver: { path: "/ts/lib/tsserver.js", useSyntaxServer: "never" }, other: 1 });
	expect(execution.codeInitialization("lsp", server)).toEqual({ tsserver: { useSyntaxServer: "never" } });
	expect(execution.codeInitialization("ast", { ...server, initialization: { other: 1 } })).toEqual({ other: 1 });
});

test("T10 resolves ast-grep with the real --version probe: only a binary that exits 0 and answers as ast-grep counts", () => {
	const p = project();
	const tool = (dir: string, name: string, answer: string, code = 0) => {
		mkdirSync(dir, { recursive: true });
		const path = join(dir, name);
		writeFileSync(path, `#!/bin/sh\necho "${answer}"\nexit ${code}\n`, { mode: 0o755 });
		return path;
	};
	const home = join(p.root, "home");
	const slug = `${process.platform === "darwin" ? "darwin" : "linux"}-${process.arch === "arm64" ? "arm64" : "x64"}`;
	const override = tool(join(p.root, "override"), "sg", "ast-grep 0.45.0");
	const other = tool(join(p.root, "other"), "sg", "other 1.0");
	const runtime = tool(join(home, ".omo/runtime/ast-grep", slug), "sg", "ast-grep 0.45.0");
	const failing = tool(join(p.root, "failing"), "sg", "ast-grep 0.45.0", 3);
	const cache = tool(join(p.root, "cache"), "ast-grep", "ast-grep 0.45.0");
	expect(execution.astGrepExecutable({ OMO_AST_GREP_SG_PATH: override, OMO_AST_GREP_BIN_DIR: join(p.root, "cache") }, home)).toBe(override);
	expect(execution.astGrepExecutable({ OMO_AST_GREP_SG_PATH: other }, home)).toBe(runtime);
	expect(execution.astGrepExecutable({ OMO_AST_GREP_SG_PATH: failing }, home)).toBe(runtime);
	expect(execution.astGrepExecutable({ OMO_AST_GREP_SG_PATH: "  ", OMO_AST_GREP_BIN_DIR: join(p.root, "cache") }, join(p.root, "nohome"))).toBe(cache);
});

test("T10 maps result object keys like values and withholds outside keys", () => {
	const knowledge = "/agents/a/knowledge", copy = "/private/tmp/zgw-agent-exec-x/project";
	const scoped = adapters.scopeCodeResult({ edit: { changes: {
		[`file://${copy}/outputs/a.ts`]: [{ newText: "renamed" }],
		["file:///etc/hosts"]: [{ newText: "outside" }],
	} }, [`${copy}/outputs/b.ts`]: true }, { knowledge, copy });
	expect(Object.keys(scoped.result.edit.changes)).toEqual([`file://${knowledge}/outputs/a.ts`, `file://${adapters.OUTSIDE_SCOPE}`]);
	expect(Object.keys(scoped.result)).toEqual(["edit", `${knowledge}/outputs/b.ts`]);
	expect(JSON.stringify(scoped.result)).not.toContain("zgw-agent-exec");
	expect(scoped.withheld).toBe(1);
});

test("T10 refuses file mutations from a reader call", async () => {
	const p = project();
	const snapshot = new adapters.CodeProject({ knowledge: p.knowledge, check: p.check, queue: async (_path, action) => action() });
	snapshot.copy(p.copy);
	writeFileSync(join(p.copy, "outputs/a.ts"), "unexpected\n");
	await expect(snapshot.apply(p.copy, false)).rejects.toThrow("agent_code_readonly_changed");
	expect(readFileSync(join(p.knowledge, "outputs/a.ts"), "utf8")).toBe("export const value = 1;\n");
});
