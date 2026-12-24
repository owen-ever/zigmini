/**
 * Merge check without a new test run (work 3680071a). When the target branch moves after a work's final test, the work
 * compares the tree it tested with the tree a merge would produce now; when only documentation or version values differ,
 * the full test does not need to run again. The merge turn uses the same classification (classifyChanges) for the
 * "docs only" value of its entries and notices.
 *
 * Version values (operator decision 2026-12-11): a release commit changes only version values (the top-level "version"
 * of a package.json, versionCode and versionName of a build.gradle or build.gradle.kts, in any folder) and documentation.
 * Such a commit changes no code, so it must not make every work test the same code twice. A file counts as version-only
 * only when every changed line is such a value (and, for package.json, nothing else in the parsed object differs);
 * anything else, including an added or deleted file, is code.
 *
 * Documentation tests (bug 643): some tests read documentation files (README.md and docs/setup.md for the command names,
 * every linked Markdown file for its links, the diagram schema in docs/, the manuals). A documentation change merged with
 * no test at all broke dev (README.md, merge fee4968b). A repository lists those tests in test/doc-tests.json, with the
 * documentation that no test reads (`untested`). A change to any other documentation file then gives the verdict
 * doc_tests: run only the listed tests, which take seconds, not the full test. A repository without the file keeps the
 * old rule (every documentation change needs no test).
 */

/**
 * Documentation paths: top-level *.md, docs/, .omo/, and *.md under android/ or host/. Tests may read some of them; see
 * DOC_TESTS_FILE.
 */
export function isDocPath(path: string): boolean {
	if (path.startsWith("docs/") || path.startsWith(".omo/")) return true;
	if (!path.endsWith(".md")) return false;
	if (!path.includes("/")) return true;
	return path.startsWith("android/") || path.startsWith("host/");
}

/** The repository's list of documentation tests (bug 643), read from the tree a merge would produce. */
export const DOC_TESTS_FILE = "test/doc-tests.json";

export interface DocTests {
	/** Test files to run when documentation that a test reads changed. */
	readonly tests: readonly string[];
	/** Documentation that no test or runtime code reads: a folder ending in "/" or one file path. */
	readonly untested: readonly string[];
}

const DOC_TEST_FILE = /^test\/[^\s]+\.test\.ts$/;

function pathList(value: unknown, field: string): string[] {
	if (!Array.isArray(value) || !value.every((item) => typeof item === "string" && item !== "" && !item.includes(".."))) {
		throw new Error(`doc_tests_invalid:${field}`);
	}
	return [...value] as string[];
}

/** Parses test/doc-tests.json; throws doc_tests_invalid:<field> when it is not the expected shape. */
export function parseDocTests(text: string): DocTests {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw new Error("doc_tests_invalid:json");
	}
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("doc_tests_invalid:json");
	const { tests, untested } = value as Record<string, unknown>;
	const list = { tests: pathList(tests, "tests"), untested: pathList(untested, "untested") };
	if (list.tests.length === 0 || !list.tests.every((file) => DOC_TEST_FILE.test(file))) throw new Error("doc_tests_invalid:tests");
	return list;
}

/** True when no listed test reads documentation path `path`. */
export function untestedDoc(list: DocTests, path: string): boolean {
	return list.untested.some((entry) => entry.endsWith("/") ? path.startsWith(entry) : path === entry);
}

export type MergeVerdict = "same" | "docs_only" | "doc_tests" | "code" | "conflict";

export interface MergeCheckResult {
	verdict: MergeVerdict;
	files: string[];
	docs: string[];
	/** The documentation files among `docs` that a listed documentation test reads. */
	docTests: string[];
	/** The documentation tests to run: the list's tests when `docTests` is not empty, else none. */
	tests: string[];
	/** package.json and build.gradle(.kts) files whose changes are only version values. */
	versions: string[];
	code: string[];
	conflicts: string[];
}

export const MERGE_CHECK_EXIT = { noRetest: 0, retest: 1, error: 2, conflict: 3, docTests: 4 } as const;

export function verdictExit(verdict: MergeVerdict): number {
	switch (verdict) {
		case "same":
		case "docs_only":
			return MERGE_CHECK_EXIT.noRetest;
		case "doc_tests":
			return MERGE_CHECK_EXIT.docTests;
		case "code":
			return MERGE_CHECK_EXIT.retest;
		case "conflict":
			return MERGE_CHECK_EXIT.conflict;
	}
}

async function git(repo: string, args: readonly string[], timeout?: number): Promise<{ code: number; text: string; lines: string[]; stderr: string }> {
	const child = Bun.spawn(["git", "-C", repo, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout,
		env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
	const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	return { code, text: stdout, lines: stdout.split("\n").map((line) => line.trim()).filter((line) => line !== ""), stderr: stderr.trim() };
}

function gitError(args: readonly string[], code: number, stderr: string): Error {
	return new Error(`git ${args.join(" ")} failed with exit ${code}: ${stderr}`);
}

export async function gitLines(repo: string, args: readonly string[], timeout?: number): Promise<string[]> {
	const result = await git(repo, args, timeout);
	if (result.code !== 0) throw gitError(args, result.code, result.stderr);
	return result.lines;
}

export const FETCH_TIMEOUT_MS = 30_000;
/** Bug 765: the work watcher holds an alert to main until these local reads end, so they must end. */
const CARRIES_TIMEOUT_MS = 10_000;

/** Whether commit `tip` is in the history of `ref`. */
async function holds(repo: string, ref: string, tip: string): Promise<boolean> {
	const args = ["merge-base", "--is-ancestor", tip, ref];
	const { code, stderr } = await git(repo, args, CARRIES_TIMEOUT_MS);
	if (code > 1) throw gitError(args, code, stderr);
	return code === 0;
}

/**
 * Bug 765: whether `branch` brings the last commit of branch `part`, made after `since` (ISO time), into `target` when it merges. A commit
 * that the target already holds is in every branch made from it since, so it proves nothing. Two branches on one commit hold each other,
 * so neither carries the other. Throws when git can't tell.
 */
export async function carries(repo: string, target: string, branch: string, part: string, since: string): Promise<boolean> {
	const [tip = "", at = ""] = await gitLines(repo, ["log", "-1", "--format=%H%n%cI", part, "--"], CARRIES_TIMEOUT_MS);
	const [head] = await gitLines(repo, ["rev-parse", "--verify", `${branch}^{commit}`], CARRIES_TIMEOUT_MS);
	if (head === tip || !(Date.parse(at) > Date.parse(since))) return false;
	return await holds(repo, branch, tip) && !await holds(repo, await knownTarget(repo, target), tip);
}

export type MergeLog = (line: string) => void;
const stderrLog: MergeLog = (line) => console.error(line);

/** The remote-tracking name of target branch `target` ("dev" or "origin/dev"), without its origin/ prefix. */
function targetName(target: string): string {
	return target.startsWith("origin/") ? target.slice("origin/".length) : target;
}

/** The ref of target branch `target` as this repository knows it now: its remote-tracking ref, or the target itself without one. */
async function knownTarget(repo: string, target: string): Promise<string> {
	const remote = `refs/remotes/origin/${targetName(target)}`;
	const known = await git(repo, ["rev-parse", "--verify", "--quiet", `${remote}^{commit}`]);
	return known.code === 0 ? remote : target;
}

/**
 * Bug 402: the ref that stands for target branch `target` ("dev" or "origin/dev"). Works push to origin from their
 * worktrees and nothing moves the shared repository's local branch, so the comparison base is the remote-tracking ref
 * refs/remotes/origin/<name>, fetched first. A failed fetch is logged and the existing remote-tracking ref is used; the
 * target is returned unchanged only when that ref does not exist (no remote, or not a remote branch).
 */
export async function resolveTarget(repo: string, target: string, log: MergeLog = stderrLog): Promise<string> {
	const name = targetName(target);
	const remote = `refs/remotes/origin/${name}`;
	const hasOrigin = await git(repo, ["config", "--get", "remote.origin.url"]);
	if (hasOrigin.code === 0) {
		const fetched = await git(repo, ["fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${name}:${remote}`], FETCH_TIMEOUT_MS);
		if (fetched.code !== 0) log(`merge: git fetch origin ${name} failed with exit ${fetched.code}: ${fetched.stderr}; using the existing ${remote} if present`);
	}
	return knownTarget(repo, target);
}

/**
 * Changed paths by kind. `docs`, `versions` and `code` split the paths; `docTests` is the part of `docs` that a listed
 * documentation test reads, and `tests` the documentation tests to run for them (both empty without test/doc-tests.json).
 */
export interface ChangeSplit { docs: string[]; docTests: string[]; tests: string[]; versions: string[]; code: string[] }

/** A "version": "<value>" JSON line; whether it was the top-level key is checked on the parsed files. */
const PACKAGE_VERSION_LINE = /^\s*"version"\s*:\s*"[^"\\]*"\s*,?\s*$/;
/** A versionCode integer or versionName string assignment, Kotlin (`versionCode = 51`) or Groovy (`versionCode 51`). */
const GRADLE_VERSION_LINE = /^\s*(?:versionCode(?:\s*=\s*|\s+)\d+|versionName(?:\s*=\s*|\s+)"[^"\\]*")\s*$/;

/** The added and removed lines of `path` between two tree-ishes (hunk bodies only, without +/-), or null when git fails. */
async function changedLines(repo: string, from: string, to: string, path: string): Promise<string[] | null> {
	const result = await git(repo, ["diff", "-U0", "--no-color", from, to, "--", path]);
	if (result.code !== 0) return null;
	const lines: string[] = [];
	let hunk = false;
	for (const line of result.text.split("\n")) {
		if (line.startsWith("@@")) hunk = true;
		else if (hunk && (line.startsWith("+") || line.startsWith("-"))) lines.push(line.slice(1));
	}
	return lines;
}

/** The text of `path` in tree-ish `rev`, or null when it does not exist there (added or deleted) or git fails. */
async function blob(repo: string, rev: string, path: string): Promise<string | null> {
	const result = await git(repo, ["cat-file", "blob", `${rev}:${path}`]);
	return result.code === 0 ? result.text : null;
}

/** The parsed package.json object without its top-level version, or null when the text is not a JSON object (then it is code). */
function withoutVersion(text: string): Record<string, unknown> | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
	const { version: _version, ...rest } = value as Record<string, unknown>;
	return rest;
}

/** True when `path` is a package.json or build.gradle(.kts) that exists on both sides and changed only in version values. */
async function versionOnly(repo: string, from: string, to: string, path: string): Promise<boolean> {
	const name = path.slice(path.lastIndexOf("/") + 1);
	const pattern = name === "package.json" ? PACKAGE_VERSION_LINE : name === "build.gradle" || name === "build.gradle.kts" ? GRADLE_VERSION_LINE : null;
	if (pattern === null) return false;
	const [before, after, lines] = await Promise.all([blob(repo, from, path), blob(repo, to, path), changedLines(repo, from, to, path)]);
	if (before === null || after === null || lines === null || lines.length === 0) return false;
	if (!lines.every((line) => pattern.test(line))) return false;
	if (pattern === GRADLE_VERSION_LINE) return true;
	const old = withoutVersion(before);
	const now = withoutVersion(after);
	return old !== null && now !== null && Bun.deepEquals(old, now);
}

/**
 * Splits changed `paths` between tree-ishes `from` and `to` into documentation, version-only files and code, in input
 * order. The documentation test list is read from `to`, the tree the change leads to.
 */
export async function classifyChanges(repo: string, from: string, to: string, paths: readonly string[]): Promise<ChangeSplit> {
	const [kinds, listText] = await Promise.all([
		Promise.all(paths.map(async (path): Promise<"docs" | "versions" | "code"> =>
			isDocPath(path) ? "docs" : await versionOnly(repo, from, to, path) ? "versions" : "code")),
		blob(repo, to, DOC_TESTS_FILE),
	]);
	const split: ChangeSplit = { docs: [], docTests: [], tests: [], versions: [], code: [] };
	paths.forEach((path, index) => split[kinds[index]!].push(path));
	if (listText === null) return split;
	const list = parseDocTests(listText);
	split.docTests = split.docs.filter((path) => !untestedDoc(list, path));
	if (split.docTests.length > 0) split.tests = [...list.tests];
	return split;
}

/**
 * Files the branch changes since its merge base with the target (resolved to its remote-tracking ref, bug 402), and the
 * ones among them that are code by classifyChanges (the merge turn's "docs only" value).
 */
export async function branchChanges(repo: string, target: string, branch: string, log?: MergeLog): Promise<{ files: string[]; code: string[] }> {
	const base = await resolveTarget(repo, target, log);
	const [mergeBase] = await gitLines(repo, ["merge-base", base, branch]);
	const files = await gitLines(repo, ["diff", "--name-only", mergeBase!, branch]);
	return { files, code: (await classifyChanges(repo, mergeBase!, branch, files)).code };
}

export async function mergeCheck(options: { repo: string; tested: string; branch?: string; target?: string; log?: MergeLog }): Promise<MergeCheckResult> {
	const branch = options.branch ?? "HEAD";
	const target = await resolveTarget(options.repo, options.target ?? "origin/dev", options.log);
	const args = ["merge-tree", "--write-tree", "--name-only", "--no-messages", branch, target];
	const merged = await git(options.repo, args);
	// git also exits 1 with no output for an unknown ref; a real conflict always prints the merged tree first.
	if (merged.code === 1 && merged.lines.length > 0) {
		const conflicts = [...new Set(merged.lines.slice(1))];
		return { verdict: "conflict", files: conflicts, docs: [], docTests: [], tests: [], versions: [], code: [], conflicts };
	}
	if (merged.code !== 0) throw gitError(args, merged.code, merged.stderr);
	const tree = merged.lines[0]!;
	const from = `${options.tested}^{tree}`;
	const files = await gitLines(options.repo, ["diff", "--name-only", from, tree]);
	const { docs, docTests, tests, versions, code } = await classifyChanges(options.repo, from, tree, files);
	const verdict: MergeVerdict = files.length === 0 ? "same" : code.length > 0 ? "code" : docTests.length > 0 ? "doc_tests" : "docs_only";
	return { verdict, files, docs, docTests, tests, versions, code, conflicts: [] };
}

export function summaryLine(result: MergeCheckResult): string {
	return `MERGE_CHECK_SUMMARY ${JSON.stringify({ verdict: result.verdict, files: result.files.length, docs: result.docs.length, code: result.code,
		versions: result.versions, docTests: result.docTests, tests: result.tests })}`;
}
