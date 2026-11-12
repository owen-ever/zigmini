import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Execution from "../../host/omo-bridge/agent-execution.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for 294 todo 6 (confined code execution). The module is a parameter so the mutation run can use a
// mutated copy of host/omo-bridge.
type Modules = typeof Execution;
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/agent-execution.ts", anchor: "export function forcedSandbox(" },
	{ file: "host/omo-bridge/agent-execution.ts", anchor: "export function checkCopyTarget(" },
	{ file: "host/omo-bridge/agent-execution.ts", anchor: "export function sandboxEnv(" },
	{ file: "host/omo-bridge/agent-execution.ts", anchor: "export function sandboxArgs(" },
	{ file: "host/omo-bridge/agent-execution.ts", anchor: "export function authorizedExecuteTool(" },
	{ file: "host/omo-bridge/agent-execution.ts", anchor: "export async function prepareWorkRoot(" },
];

/** Temp roots the guards create; the unit file moves them to the Trash afterwards. */
export const GUARD_TEMPS: string[] = [];
function temp(): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-exec-guard-")));
	GUARD_TEMPS.push(dir);
	return dir;
}
const allow = () => ({ decision: "allow" as const });
const deny = () => ({ decision: "deny" as const, reason: "no_grant" as const });
const result = (text: string) => ({ content: [{ type: "text" as const, text }], details: undefined });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "eval sandbox is always on and never exceeds 64 MiB or 300 s", run: (m) => {
		deepStrictEqual(m.forcedSandbox({ enabled: false, memoryMb: 4096, timeoutSeconds: 3600 }), { enabled: true, memoryMb: 64, timeoutSeconds: 300 });
		deepStrictEqual(m.forcedSandbox(), { enabled: true, memoryMb: 64, timeoutSeconds: 300 });
		deepStrictEqual(m.forcedSandbox({ memoryMb: 16, timeoutSeconds: 5 }), { enabled: true, memoryMb: 16, timeoutSeconds: 5 });
		deepStrictEqual(m.forcedSandbox({ memoryMb: 0, timeoutSeconds: 0 }), { enabled: true, memoryMb: 64, timeoutSeconds: 300 });
		deepStrictEqual(m.forcedSandbox({ memoryMb: -1, timeoutSeconds: -1 }), { enabled: true, memoryMb: 64, timeoutSeconds: 300 });
		deepStrictEqual(m.forcedSandbox({ memoryMb: 1, timeoutSeconds: 1 }), { enabled: true, memoryMb: 1, timeoutSeconds: 1 });
		deepStrictEqual(m.forcedSandbox({ memoryMb: 64, timeoutSeconds: 300 }), { enabled: true, memoryMb: 64, timeoutSeconds: 300 });
	} },
	{ name: "copy targets stay relative to the work root", run: (m) => {
		strictEqual(m.checkCopyTarget("a/b.txt"), "a/b.txt");
		strictEqual(m.checkCopyTarget("note.md"), "note.md");
		for (const bad of ["", "/etc/passwd", "../x", "a/../../x", "a/..", "a\0b", "."]) throws(() => m.checkCopyTarget(bad), /agent_exec_copy_target/);
	} },
	{ name: "the subprocess environment holds only the allowed constants", run: (m) => {
		deepStrictEqual(m.sandboxEnv("/private/tmp/r"), { HOME: "/private/tmp/r", TMPDIR: "/private/tmp/r", PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" });
		strictEqual(Object.keys(m.sandboxEnv("/private/tmp/r")).length, 4);
	} },
	{ name: "sandbox-exec argv binds the profile, root and interpreter", run: (m) => {
		const argv = m.sandboxArgs({ root: "/private/tmp/r", shell: "bash", script: "echo 1" });
		deepStrictEqual(argv, ["/usr/bin/sandbox-exec", "-f", m.SANDBOX_PROFILE, "-D", "WORK_ROOT=/private/tmp/r", "-D", "INTERPRETER=/bin/bash",
			"-D", "INTERPRETER_DIR=/bin", "/bin/bash", "-c", "echo 1"]);
		const ps = m.sandboxArgs({ root: "/private/tmp/r", shell: "powershell", script: "1+1", powershellPath: "/opt/pwsh/pwsh" });
		deepStrictEqual(ps.slice(3), ["-D", "WORK_ROOT=/private/tmp/r", "-D", "INTERPRETER=/opt/pwsh/pwsh", "-D", "INTERPRETER_DIR=/opt/pwsh",
			"/opt/pwsh/pwsh", "-NoProfile", "-NonInteractive", "-Command", "1+1"]);
		throws(() => m.sandboxArgs({ root: "tmp/r", shell: "bash", script: "x" }), /agent_exec_root/);
		throws(() => m.sandboxArgs({ root: "/private/tmp/../r", shell: "bash", script: "x" }), /agent_exec_root/);
		throws(() => m.sandboxArgs({ root: "/private/tmp/r", shell: "powershell", script: "x" }), /agent_exec_powershell_missing/);
	} },
	{ name: "a denied proxy call never reaches the tool", run: async (m) => {
		const calls: string[] = [];
		const run = m.authorizedExecuteTool(async ({ toolName }) => toolName === "read" ? allow() : deny(),
			async (name) => { calls.push(name); return result("ok"); });
		await rejects(run("bash", { command: "id" }), /agent_tool_denied:no_grant/);
		deepStrictEqual(calls, []);
		deepStrictEqual((await run("read", { path: "a" })).content, [{ type: "text", text: "ok" }]);
		deepStrictEqual(calls, ["read"]);
	} },
	{ name: "a hold outcome also blocks the proxy call", run: async (m) => {
		let called = 0;
		const run = m.authorizedExecuteTool(() => ({ decision: "hold", reason: "tool_changed" }), async () => { called++; return result("x"); });
		await rejects(run("read", {}), /agent_tool_denied:tool_changed/);
		strictEqual(called, 0);
	} },
	{ name: "only granted files are copied into the work root", run: async (m) => {
		const src = temp();
		const parent = temp();
		writeFileSync(join(src, "ok.txt"), "approved\n");
		writeFileSync(join(src, "no.txt"), "secret\n");
		const asked: string[] = [];
		const authorize = ({ args }: { args: unknown }) => {
			const path = (args as { path: string }).path;
			asked.push(path);
			return path.endsWith("ok.txt") ? allow() : deny();
		};
		await rejects(m.prepareWorkRoot({ parent, files: [{ source: join(src, "ok.txt"), target: "in/ok.txt" }, { source: join(src, "no.txt"), target: "no.txt" }], authorize }),
			/agent_tool_denied:no_grant/);
		const root = await m.prepareWorkRoot({ parent, files: [{ source: join(src, "ok.txt"), target: "in/deep/ok.txt" }], authorize });
		strictEqual(readFileSync(join(root, "in/deep/ok.txt"), "utf8"), "approved\n");
		strictEqual(existsSync(join(root, "no.txt")), false);
		ok(root.startsWith(`${parent}/`));
		deepStrictEqual(asked.slice(-1), [join(src, "ok.txt")]);
	} },
	{ name: "a failed copy leaves no work root behind", run: async (m) => {
		const parent = temp();
		mkdirSync(join(parent, "keep"));
		await rejects(m.prepareWorkRoot({ parent, files: [{ source: "/nonexistent/zgw-x", target: "x" }], authorize: deny }), /agent_tool_denied/);
		deepStrictEqual(readdirSync(parent), ["keep"]);
	} },
];

export async function load(_src: string, root: string): Promise<Modules> { return import(join(root, "host/omo-bridge/agent-execution.ts")); }
