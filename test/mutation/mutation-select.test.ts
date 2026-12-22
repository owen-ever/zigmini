import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/mutation-select.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Work 85c771dd: mutates the selection and anchor check in scripts/mutation-select.ts. Each mutant tree also holds
// scripts/mutation-run.ts, so the run-script guards drive the mutated selection through the real entry point.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/mutation-select.guards.ts"),
	copy: ["scripts/mutation-select.ts", "scripts/mutation-run.ts"],
	// Control about 1.9 s (exhaustive runs with seeds 3 and 4); a mutant that loops ends as timeout within 20 s.
	timeoutMs: 20_000,
};

/**
 * Mutants that cannot change behavior, with the reason (left by the exhaustive run with seed 2). A surviving mutant not
 * listed here fails the run. "Valid" means source that tsc accepts; test:all type-checks every test module.
 */
const ID = (operator: string, code: string, occurrence = 0) => `scripts/mutation-select.ts#${operator}#${occurrence}#${code}`;
const NON_CALL = "a value followed by `(` that is not a CALLS name is a call this reader does not work out, so it gives undefined and adds no path";
const MAP_SHAPE = "in valid source `[...].map((name)` followed by `({` has `=>` between them, and the token before `(name)` is the call's `(`";
const CAST_NEVER_ZERO = "castAt only counts a token after the first (i > 0), and an `as` first in a value is the plain name `as`; both users compare the result with > 0, so 0 never occurs";
const EQUIVALENT: Record<string, string> = {
	[ID("relational-flip", "advance((end < 0 ? source.length : end + 2) - at);")]: "indexOf searches from at + 2, so end is -1 or at least 2 and is never 0",
	[ID("relational-flip", "while (end < source.length && (/[\\w$]/.test(source[end]!) || source.charCodeAt(end) > 127)) end++;")]:
		"at the end of the source /[\\w$]/ tests the string \"undefined\" and matches once more, and slice() clamps the name to the same text",
	[ID("logical-flip", "if (tokens[at]?.kind === \"name\" && isPunct(tokens[at - 1], \":\")) at -= 2;")]:
		"in valid source the token before the `)` of a parameter list is never `:`, and before a return type name it always is",
	[ID("logical-flip", "if (!isPunct(tokens[open - 1], \"=\") || name?.kind !== \"name\" || (keyword !== \"const\" && keyword !== \"let\")) return undefined;")]:
		"after `const` or `let` valid source has a name and then `=` before an arrow's parameter list, so one of the two checks alone never fails",
	[ID("statement-deletion", "if (!isPunct(tokens[at], \">\") || !isPunct(tokens[at - 1], \"=\")) return undefined;")]:
		"in valid source `[...].map((name)` followed by `({` has `=>` between them; the later checks already need that exact shape",
	[ID("logical-flip", "const branches = question > 0 && colon > question ? [tokens.slice(question + 1, colon), tokens.slice(colon + 1)] : [tokens];")]:
		"a top-level `?` that is not `?.` or `??` is a conditional, which always has its `:`",
	[ID("relational-flip", "if (cast > 0) return this.value(info, tokens.slice(0, cast));")]: CAST_NEVER_ZERO,
	[ID("relational-flip", "const [token, extra] = cast > 0 ? tokens.slice(0, cast) : tokens;")]: CAST_NEVER_ZERO,
	[ID("relational-flip", "return topLevelIndex(tokens, (token, i) => i > 0 && token.kind === \"name\" && token.text === \"as\");")]: CAST_NEVER_ZERO,
	[ID("relational-flip", "for (let i = 0; i < tokens.length; i++) {")]: "in regionObjects the extra step reads tokens[length], which is undefined and is no `{`",
	[ID("logical-flip", "if (!key || (key.kind !== \"name\" && key.kind !== \"string\") || !isPunct(colon, \":\")) continue;")]:
		"a key token followed by `:` that is neither a name nor a string is a number, whose text is never file or anchor",
	[ID("logical-flip", "while (isPunct(tokens[at], \".\") && tokens[at + 1]?.kind === \"name\" && CALLS.has(`${callee}.${tokens[at + 1]!.text}`)) {")]:
		"the only dotted call is JSON.parse, which the loop takes either way; a longer callee is no call and falls back to the head name at the same position",
	[ID("relational-flip", "if (name?.kind === \"name\" && equals > 0) consts.set(name.text, declarator.slice(equals + 1));")]:
		"a declarator starts with its name, so its `=` is never at index 0",
	// Seed 3 (partial exhaustive run).
	[ID("logical-flip", "if (name?.kind === \"name\" && equals > 0) consts.set(name.text, declarator.slice(equals + 1));")]:
		"a declarator that does not start with a name starts with { or [ (a destructuring pattern); that key is never read, because bindings are read only for name tokens",
	[ID("relational-flip", "const colon = question < 0 ? -1 : question + 1 + topLevelIndex(tokens.slice(question + 1), (token) => isPunct(token, \":\"));")]:
		"colon only matters when question > 0, so a different colon for question 0 changes nothing",
	[ID("relational-flip", "const branches = question > 0 && colon > question ? [tokens.slice(question + 1, colon), tokens.slice(colon + 1)] : [tokens];")]:
		"a value never starts with `?`, so question is never 0",
	[ID("relational-flip", "while (at < source.length && source[at] !== \"\\n\" && (inClass || source[at] !== \"/\")) {")]:
		"past the end source[at] is undefined and matches no case in the loop; the extra step only moves at past the end, where every later loop stops",
	[ID("logical-flip", "else if (token.kind === \"name\" && CALLS.has(token.text) && isPunct(tokens[i + 1], \"(\")) {")]: NON_CALL,
	[ID("logical-flip", "if (!isPunct(tokens[at], \">\") || !isPunct(tokens[at - 1], \"=\")) return undefined;")]: MAP_SHAPE,
	// Seed 4 (exhaustive in three slices).
	[ID("logical-flip", "else if (token.kind === \"name\" && CALLS.has(token.text) && isPunct(tokens[i + 1], \"(\")) {", 1)]: NON_CALL,
	[ID("relational-flip", "advance((end < 0 ? source.length : end) - at);")]: "source[at] is the `/` of the comment, so the newline after it is at index at + 1 or later, never 0",
	[ID("relational-flip", "const branches = question > 0 && colon > question ? [tokens.slice(question + 1, colon), tokens.slice(colon + 1)] : [tokens];", 1)]:
		"colon equals question only when no `:` follows the `?`; then both the whole value and its empty first part are unreadable, so fileValues returns null either way",
	[ID("logical-flip", "if (name?.kind !== \"name\" || !isPunct(tokens[at], \"(\") || tokens[at - 1]?.text !== \"map\" || !isPunct(tokens[at - 2], \".\") || !isPunct(tokens[at - 3], \"]\")) return undefined;")]: MAP_SHAPE,
	[ID("statement-deletion", "if (!target.includes(\"*\")) return isRepoFile(root, target) ? [target] : [];")]:
		"for a name without *, listing its folder finds exactly that file when it is a repository file, and nothing when the folder or the file is missing",
	// Seed 5 (exhaustive in three slices: 408 of 409 killed).
	[ID("statement-deletion", "if (name?.kind !== \"name\") return undefined;")]:
		"in valid source a `.` after a value is followed by a name; after a number (1.5) the member of a number is undefined either way",
};

test("work 85c771dd guards kill a fresh seeded sample of mutation selection mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const all = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]);
	expect(Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id))).toEqual([]);
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 540_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-mutation-select-seed${seed}.json`);
	await Bun.write(file, `${JSON.stringify({ target: "work 85c771dd scripts/mutation-select.ts selection and anchor check", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 600_000);
