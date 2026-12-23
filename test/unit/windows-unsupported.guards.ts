import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as CliMain from "../../src/cli/main.ts";
import type * as Launchd from "../../src/cli/launchd.ts";
import type * as Enroll from "../../src/enroll.ts";
import type * as Trash from "../../src/housekeeping/trash.ts";
import type * as Platform from "../../src/runtime/platform.ts";
import type * as Paths from "../../src/runtime/paths.ts";
import type * as ScheduleApi from "../../src/schedule/api.ts";
import type * as ScriptRunner from "../../src/schedule/script-runner.ts";
import type * as UpdateRequest from "../../src/update/request.ts";
import type * as VoiceInstall from "../../src/voice/install.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700: every feature the Windows version leaves out answers with its unsupportedFeature() sentence before it
// touches the system. Each Windows guard has a Mac pin next to it, so the old path still runs there.
//
// No guard starts the CLI with one of these commands (incident of 2026-12-23): launchd names a job by its label, not by HOME, so
// `start` from a test home took the installed gateway and bridge down while the refusal was still missing. A mutant is that
// case again. The refusals run in this process with injected dependencies; a child only ever answers --version and --help.

export interface Modules {
	readonly cli: typeof CliMain;
	readonly launchd: typeof Launchd;
	readonly enroll: typeof Enroll;
	readonly trash: typeof Trash;
	readonly platform: typeof Platform;
	readonly paths: typeof Paths;
	readonly scheduleApi: typeof ScheduleApi;
	readonly scriptRunner: typeof ScriptRunner;
	readonly updateRequest: typeof UpdateRequest;
	readonly voiceInstall: typeof VoiceInstall;
	readonly src: string;
	readonly root: string;
}

export const load = async (src: string, root: string): Promise<Modules> => ({
	cli: await import(join(src, "cli/main.ts")),
	launchd: await import(join(src, "cli/launchd.ts")),
	enroll: await import(join(src, "enroll.ts")),
	trash: await import(join(src, "housekeeping/trash.ts")),
	platform: await import(join(src, "runtime/platform.ts")),
	paths: await import(join(src, "runtime/paths.ts")),
	scheduleApi: await import(join(src, "schedule/api.ts")),
	scriptRunner: await import(join(src, "schedule/script-runner.ts")),
	updateRequest: await import(join(src, "update/request.ts")),
	voiceInstall: await import(join(src, "voice/install.ts")),
	src,
	root,
});

const PRELOAD = join(import.meta.dir, "../fixtures/win-platform-preload.ts");
/** Bounds one child; the verdict is the child's own exit, never a fixed wait. */
const CHILD_LIMIT_MS = 30_000;

/** The two flags that touch no service; the type keeps every command out of a child. Its PATH holds no program. */
async function informational(m: Modules, dir: string, flag: "--version" | "--help"): Promise<{ readonly code: number | null; readonly out: string }> {
	const proc = Bun.spawn([process.execPath, "--preload", PRELOAD, join(m.src, "cli/main.ts"), flag], { cwd: m.root, stdout: "pipe", stderr: "ignore",
		env: { HOME: dir, PATH: dir, ZIGMINI_HOME: join(dir, "zigmini"), ZIGMINI_LAUNCHD_PREFIX: "test.zigmini.windows-unsupported", LANG: "en_US.UTF-8", TMPDIR: dir } });
	const timer = setTimeout(() => proc.kill("SIGKILL"), CHILD_LIMIT_MS);
	try {
		const out = await new Response(proc.stdout).text();
		return { code: await proc.exited, out };
	} finally { clearTimeout(timer); }
}

async function withDir<T>(run: (dir: string) => Promise<T> | T): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-win-unsup-"));
	try {
		return await run(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const REFUSED_COMMANDS: readonly (readonly [readonly string[], Platform.PlatformFeature])[] = [
	[["start"], "services"], [["stop"], "services"], [["stop", "--uninstall"], "services"], [["restart"], "services"], [["restart", "gateway"], "services"],
	[["status"], "services"], [["update"], "update"], [["_update-helper"], "update"], [["_update-handoff"], "update"], [["migrate"], "migrate"],
	[["migrate-run"], "migrate"], [["doctor"], "doctor"], [["doctor", "--fix"], "doctor"], [["rotate-main"], "rotate"], [["_rotate-main-run"], "rotate"],
	[["heavy", "test", "--", "true"], "heavy"], [["pair"], "phone"],
];

/** Every system call of the fake deps throws, so a guard that lets a call through fails with the call's name. */
function systemFree(): { deps: Launchd.LaunchdDeps; err: string[]; out: string[] } {
	const err: string[] = [];
	const out: string[] = [];
	const reached = (name: string) => () => { throw new Error(`reached:${name}`); };
	return {
		err, out,
		deps: {
			launchctl: reached("launchctl"), readAgent: reached("readAgent"), readText: () => null, writeText: reached("writeText"), remove: reached("remove"),
			mkdir: reached("mkdir"), health: reached("health"), alive: reached("alive"), children: reached("children"), command: reached("command"),
			signal: reached("signal"), sleep: reached("sleep"), now: () => 0, out: (text) => { out.push(text); }, err: (text) => { err.push(text); },
		},
	};
}

function context(m: Modules, dir: string, lang = "en_US.UTF-8"): Launchd.LaunchdContext {
	const env = { HOME: dir, ZIGMINI_HOME: join(dir, "zigmini"), LANG: lang };
	return { packageRoot: m.root, bunPath: process.execPath, paths: m.paths.runtimePaths(env), env, userHome: dir, uid: 501 };
}

type Entry = (m: Modules, deps: Launchd.LaunchdDeps, ctx: Launchd.LaunchdContext, platform: string) => Promise<number | string | null>;
const LAUNCHD_ENTRIES: readonly (readonly [string, Entry])[] = [
	["start", (m, deps, ctx, platform) => m.launchd.startCommand(deps, ctx, platform)],
	["stop", (m, deps, ctx, platform) => m.launchd.stopCommand(deps, ctx, false, platform)],
	["stop --uninstall", (m, deps, ctx, platform) => m.launchd.stopCommand(deps, ctx, true, platform)],
	["restart", (m, deps, ctx, platform) => m.launchd.restartCommand(deps, ctx, undefined, platform)],
	["status", (m, deps, ctx, platform) => m.launchd.statusCommand(deps, ctx, platform)],
	["restarter job", (m, deps, ctx, platform) => m.launchd.restartGatewayJob(deps, ctx, platform)],
	["update helper job", (m, deps, ctx, platform) => m.launchd.launchUpdater(deps, ctx, platform)],
	["gateway restart job", (m, deps, ctx, platform) => m.launchd.launchGatewayRestart(deps, ctx, platform)],
];

const DAILY = { kind: "daily", time: "09:00" };

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "windows-cli-refuses-each-left-out-command-in-the-saved-language-before-the-system-is-built",
		run: (m) => withDir(async (dir) => {
			for (const [lang, key] of [["en_US.UTF-8", "en"], ["ko_KR.UTF-8", "ko"]] as const) {
				for (const [argv, feature] of REFUSED_COMMANDS) {
					const err: string[] = [];
					const code = await m.cli.runEntry([...argv], async () => { throw new Error("reached:system"); },
						{ HOME: dir, ZIGMINI_HOME: join(dir, "zigmini"), LANG: lang }, (text) => { err.push(text); }, "win32");
					deepStrictEqual({ argv, code, err }, { argv, code: 2, err: [`${m.platform.unsupportedFeature(feature, "win32")![key]}\n`] });
				}
			}
			deepStrictEqual(readdirSync(dir), []);
		}),
	},
	{
		name: "a-command-that-runs-here-goes-on-with-its-arguments-and-no-refusal",
		run: async (m) => {
			const enter = async (argv: readonly string[], platform: string) => {
				const seen: unknown[] = [];
				const code = await m.cli.runEntry([...argv], async (given) => { seen.push(given); }, {}, (text) => { seen.push(text); }, platform);
				deepStrictEqual({ argv, platform, code, seen }, { argv, platform, code: null, seen: [argv] });
			};
			for (const [argv] of REFUSED_COMMANDS) await enter(argv, "darwin");
			for (const argv of [["setup", "--lang", "ko"], ["scan"], ["consent"], ["--version"], []]) await enter(argv, "win32");
		},
	},
	{
		name: "windows-cli-keeps-version-and-help",
		run: (m) => withDir(async (dir) => {
			deepStrictEqual(await informational(m, dir, "--version"), { code: 0, out: `${m.cli.packageVersion(m.root)}\n` });
			deepStrictEqual(await informational(m, dir, "--help"), { code: 0, out: m.cli.HELP });
		}),
	},
	{
		name: "mac-cli-refuses-no-command",
		run: (m) => {
			for (const [[command]] of REFUSED_COMMANDS) strictEqual(m.cli.unsupportedCommand(command, "darwin"), null, String(command));
			for (const command of ["setup", "scan", "consent", "rules", "security", "--version", "--help", undefined, "constructor"]) {
				strictEqual(m.cli.unsupportedCommand(command, "win32"), null, String(command));
			}
		},
	},
	{
		name: "windows-launchd-entry-points-answer-before-any-system-call",
		run: (m) => withDir(async (dir) => {
			const sentence = m.platform.unsupportedFeature("services", "win32")!;
			for (const [name, entry] of LAUNCHD_ENTRIES) {
				for (const [lang, text] of [["en_US.UTF-8", sentence.en], ["ko_KR.UTF-8", sentence.ko]] as const) {
					const fake = systemFree();
					const answer = await entry(m, fake.deps, context(m, dir, lang), "win32");
					// Commands print the sentence and exit 2; the gateway's one-shot jobs return it as their error text.
					if (typeof answer === "number") deepStrictEqual({ name, answer, err: fake.err, out: fake.out }, { name, answer: 2, err: [`${text}\n`], out: [] });
					else deepStrictEqual({ name, answer }, { name, answer: text });
				}
			}
		}),
	},
	{
		name: "mac-launchd-entry-points-still-reach-launchd",
		run: (m) => withDir(async (dir) => {
			for (const [name, entry] of LAUNCHD_ENTRIES) {
				await rejects(Promise.resolve().then(() => entry(m, systemFree().deps, context(m, dir), "darwin")), /^Error: reached:(readAgent|launchctl)$/, name);
			}
		}),
	},
	{
		name: "windows-system-deps-start-no-program",
		run: (m) => withDir((dir) => {
			const deps = m.launchd.systemDeps("win32", (command) => { throw new Error(`reached:${command[0]}`); });
			const file = join(dir, "agent.plist");
			writeFileSync(file, "a plist");
			const printed = deps.launchctl(["print", "job"]);
			const sentence = m.platform.unsupportedFeature("services", "win32")!;
			strictEqual(printed.code, 1);
			ok(printed.stderr === sentence.en || printed.stderr === sentence.ko, printed.stderr);
			deepStrictEqual([deps.readAgent(file), deps.children(7), deps.command(7)], [{ kind: "missing" }, [], null]);
		}),
	},
	{
		name: "mac-system-deps-keep-their-commands",
		run: (m) => withDir((dir) => {
			const ran: string[][] = [];
			const deps = m.launchd.systemDeps("darwin", (command) => {
				ran.push([...command]);
				return { code: 0, stdout: command[0] === "plutil" ? '["bun","main.ts"]' : "42\n", stderr: "" };
			});
			const file = join(dir, "agent.plist");
			writeFileSync(file, "a plist");
			deepStrictEqual([deps.launchctl(["print", "job"]).stdout, deps.readAgent(file), deps.children(7), deps.command(7)],
				["42\n", { kind: "present", args: ["bun", "main.ts"] }, [42], "42"]);
			deepStrictEqual(ran, [["launchctl", "print", "job"], ["plutil", "-extract", "ProgramArguments", "json", "-o", "-", file], ["pgrep", "-P", "7"], ["ps", "-ww", "-o", "command=", "-p", "7"]]);
		}),
	},
	{
		name: "windows-web-update-request-and-consent-are-refused-with-the-update-sentence",
		run: async (m) => {
			const sentence = m.platform.unsupportedFeature("update", "win32")!;
			const deps = new Proxy({}, { get: (_t, key) => { throw new Error(`reached:${String(key)}`); } }) as UpdateRequest.UpdateApiDeps;
			for (const answer of [await m.updateRequest.requestUpdate({}, "web", deps, "win32"), await m.updateRequest.acceptUpdateConsent({}, deps, "win32")]) {
				strictEqual(answer.status, 409);
				const body = answer.body as { ok: boolean; code: string; message: string };
				deepStrictEqual({ ok: body.ok, code: body.code }, { ok: false, code: "not_updatable" });
				ok(body.message === sentence.en || body.message === sentence.ko, body.message);
			}
		},
	},
	{
		name: "mac-web-update-request-still-reads-its-deps",
		run: async (m) => {
			const deps = new Proxy({}, { get: (_t, key) => { throw new Error(`reached:${String(key)}`); } }) as UpdateRequest.UpdateApiDeps;
			await rejects(m.updateRequest.requestUpdate({}, "web", deps, "darwin"), /reached:kind/);
			await rejects(m.updateRequest.acceptUpdateConsent({}, deps, "darwin"), /reached:kind/);
		},
	},
	{
		name: "windows-voice-install-is-refused-before-any-step",
		run: (m) => withDir(async (dir) => {
			const layout = m.voiceInstall.voiceLayout(join(dir, "voice"));
			const deps = new Proxy({}, { get: (_t, key) => { throw new Error(`reached:${String(key)}`); } }) as VoiceInstall.InstallDeps;
			const ctx = { packageRoot: m.root, layout, lock: { version: "0", asset: "a", url: "u", sha256: "0".repeat(64) } };
			const sentence = m.platform.unsupportedFeature("voice", "win32")!;
			await rejects(m.voiceInstall.installVoice(ctx, deps, "win32"), (error: unknown) => error instanceof m.voiceInstall.VoiceInstallError
				&& error.code === "unsupported_platform" && (error.message === sentence.en || error.message === sentence.ko));
			strictEqual(existsSync(layout.root), false);
			await rejects(m.voiceInstall.installVoice(ctx, deps, "darwin"), /reached:progress/);
		}),
	},
	{
		name: "windows-script-schedule-is-refused-and-a-written-instruction-is-not",
		run: (m) => withDir((dir) => {
			const sentence = m.platform.unsupportedFeature("scheduleScript", "win32")!;
			const input = (contentKind: string) => ({ name: "n", rule: DAILY, contentKind, content: "echo hi", cwd: dir });
			const refused = m.scheduleApi.validateScheduleInput(input("script"), 0, "UTC", { omoCwd: dir }, "win32");
			ok(!refused.ok && refused.code === "script_unsupported" && (refused.message === sentence.en || refused.message === sentence.ko), JSON.stringify(refused));
			strictEqual(m.scheduleApi.validateScheduleInput(input("text"), 0, "UTC", { omoCwd: dir }, "win32").ok, true);
			strictEqual(m.scheduleApi.validateScheduleInput(input("script"), 0, "UTC", { omoCwd: dir }, "darwin").ok, true);
		}),
	},
	{
		name: "windows-web-schedule-create-answers-with-the-sentence",
		run: (m) => withDir(async (dir) => {
			const reached = (name: string) => () => { throw new Error(`reached:${name}`); };
			const api = new m.scheduleApi.ScheduledRunsApi({ store: { createScheduledRun: reached("create") }, loop: {}, runContent: reached("run"), owner: () => ({ kind: "web" }),
				publish: reached("publish"), timeZone: "UTC", defaultCwd: dir, clock: () => 0, platform: "win32" } as unknown as ScheduleApi.ScheduledRunsApiDeps);
			const req = new Request("http://127.0.0.1/api/settings/scheduled-runs", { method: "POST", body: JSON.stringify({ name: "n", rule: DAILY, contentKind: "script", content: "echo hi" }) });
			const res = await api.handle(req, new URL(req.url), true);
			const sentence = m.platform.unsupportedFeature("scheduleScript", "win32")!;
			strictEqual(res?.status, 400);
			const body = await res.json() as { error: string; message: string };
			strictEqual(body.error, "script_unsupported");
			ok(body.message === sentence.en || body.message === sentence.ko, body.message);
		}),
	},
	{
		name: "windows-saved-script-schedule-fails-with-the-sentence",
		run: (m) => withDir(async (dir) => {
			const sentence = m.platform.unsupportedFeature("scheduleScript", "win32")!;
			const spawn = () => { throw Object.assign(new Error("spawned"), { code: "SPAWNED" }); };
			const input = (contentKind: "script" | "text") => ({ contentKind, content: "echo hi", cwd: dir, timeoutS: 5, schedule: { id: "s", name: "n", dueAt: "", lastStartedAt: "" } });
			const refused = await m.scriptRunner.runScheduleContent(input("script"), { spawn }, "win32");
			ok(refused.kind === "failed" && (refused.reason === sentence.en || refused.reason === sentence.ko), JSON.stringify(refused));
			deepStrictEqual(await m.scriptRunner.runScheduleContent(input("text"), { spawn }, "win32"), { kind: "output", text: "echo hi" });
			deepStrictEqual(await m.scriptRunner.runScheduleContent(input("script"), { spawn }, "darwin"), { kind: "failed", reason: "script_spawn:SPAWNED" });
		}),
	},
	{
		name: "windows-enroll-token-is-refused-with-the-phone-sentence",
		run: async (m) => {
			const deps = new Proxy({}, { get: (_t, key) => { throw new Error(`reached:${String(key)}`); } }) as Enroll.TokenDeps;
			const sentence = m.platform.unsupportedFeature("phone", "win32")!;
			const res = await m.enroll.createEnrollToken(new Request("http://127.0.0.1/api/enroll/tokens", { method: "POST" }), deps, "win32");
			strictEqual(res.status, 501);
			const body = await res.json() as { error: string; message: string };
			strictEqual(body.error, "unsupported_platform");
			ok(body.message === sentence.en || body.message === sentence.ko, body.message);
			await rejects(m.enroll.createEnrollToken(new Request("http://127.0.0.1/api/enroll/tokens", { method: "POST" }), deps, "darwin"), /reached:accessUrl/);
		},
	},
	{
		name: "windows-default-route-is-unknown-without-running-route",
		run: (m) => {
			strictEqual(m.enroll.defaultRouteInterface("win32", () => { throw new Error("reached:route"); }), null);
			strictEqual(m.enroll.defaultRouteInterface("darwin", () => "   route to: default\n  interface: en7\n"), "en7");
			strictEqual(m.enroll.defaultRouteInterface("darwin", () => ""), null);
		},
	},
	{
		name: "windows-trash-deletes-nothing-and-says-so",
		run: (m) => withDir(async (dir) => {
			const file = join(dir, "backup.sqlite");
			writeFileSync(file, "x");
			// No Trash command: a Mac deletes a db-backup for good, so this is the case where a missed guard would delete.
			const tools = { env: {}, exists: () => false, run: () => { throw new Error("reached:run"); } };
			const sentence = m.platform.unsupportedFeature("trash", "win32")!;
			const refused = await m.trash.moveToTrash(file, "db-backup", tools, "win32");
			ok(!refused.ok && refused.method === "trash" && (refused.error === sentence.en || refused.error === sentence.ko), JSON.stringify(refused));
			strictEqual(existsSync(file), true);
			deepStrictEqual(await m.trash.moveToTrash(file, "db-backup", tools, "darwin"), { ok: true, method: "deleted", why: "no_macos_trash" });
			strictEqual(existsSync(file), false);
		}),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/main.ts", anchor: "export function unsupportedCommand(", lines: 4 },
	{ file: "src/cli/main.ts", anchor: "export async function runEntry(" },
	{ file: "src/cli/launchd.ts", anchor: "function servicesRefusal(", lines: 3 },
	{ file: "src/cli/launchd.ts", anchor: "function refuseOnWindows(", lines: 6 },
	{ file: "src/cli/launchd.ts", anchor: "export function systemDeps(", lines: 4 },
	{ file: "src/update/request.ts", anchor: "function windowsRefusal(", lines: 4 },
	{ file: "src/voice/install.ts", anchor: 'unsupportedFeature("voice", platform)', lines: 2 },
	{ file: "src/schedule/api.ts", anchor: 'unsupportedFeature("scheduleScript", platform)', lines: 2 },
	{ file: "src/schedule/script-runner.ts", anchor: 'unsupportedFeature("scheduleScript", platform)', lines: 2 },
	{ file: "src/enroll.ts", anchor: 'const noPhone = unsupportedFeature("phone", platform)', lines: 2 },
	{ file: "src/enroll.ts", anchor: "export function defaultRouteInterface(", lines: 2 },
	{ file: "src/housekeeping/trash.ts", anchor: 'unsupportedFeature("trash", platform)', lines: 2 },
];
