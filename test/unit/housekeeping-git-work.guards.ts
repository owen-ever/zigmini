import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type * as GcModule from "../../src/gc.ts";
import type { GcDeps, GcRoots } from "../../src/gc.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { fakeTrash } from "./gc.guards.ts";

// Mutation guard tests for bug 1025 (src/housekeeping/collectors/git-work.ts) with real git. Apart from gc.guards.ts,
// whose mutants run every guard there: the git processes here would slow each of them.

export type Modules = typeof GcModule;

const COLLECTORS = "src/housekeeping/collectors";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["async function repositories(", "const at = ", "async function readable(", "function elsewhere(", "async function ownRepository(", "async function judged(", "export function systemGitWork("]
		.map((anchor) => ({ file: `${COLLECTORS}/git-work.ts`, anchor })),
];

const DAY = 86_400_000;

/** Real git, with no config of this computer. */
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
async function git(...args: string[]): Promise<string> {
	const child = Bun.spawn(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { env: GIT_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(`git ${args.join(" ")} -> ${code}: ${err}`);
	return out;
}

/** A repository with its origin, and an empty $TMPDIR, all inside one folder the test removes. */
interface GitWorld { readonly root: string; readonly tmp: string; readonly repo: string; readonly origin: string }

async function withGit(run: (w: GitWorld) => Promise<void>): Promise<void> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-gc-git-")));
	try {
		const w = { root, tmp: join(root, "tmp"), repo: join(root, "repo"), origin: join(root, "origin.git") };
		mkdirSync(w.tmp);
		await git("init", "-q", "-b", "dev", w.repo);
		writeFileSync(join(w.repo, "README"), "x\n");
		writeFileSync(join(w.repo, ".gitignore"), "*.log\n");
		await git("-C", w.repo, "add", ".");
		await git("-C", w.repo, "commit", "-q", "-m", "base");
		await git("init", "-q", "--bare", "-b", "dev", w.origin);
		await git("-C", w.repo, "remote", "add", "origin", w.origin);
		await git("-C", w.repo, "push", "-q", "origin", "dev");
		await run(w);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

async function addWorktree(w: GitWorld, path: string): Promise<string> {
	await git("-C", w.repo, "worktree", "add", "-q", "-b", `feat/${basename(path)}`, path, "dev");
	return path;
}

async function cloneInto(w: GitWorld, path: string): Promise<string> {
	await git("clone", "-q", w.origin, path);
	return path;
}

async function commit(path: string): Promise<void> {
	writeFileSync(join(path, "work"), "w\n");
	await git("-C", path, "add", "work");
	await git("-C", path, "commit", "-q", "-m", "work");
}

/** The real dependencies, eight days later, with no process anywhere near the temp folders. */
function later(m: Modules, w: GitWorld) {
	const real = m.systemGcDeps(join(import.meta.dir, "../.."), {}, fakeTrash(join(w.root, "Trash")));
	const deps: GcDeps = { ...real, now: () => Date.now() + 8 * DAY, commands: () => [], openIn: () => new Set() };
	const roots: GcRoots = { kind: "npm", home: w.root, backups: w.root, omo: w.root, update: w.root, tmp: w.tmp, agents: w.root };
	return { deps, roots, offered: async () => (await m.tempCandidates(roots, deps)).map((c) => basename(c.target)).sort() };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug1025-a-worktree-with-unmerged-or-uncommitted-work-is-not-offered", run: (m) => withGit(async (w) => {
		await commit(await addWorktree(w, join(w.tmp, "zgw-unmerged")));
		writeFileSync(join(await addWorktree(w, join(w.tmp, "zgw-changed")), "README"), "changed\n");
		writeFileSync(join(await addWorktree(w, join(w.tmp, "zgw-untracked")), "new"), "n\n");
		const evidence = join(await addWorktree(w, join(w.tmp, "zgw-evidence")), ".omo/evidence");
		mkdirSync(evidence, { recursive: true });
		writeFileSync(join(evidence, "run.log"), "ignored\n");
		await git("-C", w.repo, "worktree", "lock", await addWorktree(w, join(w.tmp, "zgw-locked")));
		const detached = await addWorktree(w, join(w.tmp, "zgw-detached"));
		await git("-C", detached, "checkout", "-q", "--detach");
		await commit(detached);
		await addWorktree(w, join(w.tmp, "zgw-merged"));
		await git("-C", await addWorktree(w, join(w.tmp, "zgw-merged-detached")), "checkout", "-q", "--detach");
		mkdirSync(join(w.tmp, "zigmini-plain", "a", "b"), { recursive: true });
		// git answers for a copy of a worktree, but the repository lists only the original.
		cpSync(await addWorktree(w, join(w.root, "original")), join(w.tmp, "zgw-copied"), { recursive: true });
		deepStrictEqual(await later(m, w).offered(), ["zgw-merged", "zgw-merged-detached", "zigmini-plain"]);
	}) },
	{ name: "bug1025-worktrees-further-down-are-found", run: (m) => withGit(async (w) => {
		await commit(await addWorktree(w, join(w.tmp, "zgw-deep", "a", "b", "c", "unmerged")));
		await addWorktree(w, join(w.tmp, "zgw-deep-merged", "a", "merged"));
		// Inside a clean clone that ignores it: the clone's own status shows nothing.
		const outer = await cloneInto(w, join(w.tmp, "zgw-ignored"));
		writeFileSync(join(outer, "kept.log"), "ignored\n");
		await commit(await addWorktree(w, join(outer, "nested.log")));
		// Installed packages and link targets are not this folder's work.
		mkdirSync(join(w.tmp, "zgw-installed", "node_modules", "dep", ".git"), { recursive: true });
		symlinkSync(w.repo, join(w.tmp, "zgw-installed", "link"));
		// Some of the names a bare repository has, not all of them.
		for (const [name, inner] of [["zgw-some-a", ["HEAD"]], ["zgw-some-b", ["refs"]], ["zgw-some-c", ["objects", "refs"]], ["zgw-some-d", ["HEAD", "objects"]]] as const) {
			for (const folder of inner) mkdirSync(join(w.tmp, name, folder), { recursive: true });
		}
		const found = await later(m, w);
		deepStrictEqual(await found.offered(), ["zgw-deep-merged", "zgw-installed", "zgw-some-a", "zgw-some-b", "zgw-some-c", "zgw-some-d"]);
		deepStrictEqual((await m.tempCandidates(found.roots, found.deps)).map((c) => c.repos).filter(Boolean), [[w.repo]]);
	}) },
	{ name: "bug1025-a-clone-somebody-works-in-is-offered-only-when-its-remote-has-everything", run: (m) => withGit(async (w) => {
		await cloneInto(w, join(w.tmp, "zgw-pushed"));
		await commit(await cloneInto(w, join(w.tmp, "zgw-local")));
		const stashed = await cloneInto(w, join(w.tmp, "zgw-stash"));
		writeFileSync(join(stashed, "README"), "stashed\n");
		await git("-C", stashed, "stash", "-q");
		writeFileSync(join(await cloneInto(w, join(w.tmp, "zgw-dirty")), "new"), "n\n");
		const shared = await cloneInto(w, join(w.tmp, "zgw-shared"));
		await git("-C", shared, "worktree", "add", "-q", join(w.root, "outside"));
		// A clone with its worktree, both in the folder.
		for (const [name, change] of [["zgw-own-worktree", null], ["zgw-own-unmerged", "commit"], ["zgw-own-untracked", "file"]] as const) {
			const own = await cloneInto(w, join(w.tmp, name, "repo"));
			await git("-C", own, "worktree", "add", "-q", join(w.tmp, name, "wt"));
			if (change === "commit") await commit(join(w.tmp, name, "wt"));
			if (change === "file") writeFileSync(join(w.tmp, name, "wt", "new"), "n\n");
		}
		const found = await later(m, w);
		deepStrictEqual(await found.offered(), ["zgw-own-worktree", "zgw-pushed"]);
		deepStrictEqual((await m.tempCandidates(found.roots, found.deps)).filter((c) => c.repos !== undefined), []);
	}) },
	{ name: "bug1025-a-remote-outside-the-folder-makes-it-a-clone", run: (m) => withGit(async (w) => {
		await git("clone", "-q", "--bare", w.origin, join(w.tmp, "zgw-bare"));
		// A remote inside the folder goes with it, so what only it has is still lost.
		const two = await cloneInto(w, join(w.tmp, "zgw-two-remotes", "clone"));
		await git("init", "-q", "--bare", join(w.tmp, "zgw-two-remotes", "near.git"));
		await commit(two);
		await git("-C", two, "remote", "add", "near", "../near.git");
		await git("-C", two, "push", "-q", "near", "dev");
		for (const [name, url] of [["zgw-https", "https://example.com/x.git"], ["zgw-scp", "example.com:x.git"], ["zgw-short", "ab:x.git"], ["zgw-file", `file://${w.origin}`]]) {
			const hosted = await cloneInto(w, join(w.tmp, name!));
			await git("-C", hosted, "remote", "set-url", "origin", url!);
			await commit(hosted);
		}
		deepStrictEqual(await later(m, w).offered(), []);
	}) },
	{ name: "bug1025-a-repository-no-remote-outside-knows-is-a-fixture", run: (m) => withGit(async (w) => {
		await git("init", "-q", join(w.tmp, "zgw-empty"));
		await git("init", "-q", "--bare", join(w.tmp, "zgw-empty-bare"));
		const alone = join(w.tmp, "zgw-no-remote");
		await git("init", "-q", "-b", "dev", alone);
		await commit(alone);
		writeFileSync(join(alone, "new"), "n\n");
		// Origin, clone and worktree of one test, all in its folder, by each way of naming a local remote.
		for (const [name, url] of [["zgw-relative", "../origin.git"], ["zgw-absolute", null], ["zgw-file-url", "file"]] as const) {
			const origin = join(w.tmp, name, "origin.git");
			await git("init", "-q", "--bare", "-b", "dev", origin);
			const clone = join(w.tmp, name, "clone");
			await git("clone", "-q", origin, clone);
			await git("-C", clone, "remote", "set-url", "origin", url === null ? origin : url === "file" ? `file://${origin}` : url);
			await commit(clone);
			await git("-C", clone, "worktree", "add", "-q", join(w.tmp, name, "wt"));
			await commit(join(w.tmp, name, "wt")).catch(() => writeFileSync(join(w.tmp, name, "wt", "new"), "n\n"));
		}
		// Somebody's worktree elsewhere lives on this repository.
		const lent = join(w.tmp, "zgw-lent");
		await git("init", "-q", "-b", "dev", lent);
		await commit(lent);
		await git("-C", lent, "worktree", "add", "-q", join(w.root, "borrowed"));
		const found = await later(m, w);
		deepStrictEqual(await found.offered(), ["zgw-absolute", "zgw-empty", "zgw-empty-bare", "zgw-file-url", "zgw-no-remote", "zgw-relative"]);
		deepStrictEqual((await m.tempCandidates(found.roots, found.deps)).filter((c) => c.repos !== undefined), []);
	}) },
	{ name: "bug1025-a-worktree-of-a-clone-among-installed-packages-follows-the-worktree-rules", run: (m) => withGit(async (w) => {
		const dependency = await cloneInto(w, join(w.tmp, "zgw-packaged", "node_modules", "dep"));
		await commit(dependency);
		const wt = join(w.tmp, "zgw-packaged", "wt");
		await git("-C", dependency, "worktree", "add", "-q", "-b", "feat/x", wt, "origin/dev");
		writeFileSync(join(wt, "new"), "n\n");
		deepStrictEqual(await later(m, w).offered(), []);
	}) },
	{ name: "bug1025-git-that-cannot-tell-keeps-the-folder", run: (m) => withGit(async (w) => {
		mkdirSync(join(w.tmp, "zgw-garbage-file"));
		writeFileSync(join(w.tmp, "zgw-garbage-file", ".git"), "not a gitdir\n");
		// git would answer for the repository above an empty .git folder.
		mkdirSync(join(w.repo, "zgw-inner", ".git"), { recursive: true });
		const gone = await cloneInto(w, join(w.root, "gone"));
		await git("-C", gone, "worktree", "add", "-q", join(w.tmp, "zgw-orphan"));
		rmSync(gone, { recursive: true, force: true });
		deepStrictEqual(await later(m, w).offered(), []);
		deepStrictEqual(await m.systemGitWork().registered(join(w.repo, "zgw-inner")), null);
		// The repository above lists this worktree and ignores it: only its answer for another folder gives it away.
		const broken = await addWorktree(w, join(w.repo, "zgw-nested"));
		rmSync(join(broken, ".git"));
		mkdirSync(join(broken, ".git"));
		writeFileSync(join(w.repo, ".git", "info", "exclude"), "zgw-nested/\n");
		strictEqual(await m.systemGitWork().registered(broken), null);
		const merged = await addWorktree(w, join(w.tmp, "zgw-merged"));
		const failingAt = (command: string) => m.systemGitWork({ git: async (args) => args.includes(command) ? { code: 128, stdout: "" } : { code: 0, stdout: await git(...args).catch(() => "") } });
		deepStrictEqual(await failingAt("nothing").registered(merged), [w.repo]);
		for (const failing of ["rev-parse", "config", "worktree", "merge-base", "status"]) {
			strictEqual(await failingAt(failing).registered(merged), null, failing);
		}
		strictEqual(await failingAt("remote").registered(await cloneInto(w, join(w.tmp, "zgw-clone"))), null, "remote");
		strictEqual(await m.systemGitWork({ git: async () => ({ code: 137, stdout: "" }) }).prune(w.repo), false);
	}) },
	{ name: "bug1025-a-folder-too-big-unreadable-or-in-a-work-is-kept", run: (m) => withGit(async (w) => {
		const plain = join(w.tmp, "zgw-plain");
		mkdirSync(join(plain, "a", "b"), { recursive: true });
		deepStrictEqual(await m.systemGitWork({ limit: 3 }).registered(plain), [], "three folders, all read");
		const asked: (readonly string[])[] = [];
		const recorded = async (args: readonly string[]) => { asked.push(args); return { code: 128, stdout: "" }; };
		strictEqual(await m.systemGitWork({ limit: 2, git: recorded }).registered(plain), null);
		strictEqual(asked.length, 0, "a folder not read whole is not a question for git");
		deepStrictEqual(await m.systemGitWork({ unfinishedWorkCwds: () => [plain] }).registered(plain), [], "no git, offered as before");
		chmodSync(join(plain, "a"), 0o000);
		try {
			strictEqual(await m.systemGitWork({ git: recorded }).registered(plain), null);
			strictEqual(asked.length, 0);
		} finally {
			chmodSync(join(plain, "a"), 0o755);
		}
		const wt = await addWorktree(w, join(w.tmp, "zgw-wt"));
		strictEqual(await m.systemGitWork({ git: recorded }).registered(wt), null);
		deepStrictEqual(asked.map((args) => args.slice(0, 2)), [["-c", "core.fsmonitor=false"]], "no file monitor of that folder starts");
		deepStrictEqual(await m.systemGitWork({ unfinishedWorkCwds: () => [join(w.tmp, "elsewhere")] }).registered(wt), [w.repo]);
		strictEqual(await m.systemGitWork({ unfinishedWorkCwds: () => [wt] }).registered(wt), null);
	}) },
	{ name: "bug1025-a-temp-repository-runs-no-command-from-its-config", run: (m) => withGit(async (w) => {
		const marker = join(w.root, "ran");
		const script = join(w.root, "hook.sh");
		writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
		const monitored = await cloneInto(w, join(w.tmp, "zgw-monitored"));
		await git("-C", monitored, "config", "core.fsmonitor", script);
		const filtered = await cloneInto(w, join(w.tmp, "zgw-filtered"));
		await git("-C", filtered, "config", "filter.x.clean", `${script}; cat`);
		writeFileSync(join(filtered, ".git", "info", "attributes"), "* filter=x\n");
		for (const hook of ["post-index-change", "reference-transaction"]) writeFileSync(join(monitored, ".git", "hooks", hook), `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
		utimesSync(join(monitored, "README"), 1, 1);
		// A new time on an unchanged file makes `git status` read it through the filter.
		utimesSync(join(filtered, "README"), 1, 1);
		deepStrictEqual(await later(m, w).offered(), ["zgw-monitored"]);
		strictEqual(existsSync(marker), false);
	}) },
	{ name: "bug1025-deleting-judges-again-and-prunes-the-registration", run: (m) => withGit(async (w) => {
		const clean = await addWorktree(w, join(w.tmp, "zgw-clean"));
		const late = await addWorktree(w, join(w.tmp, "zgw-late"));
		const { roots, deps } = later(m, w);
		const listed = await m.tempCandidates(roots, deps);
		strictEqual(listed.length, 2);
		writeFileSync(join(late, "new"), "n\n");
		const collector = await m.clean(roots, deps, { ids: listed.map((c) => c.id), kinds: [] });
		deepStrictEqual(collector.cleaned.map((c) => c.target), [clean]);
		deepStrictEqual([existsSync(clean), existsSync(late)], [false, true]);
		const registered = await git("-C", w.repo, "worktree", "list", "--porcelain");
		deepStrictEqual([registered.includes(clean), registered.includes(late)], [false, true]);
	}) },
];

/** Loads the modules from a mutated copy of src/ (test/fixtures/mutation-child.ts). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "gc.ts")) as Modules;
