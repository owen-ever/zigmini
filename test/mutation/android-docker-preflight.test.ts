import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireOperators, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS } from "../unit/android-docker-preflight.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// test/fixtures/mutation.ts mutates TypeScript under src/, so this run carries shell operators for the bug 568, 740 and 941 lines of android/build.sh.

const EQUIVALENT: Record<string, string> = {};
const ROOT = join(import.meta.dir, "../..");
const OPERATORS: readonly { name: string; pattern: RegExp; replace: (match: string) => string }[] = [
	{ name: "or-to-and", pattern: / \|\| (?=\{|docker)/g, replace: () => " && " },
	{ name: "and-to-or", pattern: / && (?=exec )/g, replace: () => " || " },
	{ name: "exit-change", pattern: /exit 1/g, replace: () => "exit 0" },
	{ name: "stderr-drop", pattern: / >&2/g, replace: () => "" },
	{ name: "daemon-probe-change", pattern: /docker info/g, replace: () => "docker ps" },
	{ name: "list-change", pattern: /image ls -q/g, replace: () => "image inspect" },
	{ name: "test-flip", pattern: /\[ -n /g, replace: () => "[ -z " },
	{ name: "message-swap", pattern: /Docker가 꺼져 있거나 연결할 수 없습니다/g, replace: () => "빌드 도구 이미지가 없습니다" },
];

function enumerate(region: (typeof MUTATION_REGIONS)[number]): Mutant[] {
	const lines = readFileSync(join(ROOT, region.file), "utf8").split("\n");
	const from = lines.findIndex((line) => line.startsWith(region.from));
	const to = lines.findIndex((line) => line.startsWith(region.to));
	if (from < 0 || to < from) throw new Error(`mutation_region_missing:${region.from}`);
	const mutants: Mutant[] = [];
	for (let i = from; i < to; i++) {
		const before = lines[i]!;
		const code = before.trim();
		if (!code || code.startsWith("#")) continue;
		const add = (operator: string, n: number, after: string) => {
			if (after !== before) mutants.push({ id: `${operator}#${n}#${code}`, file: region.file, line: i + 1, operator, before, after });
		};
		for (const { name, pattern, replace } of OPERATORS) {
			let n = 0;
			for (const m of before.matchAll(pattern)) add(name, n++, before.slice(0, m.index!) + replace(m[0]) + before.slice(m.index! + m[0].length));
		}
		add("line-deletion", 0, ":");
	}
	return mutants;
}

async function runShellMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-sh-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		lines[mutant.line - 1] = mutant.after;
		const script = join(dir, "build.sh");
		writeFileSync(script, lines.join("\n"));
		for (const guard of GUARDS) {
			try {
				await guard.run(script);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("bug 568 and 740 guard tests kill a seeded sample of shell mutants of the build.sh Docker checks", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 10);
	const found = MUTATION_REGIONS.flatMap(enumerate);
	// Bug 752: an operator whose code is gone fails here instead of dropping out of the candidates.
	requireOperators(OPERATORS, found);
	const candidates = found.filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runShellMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runShellMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-android-docker-preflight-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bugs 568 and 740 android/build.sh docker checks", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
