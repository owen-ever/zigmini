import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [root, base] = process.argv.slice(2) as [string, string];
const { GUARDS, load } = await import(join(root, "test/unit/mutation-select.guards.ts"));
const guard = GUARDS.find(({ name }: { name: string }) => name === "bug990-the-tokenizer-ends-with-its-text");
const before = await load("", base), after = await load("", root);
for (const [name, modules] of [["before", before], ["after", after]] as const) {
	const result = await (async () => await guard.run(modules))().then(() => "pass", (error: Error) => `fail: ${error.message.split("\n")[0]}`);
	console.log(`ESCAPE_GUARD ${name}: ${result}`);
}

const dir = join(root, "test/mutation");
const names: string[] = after.select.mutationFiles(dir);
const targets = (m: typeof after) => { const reader = new m.select.SourceReader(); return names.map((name) => JSON.stringify(m.select.mutationTargets(reader, root, join(dir, name)))); };
const [oldTargets, newTargets] = [targets(before), targets(after)];
const differs = names.filter((_, i) => oldTargets[i] !== newTargets[i]);
console.log(`ESCAPE_TARGETS files=${names.length} different=${differs.length} ${differs.join(" ")}`);

const sources = ["test/mutation", "test/unit", "test/fixtures", "test/engine-source"].flatMap((folder) => readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
	.filter((name) => name.endsWith(".ts") && !name.includes("node_modules")).map((name) => join(root, folder, name)));
let tokens = 0;
const other = sources.filter((path) => {
	const text = readFileSync(path, "utf8");
	const [a, b] = [before.select.tokenize(text), after.select.tokenize(text)];
	tokens += b.length;
	return JSON.stringify(a) !== JSON.stringify(b);
});
console.log(`ESCAPE_TOKENS files=${sources.length} tokens=${tokens} different=${other.length} ${other.map((path) => path.slice(root.length + 1)).join(" ")}`);

const changed = new Map<string, null>();
void changed;
const selected = (m: typeof after) => JSON.stringify(m.select.selectMutationFiles(root, dir, names, new Map([["src/hub.ts", [[1, 9_000]]], ["src/work.ts", [[1, 9_000]]], ["web/app.js", [[1, 20_000]]], ["scripts/mutation-select.ts", [[1, 2_000]]]])));
const [oldSelection, newSelection] = [selected(before), selected(after)];
console.log(`ESCAPE_SELECTION same=${oldSelection === newSelection} bytes=${newSelection.length}`);
