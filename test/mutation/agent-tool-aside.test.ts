import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-aside.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-aside.guards.ts"), copy: ["src", "host/omo-bridge"] };

/**
 * Agent isolation todo 20 (verifier V20-7): the browser script text (PRELUDE and BODY templates) is not code the default operators see.
 * These fixed text mutants each remove one decision the scripts make; every one runs in every run (never sampled away) against the guards,
 * which run the real script text on the simulated browser.
 */
const SCRIPT_TEXT: Record<string, string> = {
	" || !allowed(pre.url)": "",
	"!credentialPath(u.pathname + u.hash)": "!credentialPath(u.pathname)",
	"bind: doc.bind, ": "",
	", identity: doc.identity }) !==": " }) !==",
	" || baseTarget": "",
	"link = link.parentElement": "link = null",
	"inner || ": "",
	" ?? e.getAttributeNS(\"http://www.w3.org/1999/xlink\", \"href\")": "",
	"String(e.localName || \"\")": "String(e.tagName || \"\")",
	"try { await p.goto(A.url); } catch (error) { failed = String(error?.message ?? error).slice(0, 200); }": "await p.goto(A.url);",
	" && String(t.url) === at": "",
	"await closeTab(p);": "",
	"kind(e) === \"label\" && e.control ? e.control : e": "e",
	"own(\"formaction\") ?? ": "",
	"own(\"formtarget\") || ": "",
	"\"unbound\" : \"\", method]": "\"unbound\" : \"\"]",
};
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SCRIPT_OPERATOR: MutationOperator = { name: "aside-script-text", pattern: new RegExp(Object.keys(SCRIPT_TEXT).map(escaped).join("|"), "g"), replace: (m) => SCRIPT_TEXT[m] as string };
const ADAPTER = "host/omo-bridge/agent-aside.ts";
const adapterLines = readFileSync(join(import.meta.dir, "../..", ADAPTER), "utf8").split("\n");
const scriptStart = adapterLines.findIndex((line) => line.startsWith("const PRELUDE = `"));
const SCRIPT_REGION = { file: ADAPTER, anchor: "const PRELUDE = `", lines: adapterLines.findIndex((line) => line.startsWith("} as const;")) - scriptStart + 1 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"host/omo-bridge/agent-aside.ts#statement-deletion#0#this.snapshots.delete(target.handle);":
		"verify(): the first-branch delete runs only after registry.suspend(target); resolve() then refuses every later call with target_suspended before the snapshot map is read, and no API returns a suspended target to active, so the stale entry is unreachable.",
	// Work 63902443 (bug 607 sweep): the same delete after the same suspend in verify()'s second branch and in stillConfirmed().
	"host/omo-bridge/agent-aside.ts#statement-deletion#0#this.snapshots.delete(target.handle);#copy2":
		"verify() (agent-aside.ts:448): runs only after registry.suspend(target) on the line before; resolve() refuses every later call of that handle with target_suspended before act() reads the snapshot map, and only add() makes a target active (aside-targets.ts:205), so the entry is unreachable.",
	"host/omo-bridge/agent-aside.ts#statement-deletion#0#this.snapshots.delete(target.handle);#copy4":
		"stillConfirmed() (agent-aside.ts:458): runs only after registry.suspend(target) on the line before; as for verify(), a suspended handle never reaches act() again, so the entry is unreachable.",
	"host/omo-bridge/agent-aside.ts#statement-deletion#0#if (!line) return { out: \"aside_output_invalid\", session };":
		"execWith(): without the early return, line.slice() on undefined throws inside the following try, whose catch returns the same aside_output_invalid with the same session.",
};

test("agent tool aside guard tests kill a seeded sample of code mutants of the Aside targets and adapter", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 120_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const fixed = enumerateMutants([SCRIPT_REGION], [SCRIPT_OPERATOR]).filter((mutant) => mutant.operator === SCRIPT_OPERATOR.name);
	const missing = Object.keys(SCRIPT_TEXT).filter((text) => !fixed.some((mutant) => mutant.before.includes(text)));
	if (missing.length > 0) throw new Error(`agent_tool_aside_script_mutant_missing:${missing.join(" | ")}`);
	const sample = [...fixed, ...sampleMutants(candidates, seed, count)];
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} fixed=${fixed.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_tool_aside_mutation_sample_empty");
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-aside-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent tool aside (src/agent/aside-targets.ts, host/omo-bridge/agent-aside.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\u0000", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
