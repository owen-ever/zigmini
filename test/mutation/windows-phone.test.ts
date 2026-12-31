import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/windows-phone.guards.ts";

// The preload removes the launchd prefix. The mutant children inherit this one, so no mutant can name the installed services.
process.env.ZIGMINI_LAUNCHD_PREFIX = "test.zigmini.mutation";
// pair.ts draws with web/vendor, and setup reads the engine's files under host.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/windows-phone.guards.ts"), copy: ["src", "host", "web", "package.json"], timeoutMs: 20_000 };
const EQUIVALENT: Record<string, string> = {};

test("windows phone guards kill a fresh seeded sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (count > 40) throw new Error("mutation_process_cap_exceeded:40");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "windows-branch", pattern: /(?<!!)isWindows\((?:deps\.)?platform\)/g, replace: (match) => `!${match}` },
		{ name: "highest-metric", pattern: /Number\(a\[2\]\) - Number\(b\[2\]\)/g, replace: () => "Number(b[2]) - Number(a[2])" },
		{ name: "metric-as-text", pattern: /Number\(a\[2\]\) - Number\(b\[2\]\)/g, replace: () => "a[2]!.localeCompare(b[2]!)" },
		{ name: "on-link-route-accepted", pattern: /\[\\d\.\]\+\[ \\t\]\+/g, replace: () => "\\S+[ \\t]+" },
		{ name: "public-address-accepted", pattern: / && isPrivateIPv4\(i\.address\)/g, replace: () => "" },
		{ name: "hidden-networks-count", pattern: /view\.shown & /g, replace: () => "view.on & " },
		{ name: "shown-with-its-firewall-off", pattern: /on & Number\(match\[2\]\)/g, replace: () => "Number(match[2])" },
		{ name: "public-rule-for-every-address", pattern: / remoteip=localsubnet/g, replace: () => "" },
		{ name: "public-rule-on-every-network", pattern: /profile=public /g, replace: () => "profile=any " },
		{ name: "public-port-kept-with-any-method", pattern: /staysHomeWifi && /g, replace: () => "" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (first === undefined) throw new Error("mutation_sample_empty");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	await runControl(first, SPEC);
	const started = performance.now();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-windows-phone-seed${seed}.json`),
		`${JSON.stringify({ target: "windows-phone", seed, count, results, survivors, excluded: EQUIVALENT }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 180_000);
