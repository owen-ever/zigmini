import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { overBudget, runControl, runMutant, sampleMutants, type GuardSpec, type Mutant, type MutantResult } from "../fixtures/mutation.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Improvement 933: each mutant changes one line of the shipped picture or of a rule that picks its view.

const ROOT = join(import.meta.dir, "../..");
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/zig-picture-web.guards.ts"),
	// The page without its vendor files: the guards look up every image the page names.
	copy: readdirSync(join(ROOT, "web")).filter((name) => name !== "vendor").map((name) => `web/${name}`),
};

type Change = (line: string) => readonly (readonly [operator: string, after: string])[];

/** One change per occurrence of [pattern] in the line. */
const each = (operator: string, pattern: RegExp, replace: (match: RegExpExecArray) => string): Change => (line) =>
	[...line.matchAll(pattern)].map((match) => [operator, line.slice(0, match.index) + replace(match) + line.slice(match.index + match[0].length)] as const);

const OTHER: Readonly<Record<string, string>> = { "#small": "#small-ground", "#small-ground": "#small", "#ground": "", "": "#ground" };

const CSS: readonly Change[] = [
	each("another-view", /(?<=url\("zigmini-profile\.svg)(#[\w-]+)?(?="\))/g, (m) => OTHER[m[1] ?? ""]!),
	each("view-misspelled", /(?<=url\("zigmini-profile\.svg#[\w-]+)(?="\))/g, () => "x"),
	each("no-built-in-address", /\[src="zigmini-profile\.svg"\]/g, () => ""),
	each("own-look-lost", / color-scheme: light;/g, () => ""),
	each("own-look-swapped", /(?<= color-scheme: )light(?=;)/g, () => "dark"),
];

const SVG: readonly Change[] = [
	each("view-box-moved", /(?<=<view id="[\w-]+" viewBox=")([\d.]+)/g, (m) => String(Number(m[1]) + 0.7)),
	each("view-removed", /<view [^>]*\/>/g, () => ""),
	each("default-box-moved", /(?<=<svg [^>]*viewBox=")(-[\d.]+)/g, (m) => String(Number(m[1]) + 0.7)),
	each("zig-moved", /(?<=<g transform="translate\()(\d+)/g, (m) => String(Number(m[1]) + 1)),
	each("look-swapped", /(?<=prefers-color-scheme: )light/g, () => "dark"),
	each("look-ignored", /@media \(prefers-color-scheme: light\) \{ [^}]*\} \}/g, () => ""),
	each("bolt-ground-swapped", /#FFD02E|#F5B700/g, (m) => m[0] === "#FFD02E" ? "#F5B700" : "#FFD02E"),
	each("body-recoloured", /#A99CFF/g, () => "#A99C00"),
	each("mouth-added", /(?<=<use href="#body"\/>)(?=.*scale\(0\.52\))/g, () => '<path fill="none" stroke="#1E1838" d="M0 0.3L0.1 0.4"/>'),
	each("mouth-removed", /<path fill="none" stroke="#1E1838"[^>]*\/>/g, () => ""),
];

const PAGE: readonly Change[] = [
	each("tab-icon-removed", /<link rel="icon"[^>]*>/g, () => ""),
	each("tab-icon-misspelled", /(?<=href="\/zigmini-tab)(?=\.svg")/g, () => "x"),
];

const TAB: readonly Change[] = [
	each("ground-removed", /<rect width="100" height="100" fill="[^"]*"\/>/g, () => ""),
	each("ground-shrunk", /(?<=<rect width=")100(?=" height="100" fill)/g, () => "50"),
	each("ground-lightened", /#4F3AA0|#322566/g, () => "#E4DFFF"),
	each("zig-moved", /(?<=<g transform="translate\()50(?= 70\))/g, () => "52"),
	each("bolt-darkened", /#FFD02E/g, () => "#F5B700"),
	each("body-recoloured", /#A99CFF/g, () => "#A99C00"),
];

function candidates(): Mutant[] {
	return ([["web/style.css", CSS], ["web/workchat.css", CSS], ["web/zigmini-profile.svg", SVG],
		["web/index.html", PAGE], ["web/onboarding-bootstrap/index.html", PAGE], ["web/zigmini-tab.svg", TAB]] as const).flatMap(([file, changes]) =>
		readFileSync(join(ROOT, file), "utf8").split("\n").flatMap((before, index) => {
			// Only the lines of the built-in picture, and no comment.
			if (file.endsWith(".css") && (!/zigmini-profile/.test(before) || before.startsWith("/*"))) return [];
			const nth = new Map<string, number>();
			return changes.flatMap((change) => change(before)).map(([operator, after]): Mutant => {
				nth.set(operator, (nth.get(operator) ?? -1) + 1);
				return { id: `${file}#${operator}#${nth.get(operator)}#${before.trim().slice(0, 80)}`, file, line: index + 1, operator, before, after };
			});
		}));
}

test("the guards of the built-in picture kill a seeded sample of its mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 120_000;
	const all = candidates();
	const sample = sampleMutants(all, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${all.length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, killedBy: result.killedBy?.split("\n")[0] ?? null })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-zig-picture-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 933 built-in picture", seed, count, candidates: all.length, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(ROOT, ".")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
