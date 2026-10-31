import { test, expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as scan from "../../src/cli/scan.ts";
import * as ps from "../../src/security/repo-scan.ts";
import { GUARDS, harness, options } from "./security-scan-cli.guards.ts";
import { REPO_ALLOW_GUARDS } from "./security-scan-repo-allow.guards.ts";

for (const guard of GUARDS) test(`scan argument guard: ${guard.name}`, () => guard.run({ scan }));
for (const guard of REPO_ALLOW_GUARDS) test(`repository allow guard: ${guard.name}`, () => guard.run({ ps }));

test("input validation uses the linked HEAD and rejects unsafe targets before reading any baseline", async () => {
	// Given: unrelated repositories and a linked branch whose HEAD differs from the common HEAD.
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-scan-cli-")));
	const identity = ["-c", "user.name=Fixture", "-c", `user.email=${["fixture", "example.invalid"].join("@")}`];
	const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8",
		env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, stdio: ["pipe", "pipe", "pipe"] }).trim();
	try {
		const repo = join(dir, "repo"), other = join(dir, "other"), linked = join(dir, "linked"), bare = join(dir, "bare");
		for (const path of [repo, other]) {
			git(["init", "-b", "dev", path]);
			git(["-C", path, ...identity, "commit", "--allow-empty", "-m", "fixture"]);
		}
		git(["-C", repo, "worktree", "add", "-b", "topic", linked]);
		git(["-C", linked, ...identity, "commit", "--allow-empty", "-m", "linked"]);
		git(["clone", "--bare", repo, bare]);
		git(["-C", repo, "update-ref", "refs/remotes/origin/dev", "HEAD"]);
		const baseline = join(dir, "baseline.json"), exists = join(dir, "exists"), dangling = join(dir, "dangling");
		writeFileSync(exists, "preserve");
		symlinkSync(join(dir, "absent"), dangling);
		const alias = join(dir, "git-alias");
		symlinkSync(join(repo, ".git"), alias);
		const exceptions = join(dir, "exceptions.json");
		writeFileSync(exceptions, JSON.stringify({ description: "fixture", objects: [git(["-C", repo, "rev-parse", "HEAD"])] }));
		const invalidExceptions = join(dir, "invalid.json");
		writeFileSync(invalidExceptions, JSON.stringify({ description: "fixture", objects: ["HEAD"] }));
		const invalidJson = join(dir, "invalid-json");
		writeFileSync(invalidJson, "{");
		const cases: readonly { readonly args: readonly string[]; readonly code: scan.ScanExitCode }[] = [
			{ args: [repo], code: 0 }, { args: [linked], code: 0 },
			{ args: [linked, "--git-dir", join(repo, ".git")], code: 0 },
			{ args: [repo, "--git-dir", join(other, ".git")], code: 2 },
			{ args: [bare], code: 2 }, { args: [bare, "--scope", "tracked"], code: 2 },
			{ args: [bare, "--scope", "git"], code: 0 },
			{ args: [repo, "--dev-ref", "dev"], code: 0 },
			{ args: [repo, "--dev-ref", "refs/heads/dev"], code: 0 },
			{ args: [repo, "--dev-ref", "origin/dev"], code: 0 },
			{ args: [repo, "--dev-ref", "refs/remotes/origin/dev"], code: 0 },
			{ args: [other, "--dev-ref", "origin/dev"], code: 2 },
			{ args: [join(dir, "missing")], code: 2 },
			{ args: [repo, "--out", exists], code: 2 },
			{ args: [repo, "--out", dangling], code: 2 },
			{ args: [repo, "--out", baseline], code: 2 },
			{ args: [repo, "--baseline", join(dir, "explicit"), "--out", join(dir, "explicit")], code: 2 },
			{ args: [repo, "--out", join(repo, "scripts/private-strings.hashes.json")], code: 2 },
			{ args: [repo, "--out", join(repo, ".git/new-output")], code: 2 },
			{ args: [repo, "--out", join(alias, "new-output")], code: 2 },
			{ args: [linked, "--out", join(repo, ".git/worktrees/linked/new-output")], code: 2 },
			{ args: [repo, "--out", join(dir, "missing/report")], code: 2 },
			{ args: [repo, "--out", join(dir, "new-report")], code: 0 },
			{ args: [repo, "--exceptions", exceptions], code: 0 },
			{ args: [repo, "--exceptions", invalidExceptions], code: 2 },
			{ args: [repo, "--exceptions", invalidJson], code: 2 },
			{ args: [repo, "--exceptions", join(dir, "missing")], code: 2 },
		];
		mkdirSync(join(repo, "scripts"));
		for (const { args, code } of cases) {
			const h = harness(scan);
			// When: preparation is real; all later stages are isolated injected dependencies.
			const actual = await scan.runScan(options(scan, args), { ...h.deps,
				prepare: (input) => scan.prepareScan(input, [baseline]),
			});
			// Then: invalid inputs cannot reach the baseline, even when it would be missing.
			expect(actual).toBe(code);
			expect(h.events.includes("baseline")).toBe(code === 0);
		}
		const target = scan.prepareScan(options(scan, [linked, "--git-dir", join(repo, ".git"), "--dev-ref", "dev"]));
		expect(target.head).toBe(git(["-C", linked, "rev-parse", "HEAD"]));
		expect(target.head).not.toBe(git(["-C", repo, "rev-parse", "HEAD"]));
		expect(target.gitDir).toBe(git(["-C", linked, "rev-parse", "--absolute-git-dir"]));
		expect(target.commonGitDir).toBe(join(repo, ".git"));
		expect(scan.prepareScan(options(scan, [linked, "--dev-ref", "origin/dev"]))).toEqual(target);
		expect(scan.prepareScan(options(scan, [join(repo, "scripts")])).root).toBe(repo);
		expect(readFileSync(exists, "utf8")).toBe("preserve");
	} finally { rmSync(dir, { recursive: true, force: true }); }
});
