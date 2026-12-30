import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MADE_ANEW } from "../fixtures/switch-page.ts";
import { GUARDS, MUTATION_REGIONS } from "../unit/agent-tool-blocked-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Agent isolation todo 30 (V3-1): actual web/app.js mutants of the blocked-access lines of the tool permission editor.
// Work 2a31df47: and of the lines that keep the switch of a grant and of an editor row in the page.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-blocked-web.guards.ts"), copy: ["web/app.js"] };
const EQUIVALENT: Record<string, string> = {};

test("blocked-access editor guards kill a fresh seeded sample of web/app.js mutants of the empty hint and the revoked row's inbox line", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		MADE_ANEW,
		{ name: "call-drop", pattern: /^\s*[\w.]+\(.*\);$/g, replace: () => "" },
		{ name: "blocked-check-removed", pattern: /if \(page\.policy\?\.accessState !== "blocked"\)/g, replace: () => "if (true)" },
		{ name: "blocked-check-always", pattern: /if \(page\.policy\?\.accessState !== "blocked"\)/g, replace: () => "if (false)" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 12));
	if (sample.length === 0) throw new TypeError("blocked_web_mutation_candidates_missing");
	console.log(`MUTATION_SEED bundle=agent-tool-blocked-web seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const started = performance.now();
	const control = await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new TypeError("blocked_web_mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const watched = GUARDS.filter((guard) => results.some((result) => result.killedBy?.startsWith(`${guard.name}:`))).map((guard) => guard.name);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-blocked-web-seed${seed}.json`), `${JSON.stringify({
		target: "web/app.js tool permission editor blocked-access lines", seed, count: sample.length, candidates: candidates.length, excluded: EQUIVALENT,
		control, ms, results, survivors, watched }, null, 2)}\n`);
	console.log(`MUTATION_RESULT bundle=agent-tool-blocked-web seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors).toEqual([]);
	expect(watched.length).toBeGreaterThanOrEqual(1);
}, 130_000);
