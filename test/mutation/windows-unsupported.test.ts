import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/windows-unsupported.guards.ts";

// The preload removes the launchd prefix. The mutant children inherit this one, so no mutant can name the installed services.
process.env.ZIGMINI_LAUNCHD_PREFIX = "test.zigmini.mutation";
// The CLI guard runs src/cli/main.ts of the mutant tree in a child, and --version reads the tree's package.json.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/windows-unsupported.guards.ts"), copy: ["src", "host", "package.json"], timeoutMs: 90_000 };
const EQUIVALENT: Record<string, string> = {};

test("windows unsupported guards kill a fresh seeded sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	if (count > 40) throw new Error("mutation_process_cap_exceeded:40");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "real-launchctl-on-windows", pattern: /windows === null \? exec\(\["launchctl"/g, replace: () => 'true ? exec(["launchctl"' },
		{ name: "heavy-refused-on-windows", pattern: /\["migrate", "migrate"\]/g, replace: () => '["migrate", "migrate"], ["heavy", "migrate"]' },
		{ name: "heavy-not-in-windows-help", pattern: /\(\?:migrate\|/g, replace: () => "(?:heavy|migrate|" },
		{ name: "text-schedule-refused", pattern: /contentKind === "script" \? unsupportedFeature/g, replace: () => "true ? unsupportedFeature" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (first === undefined) throw new Error("mutation_sample_empty");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	await runControl(first, SPEC);
	const started = performance.now();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 150_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-windows-unsupported-seed${seed}.json`),
		`${JSON.stringify({ target: "windows-unsupported", seed, count, results, survivors, excluded: EQUIVALENT }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 240_000);
