import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import * as scan from "../../src/cli/scan.ts";
import * as ps from "../../src/security/repo-scan.ts";
import { defaultChecker } from "../../src/security-check.ts";
import { readBaseline, writeBaselineAtomic } from "../../src/security/baseline.ts";
import { ALLOW_MACHINE } from "./security-scan-repo-allow.guards.ts";
import { allowBaseline, CLI_ALLOW_GUARDS, withAllowRepo } from "./security-scan-cli-allow.guards.ts";

for (const guard of CLI_ALLOW_GUARDS) test(`CLI allow guard: ${guard.name}`, () => guard.run({ scan }));

test("repository allow covers exact ref tokens without crossing longer ref names", () => withAllowRepo(async ({ repo, git }) => {
	// Given: included refs with exact and extended tokens, pointing to an otherwise clean object.
	git("commit", "--allow-empty", "-q", "-m", "fixture");
	for (const name of ["zorblax", "zorblax-extra"]) git("tag", name);
	const hits = ps.scanGitObjects(join(repo, ".git"), { terms: ["zorblax"], hashes: new Set() });
	// When: only the short value is approved.
	const result = ps.applyRepoAllow(hits, [{ value: "zorblax", scopes: ["transport", "repo"] }], ALLOW_MACHINE);
	// Then: ref scanning follows the same exact-token contract as blobs.
	expect(hits.length).toBe(2);
	expect(result.kept.map(({ file }) => file)).toEqual(["ref refs/tags/zorblax-extra"]);
	expect(result.allowedRepo).toBe(1);
}));

for (const entry of [
	{ key: ["pass", "word"].join(""), value: "zorblax/suffix", rule: "credential-assignment" },
	{ key: ["device", "serial"].join("_"), value: "zorblax-unit", rule: "device-serial" },
]) test(`remembered ${entry.rule} boundary survives baseline serialization and both repository scans`, () => withAllowRepo(async ({ dir, repo, git }) => {
	// Given: use the runtime's real full value, including overlapping registered terms.
	const body = `${entry.key}="${entry.value}"`;
	const occurrences = defaultChecker().runtimeOccurrences([body]);
	const remembered = occurrences.find(({ ruleId }) => ruleId === entry.rule)?.canonicalValue;
	expect(remembered).toBe(entry.value);
	if (remembered === undefined) throw new Error("fixture_canonical_value_missing");
	writeFileSync(join(repo, "fixture.txt"), `${body}\n`);
	git("add", "fixture.txt"); git("commit", "-q", "-m", "fixture");
	const path = join(dir, "secrets", "baseline.json");
	for (const enabled of [false, true]) {
		const file = allowBaseline([{ value: remembered, scopes: enabled ? ["transport", "repo"] : ["transport"] }]);
		expect(writeBaselineAtomic(path, file)).toEqual({ ok: true });
		const read = readBaseline({ kind: "baseline", path, explicit: true });
		if (!read.ok) throw new Error(`fixture_baseline_${read.error}`);
		const set = { terms: read.file.terms, hashes: new Set([ps.hashTerm("zorblax")]) };
		// When: the same committed line is read independently through both real scanner paths.
		for (const hits of [ps.scanTracked(repo, set), ps.scanGitObjects(join(repo, ".git"), set)]) {
			expect(hits.map(({ rule }) => rule)).toEqual(["private-term", "private-list", entry.rule]);
			const result = ps.applyRepoAllow(hits, read.file.allow, ALLOW_MACHINE);
			// Then: transport scope leaves all detections; repo scope clears every overlapping hit.
			expect(result.kept.length).toBe(enabled ? 0 : 3);
			expect(result.allowedRepo).toBe(enabled ? 3 : 0);
		}
	}
}));
