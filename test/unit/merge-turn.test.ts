import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as queue from "../../src/merge/queue.ts";
import * as notice from "../../src/merge/notice.ts";
import { branchChanges, carries, mergeCheck, verdictExit } from "../../src/merge/classify.ts";
import { GUARDS } from "./merge-turn.guards.ts";

// Every guard is a mutation-watch case (test/mutation/merge-turn.test.ts runs them against source mutants).
for (const guard of GUARDS) test(guard.name, () => guard.run({ queue, notice }));

function git(repo: string, ...args: string[]): string {
	const out = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
	if (out.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr.toString()}`);
	return out.stdout.toString().trim();
}

function commit(repo: string, files: Record<string, string>, message: string): string {
	for (const [path, text] of Object.entries(files)) {
		Bun.spawnSync(["mkdir", "-p", join(repo, path, "..")]);
		writeFileSync(join(repo, path), text);
	}
	git(repo, "add", "-A");
	git(repo, "commit", "-q", "-m", message);
	return git(repo, "rev-parse", "HEAD");
}

/**
 * A real repository with dev and two work branches in their own worktrees, and a queue on in-memory storage that asks
 * real git. Work A ran its final test on `tested`; work B changes code (or only documents).
 */
function today(bFiles: Record<string, string>) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-merge-turn-")));
	const repo = join(root, "main");
	Bun.spawnSync(["mkdir", "-p", repo]);
	git(repo, "init", "-q", "-b", "dev");
	git(repo, "config", "user.name", "test");
	git(repo, "config", "user.email", "test@example.invalid");
	commit(repo, { "src/a.ts": "a\n", "src/b.ts": "b\n", "docs/x.md": "x\n" }, "base");
	git(repo, "worktree", "add", "-q", "-b", "feat/a", join(root, "wt-a"), "dev");
	git(repo, "worktree", "add", "-q", "-b", "feat/b", join(root, "wt-b"), "dev");
	const tested = commit(join(root, "wt-a"), { "src/a.ts": "a2\n" }, "work A");
	commit(join(root, "wt-b"), bFiles, "work B");
	let value: string | null = null;
	let tick = 0;
	const q = new queue.MergeQueue({
		load: () => value, save: (next) => { value = next; },
		now: () => new Date(Date.UTC(2026, 10, 19, 0, 0, tick++)).toISOString(),
		repoOf: queue.repoIdentity, branchChanges, carries, active: () => true, title: (id) => `work ${id}`,
	});
	const mergeIntoDev = (branch: string) => git(repo, "merge", "-q", "--no-ff", "-m", `merge ${branch}`, branch);
	return { root, repo, tested, q, mergeIntoDev, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test("today's case: while work A runs its final test, work B's code merge waits, so A merges its tested tree without a new test run", async () => {
	const t = today({ "src/b.ts": "b2\n" });
	try {
		await t.q.announce("A", { repo: join(t.root, "wt-a"), target: "dev", branch: "feat/a", phase: "final_test", testedSha: t.tested });
		await t.q.announce("B", { repo: join(t.root, "wt-b"), target: "dev", branch: "feat/b", phase: "preparing" });
		const b = await t.q.claim("B", { repo: join(t.root, "wt-b"), target: "dev" });
		expect(b).toMatchObject({ granted: false, reason: "ahead" });
		expect(b.ahead.map((entry) => entry.workId)).toEqual(["A"]);
		const a = await t.q.claim("A", { repo: join(t.root, "wt-a"), target: "dev" });
		expect(a.granted).toBe(true);
		const check = await mergeCheck({ repo: join(t.root, "wt-a"), tested: t.tested, branch: "feat/a", target: "dev" });
		expect(check.verdict).toBe("same");
		expect(verdictExit(check.verdict)).toBe(0);
		t.mergeIntoDev("feat/a");
		const released = await t.q.release("A", { repo: t.repo, target: "dev", outcome: "merged", mergedSha: git(t.repo, "rev-parse", "dev") });
		expect(released.notices.map((n) => `${n.kind}>${n.to}`).sort()).toEqual(["merged>B", "turn_free>B"]);
		expect((await t.q.claim("B", { repo: join(t.root, "wt-b"), target: "dev" })).granted).toBe(true);
	} finally {
		t.cleanup();
	}
});

test("a documentation-only merge during A's final test goes first and A still needs no new test run", async () => {
	const t = today({ "docs/x.md": "x2\n", "CHANGELOG.md": "# Changelog\n" });
	try {
		await t.q.announce("A", { repo: join(t.root, "wt-a"), target: "dev", branch: "feat/a", phase: "final_test", testedSha: t.tested });
		await t.q.announce("B", { repo: join(t.root, "wt-b"), target: "dev", branch: "feat/b", phase: "preparing" });
		const b = await t.q.claim("B", { repo: join(t.root, "wt-b"), target: "dev" });
		expect(b).toMatchObject({ granted: true, reason: "docs_only" });
		t.mergeIntoDev("feat/b");
		await t.q.release("B", { repo: t.repo, target: "dev", outcome: "merged" });
		const check = await mergeCheck({ repo: join(t.root, "wt-a"), tested: t.tested, branch: "feat/a", target: "dev" });
		expect(check.verdict).toBe("docs_only");
		expect(check.code).toEqual([]);
		expect(verdictExit(check.verdict)).toBe(0);
		expect((await t.q.claim("A", { repo: join(t.root, "wt-a"), target: "dev" })).granted).toBe(true);
	} finally {
		t.cleanup();
	}
});

test("without the turn, B's earlier code merge makes A's merge check ask for a new test run", async () => {
	const t = today({ "src/b.ts": "b2\n" });
	try {
		t.mergeIntoDev("feat/b");
		const check = await mergeCheck({ repo: join(t.root, "wt-a"), tested: t.tested, branch: "feat/a", target: "dev" });
		expect(check.verdict).toBe("code");
		expect(check.code).toEqual(["src/b.ts"]);
		expect(verdictExit(check.verdict)).toBe(1);
	} finally {
		t.cleanup();
	}
});
