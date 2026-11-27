import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { systemWorktreeDeps, worktree, WORKTREE_MIN_AGE_MS, type WorktreeDeps } from "../../src/housekeeping/collectors/worktree.ts";
import type { Candidate } from "../../src/housekeeping/types.ts";

const DAY = 86_400_000;
const roots: string[] = [];
const children: { kill(): void; exited: Promise<number> }[] = [];
afterEach(async () => {
	for (const child of children.splice(0)) {
		child.kill();
		await child.exited;
	}
	for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
async function git(args: string[]): Promise<string> {
	const child = Bun.spawn(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { env: GIT_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(`git ${args.join(" ")} -> ${code}: ${err}`);
	return out;
}

interface Fixture { root: string; repo: string; trash: string; deps: WorktreeDeps }

async function fixture(): Promise<Fixture> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-worktree-test-")));
	roots.push(root);
	const repo = join(root, "repo");
	const trash = join(root, "Trash");
	mkdirSync(repo);
	mkdirSync(trash);
	await git(["-C", repo, "init", "-q", "-b", "dev"]);
	writeFileSync(join(repo, "README"), "x\n");
	writeFileSync(join(repo, ".gitignore"), "*.png\n*.log\n");
	await git(["-C", repo, "add", "."]);
	await git(["-C", repo, "commit", "-q", "-m", "base"]);
	// Works push to origin; the collector checks origin/dev, not the shared repository's local dev.
	const origin = join(root, "origin.git");
	await git(["init", "-q", "--bare", "-b", "dev", origin]);
	await git(["-C", repo, "remote", "add", "origin", origin]);
	await git(["-C", repo, "push", "-q", "-u", "origin", "dev"]);
	const deps: WorktreeDeps = {
		...systemWorktreeDeps({ workRepos: () => [repo], unfinishedWorkCwds: () => [] }),
		usedByProcess: async () => false,
		trash: async (path) => {
			renameSync(path, join(trash, basename(path)));
			return { ok: true, method: "trash" };
		},
	};
	return { root, repo, trash, deps };
}

async function add(f: Fixture, name: string, setup?: (wt: string) => Promise<void> | void, old = true): Promise<string> {
	const wt = join(f.root, `wt-${name}`);
	await git(["-C", f.repo, "worktree", "add", "-q", "-b", `feat/${name}`, wt, "dev"]);
	await setup?.(wt);
	if (old) {
		const at = (Date.now() - WORKTREE_MIN_AGE_MS - DAY) / 1000;
		utimesSync(wt, at, at);
	}
	return wt;
}

async function only(f: Fixture, wt: string): Promise<Candidate> {
	const found = await worktree.find(f.deps);
	const hit = found.filter((c) => c.target === wt);
	expect(hit.length).toBe(1);
	return hit[0]!;
}

async function why(f: Fixture, wt: string): Promise<string> {
	const verdict = await worktree.judge(await only(f, wt), f.deps);
	expect(verdict.kind).toBe("keep");
	return verdict.why;
}

test("collector properties follow the plan table", () => {
	expect([worktree.name, worktree.role, worktree.confirmation, worktree.reversibility]).toEqual(["worktree", "gc", "operator", "trash"]);
	expect([...worktree.triggers]).toEqual(["web_open", "doctor"]);
});

test("merged clean old worktree -> act; act moves the folder to the Trash and prunes it, the branch stays", async () => {
	const f = await fixture();
	const wt = await add(f, "merged");
	const c = await only(f, wt);
	expect(c.id).toBe(`worktree:${wt}`);
	expect(c.collector).toBe("worktree");
	expect(c.ageMs).toBeGreaterThan(WORKTREE_MIN_AGE_MS);
	const verdict = await worktree.judge(c, f.deps);
	expect(verdict.kind).toBe("act");
	expect(await worktree.act(c, f.deps)).toEqual({ ok: true, method: "trash" });
	expect(existsSync(wt)).toBe(false);
	expect(existsSync(join(f.trash, basename(wt), "README"))).toBe(true);
	expect(await git(["-C", f.repo, "worktree", "list", "--porcelain"])).not.toContain(wt);
	expect((await git(["-C", f.repo, "rev-parse", "--verify", "refs/heads/feat/merged"])).trim()).toMatch(/^[0-9a-f]{40}$/);
	expect(await worktree.find(f.deps)).toEqual([]);
});

test("the main worktree is never listed, even when it is old and clean", async () => {
	const f = await fixture();
	const at = (Date.now() - 30 * DAY) / 1000;
	utimesSync(f.repo, at, at);
	expect(await worktree.find(f.deps)).toEqual([]);
	const wt = await add(f, "one");
	expect((await worktree.find(f.deps)).map((c) => c.target)).toEqual([wt]);
});

test("a branch merged into the local dev but not into origin/dev -> keep (the shared repository's local dev is not updated)", async () => {
	const f = await fixture();
	const wt = await add(f, "local", async (dir) => {
		writeFileSync(join(dir, "local.txt"), "l\n");
		await git(["-C", dir, "add", "local.txt"]);
		await git(["-C", dir, "commit", "-q", "-m", "local"]);
		await git(["-C", f.repo, "merge", "-q", "--ff-only", "feat/local"]);
	});
	expect(await why(f, wt)).toBe("not_merged_into_dev");
	await git(["-C", wt, "push", "-q", "origin", "HEAD:dev"]);
	const at = (Date.now() - WORKTREE_MIN_AGE_MS - DAY) / 1000;
	utimesSync(wt, at, at);
	expect((await worktree.judge(await only(f, wt), f.deps)).kind).toBe("act");
});

test("unmerged branch -> keep", async () => {
	const f = await fixture();
	const wt = await add(f, "unmerged", async (dir) => {
		writeFileSync(join(dir, "new.txt"), "y\n");
		await git(["-C", dir, "add", "new.txt"]);
		await git(["-C", dir, "commit", "-q", "-m", "work"]);
	});
	expect(await why(f, wt)).toBe("not_merged_into_dev");
});

test("detached HEAD counts as merged only when its commit is an ancestor of dev", async () => {
	const f = await fixture();
	const wt = await add(f, "detached", async (dir) => {
		await git(["-C", dir, "checkout", "-q", "--detach"]);
	});
	expect((await worktree.judge(await only(f, wt), f.deps)).kind).toBe("act");
	await git(["-C", wt, "commit", "-q", "--allow-empty", "-m", "ahead"]);
	const at = (Date.now() - WORKTREE_MIN_AGE_MS - DAY) / 1000;
	utimesSync(wt, at, at);
	expect(await why(f, wt)).toBe("not_merged_into_dev");
});

test("untracked file -> keep; modified tracked file -> keep", async () => {
	const f = await fixture();
	const untracked = await add(f, "untracked", (dir) => {
		mkdirSync(join(dir, "deep"));
		writeFileSync(join(dir, "deep", "note.txt"), "z\n");
	});
	expect(await why(f, untracked)).toBe("untracked_files");
	const modified = await add(f, "modified", (dir) => writeFileSync(join(dir, "README"), "changed\n"));
	expect(await why(f, modified)).toBe("uncommitted_changes");
});

test("merged clean worktree with ignored evidence (.omo/evidence/x/shot.png or run.log) or secrets -> keep", async () => {
	const f = await fixture();
	const png = await add(f, "png", (dir) => {
		mkdirSync(join(dir, ".omo", "evidence", "x"), { recursive: true });
		writeFileSync(join(dir, ".omo", "evidence", "x", "shot.png"), "png");
	});
	const log = await add(f, "log", (dir) => {
		mkdirSync(join(dir, ".omo", "evidence"), { recursive: true });
		writeFileSync(join(dir, ".omo", "evidence", "run.log"), "log");
	});
	const secret = await add(f, "secret", (dir) => {
		mkdirSync(join(dir, "secrets"));
		writeFileSync(join(dir, "secrets", "token.log"), "t");
	});
	// The plain status sees nothing (ignored files), so only the evidence check keeps them.
	expect(await git(["-C", png, "status", "--porcelain", "--untracked-files=all"])).toBe("");
	for (const wt of [png, log, secret]) expect(await why(f, wt)).toBe("evidence_or_secrets_present");
	// An ignored file elsewhere does not keep the worktree.
	const other = await add(f, "other", (dir) => writeFileSync(join(dir, "build.log"), "b"));
	expect((await worktree.judge(await only(f, other), f.deps)).kind).toBe("act");
});

test("process inside -> keep; unknown process state (lsof/ps failed) -> keep", async () => {
	const f = await fixture();
	const wt = await add(f, "busy");
	const used = { ...f.deps, usedByProcess: async (path: string) => path === wt };
	expect((await worktree.judge(await only(f, wt), used)).why).toBe("in_use_by_process");
	const unknown = { ...f.deps, usedByProcess: async () => null };
	expect((await worktree.judge(await only(f, wt), unknown)).why).toBe("process_check_failed");
});

test("system process check sees a real process whose cwd is inside the worktree", async () => {
	const f = await fixture();
	const wt = await add(f, "cwd", (dir) => mkdirSync(join(dir, "sub")));
	const sleeper = Bun.spawn(["sleep", "60"], { cwd: join(wt, "sub"), stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	children.push(sleeper);
	const system = systemWorktreeDeps({ workRepos: () => [f.repo], unfinishedWorkCwds: () => [] });
	expect(await system.usedByProcess(wt)).toBe(true);
	expect((await worktree.judge(await only(f, wt), { ...f.deps, usedByProcess: system.usedByProcess })).why).toBe("in_use_by_process");
	sleeper.kill();
	await sleeper.exited;
	expect(await system.usedByProcess(wt)).toBe(false);
});

test("unfinished work whose cwd is the worktree or inside it -> keep", async () => {
	const f = await fixture();
	const wt = await add(f, "work", (dir) => mkdirSync(join(dir, "pkg")));
	for (const cwd of [wt, join(wt, "pkg")]) {
		const deps = { ...f.deps, unfinishedWorkCwds: () => [cwd] };
		expect((await worktree.judge(await only(f, wt), deps)).why).toBe("unfinished_work_inside");
	}
	// A sibling folder whose name only starts with the worktree name does not count.
	const sibling = { ...f.deps, unfinishedWorkCwds: () => [`${wt}-other`] };
	expect((await worktree.judge(await only(f, wt), sibling)).kind).toBe("act");
});

test("younger than 7 days -> keep", async () => {
	const f = await fixture();
	const wt = await add(f, "young", undefined, false);
	expect(await why(f, wt)).toBe("younger_than_7_days");
});

test("any git failure -> keep; a non-git work cwd and duplicate repos list nothing extra", async () => {
	const f = await fixture();
	const wt = await add(f, "gitfail");
	const failing: WorktreeDeps = { ...f.deps, git: async (args) => (args.includes("merge-base") ? { code: 128, stdout: "" } : f.deps.git(args)) };
	expect((await worktree.judge(await only(f, wt), failing)).why).toBe("git_failed");
	const plain = join(f.root, "plain");
	mkdirSync(plain);
	const many = { ...f.deps, workRepos: () => [plain, f.repo, wt, join(f.root, "missing")] };
	expect((await worktree.find(many)).map((c) => c.target)).toEqual([wt]);
	const broken = { ...f.deps, git: async () => ({ code: 128, stdout: "" }) };
	expect(await worktree.find(broken)).toEqual([]);
});

test("act re-judges: a worktree that turned dirty after find is untouched and stays registered", async () => {
	const f = await fixture();
	const wt = await add(f, "dirty", (dir) => mkdirSync(join(dir, "sub")));
	const c = await only(f, wt);
	expect((await worktree.judge(c, f.deps)).kind).toBe("act");
	writeFileSync(join(wt, "sub", "late.txt"), "late\n");
	const result = await worktree.act(c, f.deps);
	expect(result.ok).toBe(false);
	expect(result.error).toBe("kept:untracked_files");
	expect(existsSync(join(wt, "sub", "late.txt"))).toBe(true);
	expect(await git(["-C", f.repo, "worktree", "list", "--porcelain"])).toContain(wt);
});

test("a trash failure leaves the folder and its registration in place", async () => {
	const f = await fixture();
	const wt = await add(f, "notrash");
	const deps: WorktreeDeps = { ...f.deps, trash: async () => ({ ok: false, method: "trash", error: "trash_exit_1" }) };
	expect(await worktree.act(await only(f, wt), deps)).toEqual({ ok: false, method: "trash", error: "trash_exit_1" });
	expect(existsSync(wt)).toBe(true);
	expect(await git(["-C", f.repo, "worktree", "list", "--porcelain"])).toContain(wt);
});
