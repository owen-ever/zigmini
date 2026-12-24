import { deepStrictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 773 guards for test/fixtures/mutation-emitted.ts: a changed file counts as unchanged only when its JavaScript is the same.
type Module = typeof import("../fixtures/mutation-emitted.ts");
export const load = async (_src: string, root: string): Promise<Module> => await import(join(root, "test/fixtures/mutation-emitted.ts")) as Module;

export const MUTATION_REGIONS: readonly MutationRegion[] = ["function javascript(", "function patchMaker(", "export function emittedCode("]
	.map((anchor) => ({ file: "test/fixtures/mutation-emitted.ts", anchor }));

const SOURCE = "host/omo-check/source";
const patch = (path: string, from: string, to: string) => `--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-${from}\n+${to}\n`;
const UPSTREAM = "const a = 1;", FIRST = "const a: 1 | 2 = 1;", SECOND = "const a: 1 | 2 | 3 = 2;";

/** A repository with two engine patches of one file and, unless `checkout` is false, the upstream source they are made for. */
function withEngine(checkout: boolean, run: (root: string) => void): void {
	const root = mkdtempSync(join(tmpdir(), "zgw-mutation-emitted-"));
	const saved = process.env.ZGW_ENGINE_SOURCE;
	try {
		for (const [path, text] of Object.entries({
			[`${SOURCE}/series.json`]: JSON.stringify({ patches: [{ repo: "omo", name: "other" }, { repo: "senpi", name: "one" }, { repo: "senpi", name: "two" }, { repo: "senpi", name: "later" }] }),
			[`${SOURCE}/senpi/one.patch`]: patch("x.ts", UPSTREAM, FIRST),
			...(checkout ? { "engine/senpi/x.ts": `${UPSTREAM}\n`, "engine/senpi/notes.md": "one\n" } : {}),
		})) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			writeFileSync(join(root, path), text);
		}
		process.env.ZGW_ENGINE_SOURCE = join(root, "engine");
		run(root);
	} finally {
		if (saved === undefined) delete process.env.ZGW_ENGINE_SOURCE;
		else process.env.ZGW_ENGINE_SOURCE = saved;
		rmSync(root, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Module>[] = [
	{ name: "a script is unchanged only when its JavaScript is", run: (m) => {
		const same = (file: string, text: string, changed: string) => m.emittedCode("/none", file, text)(changed);
		deepStrictEqual([same("a.ts", "let a: true;", "let a: false;"), same("a.tsx", "let a: 1 = <b/>;", "let a: 2 = <b/>;"), same("a.js", "a(); // 1", "a(); // 2"),
			same("a.mjs", "a(); // 1", "a(); // 2")], [true, true, true, true]);
		deepStrictEqual([same("a.ts", "let a: 1 = 1;", "let a: 1 = 2;"), same("a.js", "a(1);", "a(2);")], [false, false]);
	} },
	{ name: "code that cannot be read as a script and any other file are never called unchanged", run: (m) => {
		const same = (file: string, text: string, changed: string) => m.emittedCode("/none", file, text)(changed);
		deepStrictEqual([same("a.ts", "let a: true", "let a: = ("), same("a.ts", "let = (", "let = ( // x"), same("a.sh", "a(); // 1", "a(); // 2"), same("a.css", "a(); /* 1 */", "a(); /* 2 */")],
			[false, false, false, false]);
	} },
	{ name: "an engine patch is compared by the file it makes on top of the patches before it", run: (m) => withEngine(true, (root) => {
		const file = `${SOURCE}/senpi/two.patch`, text = patch("x.ts", FIRST, SECOND);
		const unchanged = m.emittedCode(root, file, text);
		deepStrictEqual([unchanged(patch("x.ts", FIRST, "const a: 1 | 2 | 4 = 2;")), unchanged(patch("x.ts", FIRST, "const a: 1 | 2 | 3 = 3;"))], [true, false]);
		// A changed context or removed line no longer applies.
		deepStrictEqual(unchanged(patch("x.ts", UPSTREAM, SECOND)), false);
		// A second file of the patch that is no script counts as soon as it differs, and not when it does not.
		const both = m.emittedCode(root, file, text + patch("notes.md", "one", "two"));
		deepStrictEqual([both(patch("x.ts", FIRST, "const a: 1 | 2 | 4 = 2;") + patch("notes.md", "one", "two")), both(text + patch("notes.md", "one", "three"))], [true, false]);
		deepStrictEqual(both(text), false);
	}) },
	{ name: "without the engine source, and for a patch of another place, every mutant stays", run: (m) => {
		const text = patch("x.ts", FIRST, SECOND), changed = patch("x.ts", FIRST, "const a: 1 | 2 | 4 = 2;");
		withEngine(false, (root) => deepStrictEqual(m.emittedCode(root, `${SOURCE}/senpi/two.patch`, text)(changed), false));
		withEngine(true, (root) => deepStrictEqual(m.emittedCode(root, "host/omo-check/patches/two.patch", text)(changed), false));
	} },
];
