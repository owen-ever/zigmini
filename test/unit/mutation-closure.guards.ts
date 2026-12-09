import { deepStrictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as MutationModule from "../fixtures/mutation.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 308 guards for importClosure (test/fixtures/mutation.ts): the files a mutant copy needs besides its copy list.
// Each guard builds a throwaway tree, so the same guards run against the real module (test/unit) and against mutated
// copies (test/mutation/mutation-closure.test.ts).

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation.ts", anchor: "function sourceFiles" },
	{ file: "test/fixtures/mutation.ts", anchor: "export function importClosure" },
];

type Module = typeof MutationModule;

export const load = async (_src: string, root: string): Promise<Module> =>
	await import(join(root, "test/fixtures/mutation.ts")) as Module;

function tree(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "zgw-closure-"));
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return root;
}

function closure(m: Module, files: Record<string, string>, copy: readonly string[], under = ""): string[] {
	const root = tree(files);
	try {
		return m.importClosure(join(root, under), copy);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Module>[] = [
	{ name: "follows relative imports of a copied file transitively, sorted", run: (m) => deepStrictEqual(closure(m, {
		"web/page.js": 'import { t } from "./i18n.js";\nimport strings from "./i18n/page.js";\n',
		"web/i18n.js": 'export * from "./lang/base.js";\n',
		"web/lang/base.js": "export const t = 1;\n",
		"web/i18n/page.js": "export default {};\n",
	}, ["web/page.js"]), ["web/i18n.js", "web/i18n/page.js", "web/lang/base.js"]) },
	{ name: "a file imported by two copied files is added once", run: (m) => deepStrictEqual(closure(m, {
		"web/a.js": 'import "../lib/shared.js";\n',
		"web/b.js": 'import "../lib/shared.js";\n',
		"lib/shared.js": "export {};\n",
	}, ["web"]), ["lib/shared.js"]) },
	{ name: "an existing file above the root is never added", run: (m) => deepStrictEqual(closure(m, {
		"repo/src/a.ts": 'import { o } from "../../outside.ts";\n',
		"outside.ts": "export const o = 1;\n",
	}, ["src"], "repo"), []) },
	{ name: "walks copied folders, reaches outside them and keeps json without reading it", run: (m) => deepStrictEqual(closure(m, {
		"scripts/a.ts": 'import { x } from "../src/security/scan.ts";\n',
		"scripts/sub/b.ts": 'import rules from "../rules.json";\n',
		"scripts/rules.json": '{"from": "./not-an-import.ts"}\n',
		"src/security/scan.ts": 'import config from "../../scripts/rules.json";\nconst lazy = () => import("../deep.ts");\n',
		"src/deep.ts": "export {};\n",
		"src/not-an-import.ts": "export {};\n",
	}, ["scripts"]), ["src/deep.ts", "src/security/scan.ts"]) },
	{ name: "skips node_modules, files already copied, missing targets and paths outside the root", run: (m) => deepStrictEqual(closure(m, {
		"src/a.ts": 'import "./b.ts";\nimport { y } from "./missing.ts";\nimport { z } from "../../outside.ts";\nimport { w } from "pkg";\n',
		"src/b.ts": 'import "./a.ts";\n',
		"src/node_modules/pkg/index.js": 'import "../../../extra/never.ts";\n',
		"extra/never.ts": "export {};\n",
	}, ["src"]), []) },
	{ name: "todo 30: adds the files a module reads next to itself, by join(import.meta.dir) or new URL, never other strings", run: (m) => deepStrictEqual(closure(m, {
		"src/a.ts": 'import "../host/exec.ts";\n',
		"host/exec.ts": 'const p = join(import.meta.dir, "exec.sb");\nconst u = new URL("./data/rules.json", import.meta.url);\nconst s = "plain.sb";\nconst q = join(import.meta.dir, "missing.sb");\nconst root = join(import.meta.dir, "..");\nconst dir = join(import.meta.dir, "data");\n',
		"host/exec.sb": "(version 1)\n",
		"host/data/rules.json": "{}\n",
		"host/plain.sb": "x\n",
	}, ["src"]), ["host/data/rules.json", "host/exec.sb", "host/exec.ts"]) },
	{ name: "returns nothing for a copy list without sources", run: (m) => deepStrictEqual(closure(m, {
		"assets/readme.md": 'import x from "./y.js";\n',
		"assets/y.js": "export {};\n",
	}, ["assets/readme.md", "missing"]), []) },
];
