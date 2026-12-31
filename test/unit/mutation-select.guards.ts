import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 85c771dd (bug 599): `bun run test:mutation` with no argument picks the mutation files that watch changed files
// and checks every anchor first. Every guard builds a real git repository shaped like this one.

export interface Modules {
	readonly select: typeof import("../../scripts/mutation-select.ts");
	readonly runScript: string;
}

/** Bug 752: the shared mutator of the tree under test. The fixture repository re-exports it, so its mutation files answer through the real code. */
let mutator = join(import.meta.dir, "../fixtures/mutation.ts");

export const load = async (_src: string, root: string): Promise<Modules> => {
	mutator = join(root, "test/fixtures/mutation.ts");
	return { select: await import(join(root, "scripts/mutation-select.ts")) as Modules["select"], runScript: join(root, "scripts/mutation-run.ts") };
};

const SELECT_LINES = readFileSync(join(import.meta.dir, "../../scripts/mutation-select.ts"), "utf8").split("\n");
/**
 * Lines from `anchor` to the first line that is exactly `end`. These bodies hold "{" in strings, which the brace count of
 * test/fixtures/mutation.ts would read as code.
 */
const span = (anchor: string, end: string): number => {
	const start = SELECT_LINES.findIndex((line) => line.includes(anchor));
	const last = SELECT_LINES.findIndex((line, i) => i > start && line === end);
	// Bug 752: without its end line the region would have a negative length and give no mutant, unnoticed.
	if (start < 0 || last < 0) throw new Error(`mutation_anchor_missing:${anchor}`);
	return last - start + 1;
};

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["parseRunArgs", "planRun", "selectMutationFiles", "checkAnchors", "mutationTargets", "fileValues", "evaluators",
		"mapOver", "maker", "destructuring", "sequences", "repoPath", "existing", "targetMatches", "baseCommit", "changedLines", "hunkRanges",
		"enumeratesRegions", "namesOwnTargets", "areaOf", "ownModules", "castAt", "parameters", "arrowFunction", "askFile", "askAnchors", "unreadReason"].map((name) => ({ file: "scripts/mutation-select.ts", anchor: `function ${name}(` })),
	...["\tvalue(info", "\tvalueWith(info", "\targumentsOf(info", "\tbind(info", "private returned(", "private isLocal(", "\tpattern(info", "private declaration(", "private binding(", "\tclosure(entry", "\tresolveImport(from"]
		.map((anchor) => ({ file: "scripts/mutation-select.ts", anchor })),
	...([["export function tokenize(", "}"], ["function regionObjects(", "}"], ["function moduleInfo(", "}"], ["private primary(", "\t}"]] as const)
		.map(([anchor, end]) => ({ file: "scripts/mutation-select.ts", anchor, lines: span(anchor, end) })),
	{ file: "scripts/mutation-select.ts", anchor: "const spans = ", lines: 2 },
	{ file: "scripts/mutation-select.ts", anchor: "const assignment = ", lines: 1 },
	{ file: "scripts/mutation-select.ts", anchor: "\tlines(path" },
	{ file: "scripts/mutation-select.ts", anchor: "function call(" },
	{ file: "scripts/mutation-select.ts", anchor: "function member(" },
	...["answerAnchors", "requireTargets"].map((name) => ({ file: "test/fixtures/mutation.ts", anchor: `export function ${name}(` })),
];

/** Bug 137: the bun the guards start; under the mutation run a link in a sandbox, never the real path. */
const BUN = process.env.ZGW_MUTATION_BUN ?? process.execPath;

const SOURCES: Readonly<Record<string, string>> = {
	"src/store.ts": "export function gate(d) {\n\tif (d.kind === \"question\") return null;\n\treturn d;\n}\nexport function release(d) {\n\tif (d.blocked) return null;\n\treturn d;\n}\n",
	"src/hub.ts": "export function take(x) {\n\tconst { title } = x;\n\treturn title;\n}\n",
	"src/other.ts": "export const other = 1;\n",
	"src/compat.json": "{ \"omo\": \"9.9.9\" }\n",
	"host/patches/omo-9.9.9-x.patch": "+added line\n",
	"test/fixtures/q.ts": "export const q = 1;\n",
	"docs/notes.md": "notes\n",
	// MUTATION_REGIONS in a guards module, as most mutation files have it.
	"test/unit/blocked.guards.ts": "import type { MutationRegion } from \"../fixtures/mutation.ts\";\nexport const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: \"src/store.ts\", anchor: \"if (d.kind === \\\"question\\\") return null;\", lines: 1 }];\n",
	"test/mutation/blocked.test.ts": "import { MUTATION_REGIONS } from \"../unit/blocked.guards.ts\";\nconsole.log(MUTATION_REGIONS); import { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants(MUTATION_REGIONS, 1, 1);\n",
	// Inline regions with constants of one declaration.
	// A later assignment (`else HUB = ...`) is not a declaration: the region keeps the declared file.
	"test/mutation/release.test.ts": "let STORE = \"src/store.ts\", HUB = \"src/hub.ts\";\nconst regions = [{ file: STORE, anchor: \"if (d.blocked) return null;\", lines: 1 }, { file: HUB, anchor: \"const { title } = x;\" }];\nif (process.argv.length > 9) console.log(regions);\nelse HUB = \"src/other.ts\"; import { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants(regions, 1, 1);\n",
	// A `.map` over names with a template anchor.
	"test/mutation/allow.test.ts": "const regions = [\"gate\", \"release\"].map((name) => ({ file: `src/${\"store\"}.ts`, anchor: `export function ${name}(` }));\nconsole.log(regions); import { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants(regions, 1, 1);\n",
	// A destructuring pattern `{ file, anchor }` is not a region object.
	"test/mutation/other.test.ts": "const regions = [{ file: \"src/other.ts\", anchor: \"export const other\" }]; import { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants(regions, 1, 1);\nfor (const { file, anchor } of regions) console.log(file, anchor);\nconsole.log({ file: conf.paths.dir, anchor: \"export const other\" });\n",
	// Regions made by a function, one per call.
	"test/mutation/maker.test.ts": "type Rule = { file: string; anchor: string; lines: number };\nconst STORE = \"src/store.ts\";\nconst rule = (file: string, anchor: string): Rule => ({ file, anchor, lines: 1 });\nconsole.log([rule(STORE, \"export function release(\"), rule(\"src/hub.ts\", \"const { title } = x;\")]); import { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants([STORE], 1, 1);\n",
	// A file name with a part only known at run time: a pattern over the existing versions.
	"test/unit/version.ts": "export function version(): string {\n\treturn \"1.0.0\";\n}\n",
	"test/mutation/pattern.test.ts": "import { version } from \"../unit/version.ts\";\nconst PIN = version();\nconst PATCH = `host/patches/omo-${PIN}-y.patch`;\nimport { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants([{ file: PATCH, anchor: \"+kept\" }], 1, 1);\n",
	"host/patches/omo-1.0.0-y.patch": "+kept\n",
	"host/patches/omo-0.9.0-y.patch": "+kept\n",
	// A target list whose objects without a file take the loop's default file.
	"test/mutation/loose.test.ts": "const TARGETS = [{ anchor: \"export const other\" }, { file: \"src/hub.ts\", anchor: \"return title;\" }];\nfor (const target of TARGETS) console.log({ file: \"file\" in target ? target.file : \"src/other.ts\", anchor: target.anchor, lines: 1 });\nfor (const target of TARGETS) console.log({ anchor: target.anchor }); import { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants(TARGETS, 1, 1);\n",
	// No region object: the file it names.
	"test/mutation/paths.test.ts": "import { join } from \"node:path\";\nconst SOURCE = join(import.meta.dir, \"../fixtures/q.ts\");\nconsole.log(SOURCE, { name: `x-${1}`, file: join(\"/tmp\", String(Math.random())) });\nimport { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants([SOURCE], 1, 1);\n",
	// A region whose file is a parameter: unknown, so always selected.
	"test/mutation/unknown.test.ts": "export function regions(file: string) {\n\treturn [{ file, anchor: \"export function\" }];\n}\nimport { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants(regions(\"src/store.ts\"), 1, 1);\n",
	// A file name built from JSON read with readFileSync in an imported module.
	"test/unit/pin.ts": "import { readFileSync } from \"node:fs\";\nimport { join } from \"node:path\";\nexport const PIN: { omo: string } = JSON.parse(readFileSync(join(import.meta.dir, \"../../src/compat.json\"), \"utf8\"));\n",
	// A member of a string (`PIN.omo.length`) is no file name.
	"test/mutation/patch.test.ts": "import { PIN } from \"../unit/pin.ts\";\nconst PATCH = `host/patches/omo-${PIN.omo}-x.patch` as const;\nconsole.log([{ file: PATCH, anchor: \"+added\" }, { file: PIN.omo.length, anchor: \"+added\" }]); import { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants([PATCH], 1, 1);\n",
};

async function git(repo: string, ...args: string[]): Promise<string> {
	const child = Bun.spawn(["git", "-C", repo, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(`fixture git ${args.join(" ")}: ${err}`);
	return out.trim();
}

function write(repo: string, files: Readonly<Record<string, string>>): void {
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(repo, path)), { recursive: true });
		writeFileSync(join(repo, path), text);
	}
}

async function commit(repo: string, files: Readonly<Record<string, string>>, subject: string): Promise<string> {
	write(repo, files);
	await git(repo, "add", "-A");
	await git(repo, "commit", "-q", "-m", subject);
	return await git(repo, "rev-parse", "HEAD");
}

interface Rig { readonly repo: string; readonly dir: string; readonly base: string; readonly evidence: string }

let template: Promise<{ readonly repo: string; readonly base: string }> | undefined;
let templateFolder: string | undefined;

/** A mutant's child process calls this at its exit event. `bun test` ends without that event, so the test file calls it too. */
export function removeTemplate(): void {
	if (templateFolder !== undefined) rmSync(templateFolder, { recursive: true, force: true });
}

/** The repository every guard starts from. It is made once and copied, because its git calls took most of the time of the guards. */
async function makeTemplate(): Promise<{ readonly repo: string; readonly base: string }> {
	const repo = mkdtempSync(join(tmpdir(), "zgw-mutation-select-template-"));
	templateFolder = repo;
	process.on("exit", removeTemplate);
	await git(repo, "init", "-q", "-b", "dev");
	await git(repo, "config", "user.name", "Mutation Select");
	await git(repo, "config", "user.email", "mutation-select@example.invalid");
	await git(repo, "config", "commit.gpgsign", "false");
	const base = await commit(repo, { ...SOURCES, ...EXTRA }, "base");
	// This file names the mutator by its absolute path, which holds a home folder. It is ignored, so no fixture commit takes it and no guard sees it as a change.
	writeFileSync(join(repo, ".git/info/exclude"), "/test/fixtures/mutation.ts\n");
	write(repo, { "test/fixtures/mutation.ts": `export * from ${JSON.stringify(mutator)};\n` });
	return { repo, base };
}

async function within(run: (rig: Rig) => Promise<void>): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "zgw-mutation-select-"));
	try {
		const repo = join(root, "repo");
		template ??= makeTemplate();
		const { repo: from, base } = await template;
		cpSync(from, repo, { recursive: true });
		await run({ repo, dir: join(repo, "test/mutation"), base, evidence: join(root, "evidence") });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

// Constant expressions the reader works out (test/unit/values.ts), regions in every form (test/unit/regions.ts), the
// import closure (test/unit/closure-*.ts) and file patterns (test/unit/patterns.ts); no mutation file imports them.
const VALUES = [
	"export const Q = { k: 1 };",
	"const RX = /[a/][\"'\\/]/g;",
	"const RX2 = /a\\/b\"c/;",
	"import { readFileSync } from \"node:fs\";",
	"import { join, resolve } from \"node:path\";",
	"import { PIN as VERSION, type Shape } from \"./pin.ts\";",
	"export { PIN } from \"./pin.ts\";",
	"export const A = \"a\", B = 'b';",
	"const N = 7;",
	"const LIST = [\"x\", \"y\", \"z\"] as const;",
	"const DIR = import.meta.dir;",
	"const JOINED = join(DIR, \"..\", \"fixtures\", \"q.ts\");",
	"const RESOLVED = resolve(DIR, \"../fixtures/q.ts\");",
	"const TEXT = readFileSync(join(import.meta.dir, \"../../src/other.ts\"), \"utf8\");",
	"const MISSING = readFileSync(\"src/other.ts\", \"utf8\");",
	"const FOLDER = readFileSync(DIR, \"utf8\");",
	"const PARSED = JSON.parse(\"{\\\"k\\\": {\\\"n\\\": 1}}\");",
	"const BAD = JSON.parse(\"{\");",
	"const TEMPLATE = `pre-${A}-${N}-post`;",
	"const UNKNOWN_PART = `pre-${make()}`;",
	"const CYCLE_A = CYCLE_B;",
	"const CYCLE_B = CYCLE_A;",
	"const TYPED: (x: number) => string = \"typed\";",
	"let REASSIGNED = \"first\";",
	"if (N > 1) REASSIGNED = \"second\";",
	"const ESCAPES = \"t\\tx\\x41\\u0042\\u{43}\\\nd\";",
	"const { DESTRUCTURED } = PARSED;",
	"const BRACES = `a{b}`;",
	"const regex = \"not a regex literal\";",
].join("\n");
const REGIONS = [
	"type Region = { file: string; anchor: string };",
	"interface Other { file: string; anchor?: string }",
	"type Comma = { file: string, anchor: string };",
	"const product = n*2;",
	"const a = { file: \"src/a.ts\", anchor: \"one\" };",
	"const b = { \"file\": \"src/b.ts\", \"anchor\": \"two\" };",
	"const c = { file, anchor };",
	"const { file: d } = a;",
	"let { file, anchor } = a;",
	"for (const { file, anchor } of [a]) console.log(file, anchor);",
	"const e = [a].map(({ file }) => file);",
	"const f = [\"x\", \"y\"].map((n) => ({ file: \"src/f.ts\", anchor: n }));",
	"const g = LIST.map((n) => ({ file: \"src/g.ts\", anchor: n }));",
	"const h = [\"x\"].filter((n) => ({ file: \"src/h.ts\", anchor: n }));",
	"const m2 = [make()].map((n) => ({ file: \"src/m.ts\", anchor: n }));",
	"const paren = ([\"u\"]).map((n) => ({ file: \"src/u.ts\", anchor: n }));",
	"console.log(`${[\"p\"].map((n) => ({ file: \"src/p.ts\", anchor: n }))}`);",
	"const rule = (file: string, anchor: string): Region => ({ file, anchor });",
	"let rule2 = (file: string) => ({ file, anchor: \"r2\" });",
	"obj.rule3 = (file: string) => ({ file, anchor: \"r3x\" });",
	"function notMaker(file: string) { return { file, anchor: \"nm\" }; }",
	"console.log(`${JSON.stringify({ file: \"src/t.ts\", anchor: \"in template\" })}`);",
	"console.log(rule(\"src/r1.ts\", \"a1\"), rule(\"src/r2.ts\", \"a2\"), obj.rule(\"src/no.ts\", \"x\"), rule2(\"src/r3.ts\"), rule3(\"src/r4.ts\"));",
	"const OBJ = JSON.parse(\"{\\\"n\\\": 1}\");",
	"console.log({ file: \"src/num.ts\", anchor: OBJ.n }, { anchor: \"loose\" });",
	"console.log({ file: \"src/gt.ts\", anchor: \"gt\" }, n > 1);",
	"if (flag) { \"file\" }",
	"// { file: \"src/comment.ts\", anchor: \"no\" }",
	"/* { file: \"src/block.ts\", anchor: \"no\" } */",
	"const last = { file: \"src/last.ts\", anchor: \"end\" };",
].join("\n");
const PATTERNS = [
	"const V = make();",
	"console.log({ file: `host/patches/omo-${V}-y.patch`, anchor: \"+kept\" });",
	"console.log({ file: `host/patches/omo-${V}-z.patch`, anchor: \"+kept\" });",
	"console.log({ file: `host/${V}/x.patch`, anchor: \"+kept\" });",
	"console.log({ id: 1, file: `host/patches/omo-${V}-x.patch` });",
	"console.log({ id: 2, file: `host/none-${V}/q.patch` });",
	"console.log({ file: \"multi.txt\", anchor: \"line one\\nline two\" }, { file: \"multi.txt\", anchor: \"line two\\nline one\" });",
	"console.log({ file: join(import.meta.dir, \"../..\"), anchor: \"root\" }, { file: \"../outside.ts\", anchor: \"out\" });",
	"console.log({ file: `host/missing/omo-${V}.patch`, anchor: \"+kept\" });",
].join("\n");
/** Bug 778: functions the reader works out, and shapes it must leave unread (test/unit/functions.ts). */
const FUNCTIONS = [
	"import { join } from \"node:path\";",
	"import { patchFile as named } from \"../fixtures/patch-file.ts\";",
	"const WORD = \"word\", b = \"module\", LIST = [\"l\", \"m\"];",
	"const own = (a: string, b = WORD): string => `${a}/${b}`;",
	"const chain = (a: string, b: string = a) => join(a, b);",
	"const outer = (a: string) => own(own(a), \"z\");",
	"const after = (a: string) => `${own(\"i\")}-${a}`;",
	"const hides = (WORD: string) => WORD;",
	"const callback = (own: string) => own(\"x\");",
	"const LATE = `${a}`;",
	"const late = (a: string) => LATE;",
	"const loop = (a: string): string => loop(a);",
	"const block = (a: string) => { return a; };",
	"const upper = (a: string) => a.toUpperCase();",
	"const object = ({ b }: { b: string }) => b;",
	"const rest = (...b: string[]) => b;",
	"const generic = (m: Map<string, string>, b = WORD) => b;",
	"const plain = (WORD);",
	"const compared = (WORD) == (\"word\");",
	"const early = (f = (x: string) => x, b = WORD) => b;",
	"const none = () => \"n\";",
	"const later = async WORD => WORD;",
].join("\n");
const EXTRA: Readonly<Record<string, string>> = {
	"test/unit/values.ts": VALUES,
	"test/unit/regions.ts": REGIONS,
	"test/unit/patterns.ts": PATTERNS,
	"multi.txt": "line one\nline two\n",
	"test/unit/closure-a.ts": "import { B } from \"./closure-b\";\nimport { H } from \"../../src/hub.ts\";\nimport data from \"./data.json\";\nimport { readFileSync } from \"node:fs\";\nimport { M } from \"./missing.ts\";\nimport { D } from \"closure-d.ts\";\nconst C = await import(\"./closure-c.ts\");\nconst E = load(\"./closure-e.ts\");\nexport const G = \"./closure-g.ts\";\nexport default \"./closure-j.ts\";\nimport Cfg from \"./closure-f.ts\";\nimport Def, { H2 } from \"./closure-h.ts\";\nconsole.log(import.meta.dir, B, H, data, readFileSync, M, D, C, E, Cfg, Def, H2);\n",
	"test/unit/closure-f.ts": "export default 1;\n",
	"test/unit/closure-g.ts": "export const G = 1;\n",
	"test/unit/closure-j.ts": "export const J = 1;\n",
	"test/unit/closure-h.ts": "export const H2 = 1;\nexport default 2;\n",
	// Objects that only copy a file from a list (`t.file`) declare no region.
	"test/unit/derived.ts": "for (const t of list) console.log({ file: t.file, anchor: t.anchor });\n",
	// Named repository files: a plain string counts, a string over several lines does not.
	"test/unit/paths-c.ts": "console.log(\"test/fixtures/q.ts\", \"src/hub.ts: one\\ntwo\");\n",
	"test/unit/closure-b.ts": "import { A } from \"./closure-a.ts\";\nexport const B = A;\n",
	// Ends with an export list and no newline.
	"test/unit/closure-c.ts": "export const C = 1;\nexport { C }",
	"test/unit/closure-e.ts": "export const E = 1;\n",
	// A path that only a name outside the test modules holds, the last token of the file.
	"test/unit/paths-b.ts": "import { HELPER } from \"../../src/paths.ts\";\nconsole.log(HELPER);\nexport default HELPER",
	"src/paths.ts": "export const HELPER = \"test/fixtures/q.ts\";\n",
	"file": "a repository file named file\n",
	"test/unit/closure-d.ts": "export const D = 1;\n",
	"test/unit/data.json": "{}\n",
	// The shared mutator, and mutation files over src/store.ts (gate is on lines 1-4, `if (d.blocked)` on line 6): only lines.test.ts has
	// regions that can be placed.
	"test/unit/own-mutator.ts": "export const enumerateMutants = (regions) => regions;\n",
	"test/mutation-c/lines.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nenumerateMutants([{ file: \"src/store.ts\", anchor: \"export function gate(\" }, { file: \"src/store.ts\", anchor: \"if (d.blocked) return null;\", lines: 1 }]);\n",
	"test/mutation-c/custom.test.ts": "console.log([{ file: \"src/store.ts\", anchor: \"if (d.blocked) return null;\", lines: 1 }]); import { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants([1], 1, 1);\n",
	"test/mutation-c/own.test.ts": "import { enumerateMutants } from \"../unit/own-mutator.ts\";\nenumerateMutants([{ file: \"src/store.ts\", anchor: \"if (d.blocked) return null;\", lines: 1 }]); import { sampleMutants } from \"../fixtures/mutation.ts\"; sampleMutants([1], 1, 1);\n",
	"test/mutation-c/extra.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nenumerateMutants([{ file: \"src/store.ts\", anchor: \"if (d.blocked) return null;\", lines: 1, replace: \"\" }]);\n",
	"test/mutation-c/spread.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nenumerateMutants([{ ...more, file: \"src/store.ts\", anchor: \"if (d.blocked) return null;\" }]);\n",
	"test/mutation-c/span.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nenumerateMutants([{ file: \"src/store.ts\", anchor: \"if (d.blocked) return null;\", lines: span() }]);\n",
	"test/mutation-c/open.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nenumerateMutants([{ file: \"src/open.ts\", anchor: \"export function open(\" }]);\n",
	"src/open.ts": "export function open() {\n\treturn 1;\n",
	// Bug 778: the watched file comes from a call of a function or from a default parameter (test/mutation-d).
	"test/fixtures/patch-file.ts": "export const patchFile = (repo: string, name: string): string => `host/series/${repo}/${name}.patch`;\n",
	"host/series/senpi/one.patch": "+first line\n+second line\n",
	"host/series/senpi/two.patch": "+other line\n",
	"test/unit/one.guards.ts": "import { patchFile } from \"../fixtures/patch-file.ts\";\nconst NAME = \"one\";\nexport const PATCH = patchFile(\"senpi\", NAME);\nexport const MUTATION_REGIONS = [{ file: PATCH, anchor: \"+first line\", lines: 1 }];\n",
	"test/mutation-d/one.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nimport { MUTATION_REGIONS } from \"../unit/one.guards.ts\";\nenumerateMutants(MUTATION_REGIONS);\n",
	"test/mutation-d/two.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nimport { patchFile } from \"../fixtures/patch-file.ts\";\nenumerateMutants([{ anchor: \"+other line\", lines: 1 }].map((region) => ({ file: patchFile(\"senpi\", \"two\"), ...region })));\n",
	"test/mutation-d/default.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nconst HUB = \"src/hub.ts\";\nconst region = (anchor: string, file = HUB, lines = 1) => ({ file, anchor, lines });\nenumerateMutants([region(\"return title;\"), region(\"export const other\", \"src/other.ts\")]);\n",
	"test/mutation-d/unreadable.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nimport { patchFile } from \"../fixtures/patch-file.ts\";\nconst name = \"two\";\nenumerateMutants([{ file: patchFile(\"senpi\", pick()), anchor: \"+other line\", lines: 1 }]);\n",
	"test/mutation-d/partial.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nimport { patchFile } from \"../fixtures/patch-file.ts\";\nenumerateMutants([{ file: patchFile(\"senpi\", \"one\"), anchor: \"+second line\", lines: 1 },\n\t{ file: patchFile(\"senpi\", pick()), anchor: \"+other line\", lines: 1 }]);\n",
	// An exported maker may be called by another module with another file.
	"test/mutation-d/exported.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nexport const region = (anchor: string, file = \"src/hub.ts\") => ({ file, anchor, lines: 1 });\nenumerateMutants([region(\"return title;\")]);\n",
	"test/unit/functions.ts": FUNCTIONS,
	// No region object: the file a call names.
	"test/unit/paths-d.ts": "import { patchFile } from \"../fixtures/patch-file.ts\";\nconsole.log(patchFile(\"senpi\", \"two\"));\n",
	"test/mutation-b/other.test.ts": "import { enumerateMutants } from \"../fixtures/mutation.ts\";\nenumerateMutants([{ file: \"src/other.ts\", anchor: \"export const other\" }]);\n",
};

/** Bug 752: a mutation file with a finder of its own; the reader cannot work out the text it looks for. */
const OWN_FINDER = `import { test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { sampleMutants } from "../fixtures/mutation.ts";
test("kills", () => {
	const text = ["if (d.", "blocked)"].reduce((all, part) => all + part);
	const line = readFileSync("src/store.ts", "utf8").split("\\n").findIndex((each) => each.includes(text));
	if (line < 0) throw new Error("own_finder_lost_its_target");
	sampleMutants([line, line], 1, Number(process.env.ZGW_MUTATION_COUNT ?? 1));
	writeFileSync(process.env.ASKED_MARKS, "ran");
});
`;
/** Bug 752: a mutation file without sampleMutants, which names the texts it replaces to requireTargets. */
const REPLACED = `import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { requireTargets } from "../fixtures/mutation.ts";
const file = join(process.env.ZGW_MUTATION_ROOT, "src/store.ts");
requireTargets([{ file, before: "if (d.blocked)" }, { file, before: "return d;", repeats: true }]);
writeFileSync(process.env.ASKED_MARKS, "ran");
`;
/** Bug 752: a mutation file with its own list of texts that imports a guards module whose regions the reader can read. */
const BORROWED = `import { readFileSync } from "node:fs";
import { MUTATION_REGIONS } from "../unit/blocked.guards.ts";
import { sampleMutants } from "../fixtures/mutation.ts";
const CHANGES = [{ guard: MUTATION_REGIONS.length, match: "if (d.blocked) return null;", replacement: "" }];
const lines = readFileSync("src/store.ts", "utf8").split("\\n");
if (!CHANGES.every(({ match }) => lines.some((line) => line.includes(match)))) throw new Error("borrowed_lost_its_target");
sampleMutants(CHANGES, 1, 1);
`;

const NAMES = ["allow.test.ts", "blocked.test.ts", "loose.test.ts", "maker.test.ts", "other.test.ts", "patch.test.ts", "paths.test.ts", "pattern.test.ts",
	"release.test.ts", "unknown.test.ts"];

async function runList(m: Modules, rig: Rig, args: readonly string[], env: Readonly<Record<string, string>> = {}): Promise<{ code: number; out: string }> {
	const child = Bun.spawn([BUN, m.runScript, ...args], { cwd: rig.repo, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: { ...process.env, ZGW_MUTATION_ROOT: rig.repo, ZGW_MUTATION_DIR: rig.dir, ZGW_MUTATION_EVIDENCE_DIR: rig.evidence,
			ZGW_HEAVY_LOCK: join(rig.evidence, "unused.lock"), ...env } });
	const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	return { code, out: `${out}${err}` };
}

type LineRange = readonly [number, number];
const whole = (...paths: string[]) => new Map<string, readonly LineRange[]>(paths.map((path) => [path, [[1, Number.MAX_SAFE_INTEGER]]]));

const names = (selection: { readonly selected: readonly { readonly name: string }[] }) => selection.selected.map(({ name }) => name);

const lineOf = (text: string, part: string): number => text.split("\n").findIndex((line) => line.includes(part)) + 1;

/** Bug 990: `text`, but it fails after `limit` reads, so a tokenizer that does not end with its text fills no memory. */
function boundedText(text: string, limit: number): string {
	let reads = 0;
	return new Proxy(Object(text) as object, { get(target, key) {
		if (++reads > limit) throw new Error("the tokenizer read without end");
		const value: unknown = Reflect.get(target, key);
		return typeof value === "function" ? value.bind(target) : value;
	} }) as unknown as string;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "bug990-the-tokenizer-ends-with-its-text",
		run: (m) => {
			const kinds = (text: string) => m.select.tokenize(boundedText(text, 2_000)).map((token) => `${token.kind}:${token.text}@${token.line}`);
			deepStrictEqual(kinds("ab 'c' `d${e}f` a\u007fb"), ["name:ab@1", "string:c@1", "template:d${}f@1", "name:a@1", "punct:\u007f@1", "name:b@1"]);
			// An escape that no } closes takes the rest of the text. It went back to the start, and the quote in the comment led to it again.
			deepStrictEqual(kinds('/*"*/\n"\\u{41"'), ["string:A@2"]);
		},
	},
	{
		name: "tokenizer-tells-regex-literals-comments-and-templates-from-code",
		run: (m) => {
			const kinds = (source: string) => m.select.tokenize(source).map((token) => `${token.kind}:${token.text}@${token.line}`);
			deepStrictEqual(kinds("x = /[a/][\"'\\/]/g; y = /a\\/b\"c/i;\nz / 2 / w; return /\"/"), [
				"name:x@1", "punct:=@1", "punct:regex@1", "punct:;@1", "name:y@1", "punct:=@1", "punct:regex@1", "punct:;@1",
				"name:z@2", "punct:/@2", "number:2@2", "punct:/@2", "name:w@2", "punct:;@2", "name:return@2", "punct:regex@2",
			]);
			deepStrictEqual(kinds("a // c \"\nb /* d\n' */ `t${c}\n{` \u00e9_x a\u007fb"), ["name:a@1", "name:b@2", "template:t${}\n{@3", "name:\u00e9_x@4",
				"name:a@4", "punct:\u007f@4", "name:b@4"]);
			deepStrictEqual([kinds("`open"), kinds("'open")], [["template:open@1"], ["string:open@1"]]);
			const [template] = m.select.tokenize("`a{b}${c}$d`");
			deepStrictEqual([template!.quasis, template!.exprs!.map((expr) => expr.map((token) => token.text))], [["a{b}", "$d"], [["c"]]]);
		},
	},
	{
		name: "reader-works-out-constant-expressions-and-patterns",
		run: (m) => within(async (rig) => {
			const reader = new m.select.SourceReader();
			const info = reader.module(join(rig.repo, "test/unit/values.ts"));
			const v = (expr: string) => reader.value(info, m.select.tokenize(expr));
			const p = (expr: string) => reader.pattern(info, m.select.tokenize(expr));
			const cases: [string, unknown][] = [
				["A", "a"], ["B", "b"], ["N", 7], ["LIST[1]", "y"], ["LIST[\"1\"]", "y"], ["LIST[N]", undefined], ["LIST[A]", undefined],
				["LIST[make()]", undefined], ["DIR", join(rig.repo, "test/unit")], ["JOINED", join(rig.repo, "test/fixtures/q.ts")],
				["RESOLVED", join(rig.repo, "test/fixtures/q.ts")], ["TEXT", SOURCES["src/other.ts"]], ["MISSING", undefined], ["FOLDER", undefined],
				["PARSED.k.n", 1], ["PARSED.k[\"n\"]", 1], ["PARSED.k.missing", undefined], ["PARSED.length", undefined], ["PARSED.k.n.toFixed", undefined],
				["BAD", undefined], ["TEMPLATE", "pre-a-7-post"], ["UNKNOWN_PART", undefined], ["CYCLE_A", undefined], ["TYPED", "typed"],
				["REASSIGNED", "first"], ["ESCAPES", "t\txABCd"], ["DESTRUCTURED", undefined], ["VERSION.omo", "9.9.9"], ["PIN.omo", "9.9.9"],
				["VERSION.omo.length", undefined], ["\"s\".length", undefined], ["(A)", "a"], ["[A, B]", ["a", "b"]], ["[A, make()]", undefined],
				["[A, ]", ["a"]], ["A as const", "a"], ["nothing", undefined], ["make(A)", undefined], ["join(A, N)", undefined], ["join()", undefined],
				["import.meta.url", undefined], ["JSON.parse(A)", undefined], ["JSON.parse(N)", undefined], ["A.b", undefined], ["", undefined],
				["BRACES", "a{b}"], ["make(JOINED)", undefined], ["join(A, )", "a"], ["Q", undefined], ["/x/", undefined],
			];
			deepStrictEqual(cases.map(([expr]) => [expr, v(expr)]), cases);
			const patterns: [string, string | null][] = [
				["`omo-${VERSION.omo}-x`", null], ["`omo-${make()}-x`", "omo-*-x"], ["`omo-${make()}-${A}`", "omo-*-a"], ["`${N}-${make()}`", "7-*"],
				["UNKNOWN_PART", "pre-*"], ["CYCLE_A", null], ["\"plain\"", null], ["`x-${make()}` as const", "x-*"], ["/x/", null],
				["make() + 1", null], ["nothing", null], ["", null], ["`x-${make()}` + 1", null],
			];
			deepStrictEqual(patterns.map(([expr]) => [expr, p(expr)]), patterns);
			deepStrictEqual([...info.imports].sort(), [["PIN", { from: "./pin.ts", name: "PIN" }], ["Shape", { from: "./pin.ts", name: "Shape" }],
				["VERSION", { from: "./pin.ts", name: "PIN" }], ["join", { from: "node:path", name: "join" }], ["readFileSync", { from: "node:fs", name: "readFileSync" }],
				["resolve", { from: "node:path", name: "resolve" }]]);
		}),
	},
	{
		name: "reader-finds-region-objects-in-every-form",
		run: (m) => within(async (rig) => {
			const found = m.select.mutationTargets(new m.select.SourceReader(), rig.repo, join(rig.repo, "test/unit/regions.ts"));
			const at = (part: string) => `test/unit/regions.ts:${lineOf(REGIONS, part)}`;
			deepStrictEqual(found.targets, ["src/a.ts", "src/b.ts", "src/f.ts", "src/g.ts", "src/gt.ts", "src/h.ts", "src/last.ts", "src/m.ts", "src/num.ts",
				"src/p.ts", "src/r1.ts", "src/r2.ts", "src/r3.ts", "src/t.ts", "src/u.ts"]);
			deepStrictEqual(found.anchors.map(({ file, anchor, at: where }) => [file, anchor, where]), [
				["src/a.ts", "one", at("const a = ")], ["src/b.ts", "two", at("const b = ")], ["src/f.ts", "x", at("const f = ")], ["src/f.ts", "y", at("const f = ")],
				["src/r1.ts", "a1", at("const rule = ")], ["src/r2.ts", "a2", at("const rule = ")], ["src/r3.ts", "r2", at("let rule2")],
				["src/gt.ts", "gt", at("src/gt.ts")], ["src/last.ts", "end", at("const last")], ["src/p.ts", "p", at("src/p.ts")],
				["src/t.ts", "in template", at("in template")],
			]);
			deepStrictEqual([found.source, found.unknown, found.uncheckedAnchors], ["unknown", [`${at("const c = ")} file`, `${at("obj.rule3")} file`, `${at("notMaker")} file`],
				[`${at("const g = ")} anchor`, `${at("const h = ")} anchor`, `${at("const m2")} anchor`, `${at("const paren")} anchor`, `${at("src/num.ts")} anchor`,
					`${at("src/num.ts")} anchor without a file`]]);
		}),
	},
	// Work 63902443 (bug 607 sweep): only an arrow (`=>`, both tokens) makes a region maker; `||` or `==` before the object does not.
	{
		name: "a parenthesised parameter list followed by another operator is no region maker",
		run: (m) => {
			const root = mkdtempSync(join(tmpdir(), "zgw-mutation-select-maker-"));
			try {
				for (const [path, text] of Object.entries({
					"src/pk.ts": "export const pk = 1;\n",
					"test/unit/not-makers.ts": "const pick = (file) || ({ file, anchor: \"pk\" });\nconst near = (file) == ({ file, anchor: \"pk\" });\n"
						+ "console.log(pick(\"src/pk.ts\"), near(\"src/pk.ts\"));\n",
				})) {
					mkdirSync(dirname(join(root, path)), { recursive: true });
					writeFileSync(join(root, path), text);
				}
				const found = m.select.mutationTargets(new m.select.SourceReader(), root, join(root, "test/unit/not-makers.ts"));
				deepStrictEqual([found.source, found.targets, found.unknown], ["unknown", [], ["test/unit/not-makers.ts:1 file", "test/unit/not-makers.ts:2 file"]]);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		},
	},
	{
		name: "closure-follows-relative-test-modules-only",
		run: (m) => within(async (rig) => {
			const reader = new m.select.SourceReader();
			const entry = join(rig.repo, "test/unit/closure-a.ts");
			deepStrictEqual(reader.closure(entry, join(rig.repo, "test")).map((path) => path.slice(rig.repo.length + 1)),
				["test/unit/closure-a.ts", "test/unit/closure-b.ts", "test/unit/closure-c.ts", "test/unit/closure-f.ts", "test/unit/closure-h.ts"]);
			const derived = m.select.mutationTargets(reader, rig.repo, join(rig.repo, "test/unit/derived.ts"));
			deepStrictEqual([derived.source, derived.targets, derived.anchors], ["unknown", [], []]);
			const named = m.select.mutationTargets(reader, rig.repo, join(rig.repo, "test/unit/paths-c.ts"));
			deepStrictEqual([named.source, named.targets], ["path", ["test/fixtures/q.ts"]]);
			strictEqual(reader.resolveImport(entry, "./closure-b"), join(rig.repo, "test/unit/closure-b.ts"));
			strictEqual(reader.resolveImport(entry, "./data.json"), join(rig.repo, "test/unit/data.json"));
			deepStrictEqual(["closure-d.ts", "node:fs", "./missing.ts", "./", "../unit"].map((specifier) => reader.resolveImport(entry, specifier)), [null, null, null, null, null]);
			const nothing = m.select.mutationTargets(reader, rig.repo, join(rig.repo, "test/unit/closure-e.ts"));
			deepStrictEqual([nothing.source, nothing.targets, nothing.unknown], ["unknown", [], ["no region object and no repository path"]]);
			const outside = m.select.mutationTargets(reader, rig.repo, join(rig.repo, "test/unit/paths-b.ts"));
			deepStrictEqual([outside.source, outside.targets], ["unknown", []]);
		}),
	},
	{
		name: "file-patterns-and-multi-line-anchors",
		run: (m) => within(async (rig) => {
			const found = m.select.mutationTargets(new m.select.SourceReader(), rig.repo, join(rig.repo, "test/unit/patterns.ts"));
			const at = (part: string) => `test/unit/patterns.ts:${lineOf(PATTERNS, part)}`;
			deepStrictEqual(found.targets, ["host/*/x.patch", "host/missing/omo-*.patch", "host/patches/omo-*-x.patch", "host/patches/omo-*-y.patch",
				"host/patches/omo-*-z.patch", "multi.txt"]);
			deepStrictEqual(found.uncheckedAnchors, [`${at("-y.patch")} anchor: host/patches/omo-*-y.patch names 2 files`, `${at("host/${V}")} anchor: host/*/x.patch names unknown files`]);
			deepStrictEqual([found.source, found.unknown], ["unknown", [`${at("outside.ts")} file`, `${at("outside.ts")} file`]]);
			const check = m.select.checkAnchors(rig.repo, join(rig.repo, "test/unit"), ["patterns.ts"]);
			deepStrictEqual([check.checked, check.missing.map(({ file, anchor, reason }) => [file, anchor, reason])], [4, [
				["host/patches/omo-*-z.patch", "+kept", "file_missing"], ["multi.txt", "line two\nline one", "anchor_missing"],
				["host/missing/omo-*.patch", "+kept", "file_missing"],
			]]);
			deepStrictEqual(check.unchecked, [{ name: "patterns.ts", reasons: found.uncheckedAnchors }]);
			strictEqual(m.select.targetMatches("host/patches/omo-*-y.patch", "host/patches/omo-1.2.3-y.patch"), true);
			strictEqual(m.select.targetMatches("host/patches/omo-*-y.patch", "host/patches/omo-1/2-y.patch"), false);
			strictEqual(m.select.targetMatches("src/a+b.ts", "src/a+b.ts"), true);
		}),
	},
	{
		name: "plan-with-nothing-selected-ends-at-once-and-a-run-records-outcomes",
		run: (m) => within(async (rig) => {
			await git(rig.repo, "update-ref", "refs/remotes/origin/dev", rig.base);
			const lines: string[] = [];
			const evidenceDir = join(rig.evidence, "nested", "deeper");
			const options = { root: rig.repo, dir: join(rig.repo, "test/mutation-b"), evidenceDir, log: (line: string) => lines.push(line) };
			const none = await m.select.planRun([], options);
			deepStrictEqual([none.exit, none.files, lines.at(-1)], [0, [], "MUTATION_RUN no mutation file watches the changed lines"]);
			write(rig.repo, { "src/other.ts": "export const other = 3;\n" });
			const run = await m.select.planRun([], options);
			deepStrictEqual([run.exit, run.files], [null, ["other.test.ts"]]);
			run.finish([{ file: "other.test.ts", outcome: "passed", seed: "5" }]);
			const records = readdirSync(evidenceDir).sort().map((name) => JSON.parse(readFileSync(join(evidenceDir, name), "utf8")));
			deepStrictEqual(records.map((record) => [Object.keys(record.changed), names(record), record.outcomes]), [
				[[], [], undefined], [["src/other.ts"], ["other.test.ts"], [{ file: "other.test.ts", outcome: "passed", seed: "5" }]],
			]);
		}),
	},
	{
		name: "reads-the-targets-and-anchors-of-every-region-form",
		run: (m) => within(async (rig) => {
			const reader = new m.select.SourceReader();
			const of = (name: string) => m.select.mutationTargets(reader, rig.repo, join(rig.dir, name));
			deepStrictEqual(m.select.mutationFiles(rig.dir), NAMES);
			const blocked = of("blocked.test.ts");
			deepStrictEqual([blocked.source, blocked.targets], ["region", ["src/store.ts"]]);
			deepStrictEqual(blocked.own, ["test/mutation/blocked.test.ts", "test/unit/blocked.guards.ts"]);
			deepStrictEqual(blocked.anchors.map(({ file, anchor }) => [file, anchor]), [["src/store.ts", "if (d.kind === \"question\") return null;"]]);
			deepStrictEqual(of("release.test.ts").targets, ["src/hub.ts", "src/store.ts"]);
			deepStrictEqual(of("allow.test.ts").anchors.map(({ anchor }) => anchor), ["export function gate(", "export function release("]);
			const loose = of("loose.test.ts");
			deepStrictEqual(loose.targets, ["src/hub.ts", "src/other.ts"]);
			deepStrictEqual(loose.anchors.map(({ file, anchor }) => [file, anchor]).sort(), [["src/hub.ts", "return title;"], ["src/other.ts", "export const other"]]);
			deepStrictEqual([loose.uncheckedAnchors, loose.unknown], [[], []]);
			const paths = of("paths.test.ts");
			deepStrictEqual([paths.source, paths.targets, paths.anchors], ["path", ["test/fixtures/q.ts"], []]);
			const unknown = of("unknown.test.ts");
			deepStrictEqual([unknown.source, unknown.unknown], ["unknown", ["test/mutation/unknown.test.ts:2 file"]]);
			deepStrictEqual([of("patch.test.ts").targets, of("patch.test.ts").unknown], [["host/patches/omo-9.9.9-x.patch"], []]);
			deepStrictEqual([of("other.test.ts").source, of("other.test.ts").unknown], ["region", []]);
			const made = of("maker.test.ts");
			deepStrictEqual([made.source, made.targets], ["region", ["src/hub.ts", "src/store.ts"]]);
			deepStrictEqual(made.anchors.map(({ file, anchor }) => [file, anchor]), [["src/store.ts", "export function release("], ["src/hub.ts", "const { title } = x;"]]);
			const pattern = of("pattern.test.ts");
			deepStrictEqual([pattern.source, pattern.targets, pattern.anchors], ["region", ["host/patches/omo-*-y.patch"], []]);
			deepStrictEqual(pattern.uncheckedAnchors, ["test/mutation/pattern.test.ts:4 anchor: host/patches/omo-*-y.patch names 2 files"]);
			rmSync(join(rig.repo, "host/patches/omo-0.9.0-y.patch"));
			deepStrictEqual(m.select.mutationTargets(new m.select.SourceReader(), rig.repo, join(rig.dir, "pattern.test.ts")).anchors.map(({ file }) => file),
				["host/patches/omo-1.0.0-y.patch"]);
		}),
	},
	{
		name: "selects-the-watchers-of-changed-files-with-their-reasons",
		run: (m) => within(async (rig) => {
			const hub = m.select.selectMutationFiles(rig.repo, rig.dir, NAMES, whole("src/hub.ts", "docs/notes.md"));
			deepStrictEqual(hub.selected, [
				{ name: "loose.test.ts", reasons: ["target src/hub.ts"] },
				{ name: "maker.test.ts", reasons: ["target src/hub.ts"] },
				{ name: "release.test.ts", reasons: ["target src/hub.ts"] },
				{ name: "unknown.test.ts", reasons: ["targets unknown (test/mutation/unknown.test.ts:2 file)"] },
			]);
			deepStrictEqual(hub.unknown, [{ name: "unknown.test.ts", reasons: ["test/mutation/unknown.test.ts:2 file"] }]);
			deepStrictEqual(hub.pathOnly, ["paths.test.ts"]);
			deepStrictEqual(names(m.select.selectMutationFiles(rig.repo, rig.dir, NAMES, whole("test/unit/blocked.guards.ts", "test/fixtures/q.ts"))),
				["blocked.test.ts", "paths.test.ts", "unknown.test.ts"]);
			deepStrictEqual(names(m.select.selectMutationFiles(rig.repo, rig.dir, NAMES, whole("host/patches/omo-9.9.9-x.patch"))), ["patch.test.ts", "unknown.test.ts"]);
			deepStrictEqual(names(m.select.selectMutationFiles(rig.repo, rig.dir, NAMES, whole("test/unit/pin.ts"))), ["patch.test.ts", "unknown.test.ts"]);
			deepStrictEqual(m.select.selectMutationFiles(rig.repo, rig.dir, NAMES, whole("host/patches/omo-2.0.0-y.patch", "host/patches/omo-2.0.0-z.patch")).selected[0],
				{ name: "pattern.test.ts", reasons: ["target host/patches/omo-2.0.0-y.patch"] });
			deepStrictEqual(names(m.select.selectMutationFiles(rig.repo, rig.dir, NAMES, whole("host/patches/omo-2.0.0-y.patchx", "host/patches/x/omo-1-y.patch"))), ["unknown.test.ts"]);
			strictEqual(m.select.targetMatches("src/a.ts", "src/a.ts"), true);
			strictEqual(m.select.targetMatches("src/a.ts", "src/a.tsx"), false);
		}),
	},
	{
		name: "a-changed-line-selects-only-the-files-with-a-region-on-it-and-every-file-whose-regions-cannot-be-placed",
		run: (m) => within(async (rig) => {
			const dir = join(rig.repo, "test/mutation-c");
			const all = m.select.mutationFiles(dir);
			const select = (path: string, ...ranges: LineRange[]) => m.select.selectMutationFiles(rig.repo, dir, all, new Map([[path, ranges]]));
			const lines = (...ranges: LineRange[]) => {
				const { selected, outside } = select("src/store.ts", ...ranges);
				const found = selected.find(({ name }) => name === "lines.test.ts");
				deepStrictEqual(outside.map(({ name }) => name), found ? [] : ["lines.test.ts"]);
				return found ? found.reasons : null;
			};
			deepStrictEqual([lines([1, 1]), lines([4, 4]), lines([4, 5])], [["lines src/store.ts:1-4"], ["lines src/store.ts:1-4"], ["lines src/store.ts:1-4"]]);
			deepStrictEqual([lines([6, 6]), lines([5, 6]), lines([6, 9])], [["lines src/store.ts:6"], ["lines src/store.ts:6"], ["lines src/store.ts:6"]]);
			deepStrictEqual([lines([3, 7]), lines([2, 2], [6, 6])], [["lines src/store.ts:1-4,6"], ["lines src/store.ts:1-4,6"]]);
			deepStrictEqual([lines([5, 5]), lines([7, 8]), lines([5, 5], [7, 7])], [null, null, null]);
			const between = select("src/store.ts", [5, 5]);
			deepStrictEqual(between.outside, [{ name: "lines.test.ts", reasons: ["no change in src/store.ts:1-4,6"] }]);
			deepStrictEqual(between.selected, ["custom", "extra", "own", "span", "spread"].map((name) => ({ name: `${name}.test.ts`, reasons: ["target src/store.ts"] })));
			deepStrictEqual(select("src/open.ts", [2, 2]).selected, [{ name: "open.test.ts", reasons: ["target src/open.ts"] }]);
			deepStrictEqual(select("test/mutation-c/lines.test.ts", [1, 1]).selected, [{ name: "lines.test.ts", reasons: ["test code test/mutation-c/lines.test.ts"] }]);
			deepStrictEqual(names(select("test/unit/own-mutator.ts", [1, 1])), ["own.test.ts"]);
			const shared = select("test/fixtures/mutation.ts", [1, 1]);
			deepStrictEqual([shared.selected, shared.outside], [[], []]);
		}),
	},
	{
		// Bug 778: these files were unknown, so every change selected them.
		name: "a-file-named-by-a-function-or-a-default-parameter-is-selected-for-its-own-changes-only",
		run: (m) => within(async (rig) => {
			const dir = join(rig.repo, "test/mutation-d");
			const all = m.select.mutationFiles(dir);
			const select = (path: string, ...ranges: LineRange[]) => m.select.selectMutationFiles(rig.repo, dir, all, new Map([[path, ranges]]));
			// Still unreadable: selected for every change, also one that no file watches.
			const unread = ["exported.test.ts", "partial.test.ts", "unreadable.test.ts"];
			const none = select("docs/notes.md", [1, 1]);
			deepStrictEqual([names(none), none.unknown], [unread, [
				{ name: "exported.test.ts", reasons: ["test/mutation-d/exported.test.ts:2 file"] },
				{ name: "partial.test.ts", reasons: ["test/mutation-d/partial.test.ts:4 file"] },
				{ name: "unreadable.test.ts", reasons: ["test/mutation-d/unreadable.test.ts:4 file"] },
			]]);
			const others = (selection: ReturnType<typeof select>) => selection.selected.filter(({ name }) => !unread.includes(name));
			// A patch is applied as one text, so a change on any of its lines counts.
			for (const line of [1, 2]) {
				deepStrictEqual(others(select("host/series/senpi/one.patch", [line, line])), [{ name: "one.test.ts", reasons: ["target host/series/senpi/one.patch"] }]);
			}
			deepStrictEqual(others(select("host/series/senpi/two.patch", [1, 1])), [{ name: "two.test.ts", reasons: ["target host/series/senpi/two.patch"] }]);
			deepStrictEqual([others(select("host/series/senpi/three.patch", [1, 1])), others(select("test/fixtures/patch-file.ts", [1, 1]))], [[], []]);
			deepStrictEqual(others(select("test/unit/one.guards.ts", [1, 1])), [{ name: "one.test.ts", reasons: ["test code test/unit/one.guards.ts"] }]);
			deepStrictEqual(others(select("src/hub.ts", [3, 3])), [{ name: "default.test.ts", reasons: ["lines src/hub.ts:3"] }]);
			deepStrictEqual(others(select("src/other.ts", [1, 1])), [{ name: "default.test.ts", reasons: ["lines src/other.ts:1"] }]);
			const beside = select("src/hub.ts", [1, 1]);
			deepStrictEqual([others(beside), beside.outside], [[], [{ name: "default.test.ts", reasons: ["no change in src/hub.ts:3"] }]]);
			const called = m.select.mutationTargets(new m.select.SourceReader(), rig.repo, join(rig.repo, "test/unit/paths-d.ts"));
			deepStrictEqual([called.source, called.targets], ["path", ["host/series/senpi/two.patch"]]);
		}),
	},
	{
		// Bug 778: a file leaves the asked ones only when each of its anchors is read and checked.
		name: "a-file-named-by-a-function-has-its-anchors-checked-and-one-with-an-unread-region-is-still-asked",
		run: (m) => within(async (rig) => {
			const dir = join(rig.repo, "test/mutation-d");
			const check = () => m.select.checkAnchors(rig.repo, dir, m.select.mutationFiles(dir));
			const clean = check();
			deepStrictEqual([clean.checked, clean.missing, clean.unchecked], [4, [], [
				{ name: "exported.test.ts", reasons: ["no anchor"] },
				{ name: "partial.test.ts", reasons: ["test/mutation-d/partial.test.ts:4 file"] },
				{ name: "two.test.ts", reasons: ["test/mutation-d/two.test.ts:3 anchor without a file"] },
				{ name: "unreadable.test.ts", reasons: ["no anchor"] },
			]]);
			write(rig.repo, { "host/series/senpi/one.patch": "+changed line\n+second line\n", "src/hub.ts": "export const hub = 1;\n" });
			deepStrictEqual(check().missing.map(({ names, reason, file }) => [names, reason, file]), [
				[["default.test.ts"], "anchor_missing", "src/hub.ts"], [["one.test.ts"], "anchor_missing", "host/series/senpi/one.patch"],
			]);
		}),
	},
	{
		name: "reader-works-out-calls-of-functions-with-one-expression",
		run: (m) => within(async (rig) => {
			const reader = new m.select.SourceReader();
			const info = reader.module(join(rig.repo, "test/unit/functions.ts"));
			const cases: [string, unknown][] = [
				["own(\"x\")", "x/word"], ["own(\"x\", \"y\")", "x/y"], ["own(\"x\", )", "x/word"], ["own(\"x\", \"y\", \"more\")", "x/y"], ["chain(\"p\")", "p/p"],
				["chain(\"p\", \"q\")", "p/q"], ["outer(\"q\")", "q/word/z"], ["after(\"t\")", "i/word-t"], ["hides(\"p\")", "p"],
				["named(\"senpi\", \"one\")", "host/series/senpi/one.patch"], ["[own(\"x\"), b]", ["x/word", "module"]], ["early()", "word"], ["none()", "n"],
				// An argument that is not readable, a spread and a missing argument: neither the default nor the module's constant of that name.
				["own(\"x\", make())", undefined], ["own()", undefined], ["hides(make())", undefined], ["hides()", undefined], ["own(\"x\", ...LIST)", undefined],
				["own(...LIST)", undefined], ["early(...LIST)", undefined], ["early(pick<WORD, WORD, WORD>(1))", undefined], ["later(\"x\")", undefined],
				["callback(\"own\")", undefined], ["late(\"v\")", undefined], ["LATE", undefined], ["loop(\"x\")", undefined], ["block(\"x\")", undefined],
				["upper(\"x\")", undefined], ["object(\"x\")", undefined], ["rest(\"x\")", undefined], ["generic(\"x\", \"y\")", undefined], ["plain(\"x\")", undefined],
				["compared(\"x\")", undefined], ["own", undefined], ["own(\"x\") + 1", undefined], ["WORD.own(\"x\")", undefined],
			];
			deepStrictEqual(cases.map(([expr]) => [expr, reader.value(info, m.select.tokenize(expr))]), cases);
		}),
	},
	{
		name: "plan-prints-and-records-what-it-left-out-and-why",
		run: (m) => within(async (rig) => {
			write(rig.repo, { "src/store.ts": SOURCES["src/store.ts"]!.replace("release(d)", "release(d, e)") });
			const printed: string[] = [];
			const plan = await m.select.planRun(["--base", rig.base], { root: rig.repo, dir: join(rig.repo, "test/mutation-c"), evidenceDir: rig.evidence, log: (line) => printed.push(line) });
			deepStrictEqual([plan.exit, plan.files], [null, ["custom.test.ts", "extra.test.ts", "own.test.ts", "span.test.ts", "spread.test.ts"]]);
			strictEqual(printed[0], `MUTATION_SELECT base=${rig.base} changed=1 files=7 selected=5 outside=1 unwatched=1 unknown=0 pathOnly=0`);
			deepStrictEqual(printed.filter((line) => line.startsWith("MUTATION_NOT_SELECTED")), [
				"MUTATION_NOT_SELECTED lines.test.ts <- no change in src/store.ts:1-4,6",
				"MUTATION_NOT_SELECTED_OTHER count=1 <- no file they watch changed",
			]);
			// The anchors of the files left out are checked too.
			ok(printed.some((line) => line.startsWith("MUTATION_ANCHORS checked=8 missing=0 ")), printed.join("\n"));
			const record = JSON.parse(readFileSync(join(rig.evidence, readdirSync(rig.evidence)[0]!), "utf8"));
			deepStrictEqual([record.changed, names({ selected: record.outside }), record.unwatched], [{ "src/store.ts": [[5, 5]] }, ["lines.test.ts"], 1]);
		}),
	},
	{
		name: "anchor-check-finds-a-changed-anchor-line-and-a-missing-file",
		run: (m) => within(async (rig) => {
			const clean = m.select.checkAnchors(rig.repo, rig.dir, NAMES);
			deepStrictEqual([clean.checked, clean.missing], [11, []]);
			// None of them makes its mutants with the shared mutator, so all are asked, each for its own reason.
			const own = "it makes its mutants itself";
			deepStrictEqual(clean.unchecked.map(({ name, reasons }) => [name, reasons[0]]), NAMES.map((name) => [name, name === "paths.test.ts" ? "no anchor"
				: name === "pattern.test.ts" ? "test/mutation/pattern.test.ts:4 anchor: host/patches/omo-*-y.patch names 2 files" : name === "unknown.test.ts" ? "no anchor" : own]));
			// With the shared mutator only what the reader cannot read is left.
			const shares = "import { enumerateMutants } from \"../fixtures/mutation.ts\";\n", REGION = "{ file: \"src/hub.ts\", anchor: \"return title;\" }";
			write(rig.repo, { "test/shares/all.test.ts": `${shares}enumerateMutants([${REGION}]);\n`, "test/shares/none.test.ts": `${shares}enumerateMutants(make());\n`,
				"test/shares/part.test.ts": `${shares}enumerateMutants([${REGION}, { file: "src/hub.ts", anchor: make() }]);\n` });
			deepStrictEqual(m.select.checkAnchors(rig.repo, join(rig.repo, "test/shares"), ["all.test.ts", "none.test.ts", "part.test.ts"]).unchecked,
				[{ name: "none.test.ts", reasons: ["no anchor"] }, { name: "part.test.ts", reasons: ["test/shares/part.test.ts:2 anchor"] }]);
			write(rig.repo, { "src/store.ts": SOURCES["src/store.ts"]!.replace("if (d.kind === \"question\") return null;", "if (d.held || d.kind === \"question\") return null;") });
			rmSync(join(rig.repo, "src/other.ts"));
			const broken = m.select.checkAnchors(rig.repo, rig.dir, NAMES);
			strictEqual(broken.checked, 11);
			deepStrictEqual(broken.missing.map(({ names, reason, file, at }) => [names, reason, file, at]), [
				[["blocked.test.ts"], "anchor_missing", "src/store.ts", "test/unit/blocked.guards.ts:2"],
				[["loose.test.ts"], "file_missing", "src/other.ts", "test/mutation/loose.test.ts:1"],
				[["other.test.ts"], "file_missing", "src/other.ts", "test/mutation/other.test.ts:1"],
			]);
			write(rig.repo, { "test/mutation/shared.test.ts": "import { MUTATION_REGIONS } from \"../unit/blocked.guards.ts\";\nconsole.log(MUTATION_REGIONS);\n" });
			const shared = m.select.checkAnchors(rig.repo, rig.dir, [...NAMES, "shared.test.ts"]);
			deepStrictEqual([shared.checked, shared.missing[0]!.names], [11, ["blocked.test.ts", "shared.test.ts"]]);
		}),
	},
	{
		name: "hunks-give-the-changed-lines-of-the-new-file",
		run: (m) => {
			deepStrictEqual(m.select.hunkRanges(["--- a/x", "+++ b/x", "@@ -1 +1 @@ first", "-a", "+b", "@@ -4,2 +4,0 @@", "-c", "-d", "@@ -9,0 +8,3 @@", "+@@ -1 +99 @@", "+f", "+g"]),
				[[1, 1], [4, 5], [8, 10]]);
		},
	},
	{
		name: "changed-lines-are-the-diff-from-the-base-with-renames-and-untracked-files",
		run: (m) => within(async (rig) => {
			await commit(rig.repo, { "src/hub.ts": `${SOURCES["src/hub.ts"]}// two\n` }, "hub");
			await git(rig.repo, "mv", "src/other.ts", "src/moved.ts");
			write(rig.repo, { "src/new.ts": "export {};\n", "docs/notes.md": "changed\n" });
			deepStrictEqual([...await m.select.changedLines(rig.repo, rig.base)], [["docs/notes.md", [[1, 1]]], ["src/hub.ts", [[5, 5]]], ["src/moved.ts", [[1, 1]]],
				["src/new.ts", [[1, Number.MAX_SAFE_INTEGER]]], ["src/other.ts", [[0, 1]]]]);
			strictEqual(await m.select.baseCommit(rig.repo, "HEAD~1"), rig.base);
			await git(rig.repo, "update-ref", "refs/remotes/origin/dev", rig.base);
			strictEqual(await m.select.baseCommit(rig.repo, null), rig.base);
		}),
	},
	{
		name: "plan-keeps-names-and-all-as-before",
		run: (m) => within(async (rig) => {
			const lines: string[] = [];
			const plan = (argv: string[]) => m.select.planRun(argv, { root: rig.repo, dir: rig.dir, evidenceDir: rig.evidence, log: (line) => lines.push(line) });
			const named = await plan(["other", "unknown"]);
			deepStrictEqual([named.exit, named.files], [null, ["other.test.ts", "unknown.test.ts"]]);
			const all = await plan(["--all"]);
			deepStrictEqual([all.exit, all.files], [null, NAMES]);
			const none = await plan(["nothing-matches"]);
			deepStrictEqual([none.exit, none.files], [1, []]);
			const listed = await plan(["other", "--list"]);
			deepStrictEqual([listed.exit, listed.files], [0, []]);
			const bad = await plan(["--base"]);
			deepStrictEqual([bad.exit, bad.files], [2, []]);
			deepStrictEqual(lines, [`MUTATION_RUN no test files in ${rig.dir} match nothing-matches`, "MUTATION_SELECTED other.test.ts <- name",
				`MUTATION_RUN --base needs a commit\n${m.select.RUN_USAGE}`]);
			strictEqual(existsSync(rig.evidence), false, "names and --all wrote selection evidence");
		}),
	},
	{
		name: "parses-run-arguments",
		run: (m) => {
			const parse = m.select.parseRunArgs;
			deepStrictEqual(parse([]), { mode: "changed", names: [], base: null, list: false });
			deepStrictEqual(parse(["--base", "abc", "--list"]), { mode: "changed", names: [], base: "abc", list: true });
			deepStrictEqual(parse(["--all"]), { mode: "all", names: [], base: null, list: false });
			deepStrictEqual(parse(["git-guard", "store"]), { mode: "names", names: ["git-guard", "store"], base: null, list: false });
			deepStrictEqual(parse(["--base"]), { error: "--base needs a commit" });
			deepStrictEqual(parse(["--base", "--all"]), { error: "--base needs a commit" });
			deepStrictEqual(parse(["--bogus"]), { error: "unknown option --bogus" });
			deepStrictEqual(parse(["--all", "store"]), { error: "use only one of --all, --base and names" });
			deepStrictEqual(parse(["--all", "--base", "x"]), { error: "use only one of --all, --base and names" });
			deepStrictEqual(parse(["--base", "x", "store"]), { error: "use only one of --all, --base and names" });
			deepStrictEqual(parse(["--all", "--list"]), { error: "--list shows a selection; --all selects every file" });
		},
	},
	{
		// The bug 591 shape: one commit changes the anchor lines that two mutation files watch.
		name: "run-script-lists-the-watchers-of-a-commit-and-fails-on-its-broken-anchors",
		run: (m) => within(async (rig) => {
			await commit(rig.repo, { "src/store.ts": SOURCES["src/store.ts"]!.replace("if (d.kind === \"question\") return null;", "if (d.held || d.kind === \"question\") return null;")
				.replace("if (d.blocked) return null;", "if (d.blocked || d.held) return null;") }, "591 shape");
			const run = await runList(m, rig, ["--list", "--base", "HEAD~1"]);
			strictEqual(run.code, 1, run.out);
			ok(run.out.includes(`MUTATION_SELECT base=${rig.base} changed=1 files=10 selected=5 outside=0 unwatched=5 unknown=1 pathOnly=1`), run.out);
			for (const name of ["allow", "blocked", "maker", "release"]) ok(run.out.includes(`MUTATION_SELECTED ${name}.test.ts <- target src/store.ts\n`), run.out);
			ok(run.out.includes("MUTATION_ANCHORS checked=11 missing=2 asked=10 unread=0\n"), run.out);
			ok(run.out.includes("MUTATION_ANCHOR_MISSING anchor_missing src/store.ts at=test/unit/blocked.guards.ts:2 anchor=\"if (d.kind === \\\"question\\\") return null;\" files=blocked.test.ts\n"), run.out);
			ok(run.out.includes("MUTATION_ANCHOR_MISSING anchor_missing src/store.ts at=test/mutation/release.test.ts:2 anchor=\"if (d.blocked) return null;\" files=release.test.ts\n"), run.out);
			ok(run.out.includes("MUTATION_TARGETS_UNKNOWN count=1 files=unknown.test.ts"), run.out);
			const files = readdirSync(rig.evidence).filter((name) => name.endsWith("-mutation-select.json"));
			strictEqual(files.length, 1, run.out);
			const record = JSON.parse(readFileSync(join(rig.evidence, files[0]!), "utf8"));
			deepStrictEqual([record.base, Object.keys(record.changed), names(record)], [rig.base, ["src/store.ts"], ["allow.test.ts", "blocked.test.ts", "maker.test.ts", "release.test.ts", "unknown.test.ts"]]);
			deepStrictEqual(record.anchors.missing.map(({ names }: { names: string[] }) => names), [["blocked.test.ts"], ["release.test.ts"]]);
			strictEqual(existsSync(join(rig.evidence, "unused.lock")), false, "a list run took the lock");
		}),
	},
	{
		name: "run-script-defaults-to-the-merge-base-with-origin-dev-and-stops-on-a-bad-base",
		run: (m) => within(async (rig) => {
			await git(rig.repo, "update-ref", "refs/remotes/origin/dev", rig.base);
			await commit(rig.repo, { "src/other.ts": "export const other = 2;\n" }, "other");
			const [run, bad, usage] = await Promise.all([runList(m, rig, ["--list"]), runList(m, rig, ["--base", "no-such-commit"]), runList(m, rig, ["--all", "other"])]);
			strictEqual(run.code, 0, run.out);
			ok(run.out.includes(`MUTATION_SELECT base=${rig.base} changed=1 files=10 selected=3`), run.out);
			ok(run.out.includes("MUTATION_SELECTED loose.test.ts <- target src/other.ts\nMUTATION_SELECTED other.test.ts <- target src/other.ts\n"), run.out);
			ok(run.out.includes("MUTATION_ANCHORS checked=11 missing=0 asked=10 unread=0\n"), run.out);
			strictEqual(bad.code, 2, bad.out);
			ok(bad.out.includes("pass --base <commit>, --all or names"), bad.out);
			strictEqual(usage.code, 2, usage.out);
			ok(usage.out.includes("MUTATION_RUN use only one of --all, --base and names"), usage.out);
		}),
	},
	{
		// Bug 752: the reader cannot work out this anchor. The check printed the file's name and passed, also when its target was gone.
		name: "a-file-the-reader-cannot-read-is-asked-itself-and-a-lost-target-fails-the-run-with-and-without-list",
		run: (m) => within(async (rig) => {
			const dir = join(rig.repo, "test/asked"), temps = join(rig.repo, "temps"), marks = join(rig.repo, "marks");
			mkdirSync(temps);
			write(rig.repo, { "test/asked/own-finder.test.ts": OWN_FINDER, "test/asked/replaced.test.ts": REPLACED });
			const env = { ZGW_MUTATION_DIR: dir, ZGW_MUTATION_TMP_BASE: temps, ZGW_MUTATION_COUNT: "99", ASKED_MARKS: marks };
			const found = await runList(m, rig, ["--list", "--base", rig.base], env);
			strictEqual(found.code, 0, found.out);
			ok(found.out.includes("MUTATION_ANCHORS checked=0 missing=0 asked=2 unread=0\n"), found.out);
			ok(found.out.includes("MUTATION_ANCHORS_ASKED own-finder.test.ts=2,replaced.test.ts=2\n"), found.out);
			write(rig.repo, { "src/store.ts": SOURCES["src/store.ts"]!.replace("if (d.blocked) return null;", "if (d.held) return null;") });
			const evidence = (name: string) => join(rig.repo, "records", name);
			const runs = [["--list"], []].map((args) => runList(m, rig, [...args, "--base", rig.base], { ...env, ZGW_MUTATION_EVIDENCE_DIR: evidence(args[0] ?? "run") }));
			for (const lost of await Promise.all(runs)) {
				strictEqual(lost.code, 1, lost.out);
				ok(lost.out.includes("MUTATION_ANCHORS checked=0 missing=0 asked=2 unread=2\n"), lost.out);
				ok(lost.out.includes("MUTATION_ANCHORS_UNREAD own-finder.test.ts <- error: own_finder_lost_its_target ("), lost.out);
				ok(lost.out.includes("MUTATION_ANCHORS_UNREAD replaced.test.ts <- error: mutation_anchor_missing:src/store.ts:\"if (d.blocked)\" ("), lost.out);
				ok(!lost.out.includes("MUTATION_RUN files="), lost.out);
			}
			write(rig.repo, { "src/store.ts": `${SOURCES["src/store.ts"]}// if (d.blocked)\n` });
			const usual = Bun.spawn([BUN, "test", join(dir, "own-finder.test.ts")], { cwd: rig.repo, stdin: "ignore", stdout: "ignore", stderr: "ignore", env: { ...process.env, ASKED_MARKS: `${marks}-usual` } });
			const twice = await runList(m, rig, ["--list", "--base", rig.base], { ...env, ZGW_MUTATION_EVIDENCE_DIR: evidence("twice") });
			strictEqual(twice.code, 1, twice.out);
			ok(twice.out.includes("MUTATION_ANCHORS_UNREAD replaced.test.ts <- error: mutation_anchor_not_unique:src/store.ts:\"if (d.blocked)\" ("), twice.out);
			strictEqual(existsSync(marks), false, "a file went on past the stop");
			deepStrictEqual([await usual.exited, existsSync(`${marks}-usual`)], [0, true], "an ordinary run of the file stopped at its sample");
			deepStrictEqual(readdirSync(temps), [], "a temp folder of an asked file is left");
			const records = [rig.evidence, evidence("--list")].map((folder) => JSON.parse(readFileSync(join(folder, readdirSync(folder)[0]!), "utf8")).anchors);
			deepStrictEqual(records[0].asked.map(({ name, candidates }: { name: string; candidates: number }) => [name, candidates]), [["own-finder.test.ts", 2], ["replaced.test.ts", 2]]);
			deepStrictEqual([records[0].unread, records[1].unread.map(({ name }: { name: string }) => name)], [[], ["own-finder.test.ts", "replaced.test.ts"]]);
		}),
	},
	{
		// Bug 752: the shape of private-git-scope.test.ts. The regions of the guards module it imports were read, so its own list of texts was not looked at.
		name: "a-file-with-its-own-texts-is-asked-also-when-it-imports-a-module-with-readable-regions",
		run: (m) => within(async (rig) => {
			write(rig.repo, { "test/borrowed/borrowed.test.ts": BORROWED, "src/store.ts": SOURCES["src/store.ts"]!.replace("if (d.blocked) return null;", "if (d.held) return null;") });
			const printed: string[] = [];
			const plan = await m.select.planRun(["--list", "--base", rig.base], { root: rig.repo, dir: join(rig.repo, "test/borrowed"), evidenceDir: rig.evidence, log: (line) => printed.push(line) });
			strictEqual(plan.exit, 1, printed.join("\n"));
			deepStrictEqual(printed.filter((line) => /^MUTATION_ANCHOR(?:S checked|S_UNREAD|_MISSING)/.test(line)), ["MUTATION_ANCHORS checked=1 missing=0 asked=1 unread=1",
				"MUTATION_ANCHORS_UNREAD borrowed.test.ts <- error: borrowed_lost_its_target (it makes its mutants itself)"]);
		}),
	},
	{
		// Bug 752: the shape of document-package.test.ts. Its regions for the shared mutator can be read, and a second test looks for texts of its own.
		name: "a-file-that-names-texts-of-its-own-beside-the-shared-mutator-is-asked-too",
		run: (m) => within(async (rig) => {
			const shared = "enumerateMutants([{ file: \"src/hub.ts\", anchor: \"return title;\", lines: 1 }]);\n";
			write(rig.repo, {
				"test/both/answers.test.ts": `import { readFileSync } from "node:fs";\nimport { answerAnchors, enumerateMutants } from "../fixtures/mutation.ts";\nif (!readFileSync("src/store.ts", "utf8").includes("if (d.gone)")) throw new Error("both_lost_its_text");\nanswerAnchors(1);\n${shared}`,
				"test/both/names.test.ts": `import { join } from "node:path";\nimport { enumerateMutants, requireTargets } from "../fixtures/mutation.ts";\nrequireTargets([{ file: join(import.meta.dir, "../../src/store.ts"), before: "if (d.blocked)" }]);\n${shared}`,
			});
			const printed: string[] = [];
			const plan = await m.select.planRun(["--list", "--base", rig.base], { root: rig.repo, dir: join(rig.repo, "test/both"), evidenceDir: rig.evidence, log: (line) => printed.push(line) });
			strictEqual(plan.exit, 1, printed.join("\n"));
			deepStrictEqual(printed.filter((line) => /^MUTATION_ANCHOR(?:S checked|S_UNREAD|_MISSING)/.test(line)), ["MUTATION_ANCHORS checked=2 missing=0 asked=2 unread=1",
				"MUTATION_ANCHORS_UNREAD answers.test.ts <- error: both_lost_its_text (it also looks for texts of its own)"]);
		}),
	},
	{
		name: "a-file-that-gives-no-answer-or-no-candidate-is-an-error-and-one-that-never-ends-is-killed-at-the-limit",
		run: (m) => within(async (rig) => {
			const silent = join(rig.repo, "test/silent"), spin = join(rig.repo, "test/spin");
			write(rig.repo, {
				"test/silent/a-none.test.ts": "import { sampleMutants } from \"../fixtures/mutation.ts\";\nsampleMutants([], 1, 1);\n",
				"test/silent/b-quiet.test.ts": "import { test } from \"bun:test\";\ntest(\"passes\", () => {});\n",
				"test/silent/c-crash.test.ts": "process.exit(3);\n",
				"test/spin/spin.test.ts": "for (;;);\n",
			});
			const list = (dir: string, env: Readonly<Record<string, string>>) => runList(m, rig, ["--list", "--base", rig.base], { ZGW_MUTATION_DIR: dir, ZGW_MUTATION_EVIDENCE_DIR: `${dir}-evidence`, ...env });
			// It can never answer, so the short limit decides nothing but how long the guard takes.
			const [run, ended] = await Promise.all([list(silent, {}), list(spin, { ZGW_MUTATION_ANCHOR_S: "0.2" })]);
			strictEqual(run.code, 1, run.out);
			deepStrictEqual(run.out.split("\n").filter((line) => line.startsWith("MUTATION_ANCHORS_UNREAD")), [
				"MUTATION_ANCHORS_UNREAD a-none.test.ts <- it found no candidate (no anchor)",
				"MUTATION_ANCHORS_UNREAD b-quiet.test.ts <- it ended with exit 0 before it named its candidates (no anchor)",
				"MUTATION_ANCHORS_UNREAD c-crash.test.ts <- it ended with exit 3 before it named its candidates (no anchor)",
			]);
			strictEqual(ended.code, 1, ended.out);
			ok(ended.out.includes("MUTATION_ANCHORS_UNREAD spin.test.ts <- no answer in 0.2 s (no anchor)\n"), ended.out);
			const left = (await new Response(Bun.spawn(["/bin/ps", "-axo", "command="], { stdout: "pipe" }).stdout).text()).split("\n").filter((line) => line.includes(join(spin, "spin.test.ts")));
			deepStrictEqual(left, []);
		}),
	},
];
