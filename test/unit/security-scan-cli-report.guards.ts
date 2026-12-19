import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import type { RepositoryScanResult, ScanReport } from "../../src/cli/scan.ts";
import { hashTerm } from "../../src/security/terms.ts";
import { harness, options, revised, TRACE } from "./security-scan-cli.guards.ts";

interface Modules { readonly scan: typeof import("../../src/cli/scan.ts") }
const TERM = ["zorb", "lax"].join("");
const HOME = ["", "Users", "fixture"].join("/");
const COMPLETE: ScanReport = { status: "complete", didScan: true, source: "baseline", revision: 7,
	freshness: "unchecked_offline", counts: { total: 2 }, error: null, probe: null };

export function reportResult(): RepositoryScanResult {
	return { findings: [
		{ rule: "private-list", file: `${HOME}/${TERM}/one.ts`, line: 2, value: TERM },
		{ rule: "private-list", file: `${TERM}/two.ts`, value: TERM },
	], counts: { total: 2 }, allowedRepo: 3, hashes: "absent",
		redaction: { home: HOME, set: { terms: [TERM], hashes: new Set() } } };
}

export const REPORT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "json-records-contain-only-locations-and-a-final-summary", run: ({ scan }) => {
		// Given a result containing private values, when JSON Lines are rendered:
		const text = scan.renderScanReport(COMPLETE, options(scan, ["--json"]), reportResult());
		const rows = text.trimEnd().split("\n").map((line) => JSON.parse(line));
		// Then no value or internal redaction metadata crosses the output boundary.
		deepStrictEqual(rows, [
			{ type: "finding", rule: "private-list", file: "~/<redacted>/one.ts", line: 2 },
			{ type: "finding", rule: "private-list", file: "<redacted>/two.ts", line: null },
			{ type: "summary", ...COMPLETE, counts: { total: 2, byRule: { "private-list": 2 } },
				allowedRepo: 3, hashes: "absent" },
		]);
		ok(!JSON.stringify(rows).includes(TERM));
		ok(!text.includes(HOME));
	} },
	{ name: "reveal-rows-carry-located-values-and-only-a-true-allowable-flag", run: ({ scan }) => {
		// Given a reveal result (the git guard's card) whose findings are allowable, not allowable and unmarked:
		const base = reportResult();
		const occurrences = [{ start: 0, end: TERM.length, token: TERM }, { start: 9, end: 9 + TERM.length, token: TERM }];
		const result = { ...base, findings: [
			{ ...base.findings[0]!, occurrences, allowable: true },
			{ ...base.findings[1]!, occurrences, allowable: false },
			{ ...base.findings[1]! },
		] };
		// When the rows are rendered with --reveal:
		const text = scan.renderScanReport(COMPLETE, options(scan, ["--json", "--reveal", "--scope", "staged"]), result);
		const rows = text.trimEnd().split("\n").map((line) => JSON.parse(line)).filter((row) => row.type === "finding");
		// Then each row has its distinct located values, and only a finding marked allowable is allowable (bug 642 mutation run).
		deepStrictEqual(rows.map((row) => [row.values, row.allowable]), [[[TERM], true], [[TERM], false], [[], false]]);
	} },
	{ name: "human-and-json-count-the-same-findings", run: ({ scan }) => {
		const result = reportResult();
		const text = scan.renderScanReport(COMPLETE, options(scan), result);
		const lines = text.trimEnd().split("\n");
		deepStrictEqual(JSON.parse(lines[0]?.slice("SECURITY_FINDING_COUNTS ".length) ?? ""),
			{ total: 2, byRule: { "private-list": 2 } });
		strictEqual(lines[1], "private-list ~/<redacted>/one.ts:2");
		strictEqual(lines[2], "private-list <redacted>/two.ts:-");
		ok(text.includes('"freshness":"unchecked_offline"'));
		ok(!text.includes(TERM));
	} },
	{ name: "quiet-suppresses-finding-lines-not-summaries", run: ({ scan }) => {
		for (const flags of [["--quiet"], ["--quiet", "--json"]]) {
			const text = scan.renderScanReport(COMPLETE, options(scan, flags), reportResult());
			strictEqual(text.trimEnd().split("\n").length, flags.includes("--json") ? 1 : 2);
			ok(!text.includes("one.ts"));
			ok(text.includes('"total":2'));
			ok(text.includes('"allowedRepo":3'));
		}
	} },
	{ name: "human-limits-locations-to-fifty-json-keeps-all", run: ({ scan }) => {
		const base = reportResult();
		const finding = base.findings[0];
		if (!finding) throw new Error("fixture_missing");
		const result = { ...base, findings: Array.from({ length: 51 }, () => finding), counts: { total: 51 } };
		const report = { ...COMPLETE, counts: result.counts };
		const human = scan.renderScanReport(report, options(scan), result);
		strictEqual(human.trimEnd().split("\n").length, 53);
		ok(human.includes("\n... 51 findings\n"));
		strictEqual(scan.renderScanReport(report, options(scan, ["--json"]), result).trimEnd().split("\n").length, 52);
		ok(!scan.renderScanReport(report, options(scan, ["--quiet"]), result).includes("findings"));
	} },
	{ name: "paths-redact-terms-hashes-rules-and-normalized-values", run: ({ scan }) => {
		const hashed = ["quux", "baffle"].join("");
		const accented = ["caf", "\u00e9"].join("");
		const credential = ["pass", "word"].join("");
		const secret = ["synthetic", "credential"].join("-");
		const result = { ...reportResult(), findings: [
			{ rule: "private-list", value: secret,
				file: `${TERM.toUpperCase()}/${hashed}/${accented.normalize("NFD")}/${credential}="${secret}"`, line: 1 },
		], counts: { total: 1 }, redaction: { home: HOME,
			set: { terms: [TERM, accented], hashes: new Set([hashTerm(hashed)]) } } };
		const text = scan.renderScanReport({ ...COMPLETE, counts: result.counts }, options(scan, ["--json"]), result);
		for (const value of [TERM, TERM.toUpperCase(), hashed, accented, secret]) ok(!text.includes(value));
	} },
	{ name: "filenames-cannot-inject-terminal-or-json-lines", run: ({ scan }) => {
		const result = { ...reportResult(), findings: [{ rule: "private-list", value: TERM,
			file: `safe\n\r\t\u001b\u007f\u0085\u2028\u202e.ts`, line: 1 }], counts: { total: 1 } };
		const text = scan.renderScanReport({ ...COMPLETE, counts: result.counts }, options(scan), result);
		strictEqual(text.trimEnd().split("\n").length, 3);
		ok(text.includes("safe\\u000a\\u000d\\u0009\\u001b\\u007f\\u0085\\u2028\\u202e.ts"));
		const json = scan.renderScanReport({ ...COMPLETE, counts: result.counts }, options(scan, ["--json"]), result);
		strictEqual(json.trimEnd().split("\n").length, 2);
		ok(JSON.parse(json.split("\n")[0] ?? "").file.includes("\\u000a"));
	} },
	{ name: "redaction-matches-literal-metacharacters-and-longest-values-first", run: ({ scan }) => {
		const value = ["zorb", "[lax]+?.*"].join("");
		const redaction = { home: HOME, set: { terms: [TERM, `${TERM}-suffix`, value], hashes: new Set<string>() } };
		strictEqual(scan.redactScanLocation(`${TERM}-suffix/${value}/visible.ts`, redaction), "<redacted>/<redacted>/visible.ts");
		strictEqual(scan.redactScanLocation("visible.ts", { home: HOME, set: { terms: [], hashes: new Set() } }), "visible.ts");
		strictEqual(scan.redactScanLocation(`src/${TERM}/visible.ts`, { home: HOME, set: { terms: ["", TERM], hashes: new Set() } }), "src/<redacted>/visible.ts");
	} },
	{ name: "findings-without-a-redaction-snapshot-fail-closed", run: ({ scan }) => {
		const { redaction: _snapshot, ...result } = reportResult();
		throws(() => scan.renderScanReport(COMPLETE, options(scan), result), { code: "report_redaction_missing" });
	} },
	{ name: "hash-count-zero-is-not-an-absent-hash-file", run: ({ scan }) => {
		const result = { ...reportResult(), findings: [], counts: { total: 0 }, allowedRepo: 0, hashes: 0 };
		const summary = JSON.parse(scan.renderScanReport({ ...COMPLETE, counts: result.counts }, options(scan, ["--json"]), result));
		strictEqual(summary.hashes, 0);
		strictEqual(summary.allowedRepo, 0);
		deepStrictEqual(summary.counts, { total: 0, byRule: {} });
	} },
	{ name: "four-exit-codes-report-complete-incomplete-or-not-scanned", run: async ({ scan }) => {
		for (const code of [0, 1, 2, 3] as const) {
			const h = harness(scan), rendered: string[] = [];
			const result = { ...reportResult(), findings: code === 0 ? [] : reportResult().findings,
				counts: { total: code === 0 ? 0 : 2 } };
			const actual = await scan.runScan(options(scan, ["--json"]), { ...h.deps,
				revision: async () => revised(code === 3 ? "stale" : "verified"),
				scan: async () => { if (code === 2) throw new scan.ScanError("read_failed"); return result; },
				report: (report, input, found) => { rendered.push(scan.renderScanReport(report, input, found)); },
			});
			strictEqual(actual, code);
			const summary = JSON.parse(rendered.join("").trimEnd().split("\n").at(-1) ?? "");
			deepStrictEqual(summary, { type: "summary", status: code === 3 ? "not_scanned" : code === 2 ? "incomplete" : "complete",
				didScan: code !== 3, source: "baseline", revision: 7, freshness: code === 3 ? "stale" : "verified",
				counts: code >= 2 ? null : { total: result.counts.total, byRule: code === 0 ? {} : { "private-list": 2 } },
				error: code === 3 ? "baseline_stale" : code === 2 ? "read_failed" : null, probe: TRACE,
				allowedRepo: code >= 2 ? null : 3, hashes: code >= 2 ? null : "absent" });
		}
	} },
	{ name: "missing-baseline-does-not-invent-zero-counts", run: async ({ scan }) => {
		const h = harness(scan), rendered: string[] = [];
		strictEqual(await scan.runScan(options(scan, ["--json", "--quiet"]), { ...h.deps,
			baseline: () => { throw new scan.ScanError("baseline_missing", 3); },
			report: (report, input, result) => { rendered.push(scan.renderScanReport(report, input, result)); },
		}), 3);
		deepStrictEqual(JSON.parse(rendered[0] ?? ""), { type: "summary", status: "not_scanned", didScan: false,
			source: null, revision: null, freshness: null, counts: null, error: "baseline_missing", probe: null, allowedRepo: null, hashes: null });
		strictEqual(h.errors.length, 1);
	} },
	{ name: "out-exclusive-create-keeps-existing-files-and-symlink-targets", run: async ({ scan }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-report-"));
		try {
			const path = join(dir, "report.jsonl"), alias = join(dir, "alias");
			writeFileSync(path, "original\n");
			symlinkSync(path, alias);
			for (const out of [path, alias]) {
				const h = harness(scan);
				strictEqual(await scan.runScan({ ...options(scan, ["--json"]), out }, { ...h.deps,
					scan: async () => reportResult(), report: scan.reportScan }), 2);
				strictEqual(readFileSync(path, "utf8"), "original\n");
				strictEqual(h.errors.length, 1);
				ok(!h.errors.join("").includes(dir));
			}
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	{ name: "out-writes-the-entire-report-instead-of-stdout", run: ({ scan }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-report-"));
		try {
			for (const json of [false, true]) {
				const input = { ...options(scan), json, out: join(dir, json ? "report.jsonl" : "report.txt") };
				const printed: string[] = [];
				scan.reportScan(COMPLETE, input, reportResult(), (text) => { printed.push(text); });
				strictEqual(readFileSync(input.out, "utf8"), scan.renderScanReport(COMPLETE, input, reportResult()));
				// Bug 473: the report names finding locations, so only the owner may read it.
				strictEqual(statSync(input.out).mode & 0o777, 0o600);
				deepStrictEqual(printed, []);
			}
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	{ name: "stdout-receives-the-report-when-out-is-omitted", run: ({ scan }) => {
		const input = options(scan, ["--json"]), printed: string[] = [];
		scan.reportScan(COMPLETE, input, reportResult(), (text) => { printed.push(text); });
		deepStrictEqual(printed, [scan.renderScanReport(COMPLETE, input, reportResult())]);
	} },
	{ name: "quiet-preserves-errors-and-legacy-offline-warnings", run: async ({ scan }) => {
		const h = harness(scan), rendered: string[] = [];
		strictEqual(await scan.runScan(options(scan, ["--quiet"]), { ...h.deps,
			baseline: () => { h.deps.err("fixture_warning\n"); return { source: "legacy-list", revision: null }; },
			revision: async () => revised("unchecked_offline"),
			scan: async () => { throw new scan.ScanError("read_failed"); },
			report: (report, input, result) => { rendered.push(scan.renderScanReport(report, input, result)); },
		}), 2);
		strictEqual(h.errors.length, 2);
		ok(rendered.join("").includes('"freshness":"unchecked_offline"'));
	} },
];
