// Improvements 991 and 993, bugs 992 and 994: every mutant on a line that this work changed, instead of the seeded samples of
// test/mutation. Run from the repository root in a mutation heavy slot:
//   bun .omo/evidence/heavy-991-994-ba4b483e/changed-lines.ts <base commit> <result folder> [<suite> ...]
// The operators and guard modules are those of the mutation tests with the same names.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	enumerateMutants, type GuardSpec, type Mutant, type MutantResult, type MutationOperator, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant,
} from "../../../test/fixtures/mutation.ts";

const ROOT = join(import.meta.dir, "../../..");
const LIMIT_MS = 75 * 60_000;
const THRESHOLD_SHIFT: MutationOperator = {
	name: "number-shift", pattern: /(?<![\w.])\d+(?:_\d+)*(?:\.\d+)?(?![\w.])/g, replace: (value) => String(Number(value.replaceAll("_", "")) + 1),
};
interface Suite {
	readonly operators: readonly MutationOperator[];
	readonly regions?: readonly string[];
	readonly specs?: readonly Partial<GuardSpec>[];
}
const SLOT = { copy: ["src/heavy-slot.ts", "host/heavy-slot.ts"], timeoutMs: 45_000 };
const SUITES: Readonly<Record<string, Suite>> = {
	"heavy-capacity": { operators: [RELATIONAL_FLIP, THRESHOLD_SHIFT] },
	"heavy-capacity-publisher": { operators: [RELATIONAL_FLIP, NUMBER_SHIFT] },
	"heavy-use": { operators: [RELATIONAL_FLIP, THRESHOLD_SHIFT] },
	"heavy-use-kernel": { operators: [], regions: ["KERNEL_REGIONS"] },
	"heavy-schedule": { operators: [RELATIONAL_FLIP, THRESHOLD_SHIFT] },
	"heavy-queue": { operators: [RELATIONAL_FLIP, NUMBER_SHIFT] },
	"heavy-slots": { operators: [RELATIONAL_FLIP], specs: [{ copy: ["src/heavy-slots.ts"] }] },
	"work-watch-stall": { operators: [RELATIONAL_FLIP] },
	"work-heavy-web": { operators: [RELATIONAL_FLIP, NUMBER_SHIFT], specs: [{ copy: ["web"] }] },
	"cli-doctor": { operators: [RELATIONAL_FLIP, NUMBER_SHIFT] },
	"cli-heavy": { operators: [RELATIONAL_FLIP, NUMBER_SHIFT] },
	"windows-heavy": { operators: [RELATIONAL_FLIP] },
	"heavy-slot": { operators: [RELATIONAL_FLIP, NUMBER_SHIFT], specs: ["MEMORY_GUARDS", "RULE_GUARDS", "SLOT_GUARDS"].map((group) => ({ ...SLOT, guards: [group] })) },
};

async function changedLines(base: string, file: string): Promise<ReadonlySet<number>> {
	const diff = await Bun.$`git -C ${ROOT} diff -U0 ${base} -- ${file}`.text();
	return new Set([...diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].flatMap(([, from, count]) => Array.from({ length: Number(count ?? 1) }, (_, i) => Number(from) + i)));
}

const [base = "", out = "", ...names] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const started = performance.now();
let failed = false;
for (const name of names.length > 0 ? names : Object.keys(SUITES)) {
	const suite = SUITES[name]!;
	const file = name.replace(/-kernel$/, "");
	const module = join(ROOT, `test/unit/${file}.guards.ts`);
	const guards = await import(module) as Record<string, readonly MutationRegion[]>;
	const all = enumerateMutants((suite.regions ?? ["MUTATION_REGIONS"]).flatMap((key) => guards[key]!), suite.operators);
	const listed = [...readFileSync(join(ROOT, `test/mutation/${file}.test.ts`), "utf8").matchAll(/^\t("(?:src|web)\/.*"):$/gm)].map(([, id]) => JSON.parse(id!) as string);
	const lines = new Map<string, ReadonlySet<number>>();
	for (const target of new Set(all.map((mutant) => mutant.file))) lines.set(target, await changedLines(base, target));
	const mutants = all.filter((mutant: Mutant) => lines.get(mutant.file)!.has(mutant.line) && !listed.includes(mutant.id));
	console.log(`SUITE ${name} mutants=${mutants.length} of=${all.length} excluded=${listed.length}`);
	if (mutants.length === 0) continue;
	const specs = (suite.specs ?? [{}]).map((spec): GuardSpec => ({ module, ...spec }));
	for (const spec of specs) await runControl(mutants[0]!, spec);
	const results: MutantResult[] = [];
	for (const mutant of mutants) {
		if (performance.now() - started > LIMIT_MS) throw new Error(`limit reached in ${name} after ${results.length} mutants`);
		let result = await runMutant(mutant, specs[0]!);
		for (const spec of specs.slice(1)) if (result.killedBy === null) result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter(({ killedBy }) => killedBy === null).map(({ id }) => id);
	failed ||= survivors.length > 0;
	writeFileSync(join(out, `changed-lines-${name}.json`), `${JSON.stringify({ target: `every mutant of ${name} on a changed line`, base, results, survivors }, null, 2)}\n`);
	console.log(`SUITE_RESULT ${name} killed=${results.length - survivors.length}/${results.length} survivors=${JSON.stringify(survivors)}`);
}
console.log(`CHANGED_LINES_DONE ms=${Math.round(performance.now() - started)} failed=${failed}`);
process.exit(failed ? 1 : 0);
