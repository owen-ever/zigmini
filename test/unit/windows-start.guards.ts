import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type * as FileCore from "../../src/agent/file-core.ts";
import type * as Config from "../../src/config.ts";
import type * as Maintenance from "../../src/maintenance.ts";
import type * as Generations from "../../src/runtime/generations.ts";
import type * as Version from "../../src/version.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700: the gateway, the CLI and the engine extensions must load on Windows, and the path rules they use must
// accept Windows paths there while a Mac keeps its old results. A child with the win32 preload proves the imports; the
// other guards pass the platform in.

export interface Modules {
	readonly fileCore: typeof FileCore;
	readonly config: typeof Config;
	readonly maintenance: typeof Maintenance;
	readonly generations: typeof Generations;
	readonly version: typeof Version;
	readonly root: string;
}

export const load = async (src: string, root: string): Promise<Modules> => ({
	fileCore: await import(join(src, "agent/file-core.ts")),
	config: await import(join(src, "config.ts")),
	maintenance: await import(join(src, "maintenance.ts")),
	generations: await import(join(src, "runtime/generations.ts")),
	version: await import(join(src, "version.ts")),
	root,
});

const PRELOAD = join(import.meta.dir, "../fixtures/win-platform-preload.ts");
/** Bounds one child; the verdict is the child's own exit, never a fixed wait. */
const CHILD_LIMIT_MS = 30_000;

async function windowsChild(root: string, code: string): Promise<{ code: number | null; out: string; err: string }> {
	const proc = Bun.spawn([process.execPath, "--preload", PRELOAD, "-e", code], { cwd: root, stdout: "pipe", stderr: "pipe",
		// test/preload.ts drops the launchd prefix, so it is set here: nothing this child loads can name an installed service.
		env: { ...process.env, ZIGMINI_LAUNCHD_PREFIX: "test.zigmini.windows-start" } });
	const timer = setTimeout(() => proc.kill("SIGKILL"), CHILD_LIMIT_MS);
	try {
		const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
		return { code: await proc.exited, out, err };
	} finally { clearTimeout(timer); }
}

async function blocker(m: Modules, sessionPath: string, platform: string): Promise<string | null> {
	const row = { sessionId: "main-handle", durableSessionId: "main-native", sessionPath, status: "open", kind: "interactive", attachments: 1, context: { zgw_role: "main" } };
	return await m.maintenance.nativeMaintenanceBlocker(async (type) => {
		if (type === "get_protocol_info") return { mode: "multi", capabilities: ["session_kind", "session_context", "durable_session_id"] };
		if (type === "list_sessions") return { sessions: [row] };
		if (type === "extension_request") return { version: 1, status: "ready", reason: null, sessionPath, sessionId: row.durableSessionId };
		if (type === "get_state") return { isStreaming: false, isCompacting: false, isBashRunning: false, pendingMessageCount: 0, retryAttempt: 0, pendingQuestions: [] };
		throw new Error(`unexpected_rpc:${type}`);
	}, new Map([[row.sessionId, sessionPath]]), AbortSignal.timeout(1000), platform);
}

function withoutEnv<T>(names: readonly string[], run: () => T): T {
	const saved = names.map((name) => [name, process.env[name]] as const);
	for (const name of names) delete process.env[name];
	try { return run(); } finally {
		for (const [name, value] of saved) if (value !== undefined) process.env[name] = value;
	}
}

const PLUGIN_INFO = (path: string) => ({ engineVersion: "1.0.0", launch_profile: { core: { extensions: [path] } } });

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "gateway-cli-and-engine-extensions-load-on-windows",
		run: async (m) => {
			const entries = ["src/hub.ts", "src/cli/main.ts", "host/omo-bridge/task-control.ts", "host/omo-bridge/agent-control.ts"];
			const runs = await Promise.all(entries.map((entry) => windowsChild(m.root, `await import(${JSON.stringify(join(m.root, entry))});`)));
			deepStrictEqual(runs.map((run, i) => `${entries[i]} ${run.code}${run.code === 0 ? "" : ` ${run.err.trim().split("\n").slice(-3).join(" | ")}`}`),
				entries.map((entry) => `${entry} 0`));
		},
	},
	{
		name: "agent-files-on-windows-fail-at-first-use-with-the-platform-error",
		run: async (m) => {
			const code = `const { AgentContentFiles, lockFile } = await import(${JSON.stringify(join(m.root, "src/agent/file-core.ts"))});
for (const use of [() => new AgentContentFiles("C:\\\\zigmini\\\\agents"), () => lockFile("C:\\\\zigmini\\\\agent.lock")]) {
	try { use(); console.log("opened"); } catch (error) { console.log(error.code, error.status); }
}`;
			const run = await windowsChild(m.root, code);
			deepStrictEqual({ code: run.code, out: run.out.trim().split("\n") }, { code: 0, out: ["unsupported_filesystem_platform 503", "unsupported_filesystem_platform 503"] }, run.err);
		},
	},
	{
		name: "agent-files-on-a-mac-still-open-their-root",
		run: (m) => {
			const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-win-start-")));
			try {
				writeFileSync(join(root, "a.txt"), "x");
				using files = new m.fileCore.AgentContentFiles(root);
				deepStrictEqual(files.list([]).map((entry) => [entry.name, entry.kind]), [["a.txt", "file"]]);
			} finally { rmSync(root, { recursive: true, force: true }); }
		},
	},
	{
		name: "config-web-folder-is-the-real-path-and-the-cwd-without-home-follows-the-platform",
		run: (m) => withoutEnv(["ZGW_WEB_DIR", "ZGW_OMO_CWD", "HOME"], () => {
			strictEqual(m.config.loadConfig().webDir, join(realpathSync(m.root), "web"));
			strictEqual(m.config.loadConfig("darwin").omoCwd, "/");
			const windows = m.config.loadConfig("win32").omoCwd;
			strictEqual(windows, homedir());
			ok(windows !== "/");
		}),
	},
	{
		name: "the-web-folder-is-found-in-a-folder-with-a-space-and-a-non-english-name",
		run: async (m) => {
			const box = realpathSync(mkdtempSync(join(tmpdir(), "zgw-win-start-")));
			try {
				const root = join(box, "새 폴더");
				cpSync(join(m.root, "src/config.ts"), join(root, "src/config.ts"));
				cpSync(join(m.root, "src/runtime"), join(root, "src/runtime"), { recursive: true });
				const config = await import(join(root, "src/config.ts")) as typeof Config;
				strictEqual(withoutEnv(["ZGW_WEB_DIR"], () => config.loadConfig().webDir), join(root, "web"));
			} finally { rmSync(box, { recursive: true, force: true }); }
		},
	},
	{
		name: "maintenance-accepts-a-windows-session-path-only-on-windows",
		run: async (m) => {
			strictEqual(await blocker(m, "C:\\zigmini\\sessions\\main.jsonl", "win32"), null);
			strictEqual(await blocker(m, "C:\\zigmini\\sessions\\main.jsonl", "darwin"), "native_registry_invalid");
			strictEqual(await blocker(m, "/sessions/main.jsonl", "darwin"), null);
			strictEqual(await blocker(m, "sessions/main.jsonl", "win32"), "native_registry_invalid");
		},
	},
	{
		name: "snapshot-leaves-out-node-modules-with-either-path-rule",
		run: (m) => {
			const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-win-start-")));
			try {
				const pkg = join(home, "pkg");
				mkdirSync(join(pkg, "src/node_modules/dep"), { recursive: true });
				writeFileSync(join(pkg, "package.json"), "{}");
				writeFileSync(join(pkg, "src/a.ts"), "");
				writeFileSync(join(pkg, "src/node_modules/dep/b.ts"), "");
				for (const platform of ["darwin", "win32"]) {
					const { dir } = m.generations.createSnapshot(pkg, join(home, `gens-${platform}`), "0.0.0", platform);
					deepStrictEqual([existsSync(join(dir, "src/a.ts")), existsSync(join(dir, "src/node_modules"))], [true, false], platform);
				}
			} finally { rmSync(home, { recursive: true, force: true }); }
		},
	},
	{
		name: "version-reads-the-install-from-a-windows-plugin-path-only-on-windows",
		run: (m) => {
			const windows = PLUGIN_INFO("C:\\zigmini\\omo\\5.1.79-zgw\\node_modules\\omo-ai\\plugin");
			deepStrictEqual(m.version.omoRuntime(windows, "win32"), { install: "5.1.79-zgw", omo: "5.1.79", engine: "1.0.0" });
			deepStrictEqual(m.version.omoRuntime(windows, "darwin"), { install: null, omo: null, engine: "1.0.0" });
			deepStrictEqual(m.version.omoRuntime(PLUGIN_INFO("/z/omo/5.1.79-zgw/node_modules/omo-ai/plugin"), "darwin"), { install: "5.1.79-zgw", omo: "5.1.79", engine: "1.0.0" });
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/file-core.ts", anchor: "function native()", lines: 3 },
	{ file: "src/config.ts", anchor: "webDir: env(", lines: 1 },
	{ file: "src/config.ts", anchor: "omoCwd: env(", lines: 1 },
	{ file: "src/maintenance.ts", anchor: 'typeof row.sessionPath !== "string"', lines: 2 },
	{ file: "src/runtime/generations.ts", anchor: "cpSync(from,", lines: 1 },
	{ file: "src/version.ts", anchor: "for (const path of extensions)", lines: 7 },
];
