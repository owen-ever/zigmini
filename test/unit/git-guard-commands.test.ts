import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { CASES, FOLDER_CASES, type Real } from "./git-guard-commands.guards.ts";

// Bug 828: the table of git-guard-commands.guards.ts says what real git does with each command. Here bash and zsh run the
// commands with real git in temporary repositories, so the guard is measured against git and not against our reading of git.
// The marker hooks reach git the way the guard hands over its own hooks: in the environment. The names are built at run time,
// because a guard that reads the text of this file must not take them for a way around it.

const SHELLS = ["/bin/bash", "/bin/zsh"].filter((shell) => existsSync(shell));
const HOOKS = ["pre-commit", "pre-push"];
const configName = (part: string): string => ["GIT", "CONFIG", part].join("_");

let temp = "";
let marks = "";
let plainEnv: Record<string, string> = {};
let hookedEnv: Record<string, string> = {};

const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, env: plainEnv, encoding: "utf8" }).trim();

beforeAll(() => {
	temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-git-guard-commands-")));
	marks = join(temp, "marks");
	const [home, scratch, hooks, fixture] = ["home", "tmp", "hooks", "fixture"].map((name) => join(temp, name)) as [string, string, string, string];
	for (const dir of [home, scratch, hooks, fixture]) mkdirSync(dir);
	const email = ["t", "example.invalid"].join("@");
	writeFileSync(join(home, ".gitconfig"), `[user]\n\tname = t\n\temail = ${email}\n[init]\n\tdefaultBranch = dev\n[receive]\n\tadvertisePushOptions = true\n`);
	for (const name of HOOKS) writeFileSync(join(hooks, name), `#!/bin/sh\necho ${name} >> '${marks}'\nexit 0\n`, { mode: 0o755 });
	plainEnv = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: home, TMPDIR: scratch };
	hookedEnv = { ...plainEnv, [configName("COUNT")]: "1", [configName("KEY_0")]: ["core", "hooksPath"].join("."), [configName("VALUE_0")]: hooks };

	const repo = join(fixture, "repo");
	git(fixture, "init", "-q", "--bare", "remote.git");
	git(fixture, "init", "-q", "repo");
	git(repo, "remote", "add", "origin", "../remote.git");
	const write = (text: string): void => { writeFileSync(join(repo, "a.txt"), text); git(repo, "add", "a.txt"); };
	write("one\n");
	git(repo, "commit", "-q", "-m", "one");
	git(repo, "push", "-q", "origin", "dev");
	write("two\n");
	git(repo, "commit", "-q", "-m", "two");
	write("three\n");
});
afterAll(() => { rmSync(temp, { recursive: true, force: true }); });

/** Runs the command in a fresh copy of the fixture and reads what moved and which hook left its mark. */
function observe(shell: string, command: string) {
	const work = join(temp, "work");
	rmSync(work, { recursive: true, force: true });
	rmSync(marks, { force: true });
	cpSync(join(temp, "fixture"), work, { recursive: true });
	const repo = join(work, "repo");
	const heads = () => ({ head: git(repo, "rev-parse", "HEAD"), remote: git(join(work, "remote.git"), "rev-parse", "dev") });
	const before = heads();
	const run = spawnSync(shell, ["-c", command], { cwd: repo, env: hookedEnv, encoding: "utf8", timeout: 20_000, input: "" });
	const after = heads();
	const did = after.remote !== before.remote ? "push" : after.head !== before.head ? "commit" : "none";
	const ranHooks = existsSync(marks) ? readFileSync(marks, "utf8").split("\n") : [];
	const got: Real = did === "none" ? "none" : ranHooks.includes(`pre-${did}`) ? "ran" : "skipped";
	const stderr = (run.stderr ?? "").split("\n")[0]!.replaceAll(temp, "<tmp>");
	// A shell that did not start or ran into the time limit proves nothing about the command.
	return { got: run.error ? `no result: ${(run.error as NodeJS.ErrnoException).code}` : got, did, exit: run.status, stderr };
}

test("real git, in bash and zsh, does what each bug 828 case says", () => {
	expect(SHELLS).toContain("/bin/bash");
	const cases = CASES.filter((c) => c.real !== undefined && (!c.mac || process.platform === "darwin"));
	const mismatches: object[] = [];
	for (const shell of SHELLS) {
		for (const { command, real } of cases) {
			const seen = observe(shell, command);
			if (seen.got !== real) mismatches.push({ shell: basename(shell), command, expected: real, ...seen });
		}
	}
	console.log(`LIVE_ORACLE shells=${SHELLS.map((shell) => basename(shell)).join(",")} cases=${cases.length} runs=${cases.length * SHELLS.length} mismatches=${mismatches.length}`);
	expect(mismatches).toEqual([]);
}, 600_000);

test("bash and zsh change the guard's folders as each bug 860 case says", () => {
	const home = join(temp, "folder-home"), guardFolder = join(home, ".zigmini", "git-guard");
	const files = ["hooks/pre-commit", "state/a.json", "state/denials/b.json"];
	const mismatches: object[] = [];
	for (const shell of SHELLS) {
		for (const { command, changes } of FOLDER_CASES) {
			rmSync(home, { recursive: true, force: true });
			for (const file of [...files.map((name) => join(guardFolder, name)), join(home, ".zigmini", "git-guard-old", "a.json"), join(home, "cwd", "a.tmp")]) {
				mkdirSync(dirname(file), { recursive: true });
				writeFileSync(file, "x\n");
			}
			const run = spawnSync(shell, ["-c", command], { cwd: join(home, "cwd"), env: { ...plainEnv, HOME: home }, encoding: "utf8", timeout: 20_000, input: "" });
			const changed = files.some((name) => !existsSync(join(guardFolder, name)));
			if (run.error || changed !== changes) mismatches.push({ shell: basename(shell), command, expected: changes, changed, exit: run.status });
		}
	}
	expect(mismatches).toEqual([]);
}, 60_000);

test("the guard refuses exactly the commands whose hook real git skips", () => {
	const wrong = CASES.filter(({ reason, real, limit }) => {
		if (limit) return reason !== null || real !== "skipped";
		return (real === "skipped" && reason === null) || (real === "ran" && reason !== null);
	});
	expect(wrong).toEqual([]);
});
