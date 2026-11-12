import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type MutantResult, type MutationOperator } from "../../../mutation.ts";

const REGIONS = [{ file: "src/hub.ts", anchor: "const accepted = documents.commit(plan, receipt);", lines: 10 }];
const change = (name: string, pattern: RegExp, after: string): MutationOperator => ({ name, pattern, replace: () => after });
const OPERATORS = [
	change("echo-drops-submission", /, submissionId \} \};/g, " } };"),
	change("duplicate-test-inverted", /if \(!accepted\.fresh\) \{/g, "if (accepted.fresh) {"),
	change("receipt-not-sent", /if \(echoed\) input\.reply/g, "if (false) input.reply"),
	change("receipt-wrong-seq", /seq: echoed\.seq/g, "seq: 0"),
	change("receipt-loses-submission", /data: echoed\.data/g, "data: stored.data"),
	change("duplicate-falls-through", /^\t+return;$/g, ""),
	change("fresh-not-published", /if \(echoed\) this\.publishStored/g, "if (false) this.publishStored"),
];

test("seeded hub submission echo and duplicate receipt mutants are killed", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(REGIONS, OPERATORS).filter(candidate => OPERATORS.some(operator => operator.name === candidate.operator));
	expect(candidates.length).toBeGreaterThanOrEqual(OPERATORS.length);
	const sample = sampleMutants(candidates, seed, 16);
	const spec = { module: join(import.meta.dir, "../submission-echo.guards.ts") };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) results.push(await runMutant(mutant, spec));
	const survivors = results.filter(result => result.killedBy === null);
	console.log(`SUBMISSION_ECHO_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survivors.length, survived: survivors.length, excluded: {},
		results: results.map(({ id, operator, line, killedBy, verdict }) => ({ id, operator, line, killedBy, verdict })) })}`);
	expect(survivors.map(result => result.id)).toEqual([]);
}, 280_000);
