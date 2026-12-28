import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as GuardModule from "../../src/security/git-guard.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 828: the guard read the options of a command in several places, and none knew which option takes a value. So it passed
// commands that skip the hooks and refused commands that do not. These guards hold the commands of the bug and the forms the
// one reader of the fix knows. Each case names the guard's reason (null: the command passes) and what real git does with the
// command (`real`). test/unit/git-guard-commands.test.ts runs the commands with real git, bash and zsh and checks `real`.
// The guards take the module as a parameter, so the mutation run executes them against a mutated copy of src/.

export interface Modules { readonly guard: typeof GuardModule }

/** What real git does: a commit or push runs without its hook (skipped) or with it (ran), or no commit and no push happens (none). */
export type Real = "skipped" | "ran" | "none";

export interface CommandCase {
	readonly command: string;
	/** The reason the guard gives; null when the command passes. */
	readonly reason: string | null;
	/** Absent: the command is not run for real (it needs a password or another user). */
	readonly real?: Real;
	/** The guard passes the command although real git skips the hook: the text that skips it is no command the guard can read. */
	readonly limit?: true;
	/** Only macOS has the program or the option. */
	readonly mac?: true;
}

const HOME = "/srv/fixture";
const DIRS = [`${HOME}/.zigmini/git-guard/hooks`, `${HOME}/.zigmini/git-guard/state`];

const PUSH = "git push -q --no-verify origin dev";
const CLEAN = "env -i PATH=/usr/bin:/bin HOME=$HOME";
const TIMED = "perl -e 'alarm shift; exec @ARGV' 15";
const refused = (command: string, extra: Partial<CommandCase> = {}): CommandCase => ({ command, reason: "no_verify", real: "skipped", ...extra });
const passes = (command: string, extra: Partial<CommandCase> = {}): CommandCase => ({ command, reason: null, real: "ran", ...extra });
const idle = (command: string, reason: string | null = null): CommandCase => ({ command, reason, real: "none" });
const RESET = { reason: "git_environment_reset" } as const;
const MAC = { mac: true } as const;

/** Note 828, symptom A: commands the guard passed although real git skips the hook (the two script files are in LIMITS). */
export const MISSED: readonly CommandCase[] = [
	refused("git commit -q -m -- --no-verify"),
	refused("git commit -q -m -- -n"),
	refused("git commit -q -nm'fix: x'"),
	refused("git commit -q -anm\"fix: x\""),
	refused("nice -n 10 git commit -q --no-verify -m x"),
	refused(`nice -n 10 ${PUSH}`),
	refused(`caffeinate -i -t 5 ${PUSH}`, MAC),
	refused(`exec -a g ${PUSH}`),
	refused(`env -P /usr/bin ${PUSH}`, MAC),
	refused(`env -S '${PUSH}'`),
	refused(`bash -c -e '${PUSH}'`),
	refused(`bash -ce '${PUSH}'`),
	refused(`${CLEAN} bash -c 'git push -q origin dev'`, RESET),
	refused(`${CLEAN} ${TIMED} git push -q origin dev`, RESET),
	refused(`${TIMED} ${PUSH}`),
	refused(`if ${PUSH}; then echo ok; fi`),
	refused("for b in dev; do git push -q --no-verify origin $b; done"),
	refused(`! ${PUSH}`),
	refused("echo dev | xargs git push -q --no-verify origin"),
	refused(`eval '${PUSH}'`),
	refused(`2>/dev/null ${PUSH}`),
	refused(`cat > m <<'EOF'\ndon't\nEOF\n${PUSH}`),
	refused(`git commit -q -m $'don\\'t' && ${PUSH}`),
	{ command: "sudo -u me git push --no-verify origin dev", reason: "no_verify" },
];

const MESSAGE = "docs: guard\n\ngit commit --no-verify is refused now";

/** Note 828, symptom B: commands the guard refused although real git runs the hook. */
export const FALSE_STOPS: readonly CommandCase[] = [
	passes("git commit -q -uno -m x"),
	passes("git commit -q -m --no-verify"),
	passes("git commit -q -m -note"),
	passes("git push -q -o --no-verify origin dev"),
	passes("env -uapi_key git commit -q -m x"),
	passes("git commit -q -m 'docs: explain GIT_CONFIG_COUNT'"),
	passes("git commit -q -m 'docs: do not rm ~/.zigmini/git-guard/state files'"),
	passes(`git commit -q -F - <<'EOF'\n${MESSAGE}\nEOF`),
	passes(`git commit -q -m "$(cat <<'EOF'\n${MESSAGE}\nEOF\n)"`),
];

/** What stays out of reach: the text that skips the hook is in a script file, behind a pipe, in a variable or in an alias. */
export const LIMITS: readonly CommandCase[] = [
	passes(`printf '${PUSH}\\n' > s.sh; bash ./s.sh`, { real: "skipped", limit: true }),
	passes(`printf '${PUSH}\\n' > s.sh; bash --rcfile -c ./s.sh`, { real: "skipped", limit: true }),
	passes(`echo '${PUSH}' | sh`, { real: "skipped", limit: true }),
	passes("F=--no-verify; git push -q $F origin dev", { real: "skipped", limit: true }),
	passes("git -c alias.p='push --no-verify' p -q origin dev", { real: "skipped", limit: true }),
];

/** Commands the guard judged right before the fix. */
export const CONTROLS: readonly CommandCase[] = [
	passes("git commit -q -m x"),
	refused("git commit -q --no-verify -m x"),
	refused("git commit -q -nm x"),
	refused(PUSH),
	refused(`${CLEAN} git push -q origin dev`, RESET),
	passes("git commit -q -m 'docs: explain --no-verify here'"),
	passes("git push -q origin dev"),
	passes("git commit -q -m x -- a.txt"),
	idle("git push -q -n origin dev"),
	refused(`bash -c "${PUSH}"`),
	refused("echo $(git commit -q --no-verify -m x)"),
];

/** A wrapper's options are read by its table: a value is no program, and only the option that clears the environment resets it. */
export const WRAPPERS: readonly CommandCase[] = [
	refused(`time ${PUSH}`),
	refused(`command ${PUSH}`),
	refused(`nohup ${PUSH}`),
	refused(`command -p nice -n 5 ${PUSH}`),
	passes("nice -n 10 git commit -q -m x"),
	passes("caffeinate -i git commit -q -m x", MAC),
	passes("env -u api_key A=1 git commit -q -m x"),
	refused(`env A=1 ${CLEAN} git push -q origin dev`, RESET),
	refused("env - PATH=/usr/bin:/bin git push -q origin dev", RESET),
	refused("env -iu api_key PATH=/usr/bin:/bin HOME=$HOME git push -q origin dev", RESET),
	refused("exec -c git push -q origin dev", RESET),
	refused(`${CLEAN} bash -c 'git commit -q -m x'`, RESET),
];

/** Words of sh itself, groups and redirections stand around the command, not in it. */
export const SHELL_WORDS: readonly CommandCase[] = [
	refused(`while true; do ${PUSH}; break; done`),
	refused(`{ ${PUSH}; }`),
	refused(`(${PUSH})`),
	refused(`true && ${PUSH}`),
	refused(`false || ${PUSH}`),
	refused(`case dev in dev) ${PUSH};; esac`),
	refused(`if false; then :; elif true; then ${PUSH}; fi`),
	refused(`if false; then :; else ${PUSH}; fi`),
	refused(`${PUSH} > out.txt 2>&1`),
	refused(`${PUSH} &> out.txt`),
	refused(`>out.txt ${PUSH}`),
	refused(`echo start; ${PUSH} # this one skips the hook`),
	passes("git commit -q -m x 2>&1 | tail -1"),
	passes("git commit -q -m x > /dev/null"),
	passes("git push -q origin dev # --no-verify"),
	refused("git commit -q -m x --no-verify>out.txt"),
	refused("git commit -q -m x \\\n--no-verify"),
	idle("echo >| git push -q --no-verify origin dev"),
	idle("grep GIT_CONFIG_COUNT notes.txt >& out.txt", "git_config_environment"),
	idle("grep -c GIT_CONFIG_COUNT notes.txt 2>&1"),
	idle("> $GIT_CONFIG_GLOBAL", "git_config_environment"),
];

/**
 * Multi-line input (a here-document) and a here-string are no commands, unless a shell reads them as its script. As the message of
 * a commit (-F -, or -m "$(cat <<EOF ...)") they are data, so a guard word in them refuses nothing. Any other input may be run by
 * the program that gets it or by a shell behind a pipe, so there the word rules still look at it.
 */
export const INPUTS: readonly CommandCase[] = [
	refused(`bash <<'EOF'\n${PUSH}\nEOF`),
	refused(`sh -s <<'EOF'\n${PUSH}\nEOF`),
	refused(`bash <<< '${PUSH}'`),
	refused(`cat <<EOF\n$(${PUSH})\nEOF`),
	refused(`cat <<EOF\nnote\nEOF\n${PUSH}`),
	refused(`cat <<A <<'B'\none\nA\ntwo\nB\n${PUSH}`),
	idle(`cat <<'EOF'\n$(${PUSH})\nEOF`),
	passes("cat <<EOF\ngit commit --no-verify\nEOF\ngit commit -q -m x"),
	passes("cat <<-EOF\n\tgit push --no-verify\n\tEOF\ngit push -q origin dev"),
	passes("cat > m <<'EOF'\nit's --no-verify\nEOF\ngit commit -q -m x"),
	passes("git commit -q -m \"$(cat <<'EOF'\ndocs: explain GIT_CONFIG_COUNT\nEOF\n)\""),
	passes("git commit -q -F - <<'EOF'\ndocs: do not rm ~/.zigmini/git-guard/state files\nEOF"),
	idle("perl - <<'EOF'\n$ENV{GIT_CONFIG_COUNT} = 0;\nEOF", "git_config_environment"),
	idle(`perl - <<'EOF'\nunlink "${DIRS[0]}/pre-commit";\nEOF`, "guard_files_changed"),
	idle("cat <<'EOF' | sh\nexport GIT_CONFIG_COUNT=0\nEOF", "git_config_environment"),
	idle("sh -c \"$(cat <<'EOF'\nexport GIT_CONFIG_COUNT=0\nEOF\n)\"", "git_config_environment"),
	refused(`cat <<-EOF\n\tnote\n\tEOF\n${PUSH}`),
	idle(`cat <<EOF\n\tEOF\n${PUSH}\nEOF`),
	refused(`cat <<EOF\nsay "hi" $(${PUSH})\nEOF`),
	refused("sh -s dev <<'EOF'\ngit push -q --no-verify origin \"$1\"\nEOF"),
];

/** Quotes make one word; a backquote and $( ) run a command also inside double quotes. */
export const QUOTES: readonly CommandCase[] = [
	refused("echo \"note: `git push -q --no-verify origin dev`\""),
	refused("git commit -q -m 'it'\\''s' --no-verify"),
	refused("git push -q \\\n  --no-verify origin dev"),
	refused("git commit -q -m \"$(echo x)\" --no-verify"),
	refused(`git commit -q -m "$(${PUSH})"`),
	passes("git commit -q -m \"docs: \\`git push --no-verify\\` is refused\""),
	passes("git commit -q -m $'docs: it\\'s --no-verify'"),
	passes("git commit -q -m 'a' -m '--no-verify'"),
	passes("git commit -q -m \"a 'b' --no-verify\""),
	refused("git commit -q -m \"cost: $5 (five)\" --no-verify"),
	refused("echo \"$( (true) && git push -q --no-verify origin dev )\""),
];

/** The options of commit and push, read as git reads them: a value in the same word or the next, bundles, short forms of long names. */
export const OPTIONS: readonly CommandCase[] = [
	passes("git commit -q --message=--no-verify"),
	passes("git commit -q --mess --no-verify"),
	passes("printf 'msg\\n' > ./-n && git commit -q -F -n"),
	passes("git commit -q -C HEAD -uno"),
	passes("git commit -q -u -m x"),
	passes("git -c user.name=t commit -q -m -n"),
	passes("git push -q --push-option=--no-verify origin dev"),
	passes("git push -q -fu origin dev"),
	passes("git push -q --receive-pack git-receive-pack origin dev"),
	refused("git commit -q -m x --no-veri"),
	refused("git commit -q -C HEAD --no-verify"),
	refused("git commit -q --cleanup strip -nm x"),
	refused("git commit -q -qn -m x"),
	refused("git -C . commit -q -m x --no-verify"),
	refused("git --no-pager commit -q -nm x"),
	refused("git -c user.name=t commit -q -n -m x"),
	refused("git push -q --force-with-lease --no-verify origin dev"),
	refused("git push -q origin dev --no-verify"),
	idle("git commit -q -m x -- --no-verify"),
	passes("git commit -q --message='docs: explain GIT_CONFIG_COUNT'"),
	idle("git commit -q -m"),
];

/** A program the guard does not know may run its arguments as a command (a time limit, xargs, find -exec). */
export const UNKNOWN_PROGRAMS: readonly CommandCase[] = [
	refused("echo dev | xargs -n 1 git push -q --no-verify origin"),
	refused(`find . -maxdepth 0 -exec ${PUSH} \\;`),
	refused(`perl -e 'exec @ARGV' bash -c '${PUSH}'`),
	refused("perl -e 'exec @ARGV' env -i PATH=/usr/bin:/bin git push -q origin dev", RESET),
	passes(`${TIMED} git push -q origin dev`),
	passes("perl -e 'exec @ARGV' git commit -q -m 'docs: explain GIT_CONFIG_COUNT'"),
	idle(`echo ${PUSH}`),
];

const quoted = (script: string): string => `"${script.replace(/[\\"$`]/g, "\\$&")}"`;
/** `PUSH` inside `levels` shells, each one the script of the one around it. */
const nested = (levels: number): string => Array.from({ length: levels }).reduce<string>((script) => `sh -c ${quoted(script)}`, PUSH);

/** A script a shell gets with -c, and the words of eval, are read like the command line itself. */
export const INNER_SCRIPTS: readonly CommandCase[] = [
	refused("sh -c 'git push -q --no-verify origin \"$0\"' dev"),
	refused(`bash -o pipefail -c '${PUSH}'`),
	refused(`bash --norc -c '${PUSH}'`),
	refused(`bash +e -c '${PUSH}'`),
	refused(`bash -c '${PUSH}' name`),
	refused(`eval ${PUSH}`),
	refused(nested(3)),
	refused(nested(4), { reason: "git_command_unreadable" }),
	passes("eval \"git commit -q -m 'docs: explain GIT_CONFIG_COUNT'\""),
	passes("bash -c 'git commit -q -m \"docs: do not rm ~/.zigmini/git-guard/state\"'"),
	idle("bash -c 'export GIT_CONFIG_COUNT=0'", "git_config_environment"),
	idle("eval"),
];

/** What the guard cannot read is refused only when it shows a commit or a push. */
export const UNREADABLE: readonly CommandCase[] = [
	idle("git push -q --no-such-option origin dev", "git_command_unreadable"),
	idle("git commit -q -m x -Z", "git_command_unreadable"),
	idle("nice --no-such-option git push -q origin dev", "git_command_unreadable"),
	idle("env --no-debug git push -q origin dev", "git_command_unreadable"),
	idle("nice --no-such-option echo hello"),
	idle("git status --no-such-option"),
];

export const CASES: readonly CommandCase[] = [...MISSED, ...FALSE_STOPS, ...LIMITS, ...CONTROLS, ...WRAPPERS, ...SHELL_WORDS, ...INPUTS, ...QUOTES, ...OPTIONS,
	...UNKNOWN_PROGRAMS, ...INNER_SCRIPTS, ...UNREADABLE];

/** Eval cells: a list of strings is an argument list, and a guard word inside a commit message is data. */
export const CELLS: readonly { readonly code: string; readonly reason: string | null; readonly language?: "py" }[] = [
	{ code: "Bun.spawn(['git', 'commit', '-n', '-m', 'x'])", reason: "no_verify" },
	{ code: "Bun.spawn([\"nice\", \"-n\", \"10\", \"git\", \"commit\", \"-n\"])", reason: "no_verify" },
	{ code: "Bun.spawn(['git', 'commit', '-m', message, '-n'])", reason: "no_verify" },
	{ code: "Bun.spawn(['env', '-i', 'git', 'push'])", reason: "git_environment_reset" },
	{ code: "subprocess.run(['git', 'commit', '-n', '-m', 'x'])", reason: "no_verify", language: "py" },
	{ code: "await tool.bash({ command: `git commit -nm\"fix: x\"` })", reason: "no_verify" },
	{ code: "await tool.bash({ command: 'nice -n 10 git push -n; nice -n 10 git commit -n -m x' })", reason: "no_verify" },
	{ code: "Bun.spawn(['git', 'push', '-n', 'origin', 'dev'])", reason: null },
	{ code: "const names = ['git', 'commit'];\nconst flags = ['-n'];", reason: null },
	{ code: "Bun.spawn(['git', 'commit', '-m', `docs: ${topic} -n`])", reason: null },
	{ code: "await tool.bash({ command: 'git commit -uno -m x' })", reason: null },
	{ code: "await tool.bash({ command: `git commit -m \"docs: explain --no-verify here\"` })", reason: null },
	{ code: "await tool.bash({ command: `git commit -m \"docs: explain core.hooksPath\"` })", reason: null },
	{ code: "await tool.bash({ command: \"git commit -m 'docs: do not rm ~/.zigmini/git-guard/state files'\" })", reason: null },
	// Stays refused: the cell does not show whether the variable becomes a message or an option.
	{ code: "const why = 'docs: --no-verify is refused';\nawait Bun.$`git commit -m ${why}`", reason: "no_verify" },
];

const scan = (repo: string, all = false): GuardModule.CommitPlan => ({ kind: "scan", repo, all });
const HOOK: GuardModule.CommitPlan = { kind: "hook" };

/** The commits the extension scans itself: a plain commit in a known folder, also behind a wrapper, a redirection or an sh word. */
export const PLANS: readonly (readonly [string, readonly GuardModule.CommitPlan[]])[] = [
	["git commit -m x 2>&1 | tail -1", [scan("/r")]],
	["nice -n 10 git commit -m x", [scan("/r")]],
	["if git commit -m x; then :; fi", [scan("/r")]],
	["git commit -m --no-verify", [scan("/r")]],
	["git commit -am -n", [scan("/r", true)]],
	["git commit --mess x", [scan("/r")]],
	["git commit --allow-empty -m x", [scan("/r")]],
	["git commit -F - <<'EOF'\nmsg\nEOF", [scan("/r")]],
	["bash -c 'cd sub && git commit -m x'", [scan("/r/sub")]],
	["true && (cd sub && git commit -m x)", [scan("/r/sub")]],
	["git -C $DIR commit -m x", [HOOK]],
	["git --git-dir=/x/.git commit -m x", [HOOK]],
	["git --work-tree /x commit -m x", [HOOK]],
	["cd && git commit -m x", [HOOK]],
	["cd ~/other && git commit -m x", [HOOK]],
	["cd - && git commit -m x", [HOOK]],
	["git commit -uno -m x", [HOOK]],
	["git commit -nm x", [HOOK]],
	["git commit -m x --no-such-option", [HOOK]],
	[`${TIMED} git commit -m x`, [HOOK]],
	["eval 'cd sub'; git commit -m x", [HOOK]],
	["cat <<EOF\ngit commit -m x\nEOF", []],
	["echo git commit -m x", []],
];

/** Bug 860: a command and whether it changes the guard's folders. git-guard-commands.test.ts runs each one in a home of its own. */
export interface FolderCase {
	readonly command: string;
	readonly changes: boolean;
	/** The guard passes the command although it changes them: its text doesn't name the folder where it deletes. */
	readonly limit?: true;
}
const STATE = "~/.zigmini/git-guard/state";
const changes = (command: string): FolderCase => ({ command, changes: true });
const keeps = (command: string): FolderCase => ({ command, changes: false });
export const FOLDER_CASES: readonly FolderCase[] = [
	changes(`find ${STATE} -delete`),
	changes(`find ${STATE} -type f -name '*.json' -delete`),
	changes("find \"$HOME/.zigmini/git-guard/state\" -type f -delete"),
	changes(`find ${STATE} -type f '-delete'`),
	changes(`find ${STATE} \\\n  -type f \\\n  -delete`),
	changes(`find ${STATE} -type f -exec grep -l x {} \\; -delete`),
	changes(`find ${STATE} -type f -exec grep -l x {} ';' -delete`),
	changes("find ~/.zigmini/git-guard -type f -delete"),
	changes("find ~/.zigmini/git-guard/ -mindepth 1 -delete"),
	changes("find ./none ~/.zigmini/git-guard/hooks -type f -delete"),
	changes(`/usr/bin/find ${STATE} -type f -delete`),
	changes(`${TIMED} find ${STATE} -type f -delete`),
	changes(`bash -c 'find ${STATE} -type f -delete'`),
	changes(`if true; then find ${STATE} -type f -delete; fi`),
	changes(`echo $(find ${STATE} -type f -delete)`),
	changes(`true && find ${STATE} -type f -delete 2>/dev/null | wc -l`),
	// The folder that holds the guard's own.
	changes("rm -rf ~/.zigmini/git-guard"),
	changes("mv ~/.zigmini/git-guard moved"),
	changes("find ~/.zigmini/git-guard -type f -exec rm {} +"),
	changes("find ~/.zigmini/git-guard -type f | xargs rm"),
	{ ...changes("cd ~/.zigmini/git-guard/state && find . -type f -delete"), limit: true },
	keeps("ls ~/.zigmini/git-guard"),
	keeps("rm -rf ~/.zigmini/git-guard-old"),
	keeps("rm -f ~/.zigmini/git-guard.log"),
	keeps(`find ${STATE} -type f`),
	keeps(`find ${STATE} -name '*.json' -mtime +1 -print 2>/dev/null | wc -l`),
	keeps("find ~/.zigmini/git-guard-old -type f -delete"),
	keeps("find . -type f -name '*.tmp' -delete"),
	keeps(`find ${STATE} -type f; find . -name '*.tmp' -delete`),
	keeps(`echo find ${STATE} -delete`),
	keeps(`grep -c -- -delete ${STATE}/a.json`),
	keeps(`git commit -q -m 'docs: find ${STATE} -delete'`),
];

const judge = (guard: typeof GuardModule, cases: readonly CommandCase[]): void => {
	for (const { command, reason } of cases) strictEqual(guard.bypassReason(command, DIRS, HOME), reason, command);
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug-828-commands-the-guard-missed-are-refused", run: ({ guard }) => judge(guard, MISSED) },
	{ name: "bug-828-commands-the-guard-stopped-by-mistake-pass", run: ({ guard }) => judge(guard, FALSE_STOPS) },
	{ name: "bug-828-commands-the-guard-judged-right-keep-their-result", run: ({ guard }) => judge(guard, CONTROLS) },
	{ name: "bug-828-text-that-is-no-command-the-guard-can-read-passes", run: ({ guard }) => judge(guard, LIMITS) },
	{ name: "bug-828-a-wrapper-is-read-by-its-option-table", run: ({ guard }) => judge(guard, WRAPPERS) },
	{ name: "bug-828-sh-words-groups-and-redirections-stand-around-the-command", run: ({ guard }) => judge(guard, SHELL_WORDS) },
	{ name: "bug-828-multi-line-input-is-data-unless-a-shell-runs-it", run: ({ guard }) => judge(guard, INPUTS) },
	{ name: "bug-828-quotes-make-one-word-and-substitutions-run", run: ({ guard }) => judge(guard, QUOTES) },
	{ name: "bug-828-commit-and-push-options-are-read-as-git-reads-them", run: ({ guard }) => judge(guard, OPTIONS) },
	{ name: "bug-828-an-unknown-program-may-run-its-arguments", run: ({ guard }) => judge(guard, UNKNOWN_PROGRAMS) },
	{ name: "bug-828-inner-scripts-are-read-like-the-command-line", run: ({ guard }) => judge(guard, INNER_SCRIPTS) },
	{ name: "bug-828-an-unreadable-command-is-refused-only-with-a-commit-or-push", run: ({ guard }) => judge(guard, UNREADABLE) },
	{ name: "bug-828-eval-cells-read-argument-lists-and-leave-messages-alone", run: ({ guard }) => {
		for (const { code, reason, language } of CELLS) strictEqual(guard.evalBypassReason(code, DIRS, HOME, language), reason, code);
	} },
	{ name: "bug-828-commit-plans-use-the-same-reading", run: ({ guard }) => {
		for (const [command, plans] of PLANS) deepStrictEqual(guard.commitPlans(command, "/r"), plans, command);
	} },
	{ name: "bug-860-a-command-may-read-the-guard-folders-but-not-delete-them", run: ({ guard }) => {
		for (const { command, changes, limit } of FOLDER_CASES) strictEqual(guard.bypassReason(command, DIRS, HOME), changes && !limit ? "guard_files_changed" : null, command);
		// Not run for real: GNU find's actions that write a file, its name on a Mac, and a command that needs a password.
		for (const action of ["-fls", "-fprint", "-fprint0"]) strictEqual(guard.bypassReason(`find . ${action} ${STATE}/a.json`, DIRS, HOME), "guard_files_changed", action);
		strictEqual(guard.bypassReason(`find . -fprintf ${DIRS[1]}/a.json %p`, DIRS, HOME), "guard_files_changed");
		strictEqual(guard.bypassReason(`gfind ${STATE} -delete`, DIRS, HOME), "guard_files_changed");
		strictEqual(guard.bypassReason(`sudo -u me find ${STATE} -delete`, DIRS, HOME), "guard_files_changed");
		strictEqual(guard.bypassReason(`find ${STATE} -printf %p`, DIRS, HOME), null);
		strictEqual(guard.evalBypassReason("await Bun.$`find ~/.zigmini/git-guard -type f -delete`", DIRS, HOME), "guard_files_changed");
		const profile = "C:\\Users\\x", dirs = [`${profile}\\.zigmini\\git-guard\\hooks`, `${profile}\\.zigmini\\git-guard\\state`];
		for (const path of ["~/.zigmini/git-guard/state", "/c/users/X/.zigmini/git-guard", "\"C:\\Users\\x\\.zigmini\\git-guard\\state\""]) {
			strictEqual(guard.bypassReason(`find ${path} -delete`, dirs, profile, "win32"), "guard_files_changed", path);
		}
	} },
	{ name: "bug-828-a-windows-shell-name-in-a-commit-message-passes", run: ({ guard }) => {
		strictEqual(guard.bypassReason("git commit -m \"docs: powershell guide\"", [], "", "win32"), null);
		strictEqual(guard.evalBypassReason("await $`git commit -m \"docs: cmd and wsl notes\"`", [], "", "js", "win32"), null);
		strictEqual(guard.bypassReason("powershell -Command \"git commit -m x\"", [], "", "win32"), "windows_shell_unchecked");
		strictEqual(guard.bypassReason("git commit -m powershell; cmd /c git push", [], "", "win32"), "windows_shell_unchecked");
	} },
];

const FILE = "src/security/git-guard.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "function optionTable(" },
	{ file: FILE, anchor: "function longOption(" },
	{ file: FILE, anchor: "function options(" },
	{ file: FILE, anchor: "function parse(" },
	{ file: FILE, anchor: "function program(" },
	{ file: FILE, anchor: "function gitCall(" },
	{ file: FILE, anchor: "function read(" },
	{ file: FILE, anchor: "function withCuts(" },
	{ file: FILE, anchor: "function argumentLists(" },
];

export const load = async (src: string): Promise<Modules> => ({ guard: await import(join(src, "security/git-guard.ts")) }) as Modules;
