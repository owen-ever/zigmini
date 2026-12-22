import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sampleMutants, type Mutant, type MutantResult, runControl, runGuardsInChild, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { omoUnderTest } from "../contract/harness.ts";
import { askUserDir } from "../contract/required-question-resume.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Mutates the bug 32/69 resume code in the ask-user files of the OMO under test (ZGW_OMO_BIN, a patched candidate) and
// runs the guards against a copy whose sibling imports point back at that install. The RPC host plumbing that names a
// host shutdown (multi-session-host, session-worker-client, session-worker) is covered by the SIGTERM contract test.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../contract/required-question-resume.guards.ts") };

const DIR = askUserDir(omoUnderTest());
const REGIONS: readonly { file: "resume.js" | "tool.js"; from: string; to: string }[] = [
	{ file: "resume.js", from: "function findDanglingQuestions(", to: "/** The restorable request" },
	{ file: "resume.js", from: "export function interruptRequiredQuestionsForHostShutdown(", to: "//# sourceMappingURL" },
	{ file: "tool.js", from: "        // zgw bug 32: a resumed question has no tool result", to: "                status: response.status," },
];
const EQUIVALENT: Record<string, string> = {
	// OMO 5.1.79 adds escapeResidue to this object; startQuestion (tool.js) never reads it either: only the tool's execute reads
	// state.escapeResidue, state.unavailable and state.timedOut, on the tool's own state from createAskUserTool.
	"resume.js#boolean-flip#0#void startQuestion(pi, ctx, request, ctx.signal, { timedOut: false, unavailable: false, escapeResidue: freshEscapeResidueRetry() }, dangling.variant, {": "the resume path passes a new state object that startQuestion only writes (timedOut on a timeout) and never reads",
	"resume.js#boolean-flip#1#void startQuestion(pi, ctx, request, ctx.signal, { timedOut: false, unavailable: false, escapeResidue: freshEscapeResidueRetry() }, dangling.variant, {": "the resume path passes a new state object that startQuestion never reads; unavailable is read only by the tool's own state",
};
const OPERATORS: readonly { name: string; pattern: RegExp; replace: (match: string) => string }[] = [
	{ name: "equality-flip", pattern: /[!=]==/g, replace: (m) => m === "===" ? "!==" : "===" },
	{ name: "logical-flip", pattern: /&&|\|\|/g, replace: (m) => m === "&&" ? "||" : "&&" },
	{ name: "negation-removal", pattern: /!(?=[\w(])/g, replace: () => "" },
	{ name: "boolean-flip", pattern: /\b(?:true|false)\b/g, replace: (m) => m === "true" ? "false" : "true" },
];
const DELETABLE = /^(?:continue;|\w+\.add\(.*\);|entry\.detach\(\);|sessionManager\.appendCustomEntry\(.*\);|pi\.appendEntry\(.*\);|dangling\.push\(.*\);)$/;

function enumerate(): Mutant[] {
	const mutants: Mutant[] = [];
	for (const { file, from, to } of REGIONS) {
		const lines = readFileSync(join(DIR, file), "utf8").split("\n");
		const start = lines.findIndex((line) => line.startsWith(from));
		const end = lines.findIndex((line, i) => i > start && line.startsWith(to));
		if (start < 0 || end < start) throw new Error(`mutation_region_missing:${file}:${from}`);
		for (let i = start; i < end; i++) {
			const before = lines[i]!;
			const code = before.trim();
			if (!code || code.startsWith("//") || code.startsWith("*") || code.startsWith("/**")) continue;
			const add = (operator: string, n: number, after: string) => {
				if (after !== before) mutants.push({ id: `${file}#${operator}#${n}#${code}`, file, line: i + 1, operator, before, after });
			};
			for (const { name, pattern, replace } of OPERATORS) {
				let n = 0;
				for (const m of before.matchAll(pattern)) add(name, n++, before.slice(0, m.index!) + replace(m[0]) + before.slice(m.index! + m[0].length));
			}
			if (DELETABLE.test(code)) add("statement-deletion", 0, before.replace(code, ""));
		}
	}
	return mutants;
}

function copyWithInstallImports(mutant: Mutant, dir: string): string {
	for (const file of ["resume.js", "tool.js"]) {
		const lines = readFileSync(join(DIR, file), "utf8").split("\n");
		if (file === mutant.file) {
			if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
			lines[mutant.line - 1] = mutant.after;
		}
		const linked = lines.join("\n").replace(/from "(\.{1,2}\/[^"]+)"/g, (whole, path: string) =>
			path === "./tool.js" ? whole : `from "${join(DIR, path)}"`);
		writeFileSync(join(dir, file), linked);
	}
	return join(dir, "resume.js");
}

async function runMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-ask-user-"));
	try {
		copyWithInstallImports(mutant, dir);
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} catch (error) {
		return { ...mutant, killedBy: `load: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("bug 32/69 guards kill a seeded sample of mutants of the patched ask-user resume code", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 15);
	const budgetMs = 60_000;
	const candidates = enumerate().filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length} omo=${DIR}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC, runMutant);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const evidence = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(evidence, { recursive: true });
	const file = join(evidence, `${new Date().toISOString().replaceAll(":", "")}-required-question-resume-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 32/69 ask-user resume code (OMO patch)", omo: DIR, seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 90_000);
