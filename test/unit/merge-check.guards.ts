import { expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

export interface Modules {
	readonly classify: typeof import("../../src/merge/classify.ts");
	readonly cli: typeof import("../../src/cli/merge-check.ts");
	readonly queue: typeof import("../../src/merge/queue.ts");
}

const USAGE = "usage: zigmini merge-check --tested <sha> [--branch HEAD] [--target origin/dev] [--repo <dir>]";

async function git(repo: string, ...args: string[]): Promise<string> {
	const child = Bun.spawn(["git", "-C", repo, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(`fixture git ${args.join(" ")}: ${err}`);
	return out.trim();
}

async function commit(repo: string, files: Readonly<Record<string, string>>, subject: string): Promise<string> {
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(repo, path)), { recursive: true });
		writeFileSync(join(repo, path), text);
	}
	await git(repo, "add", "-A");
	await git(repo, "commit", "-q", "-m", subject);
	return await git(repo, "rev-parse", "HEAD");
}

/** A real repo on dev with src/a.ts, docs/x.md and CHANGELOG.md, and a feat branch that changed src/a.ts (tested). */
async function withRepo(run: (repo: string, tested: string) => Promise<void>): Promise<void> {
	const repo = mkdtempSync(join(tmpdir(), "zgw-merge-check-"));
	try {
		await git(repo, "init", "-q", "-b", "dev");
		await git(repo, "config", "user.name", "Merge Check");
		await git(repo, "config", "user.email", "merge-check@example.invalid");
		await git(repo, "config", "commit.gpgsign", "false");
		await commit(repo, { "src/a.ts": "one\ntwo\nthree\n", "docs/x.md": "doc\n", "CHANGELOG.md": "# Changelog\n" }, "base");
		await git(repo, "checkout", "-q", "-b", "feat");
		const tested = await commit(repo, { "src/a.ts": "one\ntwo\nthree\nfour\n" }, "feat");
		await git(repo, "checkout", "-q", "dev");
		await run(repo, tested);
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
}

async function identity(repo: string): Promise<void> {
	await git(repo, "config", "user.name", "Merge Check");
	await git(repo, "config", "user.email", "merge-check@example.invalid");
	await git(repo, "config", "commit.gpgsign", "false");
}

interface RemoteRig { readonly root: string; readonly other: string; readonly shared: string; readonly wt: string; readonly staleDev: string }

/**
 * Bug 402 setup: a bare remote, a second clone that pushes code to dev, and the shared repository whose local dev stays
 * at the first commit while its origin/dev follows the remote. Branch feat is a worktree of the shared repository made
 * from origin/dev.
 */
async function withRemote(run: (rig: RemoteRig) => Promise<void>): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "zgw-merge-origin-"));
	try {
		const remote = join(root, "remote.git");
		const other = join(root, "other");
		const shared = join(root, "shared");
		const wt = join(root, "wt");
		await git(root, "init", "-q", "--bare", "-b", "dev", remote);
		await git(root, "init", "-q", "-b", "dev", other);
		await identity(other);
		await git(other, "remote", "add", "origin", remote);
		await commit(other, { "src/a.ts": "a\n", "README.md": "readme\n", "docs/x.md": "doc\n" }, "base");
		await git(other, "push", "-q", "origin", "HEAD:dev");
		await git(root, "clone", "-q", "-b", "dev", remote, shared);
		await identity(shared);
		const staleDev = await git(shared, "rev-parse", "refs/heads/dev");
		await commit(other, { "src/b.ts": "b\n", "src/c.ts": "c\n" }, "other work");
		await git(other, "push", "-q", "origin", "HEAD:dev");
		await git(shared, "fetch", "-q", "origin");
		await git(shared, "worktree", "add", "-q", "-b", "feat", wt, "origin/dev");
		await run({ root, other, shared, wt, staleDev });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function capture(): { io: { cwd: string; out(text: string): void; err(text: string): void }; out: string[]; err: string[] } {
	const out: string[] = [];
	const err: string[] = [];
	return { io: { cwd: "/nonexistent", out: (text) => out.push(text), err: (text) => err.push(text) }, out, err };
}

function summaryOf(out: readonly string[]): { verdict: string; files: number; docs: number; code: string[] } {
	const line = out.join("").split("\n").find((text) => text.startsWith("MERGE_CHECK_SUMMARY "));
	if (line === undefined) throw new Error("no summary line");
	return JSON.parse(line.slice("MERGE_CHECK_SUMMARY ".length));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "isDocPath table", run: ({ classify: c }) => {
		const docs = ["README.md", "CHANGELOG.md", "docs/operator.ko.md", "docs/img/a.png", ".omo/evidence/x.json",
			"host/omo-check/patches/README.md", "android/README.ko.md"];
		const code = ["src/a.md", "assets/agent/gateway-rules.md", "test/x.md", "scripts/a.ts", "host/heavy-slot.ts",
			"android/app/build.gradle", "package.json", "web/index.html"];
		expect(docs.map(c.isDocPath)).toEqual(docs.map(() => true));
		expect(code.map(c.isDocPath)).toEqual(code.map(() => false));
	} },
	{ name: "splitPaths keeps input order", run: ({ classify: c }) => {
		expect(c.splitPaths(["src/b.ts", "README.md", "src/a.ts", "docs/z.md"]))
			.toEqual({ docs: ["README.md", "docs/z.md"], code: ["src/b.ts", "src/a.ts"] });
	} },
	{ name: "verdict exit codes and summary line", run: ({ classify: c }) => {
		expect([c.verdictExit("same"), c.verdictExit("docs_only"), c.verdictExit("code"), c.verdictExit("conflict")]).toEqual([0, 0, 1, 3]);
		expect(c.MERGE_CHECK_EXIT).toEqual({ noRetest: 0, retest: 1, error: 2, conflict: 3 });
		expect(c.summaryLine({ verdict: "code", files: ["docs/a.md", "src/b.ts"], docs: ["docs/a.md"], code: ["src/b.ts"], conflicts: [] }))
			.toBe('MERGE_CHECK_SUMMARY {"verdict":"code","files":2,"docs":1,"code":["src/b.ts"]}');
	} },
	{ name: "docs-only target move needs no retest", run: ({ classify: c }) => withRepo(async (repo, tested) => {
		await commit(repo, { "docs/x.md": "doc 2\n", "CHANGELOG.md": "# Changelog\n- entry\n" }, "docs");
		const result = await c.mergeCheck({ repo, tested, branch: "feat", target: "dev" });
		expect(result).toEqual({ verdict: "docs_only", files: ["CHANGELOG.md", "docs/x.md"], docs: ["CHANGELOG.md", "docs/x.md"], code: [], conflicts: [] });
		expect(c.verdictExit(result.verdict)).toBe(0);
	}) },
	{ name: "code target move needs retest", run: ({ classify: c }) => withRepo(async (repo, tested) => {
		await commit(repo, { "src/b.ts": "b\n" }, "other work");
		const result = await c.mergeCheck({ repo, tested, branch: "feat", target: "dev" });
		expect([result.verdict, result.code, result.docs, c.verdictExit(result.verdict)]).toEqual(["code", ["src/b.ts"], [], 1]);
	}) },
	{ name: "pre-merged other branch gives same", run: ({ classify: c }) => withRepo(async (repo) => {
		await commit(repo, { "src/b.ts": "b\n" }, "other work");
		await git(repo, "checkout", "-q", "feat");
		await git(repo, "merge", "-q", "--no-edit", "dev");
		const tested = await git(repo, "rev-parse", "HEAD");
		expect(await c.mergeCheck({ repo, tested, branch: "feat", target: "dev" }))
			.toEqual({ verdict: "same", files: [], docs: [], code: [], conflicts: [] });
	}) },
	{ name: "branch edits after the test are counted", run: ({ classify: c }) => withRepo(async (repo, tested) => {
		await git(repo, "checkout", "-q", "feat");
		await commit(repo, { "CHANGELOG.md": "# Changelog\n- feat\n" }, "notes");
		const docs = await c.mergeCheck({ repo, tested, branch: "feat", target: "dev" });
		expect([docs.verdict, docs.files]).toEqual(["docs_only", ["CHANGELOG.md"]]);
		await commit(repo, { "src/c.ts": "c\n" }, "more code");
		const code = await c.mergeCheck({ repo, tested, branch: "HEAD", target: "dev" });
		expect([code.verdict, code.code, code.docs]).toEqual(["code", ["src/c.ts"], ["CHANGELOG.md"]]);
	}) },
	{ name: "conflict is reported", run: ({ classify: c }) => withRepo(async (repo, tested) => {
		await commit(repo, { "src/a.ts": "one\ntwo\nthree\nFOUR\n" }, "same line");
		const result = await c.mergeCheck({ repo, tested, branch: "feat", target: "dev" });
		expect(result).toEqual({ verdict: "conflict", files: ["src/a.ts"], docs: [], code: [], conflicts: ["src/a.ts"] });
		expect(c.verdictExit(result.verdict)).toBe(3);
	}) },
	{ name: "bad refs reject with the git error", run: ({ classify: c }) => withRepo(async (repo, tested) => {
		await expect(c.mergeCheck({ repo, tested, branch: "no-such-branch", target: "dev" })).rejects.toThrow(/no-such-branch/);
		await expect(c.gitLines(repo, ["rev-parse", "--verify", "no-such-ref"])).rejects.toThrow(/exit 128/);
		expect(await c.gitLines(repo, ["log", "--format=%s", "feat"])).toEqual(["feat", "base"]);
	}) },
	{ name: "branchFiles returns only the branch's own changes", run: ({ classify: c }) => withRepo(async (repo) => {
		await commit(repo, { "src/b.ts": "b\n", "docs/x.md": "doc 2\n" }, "dev later");
		expect(await c.branchFiles(repo, "dev", "feat")).toEqual(["src/a.ts"]);
	}) },
	{ name: "bug 402: queue changed files and docs_only follow origin/dev, and the stale local dev stays untouched", run: ({ classify: c, queue: q }) => withRemote(async ({ shared, wt, staleDev }) => {
		await commit(wt, { "README.md": "readme 2\n" }, "docs");
		const repo = await q.repoIdentity(wt);
		expect(await c.branchFiles(repo, "dev", "feat")).toEqual(["README.md"]);
		let stored: string | null = null;
		const queue = new q.MergeQueue({ load: () => stored, save: (value) => { stored = value; }, now: () => "2026-11-20T00:00:00.000Z",
			repoOf: q.repoIdentity, branchFiles: c.branchFiles, active: () => true, title: (id) => id });
		const { entry } = await queue.announce("A", { repo: wt, target: "dev", branch: "feat", phase: "final_test" });
		expect([entry.target, entry.files, entry.docsOnly]).toEqual(["dev", ["README.md"], true]);
		const claim = await queue.claim("A", { repo: wt, target: "dev" });
		expect([claim.reason, claim.entry.files, claim.entry.docsOnly]).toEqual(["docs_only", ["README.md"], true]);
		expect(await git(shared, "rev-parse", "refs/heads/dev")).toBe(staleDev);
	}) },
	{ name: "bug 402: merge-check --target dev fetches and reports a code merge that landed on origin/dev", run: ({ classify: c, cli }) => withRemote(async ({ other, wt }) => {
		const tested = await commit(wt, { "README.md": "readme 2\n" }, "docs");
		expect((await c.mergeCheck({ repo: wt, tested, target: "dev" })).verdict).toBe("same");
		await commit(other, { "src/d.ts": "d\n" }, "code lands");
		await git(other, "push", "-q", "origin", "HEAD:dev");
		const result = await c.mergeCheck({ repo: wt, tested, target: "dev" });
		expect([result.verdict, result.code, result.docs]).toEqual(["code", ["src/d.ts"], []]);
		const out = capture();
		expect(await cli.runMergeCheck(["--tested", tested, "--target", "dev", "--repo", wt], out.io)).toBe(1);
		expect([summaryOf(out.out).code, out.err]).toEqual([["src/d.ts"], []]);
		expect((await c.mergeCheck({ repo: wt, tested, target: "origin/dev" })).verdict).toBe("code");
	}) },
	{ name: "bug 402: a failed fetch logs once and keeps using the existing origin ref", run: ({ classify: c }) => withRemote(async ({ root, shared, wt }) => {
		await commit(wt, { "README.md": "readme 2\n" }, "docs");
		await git(shared, "remote", "set-url", "origin", join(root, "gone.git"));
		const log: string[] = [];
		expect(await c.branchFiles(wt, "dev", "feat", (line) => log.push(line))).toEqual(["README.md"]);
		expect(log).toHaveLength(1);
		expect(log[0]).toContain("git fetch origin dev failed");
		expect(await c.resolveTarget(wt, "origin/dev", (line) => log.push(line))).toBe("refs/remotes/origin/dev");
		expect(log).toHaveLength(2);
		const tested = await git(wt, "rev-parse", "HEAD");
		expect((await c.mergeCheck({ repo: wt, tested, target: "dev", log: (line) => log.push(line) })).verdict).toBe("same");
		expect(log).toHaveLength(3);
	}) },
	{ name: "bug 402: without an origin remote the local branch is used and nothing is logged", run: ({ classify: c }) => withRepo(async (repo) => {
		const log: string[] = [];
		expect(await c.resolveTarget(repo, "dev", (line) => log.push(line))).toBe("dev");
		expect(await c.branchFiles(repo, "dev", "feat", (line) => log.push(line))).toEqual(["src/a.ts"]);
		expect(log).toEqual([]);
	}) },
	{ name: "parseMergeCheckArgs defaults and errors", run: ({ cli }) => {
		expect(cli.parseMergeCheckArgs(["--tested", "abc"], "/work")).toEqual({ repo: "/work", tested: "abc", branch: "HEAD", target: "origin/dev" });
		expect(cli.parseMergeCheckArgs(["--target", "dev", "--tested", "abc", "--branch", "feat", "--repo", "/r"], "/work"))
			.toEqual({ repo: "/r", tested: "abc", branch: "feat", target: "dev" });
		expect(cli.parseMergeCheckArgs([], "/work")).toEqual({ error: `--tested is required\n${USAGE}` });
		expect(cli.parseMergeCheckArgs(["--branch", "feat"], "/work")).toEqual({ error: `--tested is required\n${USAGE}` });
		expect(cli.parseMergeCheckArgs(["--tested"], "/work")).toEqual({ error: `--tested requires a value\n${USAGE}` });
		expect(cli.parseMergeCheckArgs(["--tested", ""], "/work")).toEqual({ error: `--tested requires a value\n${USAGE}` });
		expect(cli.parseMergeCheckArgs(["--tested", "--branch", "x"], "/work")).toEqual({ error: `--tested requires a value\n${USAGE}` });
		expect(cli.parseMergeCheckArgs(["--tested", "abc", "--force", "1"], "/work")).toEqual({ error: `unknown option: --force\n${USAGE}` });
	} },
	{ name: "runMergeCheck prints the summary and returns the exit code", run: ({ cli }) => withRepo(async (repo, tested) => {
		const args = ["--tested", tested, "--branch", "feat", "--target", "dev", "--repo", repo];
		await commit(repo, { "docs/x.md": "doc 2\n" }, "docs");
		const docs = capture();
		expect(await cli.runMergeCheck(args, docs.io)).toBe(0);
		expect([summaryOf(docs.out), docs.err]).toEqual([{ verdict: "docs_only", files: 1, docs: 1, code: [] }, []]);
		expect(docs.out.join("")).toContain("다시 시험하지 않아도 됩니다.");
		await commit(repo, { "src/b.ts": "b\n" }, "code");
		const code = capture();
		expect(await cli.runMergeCheck(args, code.io)).toBe(1);
		expect(summaryOf(code.out)).toEqual({ verdict: "code", files: 2, docs: 1, code: ["src/b.ts"] });
		expect(code.out.join("")).toContain("코드가 바뀌었습니다. 최종 시험을 다시 돌립니다.\n  src/b.ts\n");
		await commit(repo, { "src/a.ts": "one\ntwo\nthree\nFOUR\n" }, "conflict");
		const conflict = capture();
		expect(await cli.runMergeCheck(args, conflict.io)).toBe(3);
		expect(summaryOf(conflict.out).verdict).toBe("conflict");
		expect(conflict.out.join("")).toContain("  src/a.ts\n");
		const same = capture();
		expect(await cli.runMergeCheck(["--tested", tested, "--branch", tested, "--target", tested, "--repo", repo], same.io)).toBe(0);
		expect(summaryOf(same.out).verdict).toBe("same");
	}) },
	{ name: "runMergeCheck returns 2 on usage and git errors", run: ({ cli }) => withRepo(async (repo) => {
		const usage = capture();
		expect(await cli.runMergeCheck([], usage.io)).toBe(2);
		expect([usage.out, usage.err]).toEqual([[], [`--tested is required\n${USAGE}\n`]]);
		const bad = capture();
		expect(await cli.runMergeCheck(["--tested", "0000000000000000000000000000000000000000", "--branch", "feat", "--target", "dev", "--repo", repo], bad.io)).toBe(2);
		expect(bad.out).toEqual([]);
		expect(bad.err.join("")).toStartWith("merge-check: git diff");
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	classify: await import(`${src}/merge/classify.ts`),
	cli: await import(`${src}/cli/merge-check.ts`),
	queue: await import(`${src}/merge/queue.ts`),
});
