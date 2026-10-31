import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { omoUnderTest } from "../contract/harness.ts";
import { tildeHome } from "../../scripts/private-strings.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Mutates the bug 63 MCP switch in the contract harness and runs the guard contract test against a scratch tree whose
// test/contract holds the mutated harness; src, host, fixtures and node_modules are links to this checkout.

const ROOT = join(import.meta.dir, "../..");
const HARNESS = "test/contract/harness.ts";
const GUARD = "test/contract/mcp-isolation.contract.test.ts";
const ANCHOR = 'disabledBuiltinExtensions: ["mcp"],';
const OPERATORS: readonly { name: string; from: string; to: string }[] = [
	{ name: "statement-deletion", from: ANCHOR, to: "" },
	{ name: "array-empty", from: '["mcp"]', to: "[]" },
	{ name: "literal-swap", from: '"mcp"', to: '"mcp-servers"' },
	{ name: "key-rename", from: "disabledBuiltinExtensions", to: "disabledExtensions" },
];

function enumerate(): Mutant[] {
	const lines = readFileSync(join(ROOT, HARNESS), "utf8").split("\n");
	const index = lines.findIndex((line) => line.trim() === ANCHOR);
	if (index < 0) throw new Error(`mutation_anchor_missing:${ANCHOR}`);
	const before = lines[index]!;
	return OPERATORS.map(({ name, from, to }) => ({
		id: `${HARNESS}#${name}#0#${before.trim()}`, file: HARNESS, line: index + 1, operator: name, before, after: before.replace(from, to),
	}));
}

async function runMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-harness-"));
	try {
		mkdirSync(join(dir, "test/contract"), { recursive: true });
		for (const link of ["src", "host", "node_modules", "package.json", "test/fixtures"]) symlinkSync(join(ROOT, link), join(dir, link));
		const lines = readFileSync(join(ROOT, HARNESS), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(join(dir, HARNESS), lines.join("\n"));
		cpSync(join(ROOT, GUARD), join(dir, GUARD));
		const proc = Bun.spawn(["bun", "test", join(dir, GUARD)], {
			cwd: dir, env: { ...process.env, ZGW_OMO_BIN: omoUnderTest() }, stdout: "pipe", stderr: "pipe",
		});
		const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
		if (code === 0) return { ...mutant, killedBy: null };
		const reason = `${stdout}\n${stderr}`.split("\n").find((line) => /^error:|\(fail\)/.test(line.trim())) ?? `exit ${code}`;
		return { ...mutant, killedBy: `mcp-isolation guard: ${reason.trim()}` };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("bug 63 guard kills a seeded sample of mutants of the contract harness MCP switch", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? OPERATORS.length);
	const budgetMs = 120_000;
	const candidates = enumerate();
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0 omo=${omoUnderTest()}`);
	const started = performance.now();
	const control = await runMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const evidence = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(evidence, { recursive: true });
	const file = join(evidence, `${new Date().toISOString().replaceAll(":", "")}-harness-mcp-isolation-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 63 contract harness MCP switch", omo: tildeHome(omoUnderTest()), seed, count, candidates: candidates.length,
		excluded: {}, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
