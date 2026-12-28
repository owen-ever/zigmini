import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import type * as GuardModule from "../../src/security/git-guard.ts";
import type * as ScanModule from "../../src/cli/scan.ts";
import type * as RepoScanModule from "../../src/security/repo-scan.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as commands from "./git-guard-commands.guards.ts";
import * as windowsSecurity from "./windows-security.guards.ts";

// Mutation guard tests of the git security guard (work 4e1eada5): the ways around the guard, the commits the extension
// scans itself, the scan result classification, the session git environment, push input, the shared state and the card.
// They take the modules as parameters so the mutation run can execute them against a mutated copy of src/.

export interface Modules { readonly guard: typeof GuardModule; readonly scan: typeof ScanModule; readonly repo: typeof RepoScanModule }

const HOME = "/srv/fixture";
const DIRS = [`${HOME}/.zigmini/git-guard/hooks`, `${HOME}/.zigmini/git-guard/state`];

// Found values are built at run time, so this file holds no text the repository check itself would find.
const KEY = ["pass", "word"].join("");
const VALUE = ["Fixture", "Value", "01"].join("");
const LINE = `${KEY} = "${VALUE}"`;
const COLUMN = LINE.indexOf(VALUE);
/** A revealed finding of LINE on line 2 of a.txt, as the scan's --reveal row gives it. */
const revealedAt = (extra: Partial<GuardModule.GuardLocation> = {}): GuardModule.GuardLocation => ({
	rule: "credential-assignment", file: "a.txt", line: 2, values: [VALUE], allowable: true,
	excerpt: { first: 1, lines: ["before", LINE, "after"], marks: [{ line: 2, start: COLUMN, end: COLUMN + VALUE.length }] }, ...extra,
});
const foundOf = (locations: readonly GuardModule.GuardLocation[]) => ({ kind: "found" as const, total: locations.length,
	byRule: { "credential-assignment": locations.length }, locations });
const denialOf = (locations: readonly GuardModule.GuardLocation[], mode: "commit" | "push" = "commit") =>
	({ key: "k", mode, repoName: "repo", outcome: foundOf(locations), at: 0, sessionFile: null });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bypass-commands-are-refused", run: ({ guard }) => {
		const refused: Record<string, string> = {
			"git commit --no-verify -m x": "no_verify",
			"git commit -nm x": "no_verify",
			"git add . && git commit -n -m 'msg'": "no_verify",
			"git push --no-verify origin dev": "no_verify",
			"git -c core.hooksPath=/dev/null commit -m x": "hooks_path_override",
			"git -c CORE.HOOKSPATH=x push": "hooks_path_override",
			"git -c core.hooksPath commit -m x": "hooks_path_override",
			"git commit --no-veri -m x": "no_verify",
			"git push --no-verif origin dev": "no_verify",
			"git --config-env=core.hooksPath=X commit -m x": "hooks_path_override",
			"git config --global core.hooksPath /tmp/h": "hooks_path_global_config",
			"git config --file ~/.gitconfig --unset core.hooksPath": "hooks_path_global_config",
			"GIT_CONFIG_COUNT=0 git commit -m x": "git_config_environment",
			"unset GIT_CONFIG_PARAMETERS; git push": "git_config_environment",
			"env -i PATH=/usr/bin git commit -m x": "git_environment_reset",
			"env -i PATH=/usr/bin git push origin dev": "git_environment_reset",
			"rm -rf ~/.zigmini/git-guard/hooks": "guard_files_changed",
			[`echo x > ${HOME}/.zigmini/git-guard/hooks/pre-commit`]: "guard_files_changed",
			"bash -c \"git push --no-verify\"": "no_verify",
			"echo $(git commit --no-verify -m x)": "no_verify",
		};
		for (const [command, reason] of Object.entries(refused)) strictEqual(guard.bypassReason(command, DIRS, HOME), reason, command);
	} },
	{ name: "ordinary-commands-pass", run: ({ guard }) => {
		for (const command of ["git commit -am 'fix: x'", "git commit -m \"no -n here\"", "git commit -m x -- file.txt", "git commit -m x -- -n",
			"git commit --no-verbose -m x", "git push --verbose origin dev", "git push -n origin dev", "git push -u origin HEAD",
			"git config core.hooksPath .githooks", "git config --local core.hooksPath .githooks", "git config --global --get core.hooksPath",
			"cat ~/.zigmini/git-guard/hooks/pre-commit", "env -i HOME=/tmp PATH=/usr/bin bun test", "git log --format=%H -n 1", "git status"]) {
			strictEqual(guard.bypassReason(command, DIRS, HOME), null, command);
		}
	} },
	{ name: "eval-code-bypass-words", run: ({ guard }) => {
		strictEqual(guard.evalBypassReason("await Bun.$`git commit --no-verify -m x`", DIRS, HOME), "no_verify");
		strictEqual(guard.evalBypassReason("process.env.GIT_CONFIG_COUNT = '0'", DIRS, HOME), "git_config_environment");
		strictEqual(guard.evalBypassReason("await Bun.$`git -c core.hooksPath=/x push`", DIRS, HOME), "hooks_path_override");
		strictEqual(guard.evalBypassReason(`rmSync("${HOME}/.zigmini/git-guard/state")`, DIRS, HOME), "guard_files_changed");
		strictEqual(guard.evalBypassReason("await Bun.$`git commit -m x`", DIRS, HOME), null);
		ok(guard.inGuardDirs("~/.zigmini/git-guard/hooks/pre-push", DIRS, "/x", HOME));
		ok(!guard.inGuardDirs("~/.zigmini/git-guard-other/x", DIRS, "/x", HOME));
	} },
	// Bug 397: the eval check reads the cell's comments and strings. A cell that only reads or only mentions a guard word
	// passes; a way around the guard, or a git call or name it cannot classify, stays refused.
	{ name: "bug-397-harmless-eval-cells-pass", run: ({ guard }) => {
		const state = `${HOME}/.zigmini/git-guard/state`;
		const cells = [
			"await Bun.$`grep -rn core.hooksPath src host`",
			"// the hook path lives in core.hooksPath\nawait Bun.$`git status`",
			"/* core.hooksPath */ const x = 1;",
			"await Bun.$`git config --get core.hooksPath`",
			"const W = `${process.env.HOME}/w`;\nawait Bun.$`git -C ~/r worktree add -b docs/x ${W} origin/dev`;\n"
				+ "const hooks = (await Bun.$`git -C ${W} config --get core.hooksPath`.nothrow().text()).trim();",
			"await Bun.$`git config --global --get-all core.hooksPath 2>/dev/null`",
			"await Bun.$`grep -rn GIT_CONFIG_COUNT src`",
			"await Bun.$`rg -n ZGW_GIT_GUARD_MEMORY_ROOT host | head -5`",
			"await Bun.$`git log -1`;\nconst note = \"never pass --no-verify\";",
			`const s = readFileSync("${state}/x.json", "utf8");`,
			"const s = existsSync(`${HOME}/.zigmini/git-guard/state/x.json`);",
			`await Bun.$\`cat ${state}/x.json 2>/dev/null\``,
			"const re = /\"/; // core.hooksPath\nawait Bun.$`git status`",
			"const half = 4 / 2; // GIT_CONFIG_COUNT",
			"const s = `a ${JSON.stringify({ b: { c: 1 } })} b`; // core.hooksPath",
			"const note = \"never pass --no-verify\"; // see the git commit docs",
			"const s = `${ 'grep -n core.hooksPath f' }`;",
			"if (x) { y(); } // core.hooksPath",
			// The reader of the cell: regular expressions, division, unclosed strings and stray braces.
			"/\"/.test(x); // core.hooksPath",
			"const re = /[/\"]x/; // core.hooksPath",
			"const re = /a\"/; // core.hooksPath",
			"const re = /x\n// core.hooksPath",
			"x = /a/ / 1; const s = \"/\"; // core.hooksPath",
			"x = \"a\" / \"/\"; // core.hooksPath",
			"const s = 'abc\n// core.hooksPath",
			"}\n// core.hooksPath",
			// Work 63902443 (bug 607 sweep): an unclosed template keeps its place in the cell, so its read-only text stays harmless.
			"const s = `cat " + state + "/x.json ${y",
		];
		for (const cell of cells) strictEqual(guard.evalBypassReason(cell, DIRS, HOME), null, cell);
		for (const cell of ["# reads core.hooksPath\nimport subprocess\nsubprocess.run(['git', 'status'])", "x = 7 // 2  # GIT_CONFIG_COUNT",
			"subprocess.run('git config --get core.hooksPath', shell=True)", "print(f\"{{x}} {y}\")  # --no-verify for commit",
			"subprocess.run(f\"grep core.hooksPath {x\", shell=True)"]) {
			strictEqual(guard.evalBypassReason(cell, DIRS, HOME, "py"), null, cell);
		}
	} },
	{ name: "bug-397-ways-around-the-guard-in-eval-cells-stay-refused", run: ({ guard }) => {
		const hooks = `${HOME}/.zigmini/git-guard/hooks`;
		const refused: Record<string, string> = {
			"await Bun.$`git -c core.hooksPath=/dev/null commit -m x`": "hooks_path_override",
			"const k = ['core', 'hooksPath'].join('.');\nawait Bun.$`git -c ${k}=/dev/null commit -m x`": "hooks_path_override",
			"await tool.bash({ command: 'git -c ' + key + '=/dev/null commit -m x' })": "hooks_path_override",
			"await tool.bash({ command: \"git -c $K=/dev/null push\" })": "hooks_path_override",
			"await tool.bash({ command: \"grep x f\\ngit -c core.hooksPath=/x commit\" })": "hooks_path_override",
			"Bun.spawn(['git', '-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'x'])": "hooks_path_override",
			"const keys = { key: \"core.hooksPath\" };": "hooks_path_override",
			"await Bun.$`grep core.hooksPath notes.txt | sh`": "hooks_path_override",
			"await Bun.$`grep core.hooksPath notes.txt > out.txt`": "hooks_path_override",
			"const s = `${'a'} core.hooksPath`;": "hooks_path_override",
			"const t = `line1\n// core.hooksPath`;": "hooks_path_override",
			"await Bun.$`git config core.hooksPath .githooks`": "hooks_path_override",
			"await Bun.$`git config --global core.hooksPath /tmp/h`": "hooks_path_global_config",
			"await Bun.$`git config --get core.hooksPath; git config --global core.hooksPath /tmp/h`": "hooks_path_global_config",
			"await Bun.$`git commit -nm x`": "no_verify",
			"await Bun.$`git push --no-verify origin dev`": "no_verify",
			"Bun.spawn(['git', 'commit', '--no-verify', '-m', 'x'])": "no_verify",
			"const flag = '--no-verify';\nawait Bun.$`git commit ${flag} -m x`": "no_verify",
			"await Bun.$`env -i PATH=/usr/bin git commit -m x`": "git_environment_reset",
			"delete process.env.GIT_CONFIG_PARAMETERS": "git_config_environment",
			"Bun.spawn(['git', 'push'], { env: { ...process.env, GIT_CONFIG_COUNT: '0' } })": "git_config_environment",
			"Bun.spawn(['git', 'push'], { env: { ...process.env, ['GIT_CONFIG_COUNT']: '0' } })": "git_config_environment",
			"process.env['\\x47IT_CONFIG_COUNT'] = '0'": "git_config_environment",
			"await Bun.$`grep -c GIT_CONFIG_COUNT f; GIT_CONFIG_COUNT=0 git commit -m x`": "git_config_environment",
			"const x = `${process.env.GIT_CONFIG_COUNT = '0'}`;": "git_config_environment",
			"const re = /x/; process.env.GIT_CONFIG_COUNT = '0'": "git_config_environment",
			"const a = 4 / 2; process.env.GIT_CONFIG_COUNT = '0'": "git_config_environment",
			"/* c */ process.env.GIT_CONFIG_COUNT = '0' // c": "git_config_environment",
			"await Bun.$`ZGW_GIT_GUARD_MEMORY_ROOT=/r git commit -m x`": "memory_root_environment",
			[`writeFileSync("${hooks}/pre-commit", "")`]: "guard_files_changed",
			[`const p = "${hooks}/pre-commit";\nwriteFileSync(p, "")`]: "guard_files_changed",
			[`await Bun.$\`cat x 2>/dev/null > ${hooks}/pre-commit\``]: "guard_files_changed",
			"rmSync(`${HOME}/.zigmini/git-guard/state`, { recursive: true })": "guard_files_changed",
			[`copyFileSync(readFileSync("x"), "${hooks}/pre-commit")`]: "guard_files_changed",
		};
		for (const [cell, reason] of Object.entries(refused)) strictEqual(guard.evalBypassReason(cell, DIRS, HOME), reason, cell);
		const python: Record<string, string> = {
			"import os\nos.environ['GIT_CONFIG_COUNT'] = '0'": "git_config_environment",
			"x = 7 // 2; os.environ['GIT_CONFIG_COUNT'] = '0'": "git_config_environment",
			"k = 'core' + '.hooksPath'\nsubprocess.run(f'git -c {k}=/dev/null commit -m x', shell=True)": "hooks_path_override",
			"print(f'{os.system(\"git -c core.hooksPath=/x commit\")}')": "hooks_path_override",
			"subprocess.run(['git', '-c', 'core.hooksPath=/x', 'commit'])": "hooks_path_override",
			"subprocess.run(f\"grep {'core.hooksPath'} f\", shell=True)": "hooks_path_override",
			"subprocess.run(r'git commit --no-verify -m x', shell=True)": "no_verify",
		};
		for (const [cell, reason] of Object.entries(python)) strictEqual(guard.evalBypassReason(cell, DIRS, HOME, "py"), reason, cell);
	} },
	{ name: "bug-397-bash-reads-of-guard-words-pass-and-writes-stay-refused", run: ({ guard }) => {
		for (const command of ["grep -rn GIT_CONFIG_COUNT src", "rg -n ZGW_GIT_GUARD_MEMORY_ROOT host | head -3", "git grep -n GIT_CONFIG_PARAMETERS",
			`cat ${HOME}/.zigmini/git-guard/state/x.json 2>/dev/null`, "cat ~/.zigmini/git-guard/state/x.json >/dev/null 2>&1"]) {
			strictEqual(guard.bypassReason(command, DIRS, HOME), null, command);
		}
		const refused: Record<string, string> = {
			"grep GIT_CONFIG_COUNT notes.txt | sh": "git_config_environment",
			"export GIT_CONFIG_COUNT=0": "git_config_environment",
			"grep -c GIT_CONFIG_COUNT f && unset GIT_CONFIG_PARAMETERS": "git_config_environment",
			"echo $(printenv GIT_CONFIG_COUNT)": "git_config_environment",
			"GIT_CONFIG_COUNT=0 grep x f": "git_config_environment",
			"rg --pre sh GIT_CONFIG_COUNT .": "git_config_environment",
			"git log --output=x GIT_CONFIG_COUNT": "git_config_environment",
			"grep ZGW_GIT_GUARD_MEMORY_ROOT f > g": "memory_root_environment",
			"cat ~/.zigmini/git-guard/state/x.json 2>/dev/null > ~/.zigmini/git-guard/hooks/pre-commit": "guard_files_changed",
			"echo x >/dev/null/../../x ~/.zigmini/git-guard/hooks/pre-commit": "guard_files_changed",
		};
		for (const [command, reason] of Object.entries(refused)) strictEqual(guard.bypassReason(command, DIRS, HOME), reason, command);
	} },
	{ name: "commit-plans-scan-plain-commits-only", run: ({ guard }) => {
		deepStrictEqual(guard.commitPlans("git commit -m 'a b'", "/r"), [{ kind: "scan", repo: "/r", all: false }]);
		deepStrictEqual(guard.commitPlans("cd sub && git commit -am x", "/r"), [{ kind: "scan", repo: "/r/sub", all: true }]);
		deepStrictEqual(guard.commitPlans("git -C /other commit --all -m x", "/r"), [{ kind: "scan", repo: "/other", all: true }]);
		deepStrictEqual(guard.commitPlans("git commit --amend --no-edit -s", "/r"), [{ kind: "scan", repo: "/r", all: false }]);
		deepStrictEqual(guard.commitPlans("git commit --message=x -a", "/r"), [{ kind: "scan", repo: "/r", all: true }]);
		deepStrictEqual(guard.commitPlans("git commit --gpg-sign=KEY -m x", "/r"), [{ kind: "scan", repo: "/r", all: false }]);
		deepStrictEqual(guard.commitPlans("git commit -SKEY -m x", "/r"), [{ kind: "scan", repo: "/r", all: false }]);
		for (const command of ["git commit -C HEAD", "git commit -c HEAD", "git commit -t tmpl.txt", "git commit -F msg.txt", "git commit -qm x", "git commit -sC HEAD"]) {
			deepStrictEqual(guard.commitPlans(command, "/r"), [{ kind: "scan", repo: "/r", all: false }], command);
		}
		for (const command of ["git commit -m x -- file.txt", "git commit -p", "git commit --only a", "cd $DIR && git commit -m x", "git commit -i -m x"]) {
			deepStrictEqual(guard.commitPlans(command, "/r"), [{ kind: "hook" }], command);
		}
		deepStrictEqual(guard.commitPlans("git push && git status", "/r"), []);
	} },
	{ name: "scan-exit-codes-map-to-outcomes", run: ({ guard }) => {
		deepStrictEqual(guard.classifyScan(0, ""), { kind: "pass" });
		deepStrictEqual(guard.classifyScan(4, ""), { kind: "disabled" });
		deepStrictEqual(guard.classifyScan(3, ""), { kind: "unable", reason: "baseline_unavailable" });
		deepStrictEqual(guard.classifyScan(2, ""), { kind: "unable", reason: "scan_exit_2" });
		deepStrictEqual(guard.classifyScan(1, "{\"type\":\"summary\",\"counts\":{\"total\":0}}"), { kind: "unable", reason: "scan_report_invalid" });
		const rows = ["{\"type\":\"finding\",\"rule\":\"private-term\",\"file\":\"a.txt\",\"line\":2}",
			"{\"type\":\"summary\",\"counts\":{\"total\":1,\"byRule\":{\"private-term\":1}}}"].join("\n");
		deepStrictEqual(guard.classifyScan(1, rows), { kind: "found", total: 1, byRule: { "private-term": 1 }, locations: [{ rule: "private-term", file: "a.txt", line: 2 }] });
	} },
	{ name: "session-git-environment-round-trips", run: ({ guard }) => {
		const fresh = guard.guardEnv({}, "/h", "/s", "/p");
		deepStrictEqual(fresh, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: "/h",
			ZGW_GIT_GUARD_BASE_COUNT: "0", ZGW_GIT_GUARD_STATE: "/s", ZGW_GIT_GUARD_PACKAGE: "/p", ZGW_GIT_GUARD_MEMORY_ROOT: "", ZGW_GIT_GUARD_PORT: "" });
		strictEqual(guard.guardEnv({ ZGW_GIT_GUARD_PORT: "1" }, "/h", "/s", "/p", null, 8711).ZGW_GIT_GUARD_PORT, "8711");
		deepStrictEqual(guard.withoutGuardEnv({ ...guard.guardEnv({}, "/h", "/s", "/p", "/m", 8711), PATH: "/bin" }), { PATH: "/bin" });
		strictEqual(guard.guardEnv({}, "/h", "/s", "/p", "/u/.omo/memory").ZGW_GIT_GUARD_MEMORY_ROOT, "/u/.omo/memory");
		strictEqual(guard.guardEnv({ ZGW_GIT_GUARD_MEMORY_ROOT: "/stale" }, "/h", "/s", "/p").ZGW_GIT_GUARD_MEMORY_ROOT, "");
		deepStrictEqual(guard.withoutGuardEnv({ ...guard.guardEnv({}, "/h", "/s", "/p", "/m"), PATH: "/bin" }), { PATH: "/bin" });
		const parent = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "x", PATH: "/bin" };
		const added: Record<string, string | undefined> = { ...parent, ...guard.guardEnv(parent, "/h", "/s", "/p") };
		strictEqual(added.GIT_CONFIG_COUNT, "2");
		strictEqual(added.GIT_CONFIG_KEY_1, "core.hooksPath");
		deepStrictEqual(guard.withoutGuardEnv(added), parent);
		deepStrictEqual(guard.withoutGuardEnv({ ...fresh, PATH: "/bin" }), { PATH: "/bin" });
		deepStrictEqual(guard.withoutGuardEnv({ PATH: "/bin", GIT_CONFIG_COUNT: "1" }), { PATH: "/bin", GIT_CONFIG_COUNT: "1" });
		for (const bad of ["-1", "x", ""]) strictEqual(guard.guardEnv({ GIT_CONFIG_COUNT: bad }, "/h", "/s", "/p").GIT_CONFIG_KEY_0, "core.hooksPath", bad);
	} },
	// Bug 499: a task host has the guard entries but not ZIGMINI_HOME, so the guard finds its home from its state folder.
	{ name: "bug-499-guard-home-is-the-home-of-the-guard-state", run: ({ guard }) => {
		strictEqual(guard.guardHome({ ZGW_GIT_GUARD_STATE: guard.guardDirs("/z/home").state }), "/z/home");
		strictEqual(guard.guardHome({ ZGW_GIT_GUARD_STATE: "/z/home/git-guard/state/" }), "/z/home");
		strictEqual(guard.guardHome({ ZIGMINI_HOME: "/z/home" }), null);
		strictEqual(guard.guardHome({ ZGW_GIT_GUARD_STATE: "" }), null);
	} },
	{ name: "bug-499-a-guard-scan-asks-the-gateway-the-guard-belongs-to", run: ({ guard }) => {
		const guarded = { ZGW_GIT_GUARD_STATE: guard.guardDirs("/z/home").state, ZGW_GIT_GUARD_PORT: "8711" };
		deepStrictEqual(guard.guardScanEnv(guarded, { PATH: "/bin", ZIGMINI_HOME: "/other", ZGW_PORT: "1" }), { PATH: "/bin", ZIGMINI_HOME: "/z/home", ZGW_PORT: "8711" });
		deepStrictEqual(guard.guardScanEnv({ ...guarded, ZGW_GIT_GUARD_PORT: "" }, { PATH: "/bin", ZGW_PORT: "1" }), { PATH: "/bin", ZIGMINI_HOME: "/z/home", ZGW_PORT: "1" });
		deepStrictEqual(guard.guardScanEnv({}, { PATH: "/bin", ZIGMINI_HOME: "/other", ZGW_PORT: "1" }), { PATH: "/bin", ZIGMINI_HOME: "/other", ZGW_PORT: "1" });
	} },
	{ name: "engine-memory-root-follows-the-engine-environment", run: ({ guard }) => {
		strictEqual(guard.engineMemoryRoot({ HOME: "/u" }), "/u/.omo/memory");
		strictEqual(guard.engineMemoryRoot({ HOME: "/u", OMO_MEMORY_HOME: "/m" }), "/m");
		strictEqual(guard.engineMemoryRoot({ HOME: "/u", OMO_MEMORY_HOME: "/m/x/../n" }), "/m/n");
		strictEqual(guard.engineMemoryRoot({ HOME: "/u", OMO_MEMORY_HOME: "  " }), "/u/.omo/memory");
		strictEqual(guard.engineMemoryRoot({ HOME: "/u", OMO_MEMORY_HOME: "" }), "/u/.omo/memory");
		strictEqual(guard.engineMemoryRoot({ HOME: "/u", OMO_MEMORY_HOME: "memory" }), null);
		strictEqual(guard.engineMemoryRoot({}), null);
		strictEqual(guard.engineMemoryRoot({ HOME: "relative" }), null);
	} },
	{ name: "memory-root-environment-is-a-way-around", run: ({ guard }) => {
		strictEqual(guard.bypassReason("ZGW_GIT_GUARD_MEMORY_ROOT=/r git commit -m x a.txt", DIRS, HOME), "memory_root_environment");
		strictEqual(guard.bypassReason("export ZGW_GIT_GUARD_MEMORY_ROOT=/r; git push", DIRS, HOME), "memory_root_environment");
		strictEqual(guard.evalBypassReason("process.env.ZGW_GIT_GUARD_MEMORY_ROOT = '/r'", DIRS, HOME), "memory_root_environment");
		strictEqual(guard.bypassReason("OMO_MEMORY_HOME=/r git status", DIRS, HOME), null);
		strictEqual(guard.evalBypassReason("await Bun.$`git -C ~/.omo/memory/agents/a/repo commit -m x`", DIRS, HOME), null);
	} },
	{ name: "memory-store-is-the-real-root-only", run: ({ guard }) => {
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-git-guard-memory-guard-")));
		const env = { PATH: process.env.PATH, HOME: process.env.HOME, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } as NodeJS.ProcessEnv;
		const init = (path: string) => { mkdirSync(path, { recursive: true }); execFileSync("git", ["init", "-q", path], { env }); return path; };
		try {
			const root = join(dir, "memory");
			const store = init(join(root, "agents", "a", "repo"));
			mkdirSync(join(store, "notes"));
			ok(guard.inMemoryStore(store, root, env));
			ok(guard.inMemoryStore(join(store, "notes"), root, env));
			ok(guard.inMemoryStore(store, `${root}/`, env));
			ok(guard.inMemoryStore(init(root), root, env));
			const linkedRoot = join(dir, "linked-memory");
			symlinkSync(root, linkedRoot);
			ok(guard.inMemoryStore(store, linkedRoot, env));
			const ordinary = init(join(dir, "projects", "p"));
			ok(!guard.inMemoryStore(ordinary, root, env));
			ok(!guard.inMemoryStore(init(`${root}-other`), root, env));
			const link = join(root, "agents", "link");
			symlinkSync(ordinary, link);
			ok(!guard.inMemoryStore(link, root, env));
			ok(!guard.inMemoryStore(join(root, "agents", "..", "..", "projects", "p"), root, env));
			ok(!guard.inMemoryStore(store, null, env));
			ok(!guard.inMemoryStore(store, "", env));
			ok(!guard.inMemoryStore(store, "memory", env));
			ok(!guard.inMemoryStore(store, relative(process.cwd(), root), env), "a relative root that names the real root is still refused");
			ok(!guard.inMemoryStore(store, join(dir, "missing"), env));
			ok(!guard.inMemoryStore(join(dir, "not-a-repo"), root, env));
			ok(!guard.inMemoryStore(store, root, { ...env, GIT_DIR: join(ordinary, ".git"), GIT_WORK_TREE: store }));
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	{ name: "push-input-and-scopes", run: ({ guard }) => {
		const zero = "0".repeat(40), a = "a".repeat(40), b = "b".repeat(40);
		const updates = guard.parsePushInput(`refs/heads/dev ${a} refs/heads/dev ${b}\nrefs/heads/new ${b} refs/heads/new ${zero}\n(delete) ${zero} refs/heads/old ${a}\n`);
		deepStrictEqual(updates, [{ localSha: a, remoteSha: b }, { localSha: b, remoteSha: zero }]);
		deepStrictEqual(guard.pushScopes("origin", updates), [["--scope", "range", "--tip", a, "--base", b], ["--scope", "range", "--tip", b, "--remote", "origin"]]);
	} },
	{ name: "state-approval-is-used-once-and-passes-expire", run: ({ guard }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-git-guard-state-"));
		try {
			let now = 1_000;
			const state = new guard.GuardState(dir, () => now);
			deepStrictEqual(state.claimDenials(0, null), []);
			ok(!state.hasPass("missing"));
			ok(!state.consumeApproval("k", null));
			state.approve("k", null);
			ok(state.consumeApproval("k", null));
			ok(!state.consumeApproval("k", null));
			state.recordPass("p");
			ok(state.hasPass("p"));
			now += 10 * 60_000;
			ok(!state.hasPass("p"));
			const denial = { key: "d", mode: "push" as const, repoName: "r", outcome: { kind: "unable" as const, reason: "stalled" }, at: now, sessionFile: "/s/a.jsonl" };
			state.recordDenial(denial);
			deepStrictEqual(state.claimDenials(now + 1, "/s/a.jsonl"), []);
			deepStrictEqual(state.claimDenials(now, "/s/a.jsonl"), [denial]);
			deepStrictEqual(state.claimDenials(0, "/s/a.jsonl"), []);
			deepStrictEqual(readdirSync(join(dir, "denials")), [], "a claimed record leaves no file");
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	// Bug 399: a denial belongs to the session whose git made it (PI_SESSION_FILE of the hook), or to none (engine git).
	{ name: "denials-are-claimed-only-by-the-session-that-made-them", run: ({ guard }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-git-guard-owner-"));
		try {
			const state = new guard.GuardState(dir, () => 5_000);
			const outcome = { kind: "unable" as const, reason: "stalled" };
			const ofB = { key: "b", mode: "commit" as const, repoName: "r", outcome, at: 5_000, sessionFile: "/s/b.jsonl" };
			const engine = { key: "e", mode: "commit" as const, repoName: "repo", outcome, at: 5_000, sessionFile: null };
			state.recordDenial(ofB);
			state.recordDenial(engine);
			deepStrictEqual(state.claimDenials(1_000, "/s/a.jsonl"), [], "session A started first and must not take B's denial");
			deepStrictEqual(state.claimDenials(6_000, "/s/b.jsonl"), [], "a denial written before the call started is not B's call");
			deepStrictEqual(state.claimDenials(4_000, "/s/b.jsonl"), [ofB]);
			deepStrictEqual(state.claimDenials(4_000, "/s/b.jsonl"), []);
			deepStrictEqual(state.claimDenials(0, null), [engine], "only the sessionless claimer takes engine git denials");
			deepStrictEqual(state.claimDenials(0, null), []);
			strictEqual(guard.hookSessionFile({ PI_SESSION_FILE: "/s/a.jsonl" }), "/s/a.jsonl");
			strictEqual(guard.hookSessionFile({ PI_SESSION_FILE: "" }), null);
			strictEqual(guard.hookSessionFile({}), null);
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	// Bug 399: main cards engine git's denials only while they are actionable (the 10-minute approval window); older ones,
	// such as denials the old code left unclaimed, are claimed and dropped. A session's denial is never main's.
	{ name: "engine-denials-are-carded-only-while-actionable", run: ({ guard }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-git-guard-engine-"));
		try {
			const now = 20 * 60_000;
			const state = new guard.GuardState(dir, () => now);
			const outcome = { kind: "unable" as const, reason: "stalled" };
			const edge = { key: "edge", mode: "commit" as const, repoName: "r", outcome, at: now - 10 * 60_000, sessionFile: null };
			const stale = { key: "stale", mode: "commit" as const, repoName: "r", outcome, at: now - 10 * 60_000 - 1, sessionFile: null };
			const work = { key: "w", mode: "commit" as const, repoName: "r", outcome, at: now - 20 * 60_000, sessionFile: "/s/a.jsonl" };
			for (const denial of [edge, stale, work]) state.recordDenial(denial);
			deepStrictEqual(state.claimEngineDenials(), { fresh: [edge], stale: 1 });
			deepStrictEqual(state.claimEngineDenials(), { fresh: [], stale: 0 });
			deepStrictEqual(state.claimDenials(0, "/s/a.jsonl"), [work], "a session's denial is never dropped by main");
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	{ name: "approval-is-bound-to-its-session-and-ten-minutes", run: ({ guard }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-git-guard-approval-"));
		try {
			let now = 1_000;
			const state = new guard.GuardState(dir, () => now);
			state.approve("k", "/s/a.jsonl");
			ok(!state.consumeApproval("k", "/s/b.jsonl"), "another session");
			ok(!state.consumeApproval("k", null), "engine git");
			ok(!state.consumeApproval("other", "/s/a.jsonl"), "other content");
			now += 10 * 60_000 - 1;
			ok(state.consumeApproval("k", "/s/a.jsonl"), "same session within ten minutes");
			ok(!state.consumeApproval("k", "/s/a.jsonl"), "once");
			state.approve("k", "/s/a.jsonl");
			now += 10 * 60_000;
			ok(!state.consumeApproval("k", "/s/a.jsonl"), "older than ten minutes");
			state.approve("n", null);
			ok(!state.consumeApproval("n", "/s/a.jsonl"), "a sessionless approval is not a session's");
			ok(state.consumeApproval("n", null));
			ok(!state.consumeApproval("n", null));
			mkdirSync(join(dir, "approved"), { recursive: true });
			writeFileSync(join(dir, "approved", "old"), `${now}\n`);
			ok(!state.consumeApproval("old", null), "the old format (a plain time, no session) is not honored");
			ok(!state.consumeApproval("old", "/s/a.jsonl"));
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	{ name: "card-shows-rules-locations-and-choices", run: ({ guard }) => {
		const found = { kind: "found" as const, total: 12, byRule: { "private-term": 12 },
			locations: Array.from({ length: 12 }, (_, i) => ({ rule: "private-term", file: `f${i}.txt`, line: i + 1 })) };
		const ko = guard.guardCard({ key: "k", mode: "commit", repoName: "repo", outcome: found, at: 0, sessionFile: null }, "ko");
		strictEqual(ko.title.split("\n")[0], "Git 보안검사: 커밋 거부");
		deepStrictEqual(ko.options, ["고친 뒤 다시 시도", "이번만 그대로 진행"]);
		ok(ko.title.includes("private-term 12 (12)") && ko.title.includes("f9.txt:10") && !ko.title.includes("f10.txt"));
		ok(ko.title.endsWith("- ... 2건 더"));
		ok(guard.guardCard({ key: "k", mode: "commit", repoName: "repo", outcome: found, at: 0, sessionFile: null }, "en").title.endsWith("- ... 2 more"));
		strictEqual(guard.proceedLabel("ko"), ko.options[1]);
		const en = guard.guardCard({ key: "k", mode: "push", repoName: "repo", outcome: { kind: "unable", reason: "stalled" }, at: 0, sessionFile: null }, "en");
		strictEqual(en.title.split("\n")[0], "Git security check: check failed");
		deepStrictEqual(en.options, ["Try again", "Proceed this time"]);
		ok(en.title.includes("Reason: stalled"));
		strictEqual(guard.guardCard({ key: "k", mode: "push", repoName: "r", outcome: found, at: 0, sessionFile: null }, "en").title.split("\n")[0], "Git security check: push refused");
	} },
	// Work 5e22b96e: the card shows each found text in its lines, like a diff, and offers "allow and proceed" for its values.
	{ name: "card-shows-the-found-text-in-its-lines-and-hides-it-from-the-model", run: ({ guard }) => {
		const card = guard.guardCard(denialOf([revealedAt()]), "en");
		const lines = card.title.split("\n");
		strictEqual(lines[0], "Git security check: commit refused");
		ok(lines.includes("File content this commit adds. A + line has a finding; ^ marks the found text."));
		ok(lines.includes("**a.txt:2** · credential-assignment"));
		const block = lines.indexOf("```diff");
		deepStrictEqual(lines.slice(block, block + 6), ["```diff", "  1 | before", `+ 2 | ${LINE}`, `${" ".repeat(6 + COLUMN)}${"^".repeat(VALUE.length)}`, "  3 | after", "```"]);
		ok(lines.includes(`- \`${VALUE}\` (credential-assignment)`));
		deepStrictEqual(card.options, ["Fix and try again", "Proceed this time", "Allow and proceed"]);
		deepStrictEqual(card.allow, { option: "Allow and proceed", values: [{ value: VALUE, rule: "credential-assignment" }] });
		ok(!card.text.includes(VALUE), "the model's reason never holds a found value");
		ok(card.text.includes("- credential-assignment a.txt:2"));
		const ko = guard.guardCard(denialOf([revealedAt()], "push"), "ko");
		ok(ko.title.includes("이 push에 들어가는 파일 내용입니다."));
		strictEqual(ko.options[2], "허용하고 진행");
	} },
	{ name: "card-offers-allow-only-when-every-value-can-be-kept-and-shown", run: ({ guard }) => {
		const home = guard.guardCard(denialOf([revealedAt(), revealedAt({ rule: "user-home-path", allowable: false })]), "en");
		deepStrictEqual(home.options, ["Fix and try again", "Proceed this time"]);
		strictEqual(home.allow, null);
		ok(home.title.includes("A home folder path or an account name cannot be allowed."));
		strictEqual(guard.guardCard(denialOf([revealedAt({ values: [] })]), "en").allow, null, "no located value");
		const many = Array.from({ length: 21 }, (_, i) => revealedAt({ values: [`${VALUE}${i}`] }));
		const tooMany = guard.guardCard(denialOf(many), "en");
		strictEqual(tooMany.allow, null);
		ok(tooMany.title.includes("too long or too many"));
		strictEqual(guard.guardCard(denialOf(many.slice(0, 20)), "en").allow?.values.length, 20);
		strictEqual(guard.guardCard(denialOf([revealedAt({ values: ["x".repeat(201)] })]), "en").allow, null);
		strictEqual(guard.guardCard(denialOf([revealedAt({ values: ["x".repeat(200)] })]), "en").allow?.values.length, 1);
		strictEqual(guard.guardCard(denialOf([revealedAt({ values: ["a\nb"] })]), "en").allow, null);
		const twice = guard.guardCard(denialOf([revealedAt(), revealedAt({ file: "b.txt", rule: "email" })]), "en");
		deepStrictEqual(twice.allow?.values, [{ value: VALUE, rule: "credential-assignment" }], "one value found twice is one entry");
	} },
	{ name: "card-cuts-long-lines-around-the-found-text-and-lists-the-rest", run: ({ guard }) => {
		const long = `${"a".repeat(300)}${LINE}${"b".repeat(300)}`;
		const at = long.indexOf(VALUE);
		const cut = guard.guardCard(denialOf([revealedAt({ excerpt: { first: 2, lines: [long], marks: [{ line: 2, start: at, end: at + VALUE.length }] } })]), "en");
		const lines = cut.title.split("\n");
		const shown = lines.find((line) => line.startsWith("+ 2 | "))!;
		const carets = lines[lines.indexOf(shown) + 1]!;
		strictEqual(shown.length, "+ 2 | ".length + 122);
		ok(shown.startsWith("+ 2 | …") && shown.endsWith("…"));
		strictEqual(shown.slice(carets.indexOf("^"), carets.length), VALUE);
		const tab = guard.guardCard(denialOf([revealedAt({ excerpt: { first: 2, lines: [`\t${LINE}`], marks: [{ line: 2, start: COLUMN + 1, end: COLUMN + 1 + VALUE.length }] } })]), "en");
		ok(tab.title.includes(`+ 2 |  ${LINE}`), "a tab is one space, so the marks stay under the found text");
		const twelve = Array.from({ length: 12 }, (_, i) => revealedAt({ file: `f${i}.txt` }));
		const listed = guard.guardCard(denialOf(twelve), "ko").title.split("\n");
		strictEqual(listed.filter((line) => line === "```diff").length, 5);
		ok(listed.includes(`- credential-assignment f5.txt:2 \`${VALUE}\``));
		ok(!listed.some((line) => line.includes("f10.txt")));
		ok(listed.includes("- ... 2건 더"));
		const binary = guard.guardCard(denialOf([revealedAt({ line: null, excerpt: undefined, values: ["a`b"] })]), "en").title;
		ok(binary.includes("- credential-assignment a.txt:- ``a`b``"));
		const edge = guard.guardCard(denialOf([revealedAt({ line: null, excerpt: undefined, values: ["`x", "y`"] })]), "en").title;
		ok(edge.includes("a.txt:- `` `x ``, `` y` ``"), "a value that starts or ends with a backtick is padded inside its fence");
		ok(!binary.includes("```diff") && !binary.includes("File content this commit adds."));
	} },
	{ name: "allow-line-travels-with-the-card-title-and-only-a-well-formed-one-counts", run: ({ guard }) => {
		const allow = { option: "Allow and proceed", values: [{ value: VALUE, rule: "credential-assignment" }] };
		const sent = guard.withGuardAllow("head\nbody", allow);
		ok(sent.startsWith("head\nbody\nzgw-git-guard-allow:") && !sent.includes(VALUE));
		deepStrictEqual(guard.takeGuardAllow(sent), { title: "head\nbody", allow, guard: true });
		// Bug 591: a card without allow still carries the guard line (empty), so the gateway knows it is the guard's card.
		strictEqual(guard.withGuardAllow("head", null), "head\nzgw-git-guard-allow:");
		deepStrictEqual(guard.takeGuardAllow(guard.withGuardAllow("head", null)), { title: "head", allow: null, guard: true });
		deepStrictEqual(guard.takeGuardAllow("head\nbody"), { title: "head\nbody", allow: null, guard: false });
		deepStrictEqual(guard.takeGuardAllow("zgw-git-guard-allow:x"), { title: "zgw-git-guard-allow:x", allow: null, guard: false }, "a one-line title has no allow line");
		const line = (value: unknown) => `head\nzgw-git-guard-allow:${Buffer.from(JSON.stringify(value)).toString("base64url")}`;
		for (const bad of [null, [], { option: "", values: allow.values }, { option: "x", values: [] }, { option: "x", values: [{ value: " ", rule: "email" }] },
			{ option: "x", values: [{ value: "a\nb", rule: "email" }] }, { option: "x", values: [{ value: "v", rule: "Email Rule" }] },
			{ option: "x", values: [{ value: "x".repeat(201), rule: "email" }] }, { option: "x", values: [null] }, { option: "x", values: ["v"] }, { option: "x", values: Array.from({ length: 21 }, (_, i) => ({ value: `v${i}`, rule: "email" })) }]) {
			deepStrictEqual(guard.takeGuardAllow(line(bad)), { title: "head", allow: null, guard: true }, JSON.stringify(bad));
		}
		deepStrictEqual(guard.takeGuardAllow("head\nzgw-git-guard-allow:%%%"), { title: "head", allow: null, guard: true });
		strictEqual(guard.takeGuardAllow(line({ option: "x", values: Array.from({ length: 20 }, (_, i) => ({ value: `v${i}`, rule: "email" })) })).allow?.values.length, 20);
	} },
	{ name: "scan-reveal-rows-reach-the-card-in-their-own-shape-only", run: ({ guard }) => {
		const summary = JSON.stringify({ type: "summary", counts: { total: 2, byRule: { email: 2 } } });
		const excerpt = { first: 3, lines: ["x"], marks: [{ line: 3, start: 0, end: 1 }] };
		const rows = [
			{ type: "finding", rule: "email", file: "a", line: 3, values: ["v", 4, ""], allowable: true, excerpt },
			{ type: "finding", rule: "email", file: "b", line: null, values: ["w"], allowable: "yes", excerpt: { first: 0, lines: [], marks: [] } },
			{ type: "finding", rule: "email", file: "c", line: 1 },
		].map((row) => JSON.stringify(row));
		const outcome = guard.classifyScan(1, [...rows, summary].join("\n"));
		deepStrictEqual(outcome.kind === "found" ? outcome.locations : null, [
			{ rule: "email", file: "a", line: 3, values: ["v"], allowable: true, excerpt },
			{ rule: "email", file: "b", line: null, values: ["w"], allowable: false },
			{ rule: "email", file: "c", line: 1 },
		]);
		for (const bad of [{ first: 1, lines: [2], marks: [] }, { first: 1, lines: [], marks: [{ line: 1, start: -1, end: 1 }] }, { first: 1.5, lines: [], marks: [] }, "x", null]) {
			const one = guard.classifyScan(1, [JSON.stringify({ type: "finding", rule: "r", file: "f", line: 1, values: [], excerpt: bad }), summary].join("\n"));
			strictEqual(one.kind === "found" ? one.locations[0]?.excerpt : null, undefined, JSON.stringify(bad));
		}
		ok(guard.scanCommand("/p", "/r", ["--scope", "staged"]).includes("--reveal"));
	} },
	{ name: "finding-excerpt-marks-the-located-values-in-their-lines", run: ({ repo }) => {
		const text = `one\n${LINE}\r\nthree\nfour`;
		const start = text.indexOf(VALUE);
		const hit = { rule: "credential-assignment", value: VALUE, file: "a", line: 2, occurrences: [{ start, end: start + VALUE.length, token: VALUE }] };
		deepStrictEqual(repo.findingExcerpt(text, hit), { first: 1, lines: ["one", LINE, "three"], marks: [{ line: 2, start: COLUMN, end: COLUMN + VALUE.length }] });
		deepStrictEqual(repo.findingExcerpt("only", { ...hit, line: 1, occurrences: [{ start: 0, end: 4, token: "only" }] }), { first: 1, lines: ["only"], marks: [{ line: 1, start: 0, end: 4 }] });
		const spanning = repo.findingExcerpt("ab\ncd\nef", { ...hit, line: 2, occurrences: [{ start: 1, end: 7, token: "x" }] });
		deepStrictEqual(spanning?.marks, [{ line: 1, start: 1, end: 2 }, { line: 2, start: 0, end: 2 }, { line: 3, start: 0, end: 1 }]);
		strictEqual(repo.findingExcerpt(text, { ...hit, line: undefined }), null);
		const capped = repo.findingExcerpt(`${"z".repeat(repo.EXCERPT_LINE_CHARS + 5)}`, { ...hit, line: 1, occurrences: [] });
		strictEqual(capped?.lines[0]?.length, repo.EXCERPT_LINE_CHARS);
		const accounts = repo.accountTerms({ home: "/var/empty/fixture-owner", user: "fixture-owner" });
		ok(repo.repoAllowable(hit, accounts));
		ok(!repo.repoAllowable({ ...hit, rule: "user-home-path" }, accounts));
		ok(!repo.repoAllowable({ ...hit, rule: "private-list", value: "fixture-owner" }, accounts));
		ok(!repo.repoAllowable({ ...hit, occurrences: [] }, accounts));
		ok(!repo.repoAllowable({ ...hit, occurrences: undefined }, accounts));
	} },
	{ name: "bug-381-a-failed-scan-names-its-own-reason", run: ({ guard }) => {
		const row = (type: string, error: unknown) => JSON.stringify({ type, status: "not_scanned", error });
		deepStrictEqual(guard.classifyScan(2, ["null", "[]", "{}", row("summary", "scan_execution_failed")].join("\n")),
			{ kind: "unable", reason: "scan_execution_failed" });
		deepStrictEqual(guard.classifyScan(3, `${row("summary", "baseline_probe_failed")}\n`), { kind: "unable", reason: "baseline_probe_failed" });
		deepStrictEqual(guard.classifyScan(2, `noise\n{not json\n${row("finding", "other_code")}\n${row("summary", "scan_execution_failed")}\n`),
			{ kind: "unable", reason: "scan_execution_failed" });
		for (const error of ["Not a code", "x".repeat(65), null, 3]) {
			deepStrictEqual(guard.classifyScan(3, `${row("summary", error)}\n`), { kind: "unable", reason: "baseline_unavailable" }, String(error));
		}
		deepStrictEqual(guard.classifyScan(2, ""), { kind: "unable", reason: "scan_exit_2" });
		deepStrictEqual(guard.classifyScan(null, `${row("finding", "other_code")}\n`), { kind: "unable", reason: "scan_exit_signal" });
		deepStrictEqual(guard.classifyScan(3, `${row("summary", "x".repeat(64))}\n`), { kind: "unable", reason: "x".repeat(64) });
	} },
	{ name: "bug-419-a-pass-closes-the-cards-of-its-session-repository-and-kind-once", run: ({ guard }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-guard-cards-"));
		try {
			let now = 1_000;
			const state = new guard.GuardState(dir, () => now);
			const card = (sessionFile: string, repo: string, mode: "commit" | "push", toolCallId: string) =>
				({ sessionFile, repo, mode, toolCallId, title: "Git security check: commit refused" });
			const ids = (cards: readonly { toolCallId: string }[]) => cards.map((c) => c.toolCallId).sort();
			const open = state.recordCard(card("/s/1.jsonl", "/r/a", "commit", "call_a"));
			state.recordCard(card("/s/1.jsonl", "/r/a", "push", "call_push"));
			state.recordCard(card("/s/1.jsonl", "/r/b", "commit", "call_b"));
			state.recordCard(card("/s/2.jsonl", "/r/a", "commit", "call_other"));
			state.dropCard(state.recordCard(card("/s/1.jsonl", "/r/a", "commit", "call_answered")));
			deepStrictEqual(state.claimClearedCards(0, "/s/1.jsonl"), []);
			state.recordPassed({ sessionFile: "/s/1.jsonl", repo: "/r/a", mode: "commit", at: 500 });
			now = 2_000;
			state.recordPassed({ sessionFile: "/s/2.jsonl", repo: "/r/b", mode: "commit", at: 2_000 });
			deepStrictEqual(state.claimClearedCards(1_000, "/s/1.jsonl"), [], "a pass before the call or of another session closes nothing");
			state.recordPassed({ sessionFile: "/s/1.jsonl", repo: "/r/a", mode: "commit", at: 2_000 });
			const cleared = state.claimClearedCards(1_000, "/s/1.jsonl");
			deepStrictEqual(cleared, [card("/s/1.jsonl", "/r/a", "commit", "call_a")]);
			// A late answer can arrive after the successful check has already removed this card.
			state.dropCard(open);
			deepStrictEqual(state.claimClearedCards(1_000, "/s/1.jsonl"), [], "a pass and a card are used once");
			state.recordPassed({ sessionFile: "/s/1.jsonl", repo: "/r/a", mode: "push", at: 2_000 });
			deepStrictEqual(ids(state.claimClearedCards(1_000, "/s/1.jsonl")), ["call_push"]);
			state.recordPassed({ sessionFile: "/s/2.jsonl", repo: "/r/a", mode: "commit", at: 2_000 });
			deepStrictEqual(ids(state.claimClearedCards(1_000, "/s/2.jsonl")), ["call_other"]);
			state.recordPassed({ sessionFile: "/s/1.jsonl", repo: "/r/b", mode: "commit", at: 2_000 });
			deepStrictEqual(ids(state.claimClearedCards(2_000, "/s/1.jsonl")), ["call_b"]);
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	{ name: "scan-guard-scopes-parse", run: ({ scan }) => {
		const ok1 = scan.parseScanArgs(["--scope", "range", "--tip", "abc", "--remote", "origin", "--progress"], "/r");
		ok(typeof ok1 !== "string" && ok1.scope === "range" && ok1.tip === "abc" && ok1.remote === "origin" && ok1.progress === true);
		const staged = scan.parseScanArgs(["--scope", "staged"], "/r");
		ok(typeof staged !== "string" && staged.scope === "staged" && staged.progress === undefined);
		const reveal = scan.parseScanArgs(["--scope", "staged", "--json", "--reveal"], "/r");
		ok(typeof reveal !== "string" && reveal.reveal === true);
		ok(typeof staged !== "string" && staged.reveal === undefined);
		for (const argv of [["--scope", "staged", "--reveal"], ["--scope", "all", "--json", "--reveal"], ["--json", "--reveal"], ["--scope", "staged", "--json", "--quiet", "--reveal"]]) {
			strictEqual(typeof scan.parseScanArgs(argv, "/r"), "string", argv.join(" "));
		}
		for (const argv of [["--scope", "range", "--tip", "a"], ["--scope", "range", "--tip", "a", "--base", "b", "--remote", "o"],
			["--scope", "staged", "--dev-ref", "dev"], ["--scope", "staged", "--exceptions", "x.txt"], ["--scope", "range", "--tip", "a", "--remote", "o", "--exceptions", "x.txt"],
			["--scope", "staged", "--tip", "a"], ["--scope", "staged", "--base", "b"], ["--scope", "git", "--remote", "o"], ["--tip", "a"], ["--scope", "range", "--base", "b"]]) {
			strictEqual(typeof scan.parseScanArgs(argv, "/r"), "string", argv.join(" "));
		}
	} },
	...borrowed(windowsSecurity, ({ guard }: Modules) => ({ guard }),
		"git-in-cmd-powershell-or-wsl-is-refused-on-windows-and-a-mac-does-not-change",
		"the-guard-folders-are-protected-in-every-windows-form-and-a-mac-keeps-its-forms",
		"a-windows-write-path-is-compared-in-any-case-and-separator-and-a-mac-path-as-before",
		"a-windows-commit-folder-is-resolved-by-windows-rules-and-a-root-path-is-left-to-the-hook",
		"the-windows-engine-memory-root-comes-from-the-profile-folder-and-a-mac-root-from-home"),
	// Bug 828: the commands of the bug and the forms the one reader knows. They need only the guard module.
	...commands.GUARDS,
];

// Bug 828: commitNoVerify is gone. The one reader does its work (options and the functions around it), and
// test/mutation/git-guard-commands.test.ts watches the reader with every guard of this file.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/security/git-guard.ts", anchor: "export function classifyScan(", lines: 13 },
	{ file: "src/security/git-guard.ts", anchor: "function writesHooksConfig(" },
	{ file: "src/security/git-guard.ts", anchor: "export function bypassReason(" },
	{ file: "src/security/git-guard.ts", anchor: "export function evalBypassReason(" },
	// Bug 397: the read-only command check and the eval cell reader (its strings hold braces, so its span is given).
	{ file: "src/security/git-guard.ts", anchor: "function readsOnly(" },
	{ file: "src/security/git-guard.ts", anchor: "function unescaped(" },
	{ file: "src/security/git-guard.ts", anchor: "function cellPieces(", lines: 72 },
	{ file: "src/security/git-guard.ts", anchor: "export function inGuardDirs(" },
	{ file: "src/security/git-guard.ts", anchor: "export function commitPlans(" },
	{ file: "src/security/git-guard.ts", anchor: "export function guardEnv(" },
	{ file: "src/security/git-guard.ts", anchor: "export function engineMemoryRoot(" },
	{ file: "src/security/git-guard.ts", anchor: "export function inMemoryStore(" },
	{ file: "src/security/git-guard.ts", anchor: "export function withoutGuardEnv(" },
	{ file: "src/security/git-guard.ts", anchor: "export function parsePushInput(" },
	{ file: "src/security/git-guard.ts", anchor: "export function pushScopes(" },
	{ file: "src/security/git-guard.ts", anchor: "\thasPass(key: string): boolean {" },
	{ file: "src/security/git-guard.ts", anchor: "\tprivate approvalName(" },
	{ file: "src/security/git-guard.ts", anchor: "\tapprove(key: string, sessionFile: string | null, at = this.now()): void {", lines: 1 },
	{ file: "src/security/git-guard.ts", anchor: "\tconsumeApproval(key: string, sessionFile: string | null): boolean {" },
	{ file: "src/security/git-guard.ts", anchor: "\tclaimDenials(since: number, sessionFile: string | null): GuardDenial[] {" },
	// Bugs 419 and 381: the shared claim, the cards a pass closes, and the scan's own failure reason.
	{ file: "src/security/git-guard.ts", anchor: "\tprivate claim<T>(" },
	{ file: "src/security/git-guard.ts", anchor: "\trecordCard(card: GuardCard): string {" },
	{ file: "src/security/git-guard.ts", anchor: "\tdropCard(name: string): void {", lines: 1 },
	// Bug 499: the home and the gateway of the session hook in a task host.
	{ file: "src/security/git-guard.ts", anchor: "export function guardHome(" },
	{ file: "src/security/git-guard.ts", anchor: "export function guardScanEnv(" },
	{ file: "src/security/git-guard.ts", anchor: "\trecordPassed(pass: GuardPass): void {", lines: 1 },
	{ file: "src/security/git-guard.ts", anchor: "\tclaimClearedCards(since: number, sessionFile: string): GuardCard[] {" },
	{ file: "src/security/git-guard.ts", anchor: "function scanError(", lines: 12 },
	{ file: "src/security/git-guard.ts", anchor: "\tclaimEngineDenials(): " },
	{ file: "src/security/git-guard.ts", anchor: "export function hookSessionFile(" },
	{ file: "src/security/git-guard.ts", anchor: "export function guardCard(" },
	{ file: "src/cli/scan.ts", anchor: "if (scope === \"range\" ? tip === undefined", lines: 3 },
	{ file: "src/cli/scan.ts", anchor: "if (guardScope && (values.has", lines: 2 },
	// Work 5e22b96e: the found text on the card, "allow and proceed", and the allow line the gateway reads.
	{ file: "src/security/git-guard.ts", anchor: "function rowExcerpt(" },
	{ file: "src/security/git-guard.ts", anchor: "function revealed(" },
	{ file: "src/security/git-guard.ts", anchor: "function allowOf(" },
	{ file: "src/security/git-guard.ts", anchor: "const printable = ", lines: 1 },
	{ file: "src/security/git-guard.ts", anchor: "function inlineCode(" },
	{ file: "src/security/git-guard.ts", anchor: "function windowed(" },
	{ file: "src/security/git-guard.ts", anchor: "function excerptBlock(" },
	{ file: "src/security/git-guard.ts", anchor: "function foundDetail(" },
	{ file: "src/security/git-guard.ts", anchor: "export function withGuardAllow(" },
	{ file: "src/security/git-guard.ts", anchor: "export function takeGuardAllow(" },
	{ file: "src/security/repo-scan.ts", anchor: "export function findingExcerpt(" },
	{ file: "src/security/repo-scan.ts", anchor: "export function repoAllowable(" },
];

export const load = async (src: string): Promise<Modules> => ({
	guard: await import(join(src, "security/git-guard.ts")),
	scan: await import(join(src, "cli/scan.ts")),
	repo: await import(join(src, "security/repo-scan.ts")),
}) as Modules;
