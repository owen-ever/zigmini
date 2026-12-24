import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as shape from "../../scripts/package-shape.ts";
import * as ps from "../../src/security/repo-scan.ts";
import { hashOnlySource, resolveBaselineSource } from "../../src/security/baseline.ts";
import * as scan from "../../scripts/secret-scan.ts";
import { collidingArchive, GUARDS, LISTED, REPO_GUARDS, ROOT, TERM, VERSION_GUARDS } from "./private-strings.guards.ts";
import { allowBaseline, withAllowRepo } from "./security-scan-cli-allow.guards.ts";
import { writeBaselineAtomic } from "../../src/security/baseline.ts";

for (const kind of ["duplicate", "nested-delimiter"] as const) {
	test(`f2-fix2 actual repository gate rejects colliding archive ${kind}`, () => withAllowRepo(async ({ dir, repo, git }) => {
		writeFileSync(join(repo, "fixture.zip"), collidingArchive(kind));
		git("add", "fixture.zip"); git("commit", "-q", "-m", "fixture");
		const path = join(dir, "secrets", "baseline.json");
		expect(writeBaselineAtomic(path, allowBaseline([{ value: TERM, scopes: ["transport", "repo"] }]))).toEqual({ ok: true });
		const child = Bun.spawnSync([process.execPath, "test", "test/unit/private-strings.test.ts", "-t",
			"^every commit, tag and file reachable"], { cwd: ROOT, env: { ...process.env,
			ZGW_SECURITY_BASELINE_FILE: path, ZGW_SECURITY_BASELINE: undefined, ZGW_PRIVATE_SCAN_GIT_DIR: join(repo, ".git") } });
		expect(child.exitCode).toBe(1);
		const output = child.stdout.toString() + child.stderr.toString();
		expect(output).toMatch(/\b1 fail\b/);
		const counts = /SECURITY_FINDING_COUNTS (\{[^\n]+\})/.exec(output);
		if (!counts?.[1]) throw new Error("fixture_gate_counts_missing");
		expect(JSON.parse(counts[1])).toMatchObject({ total: 1 });
		const cli = await import("../../src/cli/scan.ts");
		const input = cli.parseScanArgs([repo, "--scope", "git", "--baseline", path], ROOT);
		if (typeof input === "string") throw new Error(input);
		const baseline = cli.resolveScanBaseline(input, { env: { HOME: dir, ZGW_PORT: "18659" }, err() {} });
		const result = await cli.scanRepository(input, cli.prepareScan(input, [path]), baseline);
		expect(result.counts.total).toBe(1);
		expect(result.allowedRepo).toBe(1);
	}), 120_000);
}

test("f2 actual repository gate agrees with CLI on a repo-allowed Git finding", () => withAllowRepo(async ({ dir, repo, git }) => {
	writeFileSync(join(repo, "fixture.txt"), `${TERM}\n`);
	git("add", "fixture.txt"); git("commit", "-q", "-m", "fixture");
	const path = join(dir, "secrets", "baseline.json");
	expect(writeBaselineAtomic(path, allowBaseline([{ value: TERM, scopes: ["transport", "repo"] }]))).toEqual({ ok: true });
	const cli = await import("../../src/cli/scan.ts");
	const input = cli.parseScanArgs([repo, "--scope", "git", "--baseline", path], ROOT);
	if (typeof input === "string") throw new Error(input);
	const baseline = cli.resolveScanBaseline(input, { env: { HOME: dir, ZGW_PORT: "18659" }, err() {} });
	expect((await cli.scanRepository(input, cli.prepareScan(input, [path]), baseline)).counts.total).toBe(0);
	// Run the actual gate assertion, not a second implementation of its permission pipeline.
	const child = Bun.spawnSync([process.execPath, "test", "test/unit/private-strings.test.ts", "-t",
		"^every commit, tag and file reachable"], { cwd: ROOT, env: { ...process.env,
		ZGW_SECURITY_BASELINE_FILE: path, ZGW_SECURITY_BASELINE: undefined, ZGW_PRIVATE_SCAN_GIT_DIR: join(repo, ".git") } });
	expect(child.exitCode).toBe(0);
}), 120_000);

for (const guard of [...GUARDS, ...REPO_GUARDS, ...VERSION_GUARDS]) test(`private-strings guard: ${guard.name}`, () => guard.run({ ps }));

/** Local checks require real terms; CI must explicitly declare its reduced source. */
function repositorySet(): ps.LoadedPrivateSet {
	const hashOnly = process.env.ZGW_SECURITY_BASELINE === "hash-only";
	const source = hashOnly ? hashOnlySource() : resolveBaselineSource({});
	if (!hashOnly) expect(["baseline", "legacy-list"]).toContain(source.kind);
	const set = ps.loadPrivateSet(source);
	expect(set.hashCount).not.toBe("absent");
	expect(set.hashes.size).toBeGreaterThanOrEqual(10);
	console.info("SECURITY_BASELINE_SOURCE", source.kind);
	return set;
}

/** Where a finding is, never its value: "rule file:line". At most 50 lines and the total. */
function places(raw: readonly ps.PrivateFinding[], set: ps.LoadedPrivateSet): string[] {
	const { kept: hits } = ps.applyRepoAllow(raw, set.allow, set.machine);
	if (hits.length === 0) return [];
	const byRule: Record<string, number> = {};
	for (const hit of hits) byRule[hit.rule] = (byRule[hit.rule] ?? 0) + 1;
	console.info("SECURITY_FINDING_COUNTS", JSON.stringify({ total: hits.length, byRule }));
	const lines = hits.slice(0, 50).map((hit) => {
		let file = ps.tildeHome(hit.file);
		for (const privateHit of ps.findPrivate(file, set)) {
			const pattern = privateHit.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			file = file.replace(new RegExp(pattern, "gi"), "<redacted>");
		}
		return `${hit.rule} ${file}:${hit.line ?? "-"}`;
	});
	return hits.length > 50 ? [...lines, `... ${hits.length} findings`] : lines;
}

// Bug 770: the two checks below read the files of HEAD once, as `zigmini scan` does (bug 455). Run alone, the second reads all of them.
const pass: ps.ScanPass = { tracked: new Map() };

// Bug 163: the check before a dev merge. Write a home folder as ~ in every committed file (evidence and logs too).
test("every file git tracks has no private string, home folder path or user name of this Mac", () => {
	const set = repositorySet();
	expect(places([...ps.scanTracked(ROOT, set, pass), ...ps.scanPrivateFiles(ROOT, [
		"docs/security-check.md", "src/security/secret-rules.ts",
		"src/security/terms.ts", "src/security/repo-scan.ts", "src/security/baseline.ts",
	], set)], set)).toEqual([]);
}, 120_000);

// ZGW_PRIVATE_SCAN_GIT_DIR checks another git directory (for example a mirror before a push); the default is this repository.
test("every commit, tag and file reachable from the refs has no private string, home folder path or user name", () => {
	const gitDir = process.env.ZGW_PRIVATE_SCAN_GIT_DIR
		|| execFileSync("git", ["-C", ROOT, "rev-parse", "--absolute-git-dir"]).toString().trim();
	const set = repositorySet();
	expect(places(ps.scanGitObjects(gitDir, set, undefined, undefined, undefined, pass), set)).toEqual([]);
}, 300_000);

test("the committed hash file holds only salted hashes, never a plain value", () => {
	const parsed = JSON.parse(readFileSync(ps.HASHES_FILE, "utf8")) as { salt: string; hashes: string[] };
	expect(parsed.salt).toBe(ps.HASH_SALT);
	expect(parsed.hashes.length).toBeGreaterThanOrEqual(10);
	for (const hash of parsed.hashes) expect(hash).toMatch(/^[0-9a-f]{64}$/);
	expect(ps.loadPrivateSet(hashOnlySource()).hashes.size).toBe(parsed.hashes.length);
});

test("the files npm would pack and the APK sources have no private string", () => {
	const set = repositorySet();
	const packed = shape.packDryRun(ROOT).files;
	const apk = scan.apkSourceFiles(ROOT);
	expect(places(ps.scanPrivateFiles(ROOT, [...packed, ...apk], set), set)).toEqual([]);
}, 120_000);

test("secret-scan --pack fails on a private string and prints only the redacted value", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-private-scan-"));
	try {
		mkdirSync(join(dir, "web"));
		const home = ["", "home", "plorbin"].join("/");
		writeFileSync(join(dir, "web/a.js"), `export const owner = "${LISTED}";\nexport const at = "${home}/file";\n`);
		writeFileSync(join(dir, "list.txt"), `export const ok = 1;\n`);
		writeFileSync(join(dir, "private"), `${LISTED}\n`);
		writeFileSync(join(dir, "pack.txt"), "web/a.js\nlist.txt\n");
		const report = scan.runScan(scan.parseArgs(["--pack", "pack.txt", "--private-list", "private"], dir));
		expect(report.privateStrings).toEqual({ hashes: ps.loadPrivateSet(hashOnlySource()).hashes.size, list: true, listTerms: 1 });
		expect(report.findings).toEqual([
			{ rule: "private-list", severity: "personal", source: "pack", field: "file", file: "web/a.js", line: 1, redacted: scan.redact(LISTED) },
			{ rule: "user-home-path", severity: "personal", source: "pack", field: "file", file: "web/a.js", line: 2, redacted: scan.redact(home) },
		]);
		expect(report.counts.failing).toBe(2);
		expect(JSON.stringify(report)).not.toContain(LISTED);
		expect(TERM).not.toBe(LISTED);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the package shape refuses operator notes, the installed rules file and the patch notes", () => {
	const info = (files: string[]) => shape.findPackViolations({ files: [...shape.REQUIRED_FILES, ...files], size: 1 });
	expect(info(["CHANGELOG.md", "AGENTS.md", "assets/rules.md", "docs-copy/patch-notes-next.md", "host/omo-check/patches/README.md", "host/launchd/install.sh"]))
		.toEqual(["forbidden: CHANGELOG.md", "forbidden: AGENTS.md", "forbidden: assets/rules.md", "forbidden: docs-copy/patch-notes-next.md",
			"forbidden: host/omo-check/patches/README.md", "forbidden: host/launchd/install.sh"]);
	expect(info(["assets/agent/gateway-rules.md", "host/omo-check/patches/omo-5.1.30-gateway-port.patch"])).toEqual([]);
});
