import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import type * as FilesModule from "../../src/runtime/replace-file.ts";
import type * as BaselineModule from "../../src/security/baseline.ts";
import type * as GuardModule from "../../src/security/git-guard.ts";
import type * as TermsModule from "../../src/security/terms.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700: the Windows branches of the security check, driven on a Mac by passing the platform. Every guard also pins
// the Mac result of the same input, so a Mac keeps what it did before.

export interface Modules { readonly baseline: typeof BaselineModule; readonly files: typeof FilesModule; readonly guard: typeof GuardModule; readonly terms: typeof TermsModule }

const WIN = "win32", MAC = "darwin";
// Home folders are built at run time, so this file holds no text the repository check itself would find. "x" is a placeholder
// name the check passes (NON_PERSONAL_HOMES); NAME is one it finds.
const NAME = ["plor", "bin"].join("");
const PROFILE = ["C:", "Users", "x"].join("\\");
const DIRS = [`${PROFILE}\\.zigmini\\git-guard\\hooks`, `${PROFILE}\\.zigmini\\git-guard\\state`];

function withDir(run: (dir: string) => void | Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-win-sec-"));
	return Promise.resolve(run(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

const baselineFile = (): BaselineModule.BaselineFile => ({
	schemaVersion: 1, baselineId: "fixture", revision: 0, terms: ["fixtureterm"], home: "/srv/fixture", user: "fixture",
	allow: [], exportedAt: "2026-01-02T03:04:05.000Z", gatewayVersion: "0.0.0",
});
const source = (path: string): BaselineModule.BaselineFileSource => ({ kind: "baseline", path, explicit: true });

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: isolatedGit(), stdio: ["ignore", "pipe", "pipe"] });
/** A git that reads neither the user's nor the system's config, so no outside core.hooksPath reaches the fixture. */
const isolatedGit = (): NodeJS.ProcessEnv => ({ PATH: process.env.PATH, HOME: process.env.HOME, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });

/** runHook on a commit-msg hook (no scan) of a fresh repository whose own hook holds `body` with `mode`. */
async function originalHook(m: Modules, body: string, mode: number, platform: string): Promise<{ code: number; message: string }> {
	let result = { code: -1, message: "" };
	await withDir(async (dir) => {
		git(dir, "init", "-q");
		const hook = join(dir, ".git", "hooks", "commit-msg");
		writeFileSync(hook, body, { mode });
		result = await m.guard.runHook("commit-msg", ["msg"], "", isolatedGit(), dir, { packageRoot: dir, lang: "en" }, platform);
	});
	return result;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "windows-home-paths-are-found-in-every-form-and-a-mac-finds-what-it-found-before", run: ({ terms }) => {
		const forms = [`C:\\Users\\${NAME}\\a`, `C:/Users/${NAME}/a`, `"C:\\\\Users\\\\${NAME}\\\\a"`, `/c/Users/${NAME}/a`, `d:\\users\\${NAME}`];
		const text = forms.join(" ");
		deepStrictEqual(terms.homePaths(text, WIN), [`C:\\Users\\${NAME}`, `C:/Users/${NAME}`, `C:\\\\Users\\\\${NAME}`, `/c/Users/${NAME}`, `d:\\users\\${NAME}`]);
		// A Mac finds only the /Users/<name> inside C:/Users/<name>, as before.
		deepStrictEqual(terms.homePaths(text, MAC), [`/Users/${NAME}`]);
		deepStrictEqual(terms.homePaths(`see /Users/${NAME}/a`, WIN), [`/Users/${NAME}`]);
		deepStrictEqual(terms.homePaths(`C:\\Users\\x\\a C:\\Users\\Shared x/c/Users/${NAME} ${"src"}C:\\Users\\${NAME}`, WIN), []);
		const found = terms.findPrivate(`path C:\\Users\\${NAME}\\file`, { hashes: new Set(), terms: [] }, false, undefined, WIN);
		deepStrictEqual(found.filter((hit) => hit.rule === "user-home-path"), [{ rule: "user-home-path", value: `C:\\Users\\${NAME}` }]);
		deepStrictEqual(terms.findPrivate(`path C:\\Users\\${NAME}\\file`, { hashes: new Set(), terms: [] }, false, undefined, MAC)
			.filter((hit) => hit.rule === "user-home-path"), []);
		deepStrictEqual(terms.homePaths(`C:/Users/${NAME}/a /Users/${NAME}/b`, WIN), [`C:/Users/${NAME}`, `/Users/${NAME}`]);
	} },
	{ name: "a-windows-home-becomes-tilde-in-every-form-and-a-mac-home-as-before", run: ({ terms }) => {
		const home = `C:\\Users\\${NAME}`;
		const text = `${home}\\a C:/Users/${NAME}/b C:\\\\Users\\\\${NAME}\\\\c /c/Users/${NAME}/d c:\\users\\${NAME.toUpperCase()}\\e C:\\Users\\${NAME}x\\f`;
		strictEqual(terms.tildeHome(text, home, WIN), `~\\a ~/b ~\\\\c ~/d ~\\e C:\\Users\\${NAME}x\\f`);
		strictEqual(terms.tildeHome(text, home, MAC), text.split(home).join("~"));
		strictEqual(terms.tildeHome(`/srv/${NAME}/a /srv/${NAME}x`, `/srv/${NAME}`, MAC), `~/a ~x`);
		strictEqual(terms.tildeHome(`/srv/${NAME}/a`, `/srv/${NAME}`, WIN), "~/a");
		strictEqual(terms.tildeHome("C:\\a", "C", WIN), "C:\\a");
		// Every JSON layer around a text doubles its backslashes: a log line inside a report has four.
		const nested = JSON.stringify(JSON.stringify(`${home}\\a`));
		strictEqual(terms.tildeHome(nested, home, WIN), nested.replace(nested.slice(nested.indexOf("C:"), nested.indexOf(NAME) + NAME.length), "~"));
		strictEqual(terms.homePaths(nested.slice(nested.indexOf("C:")), WIN).length, 1);
	} },
	{ name: "a-windows-baseline-needs-a-regular-file-not-a-posix-mode-and-a-mac-keeps-0600", run: ({ baseline }) => withDir((dir) => {
		const file = join(dir, "baseline.json");
		writeFileSync(file, JSON.stringify(baselineFile()), { mode: 0o644 });
		strictEqual(baseline.readBaseline(source(file), WIN).ok, true);
		deepStrictEqual(baseline.readBaseline(source(file), MAC), { ok: false, error: "insecure" });
		const link = join(dir, "link.json");
		symlinkSync(file, link);
		deepStrictEqual(baseline.readBaseline(source(link), WIN), { ok: false, error: "insecure" });
		deepStrictEqual(baseline.readBaseline(source(link), MAC), { ok: false, error: "insecure" });
		deepStrictEqual(baseline.readBaseline(source(dir), WIN), { ok: false, error: "unreadable" });
		deepStrictEqual(baseline.readBaseline(source(join(dir, "missing.json")), WIN), { ok: false, error: "missing" });
		writeFileSync(file, "{", { mode: 0o600 });
		deepStrictEqual(baseline.readBaseline(source(file), WIN), { ok: false, error: "invalid" });
	}) },
	{ name: "a-windows-baseline-export-finds-its-folder-with-either-separator", run: ({ baseline }) => withDir((dir) => {
		// On a Mac a backslash is part of a name: the Windows branch makes the folder before it, the Mac branch does not.
		const windows = `${dir}/win\\baseline.json`, mac = `${dir}/mac\\baseline.json`;
		deepStrictEqual(baseline.writeBaselineAtomic(windows, baselineFile(), WIN), { ok: true });
		deepStrictEqual(baseline.writeBaselineAtomic(mac, baselineFile(), MAC), { ok: true });
		ok(statSync(`${dir}/win`).isDirectory());
		strictEqual(existsSync(`${dir}/mac`), false);
		strictEqual(baseline.readBaseline(source(windows), WIN).ok, true);
		strictEqual(baseline.readBaseline(source(mac), MAC).ok, true);
		const nested = join(dir, "a", "b", "baseline.json");
		deepStrictEqual(baseline.writeBaselineAtomic(nested, baselineFile(), WIN), { ok: true });
		strictEqual(baseline.readBaseline(source(nested), WIN).ok, true);
	}) },
	{ name: "windows-program-names-ignore-case-folder-and-extension-and-a-mac-reads-them-as-before", run: ({ guard }) => {
		for (const command of ["GIT.exe commit -n", `"C:\\Program Files\\Git\\cmd\\git.exe" commit --no-verify`, "bash.exe -c 'git commit -n'",
			"/c/Program\\ Files/Git/bin/git push --no-verify", "ENV.EXE -i git commit"]) {
			ok(guard.bypassReason(command, [], "", WIN) !== null, command);
			strictEqual(guard.bypassReason(command, [], "", MAC), command === "/c/Program\\ Files/Git/bin/git push --no-verify" ? "no_verify" : null, command);
		}
		strictEqual(guard.bypassReason("ENV.EXE -i git commit", [], "", WIN), "git_environment_reset");
		strictEqual(guard.bypassReason("git status && GIT.exe log", [], "", WIN), null);
	} },
	{ name: "git-in-cmd-powershell-or-wsl-is-refused-on-windows-and-a-mac-does-not-change", run: ({ guard }) => {
		for (const command of ["cmd /c git commit -m x", "powershell -Command \"git push\"", "pwsh.exe -c 'git commit -m x'", "wsl git commit -m x",
			"C:\\Windows\\System32\\cmd.exe /c git.exe push", "C:\\Windows\\System32\\bash.exe -c 'git commit -m x'"]) {
			strictEqual(guard.bypassReason(command, [], "", WIN), "windows_shell_unchecked", command);
			strictEqual(guard.bypassReason(command, [], "", MAC), null, command);
		}
		// Git's own cmd folder and a shell without git are not this case.
		strictEqual(guard.bypassReason("\"C:\\Program Files\\Git\\cmd\\git.exe\" commit -m x", [], "", WIN), null);
		strictEqual(guard.bypassReason("cmd /c dir", [], "", WIN), null);
		strictEqual(guard.bypassReason("\"C:\\Program Files\\Git\\bin\\bash.exe\" -c 'git commit -m x'", [], "", WIN), null);
		strictEqual(guard.evalBypassReason("await $`cmd /c git commit -m x`", [], "", "js", WIN), "windows_shell_unchecked");
		strictEqual(guard.evalBypassReason("await $`cmd /c git commit -m x`", [], "", "js", MAC), null);
	} },
	{ name: "the-guard-folders-are-protected-in-every-windows-form-and-a-mac-keeps-its-forms", run: ({ guard }) => {
		for (const command of [`rm -rf ${DIRS[0]}`, "rm -rf C:/Users/x/.zigmini/git-guard/hooks", "RM -rf c:/users/X/.ZIGMINI/git-guard/hooks",
			"rm -rf /c/Users/x/.zigmini/git-guard/state", "rm -rf ~/.zigmini/git-guard/hooks", "rm -rf $HOME/.zigmini/git-guard/hooks",
			"cmd /c del %USERPROFILE%\\.zigmini\\git-guard\\hooks\\pre-commit", "powershell Remove-Item $env:USERPROFILE\\.zigmini\\git-guard\\state"]) {
			strictEqual(guard.bypassReason(command, DIRS, PROFILE, WIN), "guard_files_changed", command);
		}
		strictEqual(guard.bypassReason("rm -rf C:/Users/x/.zigmini/git-guard/hooks", DIRS, PROFILE, MAC), null);
		// Guard folders outside the profile have no ~ form, so no part of their path reads as one.
		const elsewhere = ["D:\\data\\zig\\git-guard\\hooks"];
		strictEqual(guard.bypassReason("rm -rf D:/data/zig/git-guard/hooks", elsewhere, PROFILE, WIN), "guard_files_changed");
		strictEqual(guard.bypassReason(`rm -rf ~${"D:/data/zig/git-guard/hooks".slice(PROFILE.length)}`, elsewhere, PROFILE, WIN), null);
		strictEqual(guard.bypassReason("ls C:/Users/x/.zigmini/git-guard/hooks", DIRS, PROFILE, WIN), null);
		strictEqual(guard.evalBypassReason(`writeFileSync("C:\\\\Users\\\\x\\\\.zigmini\\\\git-guard\\\\hooks\\\\pre-commit", "")`, DIRS, PROFILE, "js", WIN), "guard_files_changed");
		strictEqual(guard.evalBypassReason(`writeFileSync("c:/users/x/.zigmini/git-guard/state/a", "")`, DIRS, PROFILE, "js", WIN), "guard_files_changed");
		strictEqual(guard.evalBypassReason(`writeFileSync("c:/users/x/.zigmini/git-guard/state/a", "")`, DIRS, PROFILE, "js", MAC), null);
		// The Mac forms of a Mac home, unchanged.
		const mac = ["/srv/x/.zigmini/git-guard/hooks"];
		strictEqual(guard.bypassReason("rm -rf ~/.zigmini/git-guard/hooks", mac, "/srv/x", MAC), "guard_files_changed");
		strictEqual(guard.bypassReason("rm -rf ~/.ZIGMINI/git-guard/hooks", mac, "/srv/x", MAC), null);
		strictEqual(guard.bypassReason(`rm -rf ~${"/data/zig/git-guard/hooks".slice("/srv/x".length)}`, ["/data/zig/git-guard/hooks"], "/srv/x", MAC), null);
	} },
	{ name: "a-windows-write-path-is-compared-in-any-case-and-separator-and-a-mac-path-as-before", run: ({ guard }) => {
		const cwd = "D:\\work";
		for (const path of [`${DIRS[0]}\\pre-commit`, "C:/Users/x/.zigmini/git-guard/hooks/pre-commit", "~\\.zigmini\\git-guard\\state\\a",
			"~/.zigmini/git-guard/state", "c:\\USERS\\x\\.zigmini\\GIT-GUARD\\hooks"]) ok(guard.inGuardDirs(path, DIRS, cwd, PROFILE, WIN), path);
		for (const path of ["C:\\Users\\x\\.zigmini\\git-guard-other", "hooks\\pre-commit", "D:\\Users\\x\\.zigmini\\git-guard\\hooks"]) {
			strictEqual(guard.inGuardDirs(path, DIRS, cwd, PROFILE, WIN), false, path);
		}
		strictEqual(guard.inGuardDirs("C:/Users/x/.zigmini/git-guard/hooks/pre-commit", DIRS, cwd, PROFILE, MAC), false);
		const mac = ["/srv/x/.zigmini/git-guard/hooks"];
		strictEqual(guard.inGuardDirs("~/.zigmini/git-guard/hooks/a", mac, "/w", "/srv/x", MAC), true);
		strictEqual(guard.inGuardDirs("/srv/x/.ZIGMINI/git-guard/hooks/a", mac, "/w", "/srv/x", MAC), false);
	} },
	{ name: "a-windows-commit-folder-is-resolved-by-windows-rules-and-a-root-path-is-left-to-the-hook", run: ({ guard }) => {
		deepStrictEqual(guard.commitPlans("cd sub && git commit -m x", "C:\\repo", WIN), [{ kind: "scan", repo: "C:\\repo\\sub", all: false }]);
		deepStrictEqual(guard.commitPlans("GIT -C 'D:\\other' commit -a", "C:\\repo", WIN), [{ kind: "scan", repo: "D:\\other", all: true }]);
		deepStrictEqual(guard.commitPlans("cd /c/repo && git commit -m x", "C:\\repo", WIN), [{ kind: "hook" }]);
		deepStrictEqual(guard.commitPlans("git -C '\\repo' commit -m x", "C:\\repo", WIN), [{ kind: "hook" }]);
		deepStrictEqual(guard.commitPlans("cd sub && git commit -m x", "/repo", MAC), [{ kind: "scan", repo: "/repo/sub", all: false }]);
		deepStrictEqual(guard.commitPlans("cd /other && GIT commit -m x", "/repo", MAC), []);
	} },
	{ name: "the-windows-engine-memory-root-comes-from-the-profile-folder-and-a-mac-root-from-home", run: ({ guard }) => {
		strictEqual(guard.engineMemoryRoot({ USERPROFILE: PROFILE }, WIN), `${PROFILE}\\.omo\\memory`);
		strictEqual(guard.engineMemoryRoot({ UserProfile: PROFILE }, WIN), `${PROFILE}\\.omo\\memory`);
		strictEqual(guard.engineMemoryRoot({ HOME: "/c/Users/x" }, WIN), null);
		strictEqual(guard.engineMemoryRoot({ USERPROFILE: PROFILE, omo_memory_home: "D:\\memory" }, WIN), "D:\\memory");
		strictEqual(guard.engineMemoryRoot({ USERPROFILE: PROFILE, OMO_MEMORY_HOME: "memory" }, WIN), null);
		strictEqual(guard.engineMemoryRoot({ HOME: "/srv/x" }, MAC), "/srv/x/.omo/memory");
		strictEqual(guard.engineMemoryRoot({ USERPROFILE: "/srv/x" }, MAC), null);
		strictEqual(guard.engineMemoryRoot({ HOME: "/srv/x", omo_memory_home: "/m" }, MAC), "/srv/x/.omo/memory");
	} },
	{ name: "windows-hook-scripts-name-their-programs-with-forward-slashes-and-a-mac-as-given", run: ({ guard }) => withDir((dir) => {
		guard.writeGuardHooks(join(dir, "win"), "C:\\bun\\bun.exe", "C:\\pkg\\hook.ts", WIN);
		guard.writeGuardHooks(join(dir, "mac"), "C:\\bun\\bun.exe", "C:\\pkg\\hook.ts", MAC);
		// Written again at every bridge start, over the ones that are there.
		guard.writeGuardHooks(join(dir, "win"), "C:\\bun\\bun.exe", "C:\\pkg\\hook.ts", WIN);
		for (const name of guard.GUARD_HOOKS) {
			strictEqual(readFileSync(join(dir, "win", name), "utf8").split("\n")[2], `exec 'C:/bun/bun.exe' 'C:/pkg/hook.ts' ${name} "$@"`);
			strictEqual(readFileSync(join(dir, "mac", name), "utf8").split("\n")[2], `exec 'C:\\bun\\bun.exe' 'C:\\pkg\\hook.ts' ${name} "$@"`);
		}
	}) },
	{ name: "a-windows-repository-hook-runs-through-its-sh-and-another-kind-is-refused-with-a-message", run: async (m) => {
		const sh = "#!/bin/sh\nexit 7\n";
		// Windows reports no execute bit, so a sh hook runs through sh; a Mac skips a hook without the bit, as git does.
		strictEqual((await originalHook(m, sh, 0o644, WIN)).code, 7);
		deepStrictEqual(await originalHook(m, sh, 0o644, MAC), { code: 0, message: "" });
		strictEqual((await originalHook(m, sh, 0o755, MAC)).code, 7);
		strictEqual((await originalHook(m, "#!/usr/bin/env bash\nexit 5\n", 0o644, WIN)).code, 5);
		const refused = await originalHook(m, "#!/usr/bin/env node\nprocess.exit(0)\n", 0o755, WIN);
		strictEqual(refused.code, 1);
		ok(refused.message.includes("commit-msg") && refused.message.includes("Windows"), refused.message);
	} },
	{ name: "a-windows-hooks-path-reads-tilde-and-git-bash-drive-forms-and-a-mac-path-as-before", run: ({ guard }) => withDir((dir) => {
		git(dir, "init", "-q");
		const top = String(git(dir, "rev-parse", "--show-toplevel")).trim();
		const env = { ...isolatedGit(), HOME: dir };
		git(dir, "config", "core.hooksPath", "~/h");
		strictEqual(guard.originalHooksDir(top, env, WIN), win32.resolve(top, `${dir}/h`));
		strictEqual(guard.originalHooksDir(top, env, MAC), join(dir, "h"));
		strictEqual(guard.originalHooksDir(top, { ...isolatedGit(), HOME: undefined, UserProfile: "D:\\p" }, WIN), "D:\\p\\h");
		git(dir, "config", "core.hooksPath", "/c/hooks");
		strictEqual(guard.originalHooksDir(top, env, WIN), "C:\\hooks");
		strictEqual(guard.originalHooksDir(top, env, MAC), "/c/hooks");
	}) },
	// Seen on Windows: a rename that another program refused for a moment refused an approved commit again and kept an answer from the new session.
	{ name: "a-guard-record-that-another-program-holds-for-a-moment-is-moved-used-once-and-removed", run: ({ files, guard }) => withDir((dir) => {
		const tries = { replace: 0, remove: 0 };
		/** Every second try works, as when the other program lets go meanwhile. */
		const held = (count: number) => { if (count % 2 === 1) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" }); };
		const io = { rename: (from: string, to: string) => { held(++tries.replace); renameSync(from, to); }, sleep: () => {}, now: () => 0 };
		const state = new guard.GuardState(dir, () => 5_000, {
			replaceFile: (from, to) => files.replaceFile(from, to, WIN, io),
			removeFile: (file) => files.removeFile(file, WIN, io, (path) => { held(++tries.remove); rmSync(path); }),
		});
		const tried = () => { const seen = [tries.replace, tries.remove]; tries.replace = tries.remove = 0; return seen; };
		const card = state.keepMainCard({ conv: "main", repo: "r", mode: "commit", engine: false, toolCallId: null, title: "t", key: "k", approves: ["go"], content: { entries: [], tips: [] } });
		state.answerCard(card, "go", 5_000, "a");
		deepStrictEqual(tried(), [6, 0], "the card, that it was answered, the approval");
		state.answerCard(card, "go", 5_000, "b");
		deepStrictEqual(tried(), [4, 0], "the approval goes to the new session, and the card says so");
		deepStrictEqual([state.hasApproval("k", "a"), state.consumeApproval("k", "b"), state.consumeApproval("k", "b")], [false, true, false]);
		deepStrictEqual(tried(), [4, 2]);
		state.answerCard(card, "go", 5_000, "c");
		ok(!state.hasApproval("k", "c"), "a used approval has nothing left to move");
		deepStrictEqual(tried(), [4, 0]);
		const denial = { key: "d", mode: "commit" as const, repoName: "r", outcome: { kind: "unable" as const, reason: "stalled" }, at: 5_000, sessionFile: "a" };
		state.recordDenial(denial);
		deepStrictEqual([state.claimDenials(0, "a"), state.claimDenials(0, "a")], [[denial], []]);
		deepStrictEqual(tried(), [4, 2]);
		state.dropMainCard(card);
		state.dropCard(state.recordCard({ sessionFile: "a", repo: "r", mode: "commit", toolCallId: "c", title: "t" }));
		deepStrictEqual(tried(), [2, 4]);
		deepStrictEqual(["approved", "cards", "denials", "main-cards"].flatMap((kind) => readdirSync(join(dir, kind))), []);
	}) },
	{ name: "a-stalled-scan-ends-also-when-taskkill-fails", run: ({ guard }) => withDir(async (dir) => {
		// This Mac has no taskkill: a program of that name that always fails stands on PATH. The scan would end by itself after 20 s.
		const saved = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };
		writeFileSync(join(dir, "W\\System32\\taskkill.exe"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
		Object.assign(process.env, { PATH: `${dir}:${saved.PATH}`, SystemRoot: "W" });
		try {
			const started = performance.now();
			const outcome = await guard.runGuardScan([process.execPath, "-e", "setTimeout(() => {}, 20_000)"], { cwd: dir,
				env: { ...process.env, ZIGMINI_LAUNCHD_PREFIX: "test.zigmini.windows-security" }, stallMs: 300, totalMs: 30_000 }, WIN);
			deepStrictEqual(outcome, { kind: "unable", reason: "stalled" });
			ok(performance.now() - started < 10_000);
		} finally {
			for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
		}
	}) },
	{ name: "a-stalled-scan-ends-on-windows-without-a-process-group-and-on-a-mac-as-before", run: async ({ guard }) => {
		for (const platform of [WIN, MAC]) {
			await withDir(async (dir) => {
				const pidFile = join(dir, "pid");
				const script = `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`;
				const outcome = await guard.runGuardScan([process.execPath, "-e", script], { cwd: dir, env: { ...process.env, ZIGMINI_LAUNCHD_PREFIX: "test.zigmini.windows-security" }, stallMs: 1500, totalMs: 20_000 }, platform);
				deepStrictEqual(outcome, { kind: "unable", reason: "stalled" }, platform);
				const pid = Number(readFileSync(pidFile, "utf8"));
				let alive = true;
				try { process.kill(pid, 0); } catch { alive = false; }
				strictEqual(alive, false, platform);
			});
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/security/terms.ts", anchor: "function homePathMatches(" },
	{ file: "src/security/terms.ts", anchor: "export function tildeHome(" },
	{ file: "src/security/baseline.ts", anchor: "function privateFile(" },
	{ file: "src/security/baseline.ts", anchor: "\tconst directory = isWindows(platform)", lines: 1 },
	{ file: "src/security/git-guard.ts", anchor: "\tconsumeApproval(key: string" },
	{ file: "src/security/git-guard.ts", anchor: "\tprivate claim<T>(" },
	{ file: "src/security/git-guard.ts", anchor: "\tprivate moveApproval(" },
	{ file: "src/security/git-guard.ts", anchor: "\tdropCard(name: string): void {", lines: 1 },
	{ file: "src/security/git-guard.ts", anchor: "\tdropMainCard(name: string): void {", lines: 1 },
	{ file: "src/security/git-guard.ts", anchor: "function killTree(" },
	{ file: "src/security/git-guard.ts", anchor: "function programName(" },
	{ file: "src/security/git-guard.ts", anchor: "function step(" },
	{ file: "src/security/git-guard.ts", anchor: "function guardForms(" },
	{ file: "src/security/git-guard.ts", anchor: "function within(" },
	{ file: "src/security/git-guard.ts", anchor: "function variable(" },
	{ file: "src/security/git-guard.ts", anchor: "export function engineMemoryRoot(" },
	{ file: "src/security/git-guard.ts", anchor: "export function writeGuardHooks(" },
	{ file: "src/security/git-guard.ts", anchor: "\tif (isWindows(platform) && WINDOWS_SHELLS.test(command)", lines: 1 },
	{ file: "src/security/git-guard.ts", anchor: "function hookShell(" },
	{ file: "src/security/git-guard.ts", anchor: "\tif (isWindows(platform) && existsSync(original)", lines: 5 },
	{ file: "src/security/git-guard.ts", anchor: "\tif (configured && isWindows(platform)) {", lines: 5 },
];

export const load = async (src: string): Promise<Modules> => ({
	baseline: await import(join(src, "security/baseline.ts")),
	files: await import(join(src, "runtime/replace-file.ts")),
	guard: await import(join(src, "security/git-guard.ts")),
	terms: await import(join(src, "security/terms.ts")),
});
