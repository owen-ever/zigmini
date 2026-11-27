import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import type { Modules } from "./private-strings.guards.ts";

/** Real objects, fixed identities/dates, synthetic marker, and no worktree or operator Git configuration. */
function fixture(body: (git: (args: string[], input?: string) => string, dir: string, marker: string) => void) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-private-git-scope-"));
	const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
		GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
		GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.com",
		GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" };
	const git = (args: string[], input?: string) => execFileSync("git", ["--git-dir", dir, ...args], { env, input }).toString().trim();
	try {
		git(["init", "--bare", "-q", "--initial-branch=main"]);
		body(git, dir, ["scope", "synthetic", "marker"].join("-"));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

type Git = Parameters<Parameters<typeof fixture>[0]>[0];
function commit(git: Git, text: string, parents: readonly string[] = []) {
	const blob = git(["hash-object", "-w", "--stdin"], text);
	const tree = git(["mktree"], `100644 blob ${blob}\tfixture.txt\n`);
	const oid = git(["commit-tree", tree, ...parents.flatMap((parent) => ["-p", parent]), "-m", text]);
	return { oid, blob };
}

/** Branches of other work: other local branches, other remote-tracking branches, PR refs and names that only look like dev. */
const otherRefs = ["refs/heads/feature", "refs/heads/release", "refs/remotes/origin/feature", "refs/remotes/origin/main",
	"refs/pull/1/head", "refs/pull/20/merge", "refs/other/retained", "refs/heads/dev2", "refs/heads/dev-old", "refs/heads/work/dev",
	"refs/remotes/upstream/dev", "refs/remotes/origin/dev2", "refs/remotes/origin/work/dev", "refs/heads/tags/x"];
const retainedRefs = ["refs/heads/dev", "refs/remotes/origin/dev", "refs/tags/retained"];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "scope-skips-other-branches", run: ({ ps }) => fixture((git, dir, marker) => {
		const { oid } = commit(git, marker);
		for (const ref of otherRefs) git(["update-ref", ref, oid]);
		deepStrictEqual(ps.scanGitObjects(dir, { hashes: new Set(), terms: [marker, "refs/"] }), []);
		const scope = ps.gitObjectScope(dir);
		deepStrictEqual(scope.included, []);
		deepStrictEqual(scope.excluded.map(({ ref }) => ref).sort(), [...otherRefs].sort());
		ok(scope.excluded.every((entry) => entry.oid === oid));
		strictEqual(scope.sourceSha, null);
		deepStrictEqual(scope.roots, []);
	}) },
	// The normal pre-merge case: HEAD is the work branch, another work's branch holds a finding, dev is clean.
	{ name: "scope-work-branch-and-dev-only", run: ({ ps }) => fixture((git, dir, marker) => {
		const base = commit(git, "clean").oid;
		git(["update-ref", "refs/heads/dev", base]);
		const work = commit(git, "work", [base]).oid;
		git(["update-ref", "refs/heads/fix/work", work]);
		git(["symbolic-ref", "HEAD", "refs/heads/fix/work"]);
		git(["update-ref", "refs/heads/other", commit(git, marker, [base]).oid]);
		deepStrictEqual(ps.scanGitObjects(dir, { hashes: new Set(), terms: [marker] }), []);
		const found = commit(git, marker, [work]);
		git(["update-ref", "refs/heads/fix/work", found.oid]);
		const hits = ps.scanGitObjects(dir, { hashes: new Set(), terms: [marker] });
		ok(hits.some((hit) => hit.file === `commit ${found.oid}`));
		ok(hits.some((hit) => hit.file === `blob fixture.txt ${found.blob}`));
		deepStrictEqual(ps.gitObjectScope(dir).roots, [base, found.oid]);
	}) },
	...retainedRefs.map((ref): Guard<Modules> => ({ name: `scope-retains-${ref}`, run: ({ ps }) => fixture((git, dir, marker) => {
		const { oid, blob } = commit(git, marker);
		git(["update-ref", ref, oid]);
		const hits = ps.scanGitObjects(dir, { hashes: new Set(), terms: [marker, ref] });
		ok(hits.some((hit) => hit.file === `commit ${oid}` && hit.value === marker));
		ok(hits.some((hit) => hit.file === `blob fixture.txt ${blob}` && hit.value === marker));
		ok(hits.some((hit) => hit.file === `ref ${ref}` && hit.value === ref));
		deepStrictEqual(ps.gitObjectScope(dir).included, [{ ref, oid }]);
	}) })),
	{ name: "scope-annotated-tag-message", run: ({ ps }) => fixture((git, dir, marker) => {
		const { oid } = commit(git, "clean");
		git(["tag", "-a", "retained", oid, "-m", marker]);
		const tag = git(["rev-parse", "refs/tags/retained"]);
		const hits = ps.scanGitObjects(dir, { hashes: new Set(), terms: [marker] });
		deepStrictEqual(hits.map((hit) => [hit.rule, hit.file, hit.value]), [["private-list", `tag ${tag}`, marker]]);
		deepStrictEqual(ps.gitObjectScope(dir).roots, [tag]);
	}) },
	{ name: "scope-detached-integrated-head", run: ({ ps }) => fixture((git, dir, marker) => {
		const base = commit(git, "clean").oid;
		git(["update-ref", "refs/heads/main", base]);
		const { oid, blob } = commit(git, marker, [base]);
		git(["update-ref", "--no-deref", "HEAD", oid]);
		const hits = ps.scanGitObjects(dir, { hashes: new Set(), terms: [marker] });
		ok(hits.some((hit) => hit.file === `commit ${oid}`));
		ok(hits.some((hit) => hit.file === `blob fixture.txt ${blob}`));
		strictEqual(ps.gitObjectScope(dir).sourceSha, oid);
		ok(ps.gitObjectScope(dir).roots.includes(oid));
	}) },
	{ name: "scope-shared-history-and-blob", run: ({ ps }) => fixture((git, dir, marker) => {
		const shared = commit(git, marker);
		git(["update-ref", "refs/heads/feature", shared.oid]);
		const retained = commit(git, "clean", [shared.oid]);
		git(["update-ref", "refs/remotes/origin/dev", retained.oid]);
		const hits = ps.scanGitObjects(dir, { hashes: new Set(), terms: [marker] });
		ok(hits.some((hit) => hit.file === `commit ${shared.oid}`));
		ok(hits.some((hit) => hit.file === `blob fixture.txt ${shared.blob}`));
	}) },
	// Bug 468: object contents are read in size-bounded batches, and every batch is scanned.
	{ name: "scope-batches-read-every-object", run: ({ ps }) => fixture((git, dir, marker) => {
		deepStrictEqual(ps.objectBatches(["a", "b", "c", "d"], new Map([["a", 3], ["b", 3], ["c", 3], ["d", 10]]), 6), [["a", "b"], ["c"], ["d"]]);
		deepStrictEqual(ps.objectBatches(["a", "b", "c", "d"], new Map([["a", 3], ["b", 3], ["c", 1], ["d", 1]]), 6), [["a", "b"], ["c", "d"]]);
		deepStrictEqual(ps.objectBatches([], new Map(), 6), []);
		let parent: string[] = [];
		const made: { oid: string; blob: string }[] = [];
		for (let i = 0; i < 4; i++) {
			const next = commit(git, `${marker} ${i}`, parent);
			made.push(next);
			parent = [next.oid];
		}
		git(["update-ref", "refs/heads/dev", made.at(-1)!.oid]);
		const files = (bytes?: number) => ps.scanGitObjects(dir, { hashes: new Set(), terms: [marker] }, new Set(), bytes).map((hit) => hit.file).sort();
		const whole = files();
		for (const { oid, blob } of made) ok(whole.includes(`commit ${oid}`) && whole.includes(`blob fixture.txt ${blob}`), oid);
		deepStrictEqual(files(1), whole, "one object per read finds the same");
		deepStrictEqual(files(300), whole, "a few objects per read find the same");
	}) },
	{ name: "scope-unborn-empty-repository", run: ({ ps }) => fixture((_git, dir, marker) => {
		deepStrictEqual(ps.scanGitObjects(dir, { hashes: new Set(), terms: [marker] }), []);
		deepStrictEqual(ps.gitObjectScope(dir), { included: [], excluded: [], sourceSha: null, roots: [] });
	}) },
];

export { load } from "./private-strings.guards.ts";
