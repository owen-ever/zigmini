import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOOKS = join(import.meta.dir, "..", "..", ".githooks");
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

/** A clone of a temporary bare origin with the repository's hooks; origin starts with main and dev at one commit. */
function fixture() {
	const dir = mkdtempSync(join(tmpdir(), "zgw-pre-push-"));
	dirs.push(dir);
	const config = join(dir, "gitconfig");
	writeFileSync(config, "[user]\n\tname = test\n\temail = test@example.invalid\n[init]\n\tdefaultBranch = main\n");
	const env = { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
	const work = join(dir, "work");
	const git = (...args: string[]) => {
		const p = Bun.spawnSync(["git", ...args], { cwd: work, env, stdout: "pipe", stderr: "pipe" });
		return { code: p.exitCode, err: p.stderr.toString() };
	};
	const must = (...args: string[]) => {
		const r = git(...args);
		if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.err}`);
	};
	const remote = (ref: string) =>
		Bun.spawnSync(["git", "rev-parse", "--verify", "-q", ref], { cwd: join(dir, "origin.git"), env }).stdout.toString().trim();
	Bun.spawnSync(["git", "init", "-q", "--bare", join(dir, "origin.git")], { env });
	Bun.spawnSync(["git", "clone", "-q", join(dir, "origin.git"), work], { env });
	must("config", "core.hooksPath", HOOKS);
	must("commit", "-q", "--allow-empty", "-m", "base");
	must("branch", "dev");
	must("push", "-q", "--no-verify", "origin", "main", "dev");
	return { git, must, remote };
}

test("a push to main is always rejected and names the PR path", () => {
	const f = fixture();
	const before = f.remote("main");
	f.must("commit", "-q", "--allow-empty", "-m", "change");
	const push = f.git("push", "origin", "main");
	expect(push.code).not.toBe(0);
	expect(push.err).toContain("gh pr create --base main --head dev");
	expect(f.remote("main")).toBe(before);
	f.must("switch", "-q", "--orphan", "unrelated");
	f.must("commit", "-q", "--allow-empty", "-m", "unrelated root");
	expect(f.git("push", "--force", "origin", "unrelated:main").code).not.toBe(0);
	expect(f.git("push", "origin", "--delete", "main").code).not.toBe(0);
	expect(f.remote("main")).toBe(before);
});

test("dev accepts fast-forward pushes but rejects force pushes and deletion", () => {
	const f = fixture();
	f.must("switch", "-q", "dev");
	f.must("commit", "-q", "--allow-empty", "-m", "dev work");
	expect(f.git("push", "origin", "dev").code).toBe(0);
	const advanced = f.remote("dev");
	f.must("reset", "-q", "--hard", "HEAD~1");
	f.must("commit", "-q", "--allow-empty", "-m", "rewritten");
	const force = f.git("push", "--force", "origin", "dev");
	expect(force.code).not.toBe(0);
	expect(force.err).toContain("강제 push");
	expect(f.git("push", "origin", "--delete", "dev").code).not.toBe(0);
	expect(f.remote("dev")).toBe(advanced);
});

test("tags and other branches, including their force pushes, are allowed", () => {
	const f = fixture();
	f.must("tag", "v0.0.1");
	expect(f.git("push", "origin", "v0.0.1").code).toBe(0);
	expect(f.remote("refs/tags/v0.0.1")).not.toBe("");
	f.must("switch", "-q", "-c", "feat/x");
	f.must("commit", "-q", "--allow-empty", "-m", "feature");
	expect(f.git("push", "origin", "feat/x").code).toBe(0);
	f.must("commit", "-q", "--amend", "--allow-empty", "-m", "feature amended");
	expect(f.git("push", "--force", "origin", "feat/x").code).toBe(0);
	expect(f.git("push", "origin", "--delete", "feat/x").code).toBe(0);
});
