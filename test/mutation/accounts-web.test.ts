import { afterAll, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	enumerateMutants, type GuardSpec, type Mutant, type MutantResult, type MutationOperator, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP, runControl,
	runGuardsInChild, runMutant, sampleMutants,
} from "../fixtures/mutation.ts";
import { MUTATION_REGIONS as ACCOUNTS_REGIONS } from "../unit/accounts-web.guards.ts";
import { MUTATION_REGIONS as ROUTE_REGIONS } from "../unit/setup-page-route.guards.ts";
import { MUTATION_REGIONS as SETUP_REGIONS } from "../unit/onboarding-web.guards.ts";

// Web onboarding todo 7. Local only (bun run test:mutation accounts-web, before a dev merge); not part of test:all or CI.
// Each run draws one fresh seed (ZGW_MUTATION_SEED replays a run) and samples code mutants of the three changed sources:
// the accounts section and header notice (web/accounts.js), the setup steps (web/onboarding.js), and the /setup page,
// /api/notify and the phone notices of src/main.ts. The guards of each source run against every sampled
// mutant; a survivor fails the run. A web mutant is materialized with the i18n runtime and the dictionary its guards
// read; a route mutant is a copy of src that the guards start as a real gateway process.

const ROOT = join(import.meta.dir, "../..");
const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
/** Mutants with no input that can observe them; each entry needs the concrete reason. */
const EQUIVALENT: Record<string, string> = {
	"web/onboarding.js#relational-flip#0#{ key: \"setup.group.setup\", steps: SETUP_STEPS.map((step, i) => ({ key: `setup.step.${step.id}`, kind: i === at ? \"current\" : i > at ? \"\" : there[step.id] ? \"done\" : \"skipped\" })) },":
		"The step that is current (i === at) is taken by the condition before it, so `i > at` and `i >= at` are never asked with i equal to at.",
};
const record: Record<string, { candidates: number; results: MutantResult[] }> = {};
console.log(`MUTATION_SEED seed=${seed}`);

interface Bundle {
	readonly name: string;
	readonly regions: readonly MutationRegion[];
	readonly operators: readonly MutationOperator[];
	/** Sampled mutants per run; ZGW_MUTATION_COUNT overrides it for every bundle. */
	readonly count: number;
	readonly spec: GuardSpec;
	readonly run: (mutant: Mutant) => Promise<MutantResult>;
}

/** A web module's mutant: the mutated file, the i18n runtime and the dictionary, flat in a temp tree the guards' load() picks up. */
function webRunner(spec: GuardSpec, tree: readonly string[]): (mutant: Mutant) => Promise<MutantResult> {
	return async (mutant) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-accounts-web-"));
		try {
			mkdirSync(join(dir, "i18n"), { recursive: true });
			for (const file of tree) {
				const target = join(dir, file.slice("web/".length));
				if (file !== mutant.file) {
					copyFileSync(join(ROOT, file), target);
					continue;
				}
				const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
				if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
				lines[mutant.line - 1] = mutant.after;
				writeFileSync(target, lines.join("\n"));
			}
			return { ...mutant, ...await runGuardsInChild(spec, dir) };
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	};
}

const accountsSpec: GuardSpec = { module: join(import.meta.dir, "../unit/accounts-web.guards.ts") };
const setupSpec: GuardSpec = { module: join(import.meta.dir, "../unit/onboarding-web.guards.ts") };
// A route mutant starts a gateway process (about 2 s) before its guards run, so its limit is 90 s; the unmutated control must
// then finish within 9 s (a tenth, test/fixtures/mutation.ts runControl).
const routeSpec: GuardSpec = { module: join(import.meta.dir, "../unit/setup-page-route.guards.ts"), copy: ["src"], timeoutMs: 90_000 };

const BUNDLES: readonly Bundle[] = [
	{ name: "accounts", regions: ACCOUNTS_REGIONS, operators: [RELATIONAL_FLIP, NUMBER_SHIFT], count: 30, spec: accountsSpec,
		run: webRunner(accountsSpec, ["web/accounts.js", "web/i18n.js", "web/i18n/accounts.js"]) },
	{ name: "setup", regions: SETUP_REGIONS, operators: [RELATIONAL_FLIP, NUMBER_SHIFT], count: 24, spec: setupSpec,
		run: webRunner(setupSpec, ["web/onboarding.js", "web/accounts.js", "web/i18n.js", "web/i18n/accounts.js"]) },
	{ name: "route", regions: ROUTE_REGIONS, operators: [NUMBER_SHIFT], count: 10, spec: routeSpec, run: (mutant) => runMutant(mutant, routeSpec) },
];

for (const bundle of BUNDLES) {
	test(`${bundle.name} guards kill every seeded mutant of their source`, async () => {
		const candidates = enumerateMutants(bundle.regions, bundle.operators).filter((mutant) => !(mutant.id in EQUIVALENT));
		const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? bundle.count));
		console.log(`MUTATION_BUNDLE ${bundle.name} seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
		const first = sample[0];
		if (!first) throw new Error(`mutation_sample_empty:${bundle.name}`);
		await runControl(first, bundle.spec, bundle.run);
		const results: MutantResult[] = [];
		record[bundle.name] = { candidates: candidates.length, results };
		for (const mutant of sample) {
			const result = await bundle.run(mutant);
			results.push(result);
			console.log(`MUTANT ${JSON.stringify({ bundle: bundle.name, file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
		}
		expect(results.filter((result) => result.killedBy === null).map((result) => result.id)).toEqual([]);
	}, 280_000);
}

afterAll(() => {
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const results = Object.values(record).flatMap((entry) => entry.results);
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const file = join(dir, `web-onboarding-login-task-7-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ suite: "test/mutation/accounts-web.test.ts", target: "web onboarding todo 7: web/accounts.js, web/onboarding.js, /setup, /api/notify and phone notices of src/main.ts",
		seed, excluded: EQUIVALENT, survivors, bundles: record }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(ROOT, ".")}`);
	console.log(`MUTATION_RESULT seed=${seed} mutants=${results.length} killed=${results.length - survivors.length} survived=${survivors.length}`);
});
