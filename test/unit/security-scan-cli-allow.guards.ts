import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeBaselineAtomic, type BaselineAllow, type BaselineFile } from "../../src/security/baseline.ts";
import { hashTerm, HASH_SALT } from "../../src/security/terms.ts";
import type { Guard } from "../fixtures/mutation.ts";
import { ALLOW_MACHINE } from "./security-scan-repo-allow.guards.ts";
import { harness, options } from "./security-scan-cli.guards.ts";

interface Modules { readonly scan: typeof import("../../src/cli/scan.ts") }
export function allowBaseline(allow: readonly BaselineAllow[]): BaselineFile {
	return { schemaVersion: 1, baselineId: "fixture-allow", revision: 7, terms: ["zorblax"],
		home: ALLOW_MACHINE.home, user: ALLOW_MACHINE.user, allow,
		exportedAt: "2026-01-02T03:04:05.000Z", gatewayVersion: "0.0.0-fixture" };
}
export async function withAllowRepo(body: (fixture: {
	readonly dir: string; readonly repo: string; readonly git: (...args: string[]) => string;
}) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-repo-allow-")), repo = join(dir, "repo");
	mkdirSync(repo);
	const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"],
		env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
			GIT_AUTHOR_NAME: "Fixture", GIT_COMMITTER_NAME: "Fixture",
			GIT_AUTHOR_EMAIL: ["fixture", "example.invalid"].join("@"), GIT_COMMITTER_EMAIL: ["fixture", "example.invalid"].join("@"),
			GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" },
	}).trim();
	try { git("init", "-q", "-b", "dev"); await body({ dir, repo, git }); }
	finally { rmSync(dir, { recursive: true, force: true }); }
}

export const CLI_ALLOW_GUARDS: readonly Guard<Modules>[] = [
	// Improvement 472: the clean-object record of zigmini scan belongs to one baseline revision and allow list.
	{ name: "scan-cache-record-follows-baseline-revision-and-allow", run: ({ scan }) => withAllowRepo(async ({ dir, repo, git }) => {
		writeFileSync(join(repo, "fixture.txt"), "clean\n");
		git("add", "fixture.txt"); git("commit", "-q", "-m", "fixture");
		const path = join(dir, "secrets", "baseline.json"), file = join(dir, "cache", "clean-objects");
		const states: string[] = [];
		const run = async (snapshot: BaselineFile) => {
			deepStrictEqual(writeBaselineAtomic(path, snapshot), { ok: true });
			const input = options(scan, [repo, "--baseline", path, "--scope", "git"]);
			const baseline = scan.resolveScanBaseline(input, { machine: ALLOW_MACHINE, env: { HOME: dir, ZGW_PORT: "18659" }, err: () => {} });
			await scan.scanRepository(input, scan.prepareScan(input, [path]), baseline,
				{ file, err: (text) => { states.push((JSON.parse(text.replace(/^SCAN_CACHE /, "")) as { state: string }).state); } });
		};
		const base = allowBaseline([]);
		await run(base);
		await run(base);
		await run({ ...base, revision: base.revision + 1 });
		await run({ ...base, revision: base.revision + 1, allow: [{ value: "zorblax", scopes: ["transport", "repo"] }] });
		deepStrictEqual(states, ["missing", "loaded", "stale", "stale"]);
	}) },
	{ name: "scan-applies-repo-allow-before-exit-count-and-report", run: ({ scan }) => withAllowRepo(async ({ dir, repo, git }) => {
		// Given: a tracked synthetic term; no production paths or network adapter.
		writeFileSync(join(repo, "fixture.txt"), "zorblax\n");
		git("add", "fixture.txt"); git("commit", "-q", "-m", "fixture");
		const path = join(dir, "secrets", "baseline.json");
		for (const scope of ["tracked", "git", "all"] as const) for (const enabled of [false, true]) {
			const allow: readonly BaselineAllow[] = [{ value: "zorblax", scopes: enabled ? ["transport", "repo"] : ["transport"] }];
			deepStrictEqual(writeBaselineAtomic(path, allowBaseline(allow)), { ok: true });
			const input = options(scan, [repo, "--baseline", path, "--scope", scope]);
			const baseline = scan.resolveScanBaseline(input, { machine: ALLOW_MACHINE, env: { HOME: dir, ZGW_PORT: "18659" }, err: () => {} });
			// Replacing the pathname cannot replace the validated terms or allow snapshot.
			deepStrictEqual(writeBaselineAtomic(path, { ...allowBaseline([]), terms: ["unrelated"] }), { ok: true });
			const h = harness(scan), total = scope === "all" ? 2 : 1;
			// When: the real scan adapter is called by the CLI orchestration.
			const code = await scan.runScan(input, { ...h.deps,
				prepare: (value) => scan.prepareScan(value, [path]), baseline: () => baseline,
				scan: scan.scanRepository, syncHashes: async () => { throw new Error("unexpected_sync"); },
				report: (report, _input, result) => {
					strictEqual(report.counts?.total, enabled ? 0 : total);
					strictEqual(result?.allowedRepo, enabled ? total : 0);
					strictEqual(result?.hashes, "absent");
					strictEqual(result?.findings.length, enabled ? 0 : total);
				},
			});
			// Then: transport permission cannot produce a clean exit; repo permission can.
			strictEqual(code, enabled ? 0 : 1);
			deepStrictEqual(h.errors, []);
		}
	}) },
	{ name: "scan-retains-local-hashes-account-and-object-exceptions", run: ({ scan }) => withAllowRepo(async ({ dir, repo, git }) => {
		const value = "zorblax";
		writeFileSync(join(repo, "fixture.txt"), `${value}\n`);
		git("add", "fixture.txt"); git("commit", "-q", "-m", "fixture");
		const blob = git("rev-parse", "HEAD:fixture.txt");
		mkdirSync(join(repo, "scripts"));
		writeFileSync(join(repo, "scripts/private-strings.hashes.json"), JSON.stringify({ salt: HASH_SALT, hashes: [hashTerm(value)] }));
		const path = join(dir, "secrets", "baseline.json");
		// The serialized machine is deliberately different from the scanning machine.
		deepStrictEqual(writeBaselineAtomic(path, { ...allowBaseline([{ value, scopes: ["transport", "repo"] }]),
			terms: ["unrelated"], user: "other-account" }), { ok: true });
		const input = options(scan, [repo, "--baseline", path]);
		const target = scan.prepareScan(input, [path]);
		const baseline = scan.resolveScanBaseline(input, { machine: { home: ALLOW_MACHINE.home, user: value },
			env: { HOME: dir, ZGW_PORT: "18659" }, err: () => {} });
		const result = await scan.scanRepository(input, { ...target, exceptions: new Set([blob]) }, baseline);
		deepStrictEqual(result.findings.map(({ rule, file }) => [rule, file]), [["private-term", "fixture.txt"], ["private-list", "fixture.txt"]]);
		deepStrictEqual(result.counts, { total: 2 });
		strictEqual(result.hashes, 1); strictEqual(result.allowedRepo, 0);
	}) },
	// Todo 30: only a reveal scan says whether the repository allow list can pass a finding; an ordinary scan adds nothing.
	{ name: "scan-reveal-alone-marks-findings-allowable", run: ({ scan }) => withAllowRepo(async ({ dir, repo, git }) => {
		writeFileSync(join(repo, "fixture.txt"), "zorblax\n");
		git("add", "fixture.txt");
		const path = join(dir, "secrets", "baseline.json");
		deepStrictEqual(writeBaselineAtomic(path, allowBaseline([])), { ok: true });
		const marks = async (args: readonly string[]) => {
			const input = options(scan, [repo, "--baseline", path, "--scope", "staged", "--json", ...args]);
			const baseline = scan.resolveScanBaseline(input, { machine: ALLOW_MACHINE, env: { HOME: dir, ZGW_PORT: "18659" }, err: () => {} });
			const result = await scan.scanRepository(input, scan.prepareScan(input, [path]), baseline);
			return result.findings.map((hit) => [hit.file, "allowable" in hit ? typeof hit.allowable : "absent"]);
		};
		deepStrictEqual(await marks(["--reveal"]), [["fixture.txt", "boolean"]]);
		deepStrictEqual(await marks([]), [["fixture.txt", "absent"]]);
	}) },
	{ name: "scan-legacy-snapshot-has-no-repository-permission", run: ({ scan }) => withAllowRepo(async ({ repo, git }) => {
		writeFileSync(join(repo, "fixture.txt"), "zorblax\n");
		git("add", "fixture.txt");
		const input = options(scan, [repo, "--scope", "tracked"]);
		const target = scan.prepareScan(input, []);
		const result = await scan.scanRepository(input, target, { source: "legacy-list", revision: null, file: null,
			terms: ["zorblax"], home: ALLOW_MACHINE.home, user: ALLOW_MACHINE.user });
		strictEqual(result.allowedRepo, 0);
		deepStrictEqual(result.counts, { total: 1 });
	}) },
];
