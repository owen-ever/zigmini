import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type GuardSpec, type Mutant, overBudget } from "../fixtures/mutation.ts";

const ROOT = join(import.meta.dir, "../..");
const FILE = "web/diagram.js";
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/diagram-web.guards.ts"),
	copy: [FILE, "web/i18n.js", "web/i18n/diagram.js"],
};
const EQUIVALENT: Readonly<Record<number, string>> = {
	54: "The exact raw opening-fence expression /^```zigmini-diagram\\r?\\n/ also enforces the language, so no input reaches validation without it.",
};

// Bug 503 renderer options: every seed runs all of these.
const MARKED_REPLACEMENTS: readonly (readonly [string, string])[] = [
	['src.startsWith("~~") ? false : undefined', 'false'],
	['src.startsWith("~~") ? false : undefined', 'undefined'],
	['src.startsWith("~~") ? false : undefined', 'src.startsWith("~") ? false : undefined'],
	['breaks: true', 'breaks: false'],
];

// Each replacement mutates an executable boundary, traversal, drawing or interaction rule in the real
// module. Every unit guard also runs against every sampled source mutant.
const REPLACEMENTS: readonly (readonly [string, string])[] = [
	["body.length > LIMIT.body", "body.length > LIMIT.body + 1"],
	["++depth > LIMIT.depth", "++depth > LIMIT.depth + 1"],
	["if (!isObject(value)) return fail(\"json\");", "if (false) return fail(\"json\");"],
	["value.version !== 1 && value.version !== 2", "value.version !== 1 && value.version !== 3"],
	["v2 ? [\"title\", \"groups\"] : [\"title\"]", "[\"title\", \"groups\"]"],
	["value.groups.length > LIMIT.groups", "value.groups.length > LIMIT.groups + 1"],
	["LIMIT.groupLabel)", "LIMIT.groupLabel + 1)"],
	["value.nodes.length < LIMIT.nodesMin", "value.nodes.length < 0"],
	["value.nodes.length > LIMIT.nodes", "value.nodes.length > LIMIT.nodes + 1"],
	["LIMIT.nodeLabel)", "LIMIT.nodeLabel + 1)"],
	["if (!groups.has(node.group)) return", "if (false) return"],
	["typeof node.changed !== \"boolean\"", "false"],
	["value.edges.length > LIMIT.edges", "value.edges.length > LIMIT.edges + 1"],
	["if (!ids.has(edge.from)) return", "if (false) return"],
	["if (!ids.has(edge.to)) return", "if (false) return"],
	["if (edge.from === edge.to) return", "if (false) return"],
	["LIMIT.edgeLabel)", "LIMIT.edgeLabel + 1)"],
	["typeof edge.bidirectional !== \"boolean\"", "false"],
	["(other.bidirectional === true || edge.bidirectional === true)", "false"],
	["other.from === edge.from && other.to === edge.to", "false"],
	["if (!v2 && diagramLevels(value) === null)", "if (false)"],
	["[...value].length <= limit", "[...value].length < limit"],
	["!CONTROL.test(value)", "true"],
	["value.trim().length > 0", "value.length > 0"],
	[".sort()[0]", "[0]"],
	["SHOWN_KEY.test(unknown) ? unknown : \"?\"", "unknown"],
	["ID.test(value) && !seen.has(value)", "ID.test(value)"],
	["if (state.get(target) === \"open\") back.add(index);", "if (false) back.add(index);"],
	["state.set(frame.id, \"done\");", "state.set(frame.id, \"open\");"],
	["[...diagram.nodes.filter((node) => indegree.get(node.id) === 0), ...diagram.nodes]", "[...diagram.nodes]"],
	["Math.max(depths.get(child), depths.get(id) + 1)", "Math.min(depths.get(child), depths.get(id) + 1)"],
	["labelRow[depth] = rows++;", "labelRow[depth] = rows;"],
	["columns.set(key, [start, start + width - 1]);", "columns.set(key, [start, start + width]);"],
	["Math.min(...members), Math.max(...members)", "Math.min(...members), Math.min(...members)"],
	["edge.from === selection.node || edge.to === selection.node", "edge.from === selection.node"],
	["node.id !== selection.node && joined.has(node.id)", "joined.has(node.id)"],
	["if (comes.length > 0)", "if (false)"],
	["back.has(index) ? ` ${t(\"diagram.mark.back\")}` : \"\"", "\"\""],
	["parts.push(\"diagram\" in result ? { diagram: result.diagram, source } : { invalid: result.error, source });", "if (\"diagram\" in result) parts.push({ diagram: result.diagram, source }); else ordinary.push(token);"],
	["entry.left + entry.width * (k + 1) / (sorted.length + 1)", "entry.left + entry.width / 2"],
	["const gx = right + 12 + 8 * gutters.indexOf(segment);", "const gx = right + 12;"],
	["if (segment.adjacent) return", "if (false) return"],
	["if (edge.bidirectional) {", "if (false) {"],
	["back.has(index) ? \"diagram-edge diagram-edge-back\" : \"diagram-edge\"", "\"diagram-edge\""],
	["stage.style.paddingBottom = `${leavesLast ? (grouped ? 72 : 48) : 0}px`;", "stage.style.paddingBottom = \"0px\";"],
	["stage.style.paddingTop = `${enterTop ? (grouped ? 72 : 48) : groupTop ? 32 : 0}px`;", "stage.style.paddingTop = \"0px\";"],
	["const skips = rows.get(edge.to) > rows.get(edge.from) + 1;", "const skips = false;"],
	["const gutter = right + 12;", "const gutter = right - 12;"],
	["V${y2 - 24} H${x2}", "V${y2 + 24} H${x2}"],
	["const same = next && selection && next.node === selection.node && next.edge === selection.edge;", "const same = false;"],
	["state !== null && !selected && !related.has(id)", "state !== null && !selected"],
	["if (event.key === \"Escape\" && selection) {", "if (false) {"],
	["if (event.key !== \"Enter\" && event.key !== \" \") return;", "if (event.key !== \" \") return;"],
	["svg.replaceChildren(...edgeGroups);", "svg.replaceChildren(...edgeGroups); return;"],
	["token.type === \"code\" && token.lang === \"zigmini-diagram\"", "token.type === \"code\""],
	["(Number(!x.adjacent) - Number(!y.adjacent))", "0"],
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
		if (overBudget(start, 90_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 120_000);
