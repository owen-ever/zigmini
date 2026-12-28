// Bug 832: codeReader against the real parsers (TypeScript 6 and Python's tokenize), and the whole check before and after the fix.
// usage: bun corpus.ts <tree after> <tree before> <python stdlib> [<files per corpus>]. It prints counts and places, never a found value.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
const [after, before, stdlib, limit] = process.argv.slice(2) as [string, string, string, string | undefined];
const ts = require(join(after, "node_modules/typescript-tsserver")) as any;
const { codeReader } = await import(join(after, "src/security/code-pieces.ts"));
const scans = await Promise.all([before, after].map((root) => import(join(root, "src/security/repo-scan.ts"))));
const list = (dir: string, names: string) => [...new Bun.Glob(names).scanSync({ cwd: dir, onlyFiles: true })].map((file) => join(dir, file));
const tracked = execFileSync("git", ["-C", after, "ls-files", "-z"], { maxBuffer: 2 ** 28 }).toString().split("\0").filter((f) => /\.(?:[cm]?[jt]s|[jt]sx|pyi?)$/.test(f)).map((f) => join(after, f));
const corpora: Record<string, string[]> = { repository: tracked, packages: list(join(after, "node_modules"), "**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}"), "python stdlib": list(stdlib, "**/*.{py,pyi}").filter((f) => !f.includes("/site-packages/")) };
const NAME = /(?<![\w.$-])[A-Za-z]\w*\.[A-Za-z]\w*/g;
const TEXT = new Set([ts.SyntaxKind.StringLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral, ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail,
	ts.SyntaxKind.RegularExpressionLiteral, ts.SyntaxKind.JsxText, ts.SyntaxKind.JsxTextAllWhiteSpaces]);
/** Whether TypeScript has the place in a string, a template text, a regular expression, JSX text or a comment. */
function isText(source: any, at: number): boolean {
	for (let node = source; ;) {
		const next = node.getChildren(source).find((child: any) => (child.kind < ts.SyntaxKind.FirstJSDocNode || child.kind > ts.SyntaxKind.LastJSDocNode) && child.getStart(source, false) <= at && at < child.end);
		// The flags of a regular expression are no text: the i of /x/i.exec(y) is the start of a call.
		if (next === undefined && node.kind === ts.SyntaxKind.RegularExpressionLiteral) return at <= node.getStart(source) + node.getText(source).lastIndexOf("/");
		if (next === undefined) return node.getChildCount(source) > 0 || TEXT.has(node.kind);
		node = next;
	}
}
const spread = <T>(all: readonly T[], count: number) => all.length <= count ? all : Array.from({ length: count }, (_, i) => all[Math.floor(i * all.length / count)]!);
const short = (file: string) => file.startsWith(after) ? relative(after, file) : relative(stdlib, file);
const pythonFiles = Object.values(corpora).flat().filter((f) => /\.pyi?$/.test(f));
const python = new Map(execFileSync("python3", ["-I", join(import.meta.dir, "corpus.py")], { input: pythonFiles.join("\n"), maxBuffer: 2 ** 30 }).toString().trim().split("\n").map((line) => JSON.parse(line)).map((row) => [row.path, row]));
const NONE = { hashes: new Set(), terms: [] };
for (const [name, all] of Object.entries(corpora)) {
	const files = limit === undefined ? all : spread(all, Number(limit));
	const n = { files: 0, noOracle: 0, wholeText: 0, code: 0, text: 0, textTakenForCode: 0, codeTakenForText: 0 }, places: string[] = [];
	const found = { before: 0, after: 0, hostBefore: 0, hostAfter: 0, gone: 0, goneButText: 0, added: 0, goneOtherRule: 0 };
	const started = performance.now(); let msBefore = 0, msAfter = 0;
	for (const file of files) {
		const bytes = readFileSync(file), body = new TextDecoder().decode(bytes);
		n.files++;
		let ranges: [number, number, boolean][] = [], known = true, textAt = (_: number): boolean | undefined => undefined;
		if (/\.pyi?$/.test(file)) {
			const row = python.get(file);
			if (row.skip) known = false; else { ranges = row.ranges; textAt = (at) => ranges.find(([a, b]) => a <= at && at < b)?.[2]; }
		} else {
			const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JSX;
			const source = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true, kind);
			if (source.parseDiagnostics.length > 0) known = false;
			else { textAt = (at) => isText(source, at); ranges = spread([...body.matchAll(NAME)], 40).map((m) => [m.index, m.index + m[0].length, isText(source, m.index)]); }
		}
		if (!known) n.noOracle++;
		const read = codeReader(file, body), codes = ranges.filter(([, , text]) => !text), texts = ranges.filter(([, , text]) => text);
		const judgedCode = spread(codes, 8).filter(([a, b]) => read(a, b)).length, askedCode = Math.min(8, codes.length);
		if (askedCode > 0 && judgedCode === 0) n.wholeText++;
		n.code += askedCode; n.codeTakenForText += askedCode - judgedCode;
		for (const [a, b] of spread(texts, 8)) { n.text++; if (read(a, b)) { n.textTakenForCode++; places.push(`${short(file)}:${body.slice(0, a).split("\n").length}`); } }
		let t = performance.now(); const old = scans[0]!.scanBytes("x/" + file.split("/").at(-1), bytes, NONE); msBefore += performance.now() - t;
		t = performance.now(); const now = scans[1]!.scanBytes("x/" + file.split("/").at(-1), bytes, NONE); msAfter += performance.now() - t;
		const key = (hit: any) => JSON.stringify([hit.rule, hit.value, hit.line, hit.occurrences]);
		const left = new Map<string, number>(); for (const hit of now) left.set(key(hit), (left.get(key(hit)) ?? 0) + 1);
		found.before += old.length; found.after += now.length;
		found.hostBefore += old.filter((h: any) => h.rule === "internal-host").length; found.hostAfter += now.filter((h: any) => h.rule === "internal-host").length;
		for (const hit of old) {
			const count = left.get(key(hit)) ?? 0;
			if (count > 0) { left.set(key(hit), count - 1); continue; }
			found.gone++;
			if (hit.rule !== "internal-host") found.goneOtherRule++;
			if (textAt(hit.occurrences[0].start) !== false) { found.goneButText++; places.push(`gone ${short(file)}:${hit.line}`); }
		}
		found.added += [...left.values()].reduce((a, b) => a + b, 0);
	}
	console.log(JSON.stringify({ corpus: name, reader: n, findings: found, scanMs: { before: Math.round(msBefore), after: Math.round(msAfter) }, seconds: Math.round((performance.now() - started) / 1000), places: places.slice(0, 20) }));
}
