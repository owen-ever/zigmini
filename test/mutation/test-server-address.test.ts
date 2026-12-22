import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Mutant, type MutantResult, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bug 685: mutates the test servers themselves. Each mutant takes the address from one `port: 0` server under test/ or
// scripts/, and the bug 685 rule runs in a scratch repository that holds the mutated file; the rule must name that file.

const ROOT = join(import.meta.dir, "../..");
const RULE = "test/unit/no-real-trash.test.ts";
const SERVER = /\bserve(?:<[^(]*>)?\(\s*\{([^{}]*)/g;
const OPERATORS: readonly { name: string; pattern: RegExp; to: string }[] = [
	{ name: "property-deletion", pattern: /\bhostname(?:\s*:\s*[^,{}]+)?(?:,\s*|$)/, to: "" },
	{ name: "key-rename", pattern: /\bhostname\b/, to: "host" },
];

async function git(dir: string, ...args: string[]): Promise<void> {
	const child = Bun.spawn(["git", "-C", dir, ...args], { env: { ...process.env, GIT_MASTER: "1" }, stdout: "ignore", stderr: "pipe" });
	const [err, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(`git_${args[0]}_failed: ${err.trim()}`);
}

function enumerate(files: readonly string[]): Mutant[] {
	const mutants: Mutant[] = [];
	for (const file of files) {
		if (file === RULE || !/\.(?:ts|tsx|js|mjs|cjs)$/.test(file)) continue;
		const text = readFileSync(join(ROOT, file), "utf8");
		const lines = text.split("\n");
		for (const [index, match] of [...text.matchAll(SERVER)].entries()) {
			const options = match[1]!;
			const at = options.search(/\bhostname\b/);
			if (at < 0 || !/\bport\s*:\s*0\b/.test(options)) continue;
			const offset = match.index + match[0].length - options.length + at;
			const line = text.slice(0, offset).split("\n").length;
			const before = lines[line - 1]!;
			const column = offset - (text.lastIndexOf("\n", offset - 1) + 1);
			for (const { name, pattern, to } of OPERATORS) {
				mutants.push({ id: `${file}#${name}#${index}#${before.trim()}`, file, line, operator: name, before,
					after: before.slice(0, column) + before.slice(column).replace(pattern, to) });
			}
		}
	}
	return mutants;
}

async function runRule(dir: string, mutant: Mutant | null): Promise<string | null> {
	const original = mutant && readFileSync(join(ROOT, mutant.file), "utf8");
	if (mutant && original) {
		const lines = original.split("\n");
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(join(dir, mutant.file), lines.join("\n"));
	}
	try {
		const child = Bun.spawn(["bun", "test", `./${RULE}`, "-t", "bug 685"], { cwd: dir, env: process.env, stdout: "pipe", stderr: "pipe", timeout: 30_000 });
		const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		if (code === 0) return null;
		if (!mutant || !err.includes(`"${mutant.file}"`)) throw new Error(`rule_failed_for_another_reason: ${(out + err).slice(-800)}`);
		return `bug 685 rule names ${mutant.file}`;
	} finally {
		if (mutant && original) writeFileSync(join(dir, mutant.file), original);
	}
}

test("bug 685 rule kills a seeded sample of test servers that lost their address", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 120_000;
	const started = performance.now();
	const files = [...new Bun.Glob("{test,scripts}/**/*").scanSync({ cwd: ROOT, dot: true })].sort();
	const candidates = enumerate(files);
	expect(candidates.length).toBeGreaterThan(count);
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-server-address-"));
	const results: MutantResult[] = [];
	try {
		for (const path of [...files, "bunfig.toml", "package.json"]) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			cpSync(join(ROOT, path), join(dir, path));
		}
		await git(dir, "init", "-q");
		await git(dir, "add", "-A");
		for (const link of ["src", "host", "node_modules"]) symlinkSync(join(ROOT, link), join(dir, link));
		expect(await runRule(dir, null)).toBeNull();
		for (const mutant of sample) {
			if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
			const result = { ...mutant, killedBy: await runRule(dir, mutant) };
			results.push(result);
			console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
		}
	} finally {
		removeOwnedTemp(dir);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const evidence = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(evidence, { recursive: true });
	const file = join(evidence, `${new Date().toISOString().replaceAll(":", "")}-test-server-address-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 685 addresses of the test servers on port 0", seed, count, candidates: candidates.length, excluded: {}, ms, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors).toEqual([]);
}, 180_000);
