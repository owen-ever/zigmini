// Reproducible todo-19 acceptance driver. Run from the assigned worktree in a clean environment.
// Repository assertions remain in test/unit/private-strings.test.ts; this driver invokes them.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { defaultChecker } from "../../../src/security-check.ts";
import { SecurityBaseline } from "../../../src/security-baseline.ts";
import { Store } from "../../../src/store.ts";
import { resolveBaselineSource, writeBaselineAtomic } from "../../../src/security/baseline.ts";
import * as ps from "../../../src/security/repo-scan.ts";

const root = process.cwd();
const at = "2000-01-01T00:00:00.000Z";
const home = ["", "Users", "plorbin"].join("/");
const baselineTerm = ["t19", "fixture", "marker", "8841"].join("-");
const env = { ...process.env, ZGW_PORT: "18659", ZGW_LAN_PORT: "18660", GIT_MASTER: "1",
	GIT_AUTHOR_NAME: "owen-ever", GIT_AUTHOR_EMAIL: "215776236+owen-ever@users.noreply.github.com",
	GIT_COMMITTER_NAME: "owen-ever", GIT_COMMITTER_EMAIL: "215776236+owen-ever@users.noreply.github.com",
	GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at };

async function run(args: readonly string[], cwd = root, extra: Record<string, string> = {}) {
	const child = Bun.spawn([...args], { cwd, env: { ...env, ...extra }, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, code] = await Promise.all([
		new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
	]);
	return { stdout, stderr, code };
}

async function git(cwd: string, ...args: string[]) {
	const result = await run(["git", ...args], cwd);
	strictEqual(result.code, 0, `git ${args[0]} failed`);
	return result.stdout.trim();
}

function counts(output: string) {
	return { pass: Number(output.match(/(\d+) pass/)?.[1] ?? 0), fail: Number(output.match(/(\d+) fail/)?.[1] ?? 0) };
}

function baseline(path: string) {
	deepStrictEqual(writeBaselineAtomic(path, {
		schemaVersion: 1, baselineId: "task-19-fixture", revision: 1, terms: [baselineTerm],
		home, user: "", allow: [], exportedAt: at, gatewayVersion: "0.0.0-fixture",
	}), { ok: true });
}

interface FindingRow { readonly type: "finding"; readonly file: string; readonly line: number | null }
interface SummaryRow {
	readonly type: "summary";
	readonly allowedRepo: number;
	readonly freshness: string;
	readonly counts: { readonly total: number };
}
function rows(output: string): { readonly findings: readonly FindingRow[]; readonly summary: SummaryRow } {
	const parsed: unknown[] = output.trim().split("\n").map((line) => JSON.parse(line));
	const findings: FindingRow[] = [];
	let summary: SummaryRow | undefined;
	for (const row of parsed) {
		ok(typeof row === "object" && row !== null && "type" in row);
		if (row.type === "finding") {
			ok("file" in row && typeof row.file === "string" && "line" in row && (row.line === null || typeof row.line === "number"));
			findings.push({ type: "finding", file: row.file, line: row.line });
		} else if (row.type === "summary") {
			ok("allowedRepo" in row && typeof row.allowedRepo === "number" && "freshness" in row && typeof row.freshness === "string");
			ok("counts" in row && typeof row.counts === "object" && row.counts !== null
				&& "total" in row.counts && typeof row.counts.total === "number");
			summary = { type: "summary", allowedRepo: row.allowedRepo, freshness: row.freshness, counts: { total: row.counts.total } };
		}
	}
	ok(summary);
	strictEqual(summary.freshness, "unchecked_offline");
	return { findings, summary };
}

async function cli(repo: string, file: string, isolatedHome: string) {
	const result = await run([process.execPath, "src/cli/main.ts", "scan", repo, "--baseline", file, "--scope", "all", "--json"],
		root, { ZIGMINI_HOME: isolatedHome, ZGW_HOME: isolatedHome });
	ok(result.code === 0 || result.code === 1, `scan exit ${result.code}`);
	return { code: result.code, ...rows(result.stdout) };
}

async function focused(dir: string) {
	const file = join(dir, "secrets", "baseline.json");
	baseline(file);
	const missing = { ZGW_SECURITY_BASELINE_FILE: join(dir, "absent-baseline"), ZIGMINI_PRIVATE_STRINGS: join(dir, "absent-list") };
	const results = [];
	for (const [name, extra, expected] of [
		["missing", missing, 1],
		["undeclared-mode", { ...missing, ZGW_SECURITY_BASELINE: "other" }, 1],
		["hash-only", { ...missing, ZGW_SECURITY_BASELINE: "hash-only" }, 0],
		["baseline", { ZGW_SECURITY_BASELINE_FILE: file }, 0],
	] satisfies readonly (readonly [string, Record<string, string>, number])[]) {
		const result = await run([process.execPath, "test", "test/unit/private-strings.test.ts"], root, extra);
		strictEqual(result.code, expected, `${name}: unexpected exit`);
		if (name === "hash-only") ok(result.stdout.includes("SECURITY_BASELINE_SOURCE hash-only"));
		if (name === "baseline") ok(result.stdout.includes("SECURITY_BASELINE_SOURCE baseline"));
		results.push({ name, exitCode: result.code, ...counts(result.stderr),
			sourceDeclaration: result.stdout.match(/SECURITY_BASELINE_SOURCE ([-a-z]+)/)?.[1] ?? null });
	}
	const empty = join(dir, "empty-list");
	writeFileSync(empty, "# no terms\n");
	const emptyResult = await run([process.execPath, "test", "test/unit/private-strings.test.ts", "--test-name-pattern", "every file git tracks"],
		root, { ZIGMINI_HOME: join(dir, "empty-home"), ZGW_HOME: join(dir, "empty-home"), ZIGMINI_PRIVATE_STRINGS: empty });
	strictEqual(emptyResult.code, 1);
	ok(emptyResult.stderr.includes("toBeGreaterThan"));
	results.push({ name: "empty-legacy", exitCode: emptyResult.code, ...counts(emptyResult.stderr), sourceDeclaration: null });
	console.log(JSON.stringify({ mode: "focused", results }));
}

async function allow(dir: string) {
	const results = [];
	for (const overlap of [false, true]) {
		const base = join(dir, overlap ? "overlap" : "ordinary"), repo = join(base, "repo");
		mkdirSync(repo, { recursive: true });
		await git(repo, "init", "-q", "-b", "fixture");
		const value = overlap ? ["zorblax", "suffix"].join("/") : ["fixture", "credential", "3841"].join("-");
		const body = `${["pass", "word"].join("")} = "${value}"\n`;
		writeFileSync(join(repo, "fixture.txt"), body);
		await git(repo, "add", "fixture.txt");
		await git(repo, "commit", "-q", "-m", "synthetic allow fixture");
		const store = new Store(join(base, "data"));
		try {
			const occurrences = defaultChecker().runtimeOccurrences([body]);
			ok(occurrences.length > 0);
			ok(occurrences.every((occurrence) => occurrence.canonicalValue === value));
			const id = randomUUID();
			store.createSecurityHold({
				key: null, intent: null, dispatchReserved: false, receipt: null,
				state: { id, decisionId: id, revision: 1, conv: "fixture", source: "message", createdAt: at,
					originalDecisionId: null, status: "pending", submissionId: null, remembered: false,
					allowlistRevision: 0, errorCode: null },
			});
			store.claimSecurityHold(id, { send: true, remember: true, expectedRevision: 1, submissionId: id });
			store.reserveSecurityDispatch(id, occurrences, { client: "web", deviceId: null });
			const entry = store.securityAllowedValues().values.find((entry) => entry.value === value);
			ok(entry);
			deepStrictEqual(entry.scopes, ["transport"]);
			const secrets = join(base, "secrets");
			const service = new SecurityBaseline(store, { secrets, gatewayVersion: "0.0.0-fixture" },
				{ home, user: "fixtureaccount", now: () => new Date(at) });
			if (overlap) service.addTerm("zorblax");
			const file = join(secrets, "security-baseline.json");
			const transport = await cli(repo, file, join(base, "home"));
			strictEqual(transport.code, 1);
			strictEqual(transport.summary.allowedRepo, 0);
			service.setAllowScopes(entry.id, ["transport", "repo"]);
			const permitted = await cli(repo, file, join(base, "home"));
			strictEqual(permitted.code, 0);
			ok(permitted.summary.allowedRepo >= 1);
			strictEqual(permitted.summary.counts.total, 0);
			results.push({ scenario: overlap ? "overlapping-term-and-canonical-token" : "canonical-token",
				runtimeOccurrences: occurrences.length, rememberedCanonicalValue: true,
				transport: { exitCode: transport.code, ...transport.summary },
				repo: { exitCode: permitted.code, ...permitted.summary } });
		} finally { store.close(); }
	}
	console.log(JSON.stringify({ mode: "allow", results }));
}

function keys(findings: readonly { readonly file: string; readonly line?: number | null }[]): string[] {
	return [...new Set(findings.map((hit) => {
		const blob = /^blob (.*) ([a-f0-9]{40})$/.exec(hit.file);
		const object = /^(commit|tag) ([a-f0-9]{40})$/.exec(hit.file);
		const location = blob ? `${blob[1]} @ ${blob[2]?.slice(0, 12)}`
			: object ? `${object[1]} @ ${object[2]?.slice(0, 12)}` : hit.file;
		return `${location}:${hit.line ?? "-"}`;
	}))].sort();
}

async function compare(dir: string) {
	const repo = join(dir, "repo");
	await git(root, "clone", "--no-hardlinks", "--no-local", root, repo);
	const dev = await git(root, "rev-parse", "refs/heads/dev");
	await git(repo, "branch", "dev", dev);
	await git(repo, "update-ref", "refs/remotes/origin/dev", dev);
	// Overlay only the two uncommitted task-19 test files; production scanner modules match clone HEAD.
	for (const file of ["test/unit/private-strings.test.ts", "test/unit/private-strings.guards.ts"]) {
		copyFileSync(join(root, file), join(repo, file));
	}
	symlinkSync(join(root, "node_modules"), join(repo, "node_modules"));
	const file = join(dir, "secrets", "baseline.json");
	baseline(file);
	const set = ps.loadPrivateSet(resolveBaselineSource({ baselineFlag: file }), join(repo, "scripts/private-strings.hashes.json"));
	const results = [];
	for (const synthetic of [false, true]) {
		if (synthetic) {
			writeFileSync(join(repo, "task-19-fixture.txt"), `clean\n${home}/fixture\n`);
			await git(repo, "add", "task-19-fixture.txt");
			await git(repo, "commit", "-q", "-m", "synthetic parity fixture");
		}
		const head = await git(repo, "rev-parse", "HEAD");
		const repositoryTest = await run([process.execPath, "test", "test/unit/private-strings.test.ts",
			"--test-name-pattern", "every file git tracks|every commit, tag and file"], repo,
			{ ZGW_SECURITY_BASELINE_FILE: file });
		strictEqual(repositoryTest.code, synthetic ? 1 : 0, "repository check exit");
		const oldFindings = [...ps.scanTracked(repo, set), ...ps.scanPrivateFiles(repo, [
			"docs/security-check.md", "scripts/secret-rules.ts", "src/security/terms.ts",
			"src/security/repo-scan.ts", "src/security/baseline.ts",
		], set), ...ps.scanGitObjects(join(repo, ".git"), set)];
		const current = await cli(repo, file, join(dir, "home"));
		strictEqual(current.code, synthetic ? 1 : 0);
		const repositoryKeys = keys(oldFindings), cliKeys = keys(current.findings);
		deepStrictEqual(cliKeys, repositoryKeys);
		strictEqual(repositoryKeys.length, synthetic ? 2 : 0);
		results.push({ scenario: synthetic ? "synthetic" : "clean", head,
			repositoryTest: { exitCode: repositoryTest.code, ...counts(repositoryTest.stderr) },
			cliExitCode: current.code, repositoryKeys, cliKeys, equal: true });
	}
	console.log(JSON.stringify({ mode: "compare", dev, results }));
}

const dir = mkdtempSync(join(tmpdir(), "zgw-task19-"));
try {
	switch (process.argv[2]) {
		case "focused": await focused(dir); break;
		case "allow": await allow(dir); break;
		case "compare": await compare(dir); break;
		default: throw new Error("expected focused, allow or compare");
	}
} finally {
	rmSync(dir, { recursive: true, force: true });
	console.log("TASK19_CLEANUP_COMPLETE");
}
