import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sampleMutants, type Mutant, overBudget } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_TARGETS } from "../unit/chat-overflow-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The shared mutator knows JS operators only, so this run mutates CSS declarations itself: delete one, or swap its value.

const EQUIVALENT: Record<string, string> = {};
const ROOT = join(import.meta.dir, "../..");
const FILE = "web/style.css";
const SWAP: Record<string, string> = { "100%": "none", auto: "visible", anywhere: "normal", "0": "auto", block: "table", "6px 28px 98px": "6px 28px", "118px": "18px", "138px": "38px", "168px": "68px", "32px": "0", "48px": "0", "1": "0" };

function enumerateCssMutants(css: string): Mutant[] {
	const mutants: Mutant[] = [];
	const lost = new Set(Object.entries(MUTATION_TARGETS).flatMap(([selector, props]) => props.map((prop) => `${selector} ${prop}`)));
	css.split("\n").forEach((line, index) => {
		const rule = line.match(/^([^{}]+)\{([^{}]*)\}\s*$/);
		if (!rule) return;
		const selectors = rule[1]!.split(",").map((s) => s.trim());
		const props = new Set(selectors.flatMap((s) => MUTATION_TARGETS[s] ?? []));
		for (const decl of rule[2]!.split(";").map((d) => d.trim()).filter(Boolean)) {
			const [prop, value] = decl.split(":").map((p) => p.trim()) as [string, string];
			if (!props.has(prop)) continue;
			for (const selector of selectors) lost.delete(`${selector} ${prop}`);
			const base = { file: FILE, line: index + 1, before: line };
			mutants.push({ ...base, id: `${FILE}:${index + 1}:delete:${prop}`, operator: "delete-declaration", after: line.replace(`${decl};`, "").replace(decl, "") });
			const swapped = SWAP[value];
			if (swapped) mutants.push({ ...base, id: `${FILE}:${index + 1}:swap:${prop}`, operator: "swap-value", after: line.replace(decl, `${prop}: ${swapped}`) });
		}
	});
	// Bug 752: a rule or a declaration that left the stylesheet used to drop out of the candidates unnoticed.
	if (lost.size > 0) throw new Error(`mutation_anchor_missing:${FILE}:${[...lost].join(", ")}`);
	return mutants;
}

test("bug 54 guard tests kill a seeded sample of declaration mutants of the chat overflow rules", () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 10);
	const budgetMs = 30_000;
	const css = readFileSync(join(ROOT, FILE), "utf8");
	const candidates = enumerateCssMutants(css).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const killer = (text: string): string | null => {
		for (const guard of GUARDS) {
			try {
				guard.run(text);
			} catch (error) {
				return `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}`;
			}
		}
		return null;
	};
	expect(killer(css)).toBeNull();
	const started = performance.now();
	const lines = css.split("\n");
	const results = sample.map((mutant) => {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded (seed ${seed})`);
		const mutated = lines.slice();
		mutated[mutant.line - 1] = mutant.after;
		const result = { ...mutant, killedBy: killer(mutated.join("\n")) };
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, id: result.id, after: result.after.trim(), killedBy: result.killedBy })}`);
		return result;
	});
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-chat-overflow-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 54 chat overflow rules (web/style.css)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
});
