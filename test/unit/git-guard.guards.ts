import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as GuardModule from "../../src/security/git-guard.ts";
import type * as ScanModule from "../../src/cli/scan.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests of the git security guard (work 4e1eada5): the ways around the guard, the commits the extension
// scans itself, the scan result classification, the session git environment, push input, the shared state and the card.
// They take the modules as parameters so the mutation run can execute them against a mutated copy of src/.

export interface Modules { readonly guard: typeof GuardModule; readonly scan: typeof ScanModule }

const HOME = "/srv/fixture";
const DIRS = [`${HOME}/.zigmini/git-guard/hooks`, `${HOME}/.zigmini/git-guard/state`];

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
			ZGW_GIT_GUARD_BASE_COUNT: "0", ZGW_GIT_GUARD_STATE: "/s", ZGW_GIT_GUARD_PACKAGE: "/p" });
		const parent = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "x", PATH: "/bin" };
		const added: Record<string, string | undefined> = { ...parent, ...guard.guardEnv(parent, "/h", "/s", "/p") };
		strictEqual(added.GIT_CONFIG_COUNT, "2");
		strictEqual(added.GIT_CONFIG_KEY_1, "core.hooksPath");
		deepStrictEqual(guard.withoutGuardEnv(added), parent);
		deepStrictEqual(guard.withoutGuardEnv({ ...fresh, PATH: "/bin" }), { PATH: "/bin" });
		deepStrictEqual(guard.withoutGuardEnv({ PATH: "/bin", GIT_CONFIG_COUNT: "1" }), { PATH: "/bin", GIT_CONFIG_COUNT: "1" });
		for (const bad of ["-1", "x", ""]) strictEqual(guard.guardEnv({ GIT_CONFIG_COUNT: bad }, "/h", "/s", "/p").GIT_CONFIG_KEY_0, "core.hooksPath", bad);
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
			deepStrictEqual(state.claimDenials(0), []);
			ok(!state.hasPass("missing"));
			ok(!state.consumeApproval("k"));
			state.approve("k");
			ok(state.consumeApproval("k"));
			ok(!state.consumeApproval("k"));
			state.recordPass("p");
			ok(state.hasPass("p"));
			now += 10 * 60_000;
			ok(!state.hasPass("p"));
			const denial = { key: "d", mode: "push" as const, repoName: "r", outcome: { kind: "unable" as const, reason: "stalled" }, at: now };
			state.recordDenial(denial);
			deepStrictEqual(state.claimDenials(now + 1), []);
			deepStrictEqual(state.claimDenials(now), [denial]);
			deepStrictEqual(state.claimDenials(0), []);
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	{ name: "card-shows-rules-locations-and-choices", run: ({ guard }) => {
		const found = { kind: "found" as const, total: 12, byRule: { "private-term": 12 },
			locations: Array.from({ length: 12 }, (_, i) => ({ rule: "private-term", file: `f${i}.txt`, line: i + 1 })) };
		const ko = guard.guardCard({ key: "k", mode: "commit", repoName: "repo", outcome: found, at: 0 }, "ko");
		strictEqual(ko.title.split("\n")[0], "Git 보안검사: 커밋 거부");
		deepStrictEqual(ko.options, ["고친 뒤 다시 시도", "이번만 그대로 진행"]);
		ok(ko.title.includes("private-term 12 (12)") && ko.title.includes("f9.txt:10") && !ko.title.includes("f10.txt"));
		ok(ko.title.endsWith("- ... 2건 더"));
		ok(guard.guardCard({ key: "k", mode: "commit", repoName: "repo", outcome: found, at: 0 }, "en").title.endsWith("- ... 2 more"));
		strictEqual(guard.proceedLabel("ko"), ko.options[1]);
		const en = guard.guardCard({ key: "k", mode: "push", repoName: "repo", outcome: { kind: "unable", reason: "stalled" }, at: 0 }, "en");
		strictEqual(en.title.split("\n")[0], "Git security check: check failed");
		deepStrictEqual(en.options, ["Try again", "Proceed this time"]);
		ok(en.title.includes("Reason: stalled"));
		strictEqual(guard.guardCard({ key: "k", mode: "push", repoName: "r", outcome: found, at: 0 }, "en").title.split("\n")[0], "Git security check: push refused");
	} },
	{ name: "scan-guard-scopes-parse", run: ({ scan }) => {
		const ok1 = scan.parseScanArgs(["--scope", "range", "--tip", "abc", "--remote", "origin", "--progress"], "/r");
		ok(typeof ok1 !== "string" && ok1.scope === "range" && ok1.tip === "abc" && ok1.remote === "origin" && ok1.progress === true);
		const staged = scan.parseScanArgs(["--scope", "staged"], "/r");
		ok(typeof staged !== "string" && staged.scope === "staged" && staged.progress === undefined);
		for (const argv of [["--scope", "range", "--tip", "a"], ["--scope", "range", "--tip", "a", "--base", "b", "--remote", "o"],
			["--scope", "staged", "--dev-ref", "dev"], ["--scope", "staged", "--exceptions", "x.txt"], ["--scope", "range", "--tip", "a", "--remote", "o", "--exceptions", "x.txt"],
			["--scope", "staged", "--tip", "a"], ["--scope", "staged", "--base", "b"], ["--scope", "git", "--remote", "o"], ["--tip", "a"], ["--scope", "range", "--base", "b"]]) {
			strictEqual(typeof scan.parseScanArgs(argv, "/r"), "string", argv.join(" "));
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/security/git-guard.ts", anchor: "export function classifyScan(", lines: 13 },
	{ file: "src/security/git-guard.ts", anchor: "function commitNoVerify(" },
	{ file: "src/security/git-guard.ts", anchor: "function writesHooksConfig(" },
	{ file: "src/security/git-guard.ts", anchor: "export function bypassReason(" },
	{ file: "src/security/git-guard.ts", anchor: "export function evalBypassReason(" },
	{ file: "src/security/git-guard.ts", anchor: "export function inGuardDirs(" },
	{ file: "src/security/git-guard.ts", anchor: "export function commitPlans(" },
	{ file: "src/security/git-guard.ts", anchor: "export function guardEnv(" },
	{ file: "src/security/git-guard.ts", anchor: "export function withoutGuardEnv(" },
	{ file: "src/security/git-guard.ts", anchor: "export function parsePushInput(" },
	{ file: "src/security/git-guard.ts", anchor: "export function pushScopes(" },
	{ file: "src/security/git-guard.ts", anchor: "\thasPass(key: string): boolean {" },
	{ file: "src/security/git-guard.ts", anchor: "\tconsumeApproval(key: string): boolean {" },
	{ file: "src/security/git-guard.ts", anchor: "\tclaimDenials(since: number): GuardDenial[] {" },
	{ file: "src/security/git-guard.ts", anchor: "export function guardCard(" },
	{ file: "src/cli/scan.ts", anchor: "if (scope === \"range\" ? tip === undefined", lines: 3 },
	{ file: "src/cli/scan.ts", anchor: "if (guardScope && (values.has", lines: 1 },
];

export const load = async (src: string): Promise<Modules> => ({
	guard: await import(join(src, "security/git-guard.ts")),
	scan: await import(join(src, "cli/scan.ts")),
}) as Modules;
