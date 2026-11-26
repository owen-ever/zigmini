import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import * as scan from "../../src/cli/scan.ts";
import { writeBaselineAtomic } from "../../src/security/baseline.ts";
import { ALLOW_MACHINE } from "./security-scan-repo-allow.guards.ts";
import { allowBaseline, withAllowRepo } from "./security-scan-cli-allow.guards.ts";
import { harness, options, revised } from "./security-scan-cli.guards.ts";
import { REPORT_GUARDS } from "./security-scan-cli-report.guards.ts";

for (const guard of REPORT_GUARDS) test(`scan report guard: ${guard.name}`, () => guard.run({ scan }));

for (const json of [false, true]) test(`real repository report hides values in ${json ? "JSON Lines" : "human output"}`, () =>
	withAllowRepo(async ({ dir, repo, git }) => {
		// Given: private content and a private/control-bearing filename in a synthetic repository.
		const value = ["zorb", "lax"].join(""), allowed = ["quux", "baffle"].join("");
		const file = `${value.toUpperCase()}-${allowed}\n.txt`;
		writeFileSync(join(repo, file), `${value}\npublic\n${value}\n`);
		git("add", "--", file);
		const baselinePath = join(dir, "secrets", "baseline.json");
		expect(writeBaselineAtomic(baselinePath, allowBaseline([{ value: allowed, scopes: ["transport"] }]))).toEqual({ ok: true });
		const input = { ...options(scan, [repo, "--scope", "tracked", "--baseline", baselinePath]), json };
		const h = harness(scan), printed: string[] = [];
		// When: the CLI orchestrator uses the actual baseline, repository and report adapters.
		const code = await scan.runScan(input, { ...h.deps,
			prepare: (selected) => scan.prepareScan(selected, [baselinePath]),
			baseline: (selected) => scan.resolveScanBaseline(selected, { machine: ALLOW_MACHINE,
				env: { HOME: dir, ZGW_PORT: "18659" }, err: h.deps.err }),
			revision: async () => revised("unchecked_offline"), scan: scan.scanRepository,
			report: (report, selected, result) => scan.reportScan(report, selected, result, (text) => { printed.push(text); }),
		});
		// Then: counts agree, the complete report contains no value, and no injected line survives.
		expect(code).toBe(1);
		expect(h.errors).toEqual([]);
		const text = printed.join(""), lines = text.trimEnd().split("\n");
		for (const secret of [value, value.toUpperCase(), allowed]) expect(JSON.stringify(text)).not.toContain(secret);
		if (json) {
			const rows = lines.map((line) => JSON.parse(line));
			expect(rows.at(-1)?.counts).toEqual({ total: 2, byRule: { "private-list": 2 } });
			expect(rows.slice(0, -1).map(({ file, line }) => [file, line])).toEqual([
				["<redacted>-<redacted>\\u000a.txt", 1], ["<redacted>-<redacted>\\u000a.txt", 3],
			]);
		} else {
			expect(JSON.parse(lines[0]?.slice("SECURITY_FINDING_COUNTS ".length) ?? "")).toEqual({
				total: 2, byRule: { "private-list": 2 },
			});
			expect(lines.length).toBe(4);
		}
	}));
