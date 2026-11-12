import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/security-check.mutation.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/security-check.mutation.guards.ts"), copy: ["src", "scripts/secret-rules.ts", "scripts/secret-scan.rules.json", "scripts/secret-scan.allow.json"] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/security-check.ts#statement-deletion#0#this.alarms.delete(id);":
		"Bug 299: the line before already cleared this alarm's timer; alarms is read only to clear timers (here and in stop()) and a new alarm for the id overwrites the entry, so a stale entry for a cleared timer changes nothing observable",
	"src/security-check.ts#statement-deletion#0#this.alarms.clear();":
		"Bug 299: stop() clears every alarm timer on the line before and empties held; a later reader of alarms (line 326) only calls clearTimeout on an already cleared handle and deletes it, and a new alarm for the same id overwrites the entry, so leaving the entries in the map changes nothing observable",
	"src/security-allow.ts#number-shift#0#const finish = at < 0 ? text.length : at + closing.length;":
		"Bug 303: at is indexOf(closing, begin + match[0].length), so it is -1 or at least the length of the BEGIN line (> 0). at < 1 and at < 0 agree on every reachable value.",
	"src/security-check.ts#relational-flip#0#if (found.length > 0 && found.every((occurrence) => allowed.has(occurrence.canonicalValue ?? occurrence.value))) return null;":
		"The earlier found.length === 0 branch returned already, and found is unchanged. Both > 0 and >= 0 are true before the same every predicate here.",
	"src/store.ts#number-shift#0#...record.state, revision: record.state.revision + 1,":
		"claimSecurityHold revision is an opaque monotone concurrency token, not an event count. A +2 step preserves equality for retries and strict ordering for later state; clients send the observed token and never derive the next value.",
	"src/store.ts#number-shift#0#...record.state, revision: record.state.revision + 1, remembered: remember, allowlistRevision: revision,":
		"reserveSecurityDispatch writes the same opaque hold revision to both hold and decision in one transaction. A +2 step preserves all token comparisons and does not change the independent allowlistRevision.",
	"src/security-check.ts#relational-flip#0#return found.length > 0 ? found : null;":
		"check returns at found.length === 0 before this branch. The local occurrences array is not mutated afterward, so > 0 and >= 0 both select found here.",
	"src/security-allow.ts#relational-flip#0#while (finish < text.length && !/[\\s,;}]/.test(text[finish] ?? \"\")) finish++;":
		"At text.length, the fallback empty string matches no delimiter, so <= adds only one local increment. slice clamps either end to text.length; no value or observable side effect changes.",
	"src/security-allow.ts#relational-flip#0#const lineEnd = nextLine < 0 ? text.length : nextLine;":
		"A detector hit is nonempty, so end > 0. indexOf searching from end returns -1 or an index >= end, never 0.",
	"src/security-allow.ts#number-shift#0#const lineEnd = nextLine < 0 ? text.length : nextLine;":
		"Changing < 0 to < 1 differs only at zero; the search starts after a nonempty hit and never returns zero.",
	"src/security-allow.ts#relational-flip#0#const finish = at < 0 ? text.length : at + closing.length;":
		"The closing marker search starts after a nonempty BEGIN marker. Its result is -1 or a positive index, never 0.",
	"src/security-check.ts#number-shift#0#private update(id: string, change: Parameters<Store[\"updateSecurityHold\"]>[1], receipt?: SecurityReceipt, intent?: SecurityIntent): void {":
		"This changes only an erased TypeScript type index. Bun emits identical runtime behavior; the unmutated source still passes the real typecheck.",
	"src/security-check.ts#number-shift#0#const end = match.indices?.[rule.group]?.[1] ?? start + value.length;":
		"A regex capture's UTF-16 end equals its exact start plus captured value.length. Index 2 is undefined and selects that identical fallback.",
};

test("improvement 165 guard tests kill a seeded sample of code mutants of the message security check", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 60_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-security-check-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "message security check and exact runtime consent (165, 204)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 90_000);
