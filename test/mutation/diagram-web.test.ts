import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type GuardSpec, type Mutant } from "../fixtures/mutation.ts";

const ROOT = join(import.meta.dir, "../..");
const FILE = "web/diagram.js";
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/diagram-web.guards.ts"),
	copy: [FILE, "web/i18n.js", "web/i18n/diagram.js"],
};
const EQUIVALENT: Readonly<Record<number, string>> = {
	11: "Removing the explicit self-edge check still rejects it as a cycle.",
	17: "Required fields also have individual semantic checks; removal cannot admit a missing field.",
	22: "The exact raw opening-fence expression also enforces the language.",
	25: "The full-message marked lexer already resolves inline links; the redundant links assignment was removed.",
};

// Bug 503 renderer options: every seed runs all of these.
const MARKED_REPLACEMENTS: readonly (readonly [string, string])[] = [
	['src.startsWith("~~") ? false : undefined', 'false'],
	['src.startsWith("~~") ? false : undefined', 'undefined'],
	['src.startsWith("~~") ? false : undefined', 'src.startsWith("~") ? false : undefined'],
	['breaks: true', 'breaks: false'],
];

// Each replacement mutates an executable boundary or traversal rule in the real
// module. Every unit guard also runs against every sampled source mutant.
const REPLACEMENTS: readonly (readonly [string, string])[] = [
	["body.length > BODY_LIMIT", "body.length > BODY_LIMIT + 1"],
	['value.version !== 1', 'value.version !== 2'],
	['!plain(value.title, 80)', '!plain(value.title, 81)'],
	['value.nodes.length < 1', 'value.nodes.length < 0'],
	['value.nodes.length > 16', 'value.nodes.length > 15'],
	['value.edges.length > 24', 'value.edges.length > 23'],
	['ids.has(node.id)', 'false'],
	['!ID.test(node.id)', 'false'],
	['!plain(node.label, 48)', '!plain(node.label, 49)'],
	['!ids.has(edge.from)', 'false'],
	['!ids.has(edge.to)', 'false'],
	['edge.from === edge.to', 'false'],
	['if (seen.has(pair)) return null;', 'if (false) return null;'],
	['if (diagramLevels(value) === null) return null;', 'if (false) return null;'],
	['[...value].length <= limit', '[...value].length < limit'],
	['!CONTROL.test(value)', 'true'],
	['value.trim().length > 0', 'value.length >= 0'],
	['required.every((key) => Object.hasOwn(value, key))', 'true'],
	['required.includes(key) || optional.includes(key)', 'true'],
	['Math.max(depths.get(child), depths.get(id) + 1)', 'Math.min(depths.get(child), depths.get(id) + 1)'],
	['(levels[depth] ??= []).push(node)', '(levels[depth] ??= []).unshift(node)'],
	['visited !== diagram.nodes.length', 'visited === diagram.nodes.length'],
	['token.type === "code" && token.lang === "zigmini-diagram"', 'token.type === "code"'],
	['const diagram = fence ? parseDiagram(fence[1]) : null;', 'const diagram = null;'],
	['if (!diagram) {', 'if (false) {'],
	['ordinary.links = tokens.links;', 'ordinary.links = {};'],
	['const skips = depths.get(edge.to) > depths.get(edge.from) + 1;', 'const skips = false;'],
	['const gutter = right + 12;', 'const gutter = right - 12;'],
	['V${y2 - 24} H${x2}', 'V${y2 + 24} H${x2}'],
];

function candidates(source: string, replacements: typeof REPLACEMENTS, group?: "marked"): Mutant[] {
	const lines = source.split("\n");
	return replacements.flatMap(([before, after], index) => {
		if (!group && index in EQUIVALENT) return [];
		const line = lines.findIndex((text) => text.includes(before));
		const original = lines[line];
		if (line < 0 || original === undefined) throw new Error(`mutation_target_missing:${index}`);
		return [{ file: FILE, id: `diagram-web-${group ?? "diagram"}-${index}`, line: line + 1,
			operator: "source-boundary-replacement", before: original, after: original.replace(before, after) }];
	});
}

test("diagram guards kill a bounded seeded sample of real-source mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const source = readFileSync(join(ROOT, FILE), "utf8");
	const pool = candidates(source, REPLACEMENTS);
	const marked = candidates(source, MARKED_REPLACEMENTS, "marked");
	const count = Math.max(1, Math.min(Number(process.env.ZGW_MUTATION_COUNT ?? 16), 32));
	const sample = [...sampleMutants(marked, seed, marked.length), ...sampleMutants(pool, seed, count)];
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${pool.length + marked.length} excluded=${Object.keys(EQUIVALENT).length}`);
	console.log(`MUTATION_EQUIVALENT ${JSON.stringify(EQUIVALENT)}`);
	const results = [];
	const start = performance.now();
	for (const mutant of sample) {
		if (performance.now() - start > 90_000) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 120_000);
