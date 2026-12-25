import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { ScanDeps, ScanFreshness, ScanOptions, ScanReport, ScanTarget } from "../../src/cli/scan.ts";
import type { RevisionResult, RevisionTrace } from "../../src/security/revision-probe.ts";

export const ROOT = join(import.meta.dir, "../..");
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function parseScanArgs", "export function scanExitCode", "export async function runScan",
	"export function scanBaselinePaths", "export function resolveScanBaseline",
	"export async function scanRepository",
	"export function redactScanLocation", "export function renderScanReport", "export function reportScan",
	"export function hashSyncExclusion", "export function replacePreparedHashFile", "export async function syncHashes",
].map((anchor): MutationRegion => ({ file: "src/cli/scan.ts", anchor })).concat([
	{ file: "src/security/baseline.ts", anchor: "export function resolveBaselineSource" },
	{ file: "src/security/baseline.ts", anchor: "function privateFile(" },
	{ file: "src/security/baseline.ts", anchor: "export function readBaseline" },
	{ file: "src/security/revision-probe.ts", anchor: "export function classifyRevision" },
	{ file: "src/security/revision-probe.ts", anchor: "export function probeRevision" },
	{ file: "src/security/revision-probe.ts", anchor: "export function nodeRevisionTransport" },
	{ file: "src/security/revision-probe.ts", anchor: "const errorCode", lines: 1 },
]);
export { BASELINE_GUARDS } from "./security-scan-cli-baseline.guards.ts";
export { GUARDS as FILE_GUARDS } from "./security-baseline.guards.ts";
export { PROBE_GUARDS } from "./security-scan-cli-probe.guards.ts";
export { CLI_ALLOW_GUARDS } from "./security-scan-cli-allow.guards.ts";
export { REPORT_GUARDS } from "./security-scan-cli-report.guards.ts";
export { SYNC_GUARDS } from "./security-scan-cli-sync.guards.ts";
interface Modules { readonly scan: typeof import("../../src/cli/scan.ts") }
export const INVALID_ARGS: readonly (readonly string[])[] = [
	["--sync-hashes", "--scope", "all"], ["--sync-hashes", "--scope", "git"],
	["--sync-hashes", "--scope", "tracked"], ["--sync-hashes", "--dev-ref", "dev"],
	["--scope", "tracked", "--dev-ref", "origin/dev"], ["--scope", "bogus"],
	["--prune"], ["--exceptions", "list.json", "--scope", "tracked"],
	["--exceptions", "list.json", "--sync-hashes"], ["--unknown"], ["-x"], ["a", "b"],
	["--dev-ref", "main"], ["--dev-ref", "refs/pull/1/head"], ["--dev-ref", "HEAD~1"],
	["--dev-ref", "a".repeat(40)], ["--scope=all"], ["--"], [""], ["bad\0repo"],
];
export const VALUE_FLAGS = ["--scope", "--dev-ref", "--git-dir", "--baseline", "--out", "--exceptions"] as const;
export const FLAG_VALUES = ["all", "dev", "metadata", "baseline.json", "report.json", "exceptions.json"] as const;
export const SWITCHES = ["--json", "--quiet", "--sync-hashes", "--prune"] as const;

export const TRACE: RevisionTrace = { reason: "answered", status: 200, code: null, startMs: 0, connectMs: 0, responseMs: 0, elapsedMs: 0 };
export function revised(freshness: ScanFreshness): RevisionResult {
	return { freshness, trace: TRACE };
}

export function options(scan: Modules["scan"], argv: readonly string[] = []): ScanOptions {
	const parsed = scan.parseScanArgs(argv, "/fixture");
	if (typeof parsed === "string") throw new Error(parsed);
	return parsed;
}

export function harness(scan: Modules["scan"]) {
	const events: string[] = [];
	const reports: ScanReport[] = [];
	const errors: string[] = [];
	const target: ScanTarget = { root: "/fixture", gitDir: "/fixture/.git", commonGitDir: "/fixture/.git",
		head: "a".repeat(40), bare: false, exceptions: new Set() };
	const baseline = { source: "baseline", revision: 7 } as const;
	const deps: ScanDeps = {
		lang: "en", out: () => { events.push("out"); }, err: (text) => { errors.push(text); },
		prepare: () => { events.push("prepare"); return target; },
		baseline: () => { events.push("baseline"); return baseline; },
		revision: async () => { events.push("revision"); return revised("verified"); },
		scan: async () => { events.push("scan"); return { counts: { total: 0 } }; },
		syncHashes: async () => { events.push("sync"); return { counts: { total: 0 } }; },
		report: async (report) => { events.push("report"); reports.push(report); },
	};
	return { events, reports, errors, target, baseline, deps, scan };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "defaults-preserve-the-current-worktree-and-all-scope", run: ({ scan }) => {
		deepStrictEqual(options(scan), { repo: "/fixture", scope: "all", json: false, quiet: false,
			syncHashes: false, prune: false, help: false, devRef: undefined, gitDir: undefined,
			baseline: undefined, out: undefined, exceptions: undefined });
		strictEqual(options(scan, ["--progress"]).progress, true);
	} },
	{ name: "guard-scopes-refuse-history-options", run: ({ scan }) => {
		// staged and range check the files a commit or push adds; dev refs, object exceptions and hash sync belong to history scans.
		for (const scope of [["--scope", "staged"], ["--scope", "range", "--tip", "HEAD", "--base", "dev"]]) {
			strictEqual(typeof scan.parseScanArgs(scope, "/fixture"), "object", scope.join(" "));
			for (const extra of [["--dev-ref", "dev"], ["--exceptions", "exceptions.json"]]) {
				strictEqual(typeof scan.parseScanArgs([...scope, ...extra], "/fixture"), "string", [...scope, ...extra].join(" "));
			}
		}
	} },
	// --reveal prints the found values, so only the git guard's own form is taken: a guard scope, --json and no --quiet.
	{ name: "reveal-needs-a-guard-scope-and-json-and-no-quiet", run: ({ scan }) => {
		const refused = (argv: readonly string[]) => {
			const parsed = scan.parseScanArgs(argv, "/fixture");
			ok(typeof parsed === "string" && parsed.endsWith("--reveal --json --scope staged|range"), argv.join(" "));
		};
		for (const scope of [["--scope", "staged"], ["--scope", "range", "--tip", "HEAD", "--base", "dev"]]) {
			strictEqual(typeof scan.parseScanArgs([...scope, "--json", "--reveal"], "/fixture"), "object", scope.join(" "));
			refused([...scope, "--reveal"]);
			refused([...scope, "--json", "--quiet", "--reveal"]);
		}
		refused(["--json", "--reveal"]);
	} },
	{ name: "range-needs-a-tip-and-exactly-one-of-base-and-remote-which-no-other-scope-takes", run: ({ scan }) => {
		for (const end of [["--base", "dev"], ["--remote", "origin"]]) {
			strictEqual(typeof scan.parseScanArgs(["--scope", "range", "--tip", "HEAD", ...end], "/fixture"), "object", end.join(" "));
		}
		for (const argv of [["--scope", "range"], ["--scope", "range", "--tip", "HEAD"], ["--scope", "range", "--base", "dev"],
			["--scope", "range", "--tip", "HEAD", "--base", "dev", "--remote", "origin"],
			["--tip", "HEAD"], ["--scope", "git", "--base", "dev"], ["--scope", "staged", "--remote", "origin"]]) {
			const refused = scan.parseScanArgs(argv, "/fixture");
			ok(typeof refused === "string" && refused.endsWith("--scope range --tip --base|--remote"), argv.join(" "));
		}
	} },
	{ name: "help-wins-over-every-invalid-argument", run: async ({ scan }) => {
		for (const flag of ["--help", "-h"]) for (const argv of INVALID_ARGS) {
			const h = harness(scan);
			const parsed = options(scan, [...argv, flag]);
			deepStrictEqual(parsed, { repo: "/fixture", scope: "all", json: false, quiet: false,
				syncHashes: false, prune: false, help: true });
			strictEqual(await scan.runScan(parsed, h.deps), 0);
			deepStrictEqual(h.events, ["out"]);
		}
	} },
	{ name: "invalid-combinations-win-over-a-missing-baseline", run: async ({ scan }) => {
		for (const argv of INVALID_ARGS) {
			const h = harness(scan);
			const parsed = scan.parseScanArgs(argv, "/fixture");
			strictEqual(typeof parsed, "string", JSON.stringify(argv));
			strictEqual(await scan.runScan(parsed, { ...h.deps,
				baseline: () => { throw new scan.ScanError("baseline_missing", 3); },
			}), 2);
			deepStrictEqual(h.events, []);
			ok(h.errors.length > 0);
		}
	} },
	{ name: "value-options-reject-missing-empty-control-and-duplicate-values", run: ({ scan }) => {
		for (const [i, flag] of VALUE_FLAGS.entries()) {
			const value = FLAG_VALUES[i] ?? "";
			for (const argv of [[flag], [flag, ""], [flag, "--json"], [flag, "x\nx"],
				[flag, value, flag, value]]) strictEqual(typeof scan.parseScanArgs(argv), "string", flag);
		}
		for (const flag of SWITCHES) strictEqual(typeof scan.parseScanArgs([flag, flag]), "string", flag);
	} },
	{ name: "accepted-flags-preserve-values-without-changing-scope", run: ({ scan }) => {
		for (const devRef of ["dev", "refs/heads/dev", "origin/dev", "refs/remotes/origin/dev"]) {
			const parsed = options(scan, ["repo", "--scope", "git", "--dev-ref", devRef, "--git-dir", "metadata",
				"--baseline", "base", "--json", "--quiet", "--out", "report", "--exceptions", "except"]);
			deepStrictEqual(parsed, { repo: "/fixture/repo", scope: "git", devRef, gitDir: "/fixture/metadata",
				baseline: "/fixture/base", json: true, quiet: true, out: "/fixture/report",
				exceptions: "/fixture/except", syncHashes: false, prune: false, help: false });
		}
		const parsed = options(scan, ["--sync-hashes", "--prune", "--json", "--quiet", "--out", "report"]);
		strictEqual(parsed.syncHashes, true);
		strictEqual(parsed.prune, true);
		strictEqual(options(scan, ["--scope", "tracked"]).scope, "tracked");
	} },
	{ name: "execution-order-is-prepare-baseline-revision-scan-report", run: async ({ scan }) => {
		const h = harness(scan);
		strictEqual(await scan.runScan(options(scan), h.deps), 0);
		deepStrictEqual(h.events, ["prepare", "baseline", "revision", "scan", "report"]);
		deepStrictEqual(h.reports[0], { status: "complete", didScan: true, source: "baseline", revision: 7,
			freshness: "verified", counts: { total: 0 }, error: null, probe: TRACE });
	} },
	{ name: "scan-receives-the-selected-target-and-baseline-unchanged", run: async ({ scan }) => {
		const h = harness(scan);
		const input = options(scan, ["--dev-ref", "dev"]);
		strictEqual(await scan.runScan(input, { ...h.deps, scan: async (received, target, baseline) => {
			strictEqual(received, input); strictEqual(target, h.target); strictEqual(baseline, h.baseline);
			return { counts: { total: 2 } };
		} }), 1);
		strictEqual(h.reports[0]?.counts?.total, 2);
	} },
	{ name: "sync-is-exclusive-and-does-not-claim-a-clean-scan", run: async ({ scan }) => {
		const h = harness(scan);
		strictEqual(await scan.runScan(options(scan, ["--sync-hashes"]), h.deps), 0);
		deepStrictEqual(h.events, ["prepare", "baseline", "revision", "sync", "report"]);
		strictEqual(h.reports[0]?.didScan, false);
	} },
	{ name: "input-failure-prevents-baseline-access", run: async ({ scan }) => {
		const h = harness(scan);
		strictEqual(await scan.runScan(options(scan, ["--out", "forbidden"]), { ...h.deps,
			prepare: () => { throw new scan.ScanError("input_invalid"); },
			report: (report, input) => {
				strictEqual(input.out, undefined);
				h.events.push("report"); h.reports.push(report);
			},
		}), 2);
		deepStrictEqual(h.events, ["report"]);
		strictEqual(h.reports[0]?.status, "not_scanned");
	} },
	{ name: "baseline-failure-preserves-code-two-or-three", run: async ({ scan }) => {
		for (const code of [2, 3] as const) {
			const h = harness(scan);
			strictEqual(await scan.runScan(options(scan), { ...h.deps,
				baseline: () => { throw new scan.ScanError("baseline_invalid", code); },
			}), code);
			deepStrictEqual(h.events, ["prepare", "report"]);
			deepStrictEqual(h.reports[0], { status: "not_scanned", didScan: false, source: null,
				revision: null, freshness: null, counts: null, error: "baseline_invalid", probe: null });
		}
	} },
	{ name: "freshness-failures-stop-before-scan", run: async ({ scan }) => {
		for (const freshness of ["stale", "mismatch", "probe_failed", "legacy_unverifiable"] as const) {
			const h = harness(scan);
			strictEqual(await scan.runScan(options(scan), { ...h.deps, revision: async () => revised(freshness) }), 3);
			deepStrictEqual(h.events, ["prepare", "baseline", "report"]);
			strictEqual(h.reports[0]?.freshness, freshness);
			strictEqual(h.reports[0]?.didScan, false);
			strictEqual(h.reports[0]?.counts, null);
		}
	} },
	{ name: "offline-and-legacy-baselines-can-scan", run: async ({ scan }) => {
		const h = harness(scan);
		strictEqual(await scan.runScan(options(scan), { ...h.deps,
			baseline: () => ({ source: "legacy-list", revision: null }),
			revision: async () => revised("unchecked_offline"),
		}), 0);
		strictEqual(h.reports[0]?.source, "legacy-list");
		strictEqual(h.reports[0]?.revision, null);
		strictEqual(h.reports[0]?.freshness, "unchecked_offline");
	} },
	{ name: "execution-errors-are-incomplete-not-missing-baselines", run: async ({ scan }) => {
		for (const error of [new Error("fixture"), new scan.ScanError("late_failure", 3), "fixture"]) {
			const h = harness(scan);
			strictEqual(await scan.runScan(options(scan), { ...h.deps, scan: async () => { throw error; } }), 2);
			strictEqual(h.reports[0]?.status, "incomplete");
			strictEqual(h.reports[0]?.didScan, true);
			strictEqual(h.reports[0]?.counts, null);
		}
	} },
	{ name: "output-failure-overrides-clean-findings-and-baseline-errors", run: async ({ scan }) => {
		for (const code of [0, 1, 3]) {
			const h = harness(scan);
			let reports = 0;
			strictEqual(await scan.runScan(options(scan), { ...h.deps,
				baseline: () => { if (code === 3) throw new scan.ScanError("missing", 3); return h.baseline; },
				scan: async () => ({ counts: { total: code } }),
				report: async () => { reports++; throw new Error("fixture-output"); },
			}), 2);
			strictEqual(reports, 1);
		}
	} },
	{ name: "exit-code-boundaries-distinguish-zero-one-and-many", run: ({ scan }) => {
		for (const [count, code] of [[0, 0], [1, 1], [2, 1]] as const) strictEqual(scan.scanExitCode(count), code);
	} },
	{ name: "broken-stdout-or-stderr-still-returns-output-error-two", run: async ({ scan }) => {
		for (const argv of [["--help"], ["--unknown"], []]) {
			const h = harness(scan);
			const broken = () => { throw new Error("fixture-closed-output"); };
			strictEqual(await scan.runScan(scan.parseScanArgs(argv), { ...h.deps,
				out: broken, err: broken,
				baseline: () => { throw new scan.ScanError("missing", 3); },
			}), 2);
		}
	} },
];

export async function load(srcDir: string) {
	return { scan: await import(join(srcDir, "cli/scan.ts")),
		baseline: await import(join(srcDir, "security/baseline.ts")),
		probe: await import(join(srcDir, "security/revision-probe.ts")),
		paths: await import(join(srcDir, "runtime/paths.ts")) };
}
