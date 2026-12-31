// Work bda5e3a1: every mutant of the code this work changed, not a sample. Run: zigmini heavy mutation -- bun <this file>
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutationOperator, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant } from "../../../../test/fixtures/mutation.ts";
import { ENTRY_OPERATORS, MUTATION_REGIONS as ENTRY_REGIONS } from "../../../../test/unit/page-origin-gateway.guards.ts";

const unit = join(import.meta.dir, "../../../../test/unit");
const suites: readonly { readonly spec: GuardSpec; readonly regions: readonly MutationRegion[]; readonly operators: readonly MutationOperator[] }[] = [
	{ spec: { module: join(unit, "cli-access.guards.ts") }, regions: [{ file: "src/cli/access.ts", anchor: "export class DomainCheck {" }], operators: [RELATIONAL_FLIP, NUMBER_SHIFT] },
	{ spec: { module: join(unit, "gateway-hosts.guards.ts"), copy: ["src"] }, regions: [{ file: "src/gateway-hosts.ts", anchor: "refusal(req: Request, ownQuestion?" }], operators: [RELATIONAL_FLIP, NUMBER_SHIFT] },
	{ spec: { module: join(unit, "page-origin-gateway.guards.ts"), copy: ["src"], timeoutMs: 90_000 }, regions: ENTRY_REGIONS, operators: ENTRY_OPERATORS },
];

const survivors: string[] = [];
let run = 0;
for (const { spec, regions, operators } of suites) {
	const mutants = enumerateMutants(regions, operators);
	await runControl(mutants[0]!, spec);
	for (const mutant of mutants) {
		const { killedBy } = await runMutant(mutant, spec);
		run++;
		if (killedBy === null) survivors.push(mutant.id);
		console.log(`${killedBy === null ? "SURVIVED" : "killed"} ${mutant.file}:${mutant.line} ${mutant.operator}: ${mutant.after.trim()}${killedBy === null ? "" : ` | ${killedBy.split("\n")[0]}`}`);
	}
}
console.log(`ALL_CHANGED_MUTANTS run=${run} survivors=${survivors.length}`);
process.exit(survivors.length === 0 ? 0 : 1);
