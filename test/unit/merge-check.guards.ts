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

/** package.json text: a top-level version plus a nested "version" key that is not the package version. */
function pkg(version: string, extra: Readonly<Record<string, unknown>> = {}, toolVersion = "1.0.0"): string {
	return `${JSON.stringify({ name: "demo", version, scripts: { test: "bun test" }, tooling: { version: toolVersion }, ...extra }, null, 2)}\n`;
}

const kts = (code: number, name: string, minSdk = 26) =>
	`android {\n    defaultConfig {\n        minSdk = ${minSdk}\n        versionCode = ${code}\n        versionName = "${name}"\n    }\n}\n`;
const groovy = (code: number, name: string) => `android {\n\tdefaultConfig {\n\t\tversionCode ${code}\n\t\tversionName "${name}"\n\t}\n}\n`;

/**
 * Release-commit setup (operator decision 2026-12-11): dev also has package.json, web/package.json and Android build files;
 * branch feat changed src/a.ts and was tested. Guards then move dev the way a release commit does.
 */
async function withRelease(run: (repo: string, tested: string) => Promise<void>): Promise<void> {
	await withRepo(async (repo) => {
		await commit(repo, { "package.json": pkg("1.0.0"), "web/package.json": pkg("0.1.0"), "android/app/build.gradle.kts": kts(50, "1.0.0-beta"),
			"host/app/build.gradle": groovy(7, "0.7.0") }, "build files");
		await git(repo, "checkout", "-q", "feat");
		await git(repo, "merge", "-q", "--no-edit", "dev");
		const tested = await git(repo, "rev-parse", "HEAD");
		await git(repo, "checkout", "-q", "dev");
		await run(repo, tested);
	});
}

/** Runs the CLI for feat against dev and returns its exit code, summary and text. */
async function cliCheck(cli: Modules["cli"], repo: string, tested: string) {
	const out = capture();
	const exit = await cli.runMergeCheck(["--tested", tested, "--branch", "feat", "--target", "dev", "--repo", repo], out.io);
	return { exit, summary: summaryOf(out.out), text: out.out.join(""), err: out.err };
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

function summaryOf(out: readonly string[]): { verdict: string; files: number; docs: number; code: string[]; versions: string[] } {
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
	{ name: "verdict exit codes and summary line", run: ({ classify: c }) => {
		expect([c.verdictExit("same"), c.verdictExit("docs_only"), c.verdictExit("code"), c.verdictExit("conflict")]).toEqual([0, 0, 1, 3]);
		expect(c.MERGE_CHECK_EXIT).toEqual({ noRetest: 0, retest: 1, error: 2, conflict: 3 });
		expect(c.summaryLine({ verdict: "code", files: ["docs/a.md", "src/b.ts", "package.json"], docs: ["docs/a.md"], versions: ["package.json"], code: ["src/b.ts"], conflicts: [] }))
			.toBe('MERGE_CHECK_SUMMARY {"verdict":"code","files":3,"docs":1,"code":["src/b.ts"],"versions":["package.json"]}');
	} },
	{ name: "docs-only target move needs no retest", run: ({ classify: c }) => withRepo(async (repo, tested) => {
		await commit(repo, { "docs/x.md": "doc 2\n", "CHANGELOG.md": "# Changelog\n- entry\n" }, "docs");
		const result = await c.mergeCheck({ repo, tested, branch: "feat", target: "dev" });
		expect(result).toEqual({ verdict: "docs_only", files: ["CHANGELOG.md", "docs/x.md"], docs: ["CHANGELOG.md", "docs/x.md"], versions: [], code: [], conflicts: [] });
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
			.toEqual({ verdict: "same", files: [], docs: [], versions: [], code: [], conflicts: [] });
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
		expect(result).toEqual({ verdict: "conflict", files: ["src/a.ts"], docs: [], versions: [], code: [], conflicts: ["src/a.ts"] });
		expect(c.verdictExit(result.verdict)).toBe(3);
	}) },
	{ name: "bad refs reject with the git error", run: ({ classify: c }) => withRepo(async (repo, tested) => {
		await expect(c.mergeCheck({ repo, tested, branch: "no-such-branch", target: "dev" })).rejects.toThrow(/no-such-branch/);
		await expect(c.gitLines(repo, ["rev-parse", "--verify", "no-such-ref"])).rejects.toThrow(/exit 128/);
		expect(await c.gitLines(repo, ["log", "--format=%s", "feat"])).toEqual(["feat", "base"]);
	}) },
	{ name: "branchChanges returns only the branch's own changes", run: ({ classify: c }) => withRepo(async (repo) => {
		await commit(repo, { "src/b.ts": "b\n", "docs/x.md": "doc 2\n" }, "dev later");
		expect(await c.branchChanges(repo, "dev", "feat")).toEqual({ files: ["src/a.ts"], code: ["src/a.ts"] });
	}) },
	{ name: "bug 402: queue changed files and docs_only follow origin/dev, and the stale local dev stays untouched", run: ({ classify: c, queue: q }) => withRemote(async ({ shared, wt, staleDev }) => {
		await commit(wt, { "README.md": "readme 2\n" }, "docs");
		const repo = await q.repoIdentity(wt);
		expect(await c.branchChanges(repo, "dev", "feat")).toEqual({ files: ["README.md"], code: [] });
		let stored: string | null = null;
		const queue = new q.MergeQueue({ load: () => stored, save: (value) => { stored = value; }, now: () => "2026-11-20T00:00:00.000Z",
			repoOf: q.repoIdentity, branchChanges: c.branchChanges, active: () => true, title: (id) => id });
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
		expect(await c.branchChanges(wt, "dev", "feat", (line) => log.push(line))).toEqual({ files: ["README.md"], code: [] });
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
		expect(await c.branchChanges(repo, "dev", "feat", (line) => log.push(line))).toEqual({ files: ["src/a.ts"], code: ["src/a.ts"] });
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
		expect([summaryOf(docs.out), docs.err]).toEqual([{ verdict: "docs_only", files: 1, docs: 1, code: [], versions: [] }, []]);
		expect(docs.out.join("")).toContain("다시 시험하지 않아도 됩니다.");
		expect(docs.out.join("")).not.toContain("버전 값만 바뀐 파일:");
		await commit(repo, { "src/b.ts": "b\n" }, "code");
		const code = capture();
		expect(await cli.runMergeCheck(args, code.io)).toBe(1);
		expect(summaryOf(code.out)).toEqual({ verdict: "code", files: 2, docs: 1, code: ["src/b.ts"], versions: [] });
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
	{ name: "release a: only the package.json version moved, so no retest", run: ({ cli }) => withRelease(async (repo, tested) => {
		await commit(repo, { "package.json": pkg("1.1.0") }, "release");
		const r = await cliCheck(cli, repo, tested);
		expect([r.exit, r.summary, r.err]).toEqual([0, { verdict: "docs_only", files: 1, docs: 0, code: [], versions: ["package.json"] }, []]);
		expect(r.text).toContain("다시 시험하지 않아도 됩니다. dev 머지 전 zigmini scan은 그대로 합니다.\n버전 값만 바뀐 파일:\n  package.json\n");
	}) },
	{ name: "release b: version plus a docs file needs no retest", run: ({ classify: c, cli }) => withRelease(async (repo, tested) => {
		await commit(repo, { "package.json": pkg("1.1.0"), "docs/x.md": "doc 2\n" }, "release");
		const r = await cliCheck(cli, repo, tested);
		expect([r.exit, r.summary]).toEqual([0, { verdict: "docs_only", files: 2, docs: 1, code: [], versions: ["package.json"] }]);
		expect(await c.mergeCheck({ repo, tested, branch: "feat", target: "dev" })).toEqual({ verdict: "docs_only", files: ["docs/x.md", "package.json"],
			docs: ["docs/x.md"], versions: ["package.json"], code: [], conflicts: [] });
	}) },
	{ name: "release c: version plus another package.json field needs a retest", run: ({ cli }) => withRelease(async (repo, tested) => {
		await commit(repo, { "package.json": pkg("1.1.0", { scripts: { test: "bun test", lint: "tsc" } }) }, "release with script");
		const r = await cliCheck(cli, repo, tested);
		expect([r.exit, r.summary.verdict, r.summary.code, r.summary.versions]).toEqual([1, "code", ["package.json"], []]);
	}) },
	{ name: "release d: only versionCode and versionName in the Kotlin build file need no retest", run: ({ cli }) => withRelease(async (repo, tested) => {
		await commit(repo, { "android/app/build.gradle.kts": kts(51, "1.1.0-beta") }, "android version");
		const r = await cliCheck(cli, repo, tested);
		expect([r.exit, r.summary]).toEqual([0, { verdict: "docs_only", files: 1, docs: 0, code: [], versions: ["android/app/build.gradle.kts"] }]);
		expect(r.text).toContain("버전 값만 바뀐 파일:\n  android/app/build.gradle.kts\n");
	}) },
	{ name: "release e: version plus a code file needs a retest", run: ({ classify: c, cli }) => withRelease(async (repo, tested) => {
		await commit(repo, { "package.json": pkg("1.1.0"), "src/b.ts": "b\n" }, "release and code");
		const r = await cliCheck(cli, repo, tested);
		expect([r.exit, r.summary.code, r.summary.versions]).toEqual([1, ["src/b.ts"], ["package.json"]]);
		expect(r.text).not.toContain("버전 값만 바뀐 파일:");
		expect((await c.mergeCheck({ repo, tested, branch: "feat", target: "dev" })).versions).toEqual(["package.json"]);
	}) },
	{ name: "a nested version key or a non-version Gradle line is code", run: ({ cli }) => withRelease(async (repo, tested) => {
		await commit(repo, { "package.json": pkg("1.0.0", {}, "2.0.0") }, "nested version");
		const nested = await cliCheck(cli, repo, tested);
		expect([nested.exit, nested.summary.code, nested.summary.versions]).toEqual([1, ["package.json"], []]);
		await commit(repo, { "package.json": pkg("1.0.0"), "android/app/build.gradle.kts": kts(51, "1.1.0-beta", 27) }, "minSdk");
		const gradle = await cliCheck(cli, repo, tested);
		expect([gradle.exit, gradle.summary.code, gradle.summary.versions]).toEqual([1, ["android/app/build.gradle.kts"], []]);
	}) },
	{ name: "Groovy Gradle and nested package.json version bumps count, added and deleted files do not", run: ({ classify: c }) => withRelease(async (repo, tested) => {
		await commit(repo, { "host/app/build.gradle": groovy(8, "0.8.0"), "web/package.json": pkg("0.2.0") }, "versions");
		const bumped = await c.mergeCheck({ repo, tested, branch: "feat", target: "dev" });
		expect([bumped.verdict, bumped.versions, bumped.code]).toEqual(["docs_only", ["host/app/build.gradle", "web/package.json"], []]);
		await commit(repo, { "tools/package.json": `{\n  "version": "1.0.0"\n}\n` }, "added");
		await git(repo, "rm", "-q", "host/app/build.gradle");
		await git(repo, "commit", "-q", "-m", "deleted");
		const changed = await c.mergeCheck({ repo, tested, branch: "feat", target: "dev" });
		expect([changed.verdict, changed.versions, changed.code]).toEqual(["code", ["web/package.json"], ["host/app/build.gradle", "tools/package.json"]]);
		const from = `${tested}^{tree}`;
		expect(await c.classifyChanges(repo, from, "dev", ["README.md", "web/package.json", "src/a.ts", "package.json"]))
			.toEqual({ docs: ["README.md"], versions: ["web/package.json"], code: ["src/a.ts", "package.json"] });
		expect(await c.classifyChanges(repo, from, "no-such-ref", ["web/package.json"])).toEqual({ docs: [], versions: [], code: ["web/package.json"] });
	}) },
	{ name: "an added or deleted Gradle file of version lines only, a package.json array and invalid JSON are code", run: ({ classify: c }) => withRelease(async (repo) => {
		const list = (version: string) => `[\n  {\n    "version": "${version}"\n  }\n]\n`;
		const trailing = (version: string) => `{\n  "version": "${version}",\n}\n`;
		const one = await commit(repo, { "old/build.gradle": "versionCode 1\n", "list/package.json": list("1.0.0"), "bad/package.json": trailing("1.0.0") }, "one");
		await git(repo, "rm", "-q", "old/build.gradle");
		const two = await commit(repo, { "new/build.gradle.kts": "versionCode = 1\n", "list/package.json": list("1.1.0"), "bad/package.json": trailing("1.1.0") }, "two");
		const paths = ["new/build.gradle.kts", "old/build.gradle", "list/package.json", "bad/package.json"];
		expect(await c.classifyChanges(repo, one, two, paths)).toEqual({ docs: [], versions: [], code: paths });
	}) },
	{ name: "queue docsOnly uses the same classification: a version-only branch is true, a code branch false", run: ({ classify: c, queue: q }) => withRelease(async (repo) => {
		await git(repo, "checkout", "-q", "-b", "rel");
		await commit(repo, { "package.json": pkg("1.1.0"), "android/app/build.gradle.kts": kts(51, "1.1.0-beta"), "CHANGELOG.md": "# Changelog\n## 1.1.0\n" }, "release");
		await git(repo, "checkout", "-q", "-b", "mix", "dev");
		await commit(repo, { "package.json": pkg("1.1.0", { scripts: { test: "bun test", lint: "tsc" } }) }, "release with script");
		await git(repo, "checkout", "-q", "dev");
		expect(await c.branchChanges(repo, "dev", "rel")).toEqual({ files: ["CHANGELOG.md", "android/app/build.gradle.kts", "package.json"], code: [] });
		let stored: string | null = null;
		const queue = new q.MergeQueue({ load: () => stored, save: (value) => { stored = value; }, now: () => "2026-12-11T00:00:00.000Z",
			repoOf: q.repoIdentity, branchChanges: c.branchChanges, active: () => true, title: (id) => id });
		const rel = await queue.announce("A", { repo, target: "dev", branch: "rel", phase: "final_test" });
		expect([rel.entry.files, rel.entry.docsOnly]).toEqual([["CHANGELOG.md", "android/app/build.gradle.kts", "package.json"], true]);
		const mix = await queue.announce("B", { repo, target: "dev", branch: "mix", phase: "final_test" });
		expect([mix.entry.files, mix.entry.docsOnly]).toEqual([["package.json"], false]);
		expect((await queue.claim("A", { repo, target: "dev" })).reason).toBe("docs_only");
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
