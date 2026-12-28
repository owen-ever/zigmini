import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

export interface Modules {
	readonly ps: typeof import("../../src/security/repo-scan.ts");
	readonly sc: typeof import("../../src/security/scan-cache.ts");
}
type Stats = import("../../src/security/scan-cache.ts").ScanCacheStats;
type Set_ = import("../../src/security/terms.ts").PrivateSet;

const MARKER = ["cache", "synthetic", "marker"].join("-");
const OTHER = ["cache", "other", "marker"].join("-");

/** A bare repository with fixed identities and dates, and a cache home beside it; both are removed afterwards. */
function fixture(body: (git: (args: string[], input?: string) => string, gitDir: string, home: string) => void) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-scan-cache-"));
	const gitDir = join(dir, "repo.git"), home = join(dir, "home");
	const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
		GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
		GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.com",
		GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" };
	const git = (args: string[], input?: string) => execFileSync("git", ["--git-dir", gitDir, ...args], { env, input }).toString().trim();
	try {
		git(["init", "--bare", "-q", "--initial-branch=dev"]);
		body(git, gitDir, home);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

type Git = Parameters<Parameters<typeof fixture>[0]>[0];
function commit(git: Git, text: string, path = "notes.txt") {
	const parent = (() => { try { return [git(["rev-parse", "-q", "--verify", "refs/heads/dev"])]; } catch { return []; } })();
	const blob = git(["hash-object", "-w", "--stdin"], text);
	const tree = git(["mktree"], `100644 blob ${blob}\t${path}\n`);
	const oid = git(["commit-tree", tree, ...parent.flatMap((p) => ["-p", p]), "-m", text]);
	git(["update-ref", "refs/heads/dev", oid]);
	return { oid, blob };
}

function scan(m: Modules, gitDir: string, set: Set_, file: string, context: unknown = { revision: 1 }) {
	let stats: Stats | undefined;
	const hits = m.ps.scanGitObjects(gitDir, set, new Set(), undefined, { file, context, onStats: (value) => { stats = value; } });
	if (stats === undefined) throw new Error("scan_cache_stats_missing");
	return { files: hits.map((hit) => hit.file).sort(), stats };
}

const terms = (...values: string[]): Set_ => ({ hashes: new Set(), terms: values });
/** Commits and blobs reachable from dev, with their total size: what a check without a record reads (trees are never read). */
function checkedObjects(git: Git) {
	const lines = git(["cat-file", "--batch-check=%(objecttype) %(objectsize)"], `${git(["rev-list", "--objects", "refs/heads/dev"])
		.split("\n").map((line) => line.split(" ")[0]).join("\n")}\n`).split("\n").filter((line) => !line.startsWith("tree "));
	return { count: lines.length, bytes: lines.reduce((sum, line) => sum + Number(line.split(" ")[1]), 0) };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "cache-second-run-reads-nothing", run: (m) => fixture((git, gitDir, home) => {
		for (const text of ["first", "second", "third"]) commit(git, text);
		const file = m.sc.scanCacheFile(home), set = terms(MARKER), all = checkedObjects(git);
		const first = scan(m, gitDir, set, file);
		deepStrictEqual(first.files, []);
		deepStrictEqual(first.stats, { state: "missing", entries: 0, hits: 0, skippedBytes: 0, read: all.count, readBytes: all.bytes, reused: 0,
			added: all.count, saved: true, error: null });
		ok(existsSync(file));
		const second = scan(m, gitDir, set, file);
		deepStrictEqual(second.stats, { state: "loaded", entries: all.count, hits: all.count, skippedBytes: all.bytes, read: 0, readBytes: 0, reused: 0,
			added: 0, saved: true, error: null });
	}) },
	{ name: "cache-new-commit-reads-only-new-objects", run: (m) => fixture((git, gitDir, home) => {
		commit(git, "first");
		const file = m.sc.scanCacheFile(home), set = terms(MARKER);
		const before = scan(m, gitDir, set, file).stats.read;
		commit(git, "second");
		const after = scan(m, gitDir, set, file).stats;
		strictEqual(after.hits, before);
		strictEqual(after.read, 2, "the new commit and its new blob");
		strictEqual(after.added, 2);
	}) },
	// An object with a finding never enters the record, so an old secret is found on every run, with or without a warm record.
	{ name: "cache-old-secret-found-every-run", run: (m) => fixture((git, gitDir, home) => {
		const old = commit(git, MARKER);
		for (const text of ["clean one", "clean two"]) commit(git, text);
		const file = m.sc.scanCacheFile(home), set = terms(MARKER);
		const expected = [`blob notes.txt ${old.blob}`, `commit ${old.oid}`];
		const first = scan(m, gitDir, set, file);
		deepStrictEqual(first.files, expected);
		const second = scan(m, gitDir, set, file);
		deepStrictEqual(second.files, expected);
		strictEqual(second.stats.read, 2, "only the two objects with findings are read again");
		deepStrictEqual(m.ps.scanGitObjects(gitDir, set).map((hit) => hit.file).sort(), expected, "same result as no record");
	}) },
	// A record made under other inputs is not used: a new term, a new hash, another baseline revision or allow list.
	{ name: "cache-other-inputs-do-not-reuse", run: (m) => fixture((git, gitDir, home) => {
		const old = commit(git, MARKER);
		commit(git, "clean");
		const file = m.sc.scanCacheFile(home), all = checkedObjects(git);
		deepStrictEqual(scan(m, gitDir, terms(OTHER), file).files, []);
		const found = scan(m, gitDir, terms(OTHER, MARKER), file);
		deepStrictEqual(found.files, [`blob notes.txt ${old.blob}`, `commit ${old.oid}`]);
		deepStrictEqual([found.stats.state, found.stats.read], ["stale", all.count]);
		scan(m, gitDir, terms(OTHER), file);
		const hashed = scan(m, gitDir, { hashes: new Set(["0".repeat(64)]), terms: [OTHER] }, file).stats;
		deepStrictEqual([hashed.state, hashed.read], ["stale", all.count]);
		scan(m, gitDir, terms(OTHER), file, { revision: 1 });
		for (const context of [{ revision: 2 }, { revision: 1, allow: [{ value: OTHER, scopes: ["repo"] }] }]) {
			const stats = scan(m, gitDir, terms(OTHER), file, context).stats;
			deepStrictEqual([stats.state, stats.read], ["stale", all.count], JSON.stringify(context));
			scan(m, gitDir, terms(OTHER), file, { revision: 1 });
		}
	}) },
	// The scanner code is an input too: its source list follows imports, and the fingerprint changes with it.
	{ name: "cache-code-change-does-not-reuse", run: (m) => {
		const sources = m.sc.scannerSources().map((file) => file.split("/src/").at(-1));
		for (const file of ["security/repo-scan.ts", "security/scan-cache.ts", "security/terms.ts", "security/dex-strings.ts", "security/image-text.ts",
			"security/secret-rules.ts", "security/code-pieces.ts", "security/secret-scan.rules.json", "security/secret-scan.allow.json", "security-allow.ts"]) {
			ok(sources.includes(file), file);
		}
		const dir = mkdtempSync(join(tmpdir(), "zgw-scan-cache-code-"));
		try {
			writeFileSync(join(dir, "entry.ts"), `import { a } from "./dep.ts";\nexport const b = a;\n`);
			writeFileSync(join(dir, "dep.ts"), "export const a = 1;\n");
			writeFileSync(join(dir, "unrelated.ts"), "export const c = 1;\n");
			const entry = join(dir, "entry.ts"), before = m.sc.scannerCodeDigest(entry);
			writeFileSync(join(dir, "unrelated.ts"), "export const c = 2;\n");
			strictEqual(m.sc.scannerCodeDigest(entry), before, "a file the scanner does not import");
			writeFileSync(join(dir, "dep.ts"), "export const a = 2;\n");
			notStrictEqual(m.sc.scannerCodeDigest(entry), before, "an imported file");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
		const set = terms(MARKER);
		notStrictEqual(m.sc.scanFingerprint(set, null, "a".repeat(64)), m.sc.scanFingerprint(set, null, "b".repeat(64)));
	} },
	// A damaged, foreign or missing record gives a full check with the same findings.
	{ name: "cache-damaged-record-full-check", run: (m) => fixture((git, gitDir, home) => {
		const old = commit(git, MARKER);
		commit(git, "clean");
		const file = m.sc.scanCacheFile(home), set = terms(MARKER), all = checkedObjects(git);
		const expected = [`blob notes.txt ${old.blob}`, `commit ${old.oid}`];
		const warm = () => { scan(m, gitDir, set, file); return readFileSync(file, "utf8").split("\n"); };
		const fingerprint = warm()[1]!.slice("fingerprint ".length);
		const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
		const damaged: Record<string, () => void> = {
			"dropped key": () => { const lines = warm(); lines.splice(3, 1); writeFileSync(file, lines.join("\n")); },
			"changed key": () => { const lines = warm(); lines[3] = `${lines[3]![0] === "0" ? "1" : "0"}${lines[3]!.slice(1)}`; writeFileSync(file, lines.join("\n")); },
			"malformed key with a matching body hash": () => writeFileSync(file, `${m.sc.SCAN_CACHE_FORMAT}\nfingerprint ${fingerprint}\nkeys ${sha("xyz")}\nxyz\n`),
			"other format": () => { const lines = warm(); lines[0] = "zigmini-scan-clean 0"; writeFileSync(file, lines.join("\n")); },
			"garbage": () => writeFileSync(file, "\u0000garbage"),
			"empty": () => writeFileSync(file, ""),
		};
		for (const [name, damage] of Object.entries(damaged)) {
			damage();
			const result = scan(m, gitDir, set, file);
			deepStrictEqual([result.stats.state, result.stats.read, result.files], ["invalid", all.count, expected], name);
		}
		warm();
		unlinkSync(file);
		deepStrictEqual([scan(m, gitDir, set, file).stats.state, scan(m, gitDir, set, file).stats.state], ["missing", "loaded"]);
		rmSync(file);
		mkdirSync(file);
		const unreadable = scan(m, gitDir, set, file);
		deepStrictEqual([unreadable.stats.state, unreadable.stats.read, unreadable.files, unreadable.stats.saved], ["unreadable", all.count, expected, false]);
		deepStrictEqual(readdirSync(dirname(file)).filter((name) => name.endsWith(".tmp")), [], "a failed replacement leaves no temp file");
	}) },
	// A record that cannot be written does not change the result; the error code is reported and the next run checks everything.
	{ name: "cache-unwritable-record-same-result", run: (m) => fixture((git, gitDir, home) => {
		const old = commit(git, MARKER);
		mkdirSync(home, { recursive: true });
		writeFileSync(join(home, "cache"), "a file where the cache folder belongs");
		const file = m.sc.scanCacheFile(home), set = terms(MARKER);
		for (let run = 0; run < 2; run++) {
			const result = scan(m, gitDir, set, file);
			deepStrictEqual(result.files, [`blob notes.txt ${old.blob}`, `commit ${old.oid}`]);
			deepStrictEqual([result.stats.state, result.stats.saved, result.stats.error], ["unreadable", false, "ENOTDIR"]);
		}
	}) },
	// The same content under another first path is checked again: the name is part of the check (zip entries, allowed paths).
	{ name: "cache-key-includes-name", run: (m) => fixture((git, gitDir, home) => {
		const first = commit(git, "same content", "a.txt");
		const file = m.sc.scanCacheFile(home), set = terms(MARKER);
		scan(m, gitDir, set, file);
		git(["update-ref", "-d", "refs/heads/dev"]);
		const second = commit(git, "same content", "b.txt");
		strictEqual(second.blob, first.blob);
		notStrictEqual(m.sc.cleanKey(first.blob, "a.txt"), m.sc.cleanKey(first.blob, "b.txt"));
		strictEqual(scan(m, gitDir, set, file).stats.read, 2, "the new commit and the blob under its new name");
	}) },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	ps: await import(join(root, "src/security/repo-scan.ts")) as Modules["ps"],
	sc: await import(join(root, "src/security/scan-cache.ts")) as Modules["sc"],
});
