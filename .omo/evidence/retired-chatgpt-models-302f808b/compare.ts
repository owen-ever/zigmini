// Compares two installed engines file by file. Usage: bun compare.ts <old engine folder> <new engine folder>
// Masked: the engine's version name, the hashes in the names of bundle files and in the pack names. What is left is real change.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const mask = (text: string) => text.replace(/0\.0\.[23]-beta/g, "<version>").replace(/(chunk|[a-z][\w.-]*)-[A-Z0-9]{8}(?=\.js|["'`])/g, "$1-<hash>").replace(/<version>-[0-9a-f]{12}/g, "<version>-<hash>");
function files(root: string): Map<string, string[]> {
	const found = new Map<string, string[]>();
	const visit = (folder: string) => {
		for (const entry of readdirSync(folder, { withFileTypes: true })) {
			const path = join(folder, entry.name);
			if (entry.isDirectory()) { visit(path); continue; }
			if (!entry.isFile()) continue;
			const name = mask(relative(root, path)), text = statSync(path).size < 40_000_000 ? mask(readFileSync(path, "latin1")) : String(statSync(path).size);
			found.set(name, [...found.get(name) ?? [], text]);
		}
	};
	visit(root);
	return found;
}
const [old, next] = Bun.argv.slice(2).map((folder) => files(folder!)) as [Map<string, string[]>, Map<string, string[]>];
console.log("FILES", [...old.values()].flat().length, [...next.values()].flat().length);
for (const name of [...new Set([...old.keys(), ...next.keys()])].sort()) {
	const before = [...old.get(name) ?? []], after = [...next.get(name) ?? []];
	for (const text of [...before]) { const at = after.indexOf(text); if (at >= 0) { after.splice(at, 1); before.splice(before.indexOf(text), 1); } }
	if (before.length + after.length > 0) console.log("DIFFERENT", name, "old", before.map((text) => text.length).join(","), "new", after.map((text) => text.length).join(","));
}
for (const id of ["gpt-5.5", "gpt-5.3-codex-spark"]) for (const [label, engine] of [["old", old], ["new", next]] as const) {
	const key = new RegExp(`"chat:${id.replaceAll(".", "\\.")}":\\{(?:"id"|id):"[^"]*"[^{}]*?(?:"provider"|provider):"chatgpt-subscription"`);
	console.log("LISTS OF CHATGPT WITH", id, label, [...engine].filter(([, texts]) => texts.some((text) => key.test(text))).map(([name]) => name).join(" ") || "none");
}
