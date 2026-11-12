import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type MutantResult, type MutationOperator, type MutationRegion } from "../../../mutation.ts";

const change = (name: string, pattern: RegExp, after: string): MutationOperator => ({ name, pattern, replace: () => after });

async function surveil(label: string, only: string, regions: MutationRegion[], operators: MutationOperator[]) {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(regions, operators).filter(candidate => operators.some(operator => operator.name === candidate.operator));
	expect(candidates.length).toBeGreaterThanOrEqual(operators.length);
	const sample = sampleMutants(candidates, seed, 16);
	const spec = { module: join(import.meta.dir, "../held-retry.guards.ts"), only };
	console.log(`MUTATION_SEED label=${label} seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) results.push(await runMutant(mutant, spec));
	const survivors = results.filter(result => result.killedBy === null);
	console.log(`HELD_RETRY_MUTATION_JSON ${JSON.stringify({ label, seed, killed: results.length - survivors.length, survived: survivors.length, excluded: {},
		results: results.map(({ operator, line, killedBy, verdict }) => ({ operator, line, killedBy, verdict })) })}`);
	expect(survivors.map(result => result.id)).toEqual([]);
}

test("seeded held-approval retry gate mutants are killed", () => surveil("hub-held-gate", "held-",
	[{ file: "src/hub.ts", anchor: "const held = this.options.guard?.existing(context);", lines: 2 }], [
		change("held-status-inverted", /held\.status !== "sent"/g, 'held.status === "sent"'),
		change("held-always-returns", /if \(held && held\.status !== "sent"\) return;/g, "if (held) return;"),
		change("held-never-returns", /if \(held && held\.status !== "sent"\) return;/g, "if (false) return;"),
		change("held-wrong-status", /!== "sent"/g, '!== "cancelled"'),
	]), 280_000);

test("seeded exact-retry receipt and conflict mutants are killed", () => surveil("store-retry-receipt", "store-",
	[{ file: "src/attachments/store.ts", anchor: "retryReceipt(convId: string, submissionId: string, stableDigest: string)", lines: 9 }], [
		change("unknown-inverted", /if \(!old\) return null/g, "if (old) return null"),
		change("digest-inverted", /old\.request_digest !== stableDigest/g, "old.request_digest === stableDigest"),
		change("missing-row-inverted", /if \(!row\) return fail/g, "if (row) return fail"),
		change("conflict-becomes-null", /return fail\("submission_conflict"\)/g, "return null"),
		change("receipt-lost", /return JSON\.parse\(row\.receipt_json\)/g, "return null"),
	]), 280_000);
