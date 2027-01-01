import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS } from "../unit/onboarding-server.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Plan web-onboarding-login todo 6: real mutants of the setup page server, the browser setup path, the engine install progress
// and abort, and the doctor login hint.
// The page server also serves the web app's theme.css and icons.css, so a mutant tree holds them beside the page.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/onboarding-server.guards.ts"), copy: ["src", "web/onboarding-bootstrap", "web/theme.css", "web/icons.css", "web/logo.css", "web/setup-steps.css", "web/setup-guide.css", "web/setup-guide.js", "web/spotlight.js", "web/i18n/setup-guide.js", "web/zigmini-tab.svg", "web/autocopy.js", "web/i18n/autocopy.js", "web/logo.js", "web/logo-bi.js", "web/zig.js", "web/font.css", "web/vendor/pretendard-1.3.9"], timeoutMs: 60_000 };
const EQUIVALENT: Record<string, string> = {
	"src/cli/onboarding-server.ts#return-change#0#return null;":
		"cookieValue without a zgw_setup cookie: its only caller answers setup_session_required both for null and for any text other than the session, and the session is 64 random hex digits, never the mutant's text",
};

test("onboarding page guards kill a fresh seeded sample of page server, browser setup and install progress mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 24));
	if (sample.length === 0) throw new TypeError("onboarding_mutation_candidates_missing");
	console.log(`MUTATION_SEED bundle=onboarding-server seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 1_500_000)) throw new TypeError("onboarding_mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const watched = GUARDS.filter((guard) => results.some((result) => result.killedBy?.startsWith(`${guard.name}:`))).map((guard) => guard.name);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-onboarding-server-seed${seed}.json`), `${JSON.stringify({
		target: "onboarding-server", seed, count: sample.length, candidates: candidates.length, excluded: EQUIVALENT, control, ms, results, survivors, watched }, null, 2)}\n`);
	console.log(`MUTATION_RESULT bundle=onboarding-server seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors).toEqual([]);
}, 1_800_000);
