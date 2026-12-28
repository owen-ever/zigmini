import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import * as gitGuard from "./git-guard.guards.ts";

// Bug 832: the internal host rule took a property of the code (a name, a dot and "local") for a server name. These guards hold
// both sides: a name in code passes, and the same shape in every text of a file is still found. They take the modules as
// parameters, so the mutation run executes them against a mutated copy of src/. The names are built at run time, because this
// file would otherwise hold what the check finds.

export interface Modules {
	readonly ps: typeof import("../../src/security/repo-scan.ts");
	readonly pieces: typeof import("../../src/security/code-pieces.ts");
}
type MutatedModules = Modules & Pick<gitGuard.Modules, "guard">;

const L = ["lo", "cal"].join("");
const LAN = ["la", "n"].join("");
const INTERNAL = ["inter", "nal"].join("");
/** A property in code. */
const PROP = `after.${L}`;
/** A server name. */
const SRV = `srv.${L}`;
const NONE = { hashes: new Set<string>(), terms: [] };

const hosts = (ps: Modules["ps"], file: string, text: string, clean?: Set<string>): string[] =>
	ps.scanBytes(file, new TextEncoder().encode(text), NONE, clean).filter((hit) => hit.rule === "internal-host").map((hit) => hit.value);

/** The case for a failure message: evidence files keep the messages, and the check reads those files. */
const label = (file: string, text: string): string => `${file}: ${[L, INTERNAL, LAN].reduce((shown, word) => shown.replaceAll(`.${word}`, ".<end>"), text)}`;

/** Code of a real language in which the shape is a property, a module or a type. */
const CODE: readonly (readonly [file: string, text: string])[] = [
	["a.ts", `if (${PROP} !== before.${L}) stop();`],
	["a.ts", `const open = Object.values(all).flat().filter((i) => i && !i.${INTERNAL});`],
	["a.ts", `interface A { b: ns.${L} }\nlet x: ns.${L};`],
	// The parser reports several errors at once for these.
	["a.ts", `interface A { f(b: ns.${L} & c): void; [ns.${L}](): void }`],
	["a.ts", `let f: (a: (b: ns.${L} | null, c: D<e>) => void) => void;`],
	["a.ts", `const x = \`a \${b.map((c) => \`\${c.${L}}\`)} z\`;`],
	["a.ts", `const q = "it's"; const re = /["']/; const x = ${PROP};`],
	["a.mts", `export const x = ${PROP};`],
	["a.cts", `export const x = ${PROP};`],
	["a.js", `const at = moment.${L}();`],
	["a.cjs", `if (a) return;\nmodule.exports = ${PROP};`],
	["a.mjs", `#!/usr/bin/env bun\nconst x = ${PROP};`],
	["a.jsx", `const x = <a b={${PROP}}>{${PROP}}</a>;`],
	["src/View.TSX", `const x = <p>don't {${PROP}}</p>;`],
	["a.py", `import threading\nstore = threading.${L}()\n`],
	["a.py", `from werkzeug.${L} import LocalProxy\n`],
	["a.py", `"""It's a "note"."""\nx = 'a' + "b"  # it's\ny = ${PROP}\n`],
	["a.py", `x = f"{{ {a['}']} {b:{w}.2f} {c:'>10} {{"\ny = ${PROP}\nz = "}"\n`],
	["a.py", `x = f"{a("}")}"\ny = ${PROP}\n`],
	["a.pyi", `x: ns.${L}\n`],
	["pack.zip!src/a.ts", `const x = ${PROP};`],
];

/** The shape in a text of a code file: a string, a comment, a regular expression, JSX. */
const TEXT: readonly (readonly [file: string, text: string])[] = [
	["a.ts", `const x = "${SRV}";`],
	["a.ts", `const x = 'http://${SRV}:8080/a';`],
	["a.ts", `const x = \`http://${SRV}/\${a}\`;`],
	["a.ts", `const x = \`a \${b.map((c) => \`${SRV} \${c}\`)} z\`;`],
	["a.ts", `import x from "http://${SRV}/x.js";`],
	["a.ts", `type A = \`${SRV}/\${string}\`;`],
	["a.ts", `a(); // ${SRV}`],
	["a.ts", `/* a\n * ${SRV}\n */`],
	["a.ts", `function f(s) { return /["'] ${SRV}/.test(s); }`],
	["a.ts", `const x = {a: 1}\n/ 2; const y = "${SRV}";`],
	["a.js", `const x = { "${SRV}": 1 };`],
	["a.js", `const x = () => { return <p>Open ${SRV} now</p>; };`],
	["a.jsx", `const x = <a href="http://${SRV}">x</a>;`],
	["a.tsx", `const x = <a>don't ${SRV} {b}</a>;`],
	["a.mjs", `#!/usr/bin/env ${SRV}\na();`],
	["a.py", `x = "${SRV}"\n`],
	["a.py", `x = r'\\' + '${SRV}'\n`],
	["a.py", `"""a\n${SRV}\n"""\n`],
	["a.py", `x = 1  # ${SRV}\n`],
	["a.py", `x = f"http://${SRV}/{a}"\n`],
	["a.py", `x = f"{a('${SRV}')}"\n`],
	["a.py", `x = f"{a("${SRV}")}"\n`],
	["a.py", `x = t"{a("${SRV}")}"\n`],
	["a.py", `x = f"""{\na # it's {\n}"""\ny = '${SRV}'\n`],
	["a.py", `x = f"{'{'}"\ny = "${SRV}"\nz = "}"\n`],
	["a.py", `x = f"{a[':']}{'{'}"\ny = "${SRV}"\nz = "}"\n`],
	["a.py", `x = f"{a:{'<'}{b}}"\ny = "${SRV}"\nz = "}"\n`],
];

/** A file that is no code this check can read: its whole text counts, as before. */
const WHOLE: readonly (readonly [file: string, text: string])[] = [
	["a.yaml", `host: ${SRV}\n`],
	["a.json", `{"host": "${SRV}"}`],
	["a.sh", `ssh ${SRV}\n`],
	["notes.md", `Open ${SRV} (the server).\n`],
	["hosts", `${SRV}\n`],
	["a.constructor", `x = ${SRV}\n`],
	["commit 0123", `docs: open ${SRV}`],
	["a.kt", `val x = ${SRV}\n`],
	["a.ts", `const x = ${SRV};\n}}}`],
	["a.js", `Open ${SRV} now, please\n`],
	["a.py", `x = "abc\ny = ${SRV}\n`],
	["a.py", `x = """abc\ny = ${SRV}\n`],
	["a.py", `x = f"{a\ny = ${SRV}\n`],
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug-832-a-property-in-code-is-no-server-name", run: ({ ps }) => {
		for (const [file, text] of CODE) deepStrictEqual(hosts(ps, file, text), [], label(file, text));
	} },
	{ name: "bug-832-a-server-name-in-a-text-of-a-code-file-is-found", run: ({ ps }) => {
		for (const [file, text] of TEXT) deepStrictEqual(hosts(ps, file, text), [SRV], label(file, text));
	} },
	{ name: "bug-832-a-file-that-is-no-readable-code-is-checked-whole", run: ({ ps }) => {
		for (const [file, text] of WHOLE) deepStrictEqual(hosts(ps, file, text), [SRV], label(file, text));
	} },
	{ name: "bug-832-the-finding-that-stays-keeps-its-own-place", run: ({ ps }) => {
		const line = `const x = ${PROP} + "${PROP}" + ${PROP};`;
		const found = ps.scanBytes("a.ts", new TextEncoder().encode(`// one\n${line}\n`), NONE);
		deepStrictEqual(found.map(({ rule, value, line: at }) => [rule, value, at]), [["internal-host", PROP, 2]]);
		const start = "// one\n".length + line.indexOf(`"${PROP}"`) + 1;
		deepStrictEqual(found[0]!.occurrences, [{ start, end: start + PROP.length, token: PROP }]);
	} },
	{ name: "bug-832-the-other-rules-still-read-the-code-of-a-file", run: ({ ps }) => {
		const address = [10, 9, 8, 7].join("."), mac = ["02", "00", "5e", "00", "53", "01"].join(":");
		const code = new TextEncoder().encode(`const x = ${PROP}; // ${address} ${mac}\nconst y = settings.${LAN};\n`);
		deepStrictEqual(ps.scanBytes("a.ts", code, NONE).map((hit) => [hit.rule, hit.value]), [["mac-address", mac], ["ipv4", address]]);
		deepStrictEqual(ps.scanBytes("a.ts", code, { hashes: new Set(), terms: [PROP] }).map((hit) => hit.rule), ["private-list", "mac-address", "ipv4"]);
	} },
	// Bug 770 remembers the clean lines of the versions of one file. A line with such a name is clean only in its place.
	{ name: "bug-832-a-line-that-was-code-is-checked-again-in-the-next-version", run: ({ ps }) => {
		const clean = new Set<string>();
		deepStrictEqual(hosts(ps, "a.ts", `x(\n${PROP}\n);\nplain();`, clean), []);
		strictEqual(clean.has(PROP), false);
		strictEqual(clean.has("plain();"), true);
		deepStrictEqual(hosts(ps, "a.ts", `x(\`\n${PROP}\n\`);\nplain();`, clean), [PROP]);
	} },
	{ name: "bug-832-code-starts-right-after-a-string-and-ends-right-before-one", run: ({ pieces }) => {
		const reader = pieces.codeReader("a.py", "'a'b.c'd'");
		deepStrictEqual([0, 2, 3, 5, 6, 8].map((at) => reader(at, at + 1)), [false, false, true, true, false, false]);
	} },
	{ name: "bug-832-an-f-string-hole-ends-at-its-own-brace", run: ({ pieces }) => {
		const read = (code: string) => pieces.cellPieces(code, "py").map(({ text, holes, closed }) => ({ text: text.replaceAll(pieces.PLACEHOLDER, "<hole>"), holes: holes.map(([from, to]) => code.slice(from, to)), closed }));
		deepStrictEqual(read(`f"a{b:>{w}}c{d['}']}{e['x:y']!r}"`), [{ text: "a<hole>c<hole><hole>", holes: ["b:>{w}", "d['}']", "e['x:y']!r"], closed: true }]);
		deepStrictEqual(read(`t"{a[1:2]:.2f}b`), [{ text: "<hole>b", holes: ["a[1:2]:.2f"], closed: false }]);
	} },
	// The guard stops a check without progress after 60 seconds, so one file may not be parsed for every name without an end.
	{ name: "bug-832-past-the-parse-limit-a-name-counts-as-text", run: ({ pieces }) => {
		const text = `x(${PROP}, ${PROP});`, first = text.indexOf(PROP), second = text.lastIndexOf(PROP);
		const reader = pieces.codeReader("a.ts", text, text.length);
		strictEqual(reader(first, first + PROP.length), true);
		strictEqual(reader(second, second + PROP.length), false);
	} },
];

/** The git guard reads an eval cell with the same pieces, so its cells run against each mutant too (mutation run only). */
export const CELL_GUARDS: readonly Guard<MutatedModules>[] = (gitGuard.GUARDS as readonly Guard<Pick<gitGuard.Modules, "guard">>[]).filter(({ name }) => /^(?:bug-397-|bug-828-eval-|eval-)/.test(name));

const FILE = "src/security/code-pieces.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export function codeReader(" },
	{ file: FILE, anchor: "export function unescaped(" },
	// Its strings hold braces, so its span is given.
	{ file: FILE, anchor: "export function cellPieces(", lines: 87 },
	{ file: "src/security/repo-scan.ts", anchor: "if (occurrences === null) return [];", lines: 1 },
	{ file: "src/security/repo-scan.ts", anchor: "if (rule.id === \"internal-host\" && inCode(", lines: 1 },
	{ file: "src/security/repo-scan.ts", anchor: "let judged = false;", lines: 6 },
];

export const load = async (src: string): Promise<MutatedModules> => ({
	ps: await import(join(src, "security/repo-scan.ts")),
	pieces: await import(join(src, "security/code-pieces.ts")),
	guard: await import(join(src, "security/git-guard.ts")),
});
