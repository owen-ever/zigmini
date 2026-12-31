/**
 * Mutation file selection and anchor check for `bun run test:mutation` (work 85c771dd, operator decision 2026-12-11).
 *
 * Why: bug 599. The bug 591 branch ran one mutation file by name. Three other files watched the lines 591 changed, lost
 * their anchor lines, and nothing failed before the dev merge. So with no argument the runner now picks every mutation
 * file that watches a file changed since a base commit, and first checks, without making mutants, that every mutation
 * file still finds its anchor lines.
 *
 * A mutation file's targets are read from the source of the file and of the test modules it imports; no test code runs.
 * 1. Region objects: object literals with a `file` property, the form test/fixtures/mutation.ts and the custom runners
 *    use (`{ file: "src/x.ts", anchor: "..." }`). The value may be a constant expression: strings, templates, constants
 *    (also imported ones), members, join()/resolve(), import.meta.dir, JSON read with readFileSync and calls of arrow
 *    functions whose body is one such expression (`patchFile("senpi", NAME)`). A parameter without an argument has its default
 *    (`(anchor, file = API) => ({ file, anchor })`). An object
 *    with an anchor whose file this reader cannot work out makes the targets unknown; an object without an anchor and
 *    without a readable repository file is test data, not a region.
 * 2. Only when there is no region object: the repository files the modules name with such an expression
 *    (`const file = "test/fixtures/x.ts"`, `join(import.meta.dir, "../fixtures/x.ts")`).
 * A file with unknown targets is always selected and listed. The anchor check covers every region object with a readable
 * anchor: the file must exist and contain the anchor on one line, as test/fixtures/mutation.ts finds it (anywhere when the
 * anchor spans lines).
 *
 * Bug 752: a file this reader cannot read completely used to be printed and passed. It is now asked itself (askAnchors): it runs in
 * a child process that finds its targets with its own code and stops before any mutant or control. So there is no second list of
 * its anchors that could drift, and a file that does not name at least one candidate fails the run. A file that does not make its
 * mutants with the shared enumerateMutants is always asked: its closure may hold the regions of a guards module, which say nothing
 * about the texts it looks for itself. One that does both names its own texts with requireTargets or answerAnchors and is asked too.
 *
 * Bug 778: calls and default parameters used to be unreadable, so 64 engine source files and accounts-api were unknown and ran for
 * every change. An engine source file watches the patch files its regions name, and any change of a patch counts, because a patch is
 * applied as one text. It replays the series only up to its own patch, so later patches are no targets. What this reader cannot tell
 * for certain stays unknown: a function with a block body, a rest or pattern parameter, a spread argument, a maker other modules can call.
 *
 * Work 619b0ff8 (operator decision, 2026-12-23: only the mutation tests that watch the changed part): a file whose regions
 * this reader can place on lines is selected only when a changed line is inside one of them. That needs a file that makes its
 * mutants with enumerateMutants of test/fixtures/mutation.ts, and region objects with nothing but `file`, `anchor` and
 * `lines`. Any other region counts as its whole file, so a file is left out only when its lines are certain. A file is also
 * selected when it or a test module it imports itself changed; test/fixtures/ is shared by most mutation files and counts
 * only as a target.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, relative, resolve } from "node:path";
import { tildeHome } from "../src/security/terms.ts";
import { ANCHORS_FOUND, ANCHORS_ONLY, killGroup, killTree, region, supervised } from "../test/fixtures/mutation.ts";
import { bunPath, reapTree, removeTemp } from "../test/fixtures/mutation-safe.ts";
import { withoutProductionInstall } from "../test/fixtures/production-env.ts";

interface Token {
	readonly kind: "string" | "template" | "name" | "number" | "punct";
	readonly text: string;
	readonly line: number;
	readonly quasis?: readonly string[];
	readonly exprs?: readonly (readonly Token[])[];
}

type Value = string | number | boolean | null | readonly Value[] | { readonly [key: string]: Value };

const REGEX_AFTER_NAME = new Set(["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "instanceof", "yield", "await"]);
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", "0": "\0" };

/** A `/` starts a regex literal unless it follows a value (a name, number, string, `)` or `]`). */
function regexAllowed(previous: Token | undefined): boolean {
	if (previous === undefined) return true;
	if (previous.kind === "punct") return previous.text !== ")" && previous.text !== "]";
	return previous.kind === "name" && REGEX_AFTER_NAME.has(previous.text);
}

/** A rough JavaScript/TypeScript tokenizer: it tells strings, templates, comments and regex literals from code. */
export function tokenize(source: string): Token[] {
	let at = 0;
	let line = 1;
	const advance = (count: number) => {
		for (let i = 0; i < count; i++) if (source[at + i] === "\n") line++;
		at += count;
	};
	const escape = (): string => {
		const next = source[at + 1] ?? "";
		if (next === "x") {
			const value = String.fromCharCode(parseInt(source.slice(at + 2, at + 4), 16));
			advance(4);
			return value;
		}
		if (next === "u") {
			const braced = source[at + 2] === "{";
			const end = !braced ? at + 6 : source.includes("}", at) ? source.indexOf("}", at) : source.length;
			const value = String.fromCodePoint(parseInt(source.slice(at + (braced ? 3 : 2), end), 16));
			advance(end - at + (braced ? 1 : 0));
			return value;
		}
		advance(2);
		return next === "\n" ? "" : ESCAPES[next] ?? next;
	};
	const scan = (until: string | null): Token[] => {
		const tokens: Token[] = [];
		let depth = 0;
		while (at < source.length) {
			const ch = source[at]!;
			const start = line;
			if (until !== null && ch === until && depth === 0) {
				advance(1);
				return tokens;
			}
			if (/\s/.test(ch)) {
				advance(1);
			} else if (ch === "/" && source[at + 1] === "/") {
				const end = source.indexOf("\n", at);
				advance((end < 0 ? source.length : end) - at);
			} else if (ch === "/" && source[at + 1] === "*") {
				const end = source.indexOf("*/", at + 2);
				advance((end < 0 ? source.length : end + 2) - at);
			} else if (ch === "\"" || ch === "'") {
				let value = "";
				advance(1);
				while (at < source.length && source[at] !== ch) {
					if (source[at] === "\\") value += escape();
					else {
						value += source[at];
						advance(1);
					}
				}
				advance(1);
				tokens.push({ kind: "string", text: value, line: start });
			} else if (ch === "`") {
				const quasis: string[] = [];
				const exprs: Token[][] = [];
				let value = "";
				advance(1);
				while (at < source.length && source[at] !== "`") {
					if (source[at] === "\\") value += escape();
					else if (source[at] === "$" && source[at + 1] === "{") {
						advance(2);
						quasis.push(value);
						value = "";
						exprs.push(scan("}"));
					} else {
						value += source[at];
						advance(1);
					}
				}
				advance(1);
				quasis.push(value);
				tokens.push({ kind: "template", text: quasis.join("${}"), line: start, quasis, exprs });
			} else if (ch === "/" && regexAllowed(tokens.at(-1))) {
				let inClass = false;
				advance(1);
				while (at < source.length && source[at] !== "\n" && (inClass || source[at] !== "/")) {
					if (source[at] === "\\") advance(1);
					else if (source[at] === "[") inClass = true;
					else if (source[at] === "]") inClass = false;
					advance(1);
				}
				advance(1);
				while (/[a-z]/.test(source[at] ?? "")) advance(1);
				tokens.push({ kind: "punct", text: "regex", line: start });
			} else if (/[\w$]/.test(ch) || ch.charCodeAt(0) > 127) {
				let end = at;
				while (end < source.length && (/[\w$]/.test(source[end]!) || source.charCodeAt(end) > 127)) end++;
				const text = source.slice(at, end);
				advance(end - at);
				tokens.push({ kind: /^\d/.test(text) ? "number" : "name", text, line: start });
			} else {
				if (ch === "{" || ch === "(" || ch === "[") depth++;
				else if (ch === "}" || ch === ")" || ch === "]") depth--;
				advance(1);
				tokens.push({ kind: "punct", text: ch, line: start });
			}
		}
		return tokens;
	};
	return scan(null);
}

const OPEN = new Set(["{", "(", "["]);
const CLOSE = new Set(["}", ")", "]"]);
const TYPE_NAMES = new Set(["string", "number", "boolean", "unknown", "any", "never", "object", "undefined", "null", "void"]);
const STATEMENT_START = new Set(["const", "let", "var", "function", "export", "import", "class", "type", "interface", "if", "for", "while", "return", "test", "describe", "async", "await"]);
const isPunct = (token: Token | undefined, text: string): boolean => token?.kind === "punct" && token.text === text;

function splitTop(tokens: readonly Token[], separator: string): Token[][] {
	const parts: Token[][] = [[]];
	let depth = 0;
	for (const token of tokens) {
		if (token.kind === "punct" && OPEN.has(token.text)) depth++;
		else if (token.kind === "punct" && CLOSE.has(token.text)) depth--;
		if (depth === 0 && isPunct(token, separator)) parts.push([]);
		else parts.at(-1)!.push(token);
	}
	return parts;
}

function closing(tokens: readonly Token[], open: number): number {
	let depth = 0;
	for (let i = open; i < tokens.length; i++) {
		const token = tokens[i]!;
		if (token.kind !== "punct") continue;
		if (OPEN.has(token.text)) depth++;
		else if (CLOSE.has(token.text) && --depth === 0) return i;
	}
	return tokens.length - 1;
}

function topLevelIndex(tokens: readonly Token[], test: (token: Token, index: number) => boolean): number {
	let depth = 0;
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i]!;
		if (depth === 0 && test(token, i)) return i;
		if (token.kind === "punct" && OPEN.has(token.text)) depth++;
		else if (token.kind === "punct" && CLOSE.has(token.text)) depth--;
	}
	return -1;
}

interface RegionObject {
	readonly line: number;
	readonly file?: readonly Token[];
	readonly anchor?: readonly Token[];
	readonly lines?: readonly Token[];
	/** The object has only the properties of a MutationRegion (REGION_KEYS). */
	readonly plain: boolean;
	/** `["a", "b"].map((name) => ({ ... }))`: the object is made once for each item, with `name` bound to it. */
	readonly each?: { readonly name: string; readonly list: readonly Token[] };
	/** `const rule = (file: string, anchor: string) => ({ file, anchor })`: the object is made by each call of `rule`. */
	readonly maker?: { readonly name: string; readonly params: readonly Parameter[] };
}

interface Parameter {
	readonly name: string;
	readonly byDefault?: readonly Token[];
}

interface ModuleInfo {
	readonly path: string;
	readonly tokens: readonly Token[];
	/** `tokens` and the tokens of every template `${}` in them, each as its own sequence. */
	readonly sequences: readonly (readonly Token[])[];
	readonly consts: ReadonlyMap<string, readonly Token[]>;
	readonly imports: ReadonlyMap<string, { readonly from: string; readonly name: string }>;
	readonly specifiers: readonly string[];
	readonly objects: readonly RegionObject[];
}

function opening(tokens: readonly Token[], close: number): number {
	let depth = 0;
	for (let i = close; i >= 0; i--) {
		const token = tokens[i]!;
		if (token.kind !== "punct") continue;
		if (CLOSE.has(token.text)) depth++;
		else if (OPEN.has(token.text) && --depth === 0) return i;
	}
	return -1;
}

/** The `[...].map((name) => ({` that makes the object opened at `brace`, if any. */
function mapOver(tokens: readonly Token[], brace: number): RegionObject["each"] {
	let at = brace - 1;
	if (isPunct(tokens[at], "(")) at--;
	if (!isPunct(tokens[at], ">") || !isPunct(tokens[at - 1], "=")) return undefined;
	at -= 2;
	const name = tokens[at - 1];
	if (!isPunct(tokens[at], ")")) return undefined;
	at -= 3;
	if (name?.kind !== "name" || !isPunct(tokens[at], "(") || tokens[at - 1]?.text !== "map" || !isPunct(tokens[at - 2], ".") || !isPunct(tokens[at - 3], "]")) return undefined;
	const open = opening(tokens, at - 3);
	return open < 0 ? undefined : { name: name.text, list: tokens.slice(open, at - 2) };
}

/** The `=` that gives a declared name or a parameter its value, or -1. */
const assignment = (tokens: readonly Token[]): number => topLevelIndex(tokens, (token, i) => isPunct(token, "=") && !isPunct(tokens[i + 1], ">"));

/**
 * The parameters between the parentheses of a function, or null when this reader cannot tell which argument each one gets: a
 * pattern, a rest parameter, or a `<`, whose type arguments may hold commas.
 */
function parameters(tokens: readonly Token[]): Parameter[] | null {
	const parts = splitTop(tokens, ",").filter((part) => part.length > 0);
	if (tokens.some((token) => isPunct(token, "<")) || !parts.every(([name]) => name!.kind === "name")) return null;
	return parts.map((part) => {
		const equals = assignment(part);
		return { name: part[0]!.text, byDefault: equals === -1 ? undefined : part.slice(equals + 1) };
	});
}

/** The function `(repo, name = NAME): string => <expression>`, or null for any other value. */
function arrowFunction(tokens: readonly Token[]): { readonly params: readonly Parameter[]; readonly body: readonly Token[] } | null {
	if (!isPunct(tokens[0], "(")) return null;
	const end = closing(tokens, 0);
	const arrow = topLevelIndex(tokens, (token, i) => isPunct(token, "=") && isPunct(tokens[i + 1], ">"));
	const params = parameters(tokens.slice(1, end));
	return arrow === -1 || params === null ? null : { params, body: tokens.slice(arrow + 2) };
}

function maker(tokens: readonly Token[], brace: number): RegionObject["maker"] {
	let at = brace - 1;
	if (isPunct(tokens[at], "(")) at--;
	if (!isPunct(tokens[at], ">") || !isPunct(tokens[at - 1], "=")) return undefined;
	at -= 2;
	if (tokens[at]?.kind === "name" && isPunct(tokens[at - 1], ":")) at -= 2;
	if (!isPunct(tokens[at], ")")) return undefined;
	const open = opening(tokens, at);
	const name = tokens[open - 2];
	const keyword = tokens[open - 3]?.text;
	if (!isPunct(tokens[open - 1], "=") || name?.kind !== "name" || (keyword !== "const" && keyword !== "let")) return undefined;
	// Another module may call an exported one with a file this module does not name.
	const params = tokens[open - 4]?.text === "export" ? null : parameters(tokens.slice(open + 1, at));
	return params === null ? undefined : { name: name.text, params };
}

/** `const { file } = x`, `for (const { file, anchor } of list)`, `({ file }) =>`: a pattern, not an object. */
function destructuring(tokens: readonly Token[], open: number): boolean {
	const end = closing(tokens, open);
	const before = tokens[open - 1];
	if (before?.kind === "name" && (before.text === "const" || before.text === "let" || before.text === "var")) return true;
	return isPunct(tokens[end + 1], ")") && isPunct(tokens[end + 2], "=") && isPunct(tokens[end + 3], ">");
}

const REGION_KEYS = new Set(["file", "anchor", "lines"]);

/** Object literals with a `file` or an `anchor` property; a type member (`file: string;`) is not one. */
function regionObjects(tokens: readonly Token[]): RegionObject[] {
	const found: RegionObject[] = [];
	for (let i = 0; i < tokens.length; i++) {
		if (!isPunct(tokens[i], "{") || destructuring(tokens, i)) continue;
		const props = new Map<string, Token[]>();
		const parts = splitTop(tokens.slice(i + 1, closing(tokens, i)), ",").filter((part) => part.length > 0);
		for (const part of parts) {
			const [key, colon] = part;
			if (key?.kind === "name" && part.length === 1) props.set(key.text, part);
			if (!key || (key.kind !== "name" && key.kind !== "string") || !isPunct(colon, ":")) continue;
			const value = part.slice(2);
			if (value.some((token) => isPunct(token, ";"))) continue;
			if (value.length === 1 && value[0]!.kind === "name" && TYPE_NAMES.has(value[0]!.text)) continue;
			props.set(key.text, value);
		}
		const file = props.get("file");
		const anchor = props.get("anchor");
		const plain = parts.every((part) => REGION_KEYS.has(part[0]!.text));
		if (file || anchor) found.push({ line: tokens[i]!.line, file, anchor, lines: props.get("lines"), plain, each: mapOver(tokens, i), maker: maker(tokens, i) });
	}
	return found;
}

/** The tokens of one `const`/`let`/`var` statement after its keyword: up to `;` or the next statement on a new line. */
function declarationTokens(tokens: readonly Token[], from: number): Token[] {
	const value: Token[] = [];
	for (let k = from; k < tokens.length; k++) {
		const token = tokens[k]!;
		if (isPunct(token, ";")) break;
		if (value.length > 0 && token.kind === "name" && STATEMENT_START.has(token.text) && token.line > value.at(-1)!.line) break;
		if (token.kind === "punct" && OPEN.has(token.text)) {
			const end = closing(tokens, k);
			value.push(...tokens.slice(k, end + 1));
			k = end;
		} else value.push(token);
	}
	return value;
}

function moduleInfo(path: string): ModuleInfo {
	const tokens = tokenize(readFileSync(path, "utf8"));
	const consts = new Map<string, Token[]>();
	const imports = new Map<string, { from: string; name: string }>();
	const specifiers: string[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i]!;
		if (token.kind === "name" && (token.text === "const" || token.text === "let" || token.text === "var") && tokens[i + 1]?.kind === "name") {
			for (const declarator of splitTop(declarationTokens(tokens, i + 1), ",")) {
				const name = declarator[0];
				const equals = assignment(declarator);
				if (name?.kind === "name" && equals > 0) consts.set(name.text, declarator.slice(equals + 1));
			}
		} else if (token.kind === "name" && (token.text === "import" || token.text === "export") && !isPunct(tokens[i + 1], ".")) {
			let j = i + 1;
			if (isPunct(tokens[j], "(") && tokens[j + 1]?.kind === "string") {
				specifiers.push(tokens[j + 1]!.text);
				continue;
			}
			const names: [string, string][] = [];
			for (; j < tokens.length; j++) {
				const t = tokens[j]!;
				if (isPunct(t, "{")) {
					const end = closing(tokens, j);
					for (const part of splitTop(tokens.slice(j + 1, end), ",")) {
						const parts = part.filter((p) => p.text !== "type");
						if (parts[0]?.kind === "name") names.push([parts.at(-1)!.text, parts[0].text]);
					}
					j = end;
				} else if (t.kind === "name" && t.text === "from" && tokens[j + 1]?.kind === "string") {
					const from = tokens[j + 1]!.text;
					specifiers.push(from);
					for (const [local, name] of names) imports.set(local, { from, name });
					break;
				} else if (t.kind !== "name" && !isPunct(t, ",") && !isPunct(t, "*")) break;
			}
		}
	}
	const all = sequences(tokens);
	return { path, tokens, sequences: all, consts, imports, specifiers, objects: all.flatMap((sequence) => regionObjects(sequence)) };
}

function sequences(tokens: readonly Token[]): (readonly Token[])[] {
	return [tokens, ...tokens.flatMap((token) => (token.exprs ?? []).flatMap((expr) => sequences(expr)))];
}

const CALLS = new Set(["join", "resolve", "JSON.parse", "readFileSync"]);
const UNREADABLE = Symbol("unreadable");
/** The values of the parameters of a call or of a `.map` item. One that is not readable is here without a value, so it is not taken for a constant of its name. */
type Locals = ReadonlyMap<string, Value | undefined>;

/** Reads modules once and works out the values of constant expressions in them, without running them. */
export class SourceReader {
	private readonly modules = new Map<string, ModuleInfo>();
	private readonly bindings = new Map<string, Value | typeof UNREADABLE>();
	private readonly texts = new Map<string, readonly string[]>();
	private scope: { readonly info: ModuleInfo; readonly locals: Locals } | null = null;
	/** The functions whose call is being worked out: one that calls itself has no value here. */
	private readonly running = new Set<readonly Token[]>();

	module(path: string): ModuleInfo {
		let info = this.modules.get(path);
		if (!info) {
			info = moduleInfo(path);
			this.modules.set(path, info);
		}
		return info;
	}

	lines(path: string): readonly string[] {
		let lines = this.texts.get(path);
		if (!lines) {
			lines = readFileSync(path, "utf8").split("\n");
			this.texts.set(path, lines);
		}
		return lines;
	}

	resolveImport(from: string, specifier: string): string | null {
		if (!specifier.startsWith("./") && !specifier.startsWith("../")) return null;
		const target = resolve(dirname(from), specifier);
		for (const candidate of [target, `${target}.ts`]) {
			if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
		}
		return null;
	}

	/** The module and the test modules it imports, followed transitively (absolute paths, the module first). */
	closure(entry: string, testRoot: string): string[] {
		const seen = new Set<string>([entry]);
		const queue = [entry];
		while (queue.length > 0) {
			const path = queue.shift()!;
			for (const specifier of this.module(path).specifiers) {
				const target = this.resolveImport(path, specifier);
				if (target === null || seen.has(target) || !target.startsWith(`${testRoot}/`) || !/\.[cm]?[jt]s$/.test(target)) continue;
				seen.add(target);
				queue.push(target);
			}
		}
		return [...seen];
	}

	/** The value of `tokens` in `info` with `locals` bound (a `.map` item, the parameters of a call), see value(). */
	valueWith(info: ModuleInfo, tokens: readonly Token[], locals: Locals): Value | undefined {
		const outer = this.scope;
		this.scope = { info, locals };
		try {
			return this.value(info, tokens);
		} finally {
			this.scope = outer;
		}
	}

	/**
	 * The values of the arguments between the parentheses of a call. From a spread or a `<` on, whose commas hide which parameter
	 * gets what, none of the `count` parameters has a readable one.
	 */
	argumentsOf(info: ModuleInfo, tokens: readonly Token[], count: number): (Value | undefined)[] {
		const args = splitTop(tokens, ",").filter((arg) => arg.length > 0);
		const unclear = args.findIndex((arg) => isPunct(arg[0], ".") || arg.some((token) => isPunct(token, "<")));
		const values = args.slice(0, unclear === -1 ? args.length : unclear).map((arg) => this.value(info, arg));
		return unclear === -1 ? values : [...values, ...new Array<undefined>(count)];
	}

	/** Each parameter of a function of `info` with its argument, or with its default when the call gives none. */
	bind(info: ModuleInfo, params: readonly Parameter[], args: readonly (Value | undefined)[]): Locals {
		const locals = new Map<string, Value | undefined>();
		params.forEach(({ name, byDefault }, i) => locals.set(name, i < args.length ? args[i] : byDefault && this.valueWith(info, byDefault, locals)));
		return locals;
	}

	/** The value of a call of a function whose body is one expression this reader understands. */
	private returned(info: ModuleInfo, name: string, args: readonly Token[]): Value | undefined {
		const found = this.isLocal(info, name) ? null : this.declaration(info, name);
		const called = found && arrowFunction(found.tokens);
		if (!called || this.running.has(found.tokens)) return undefined;
		const values = this.argumentsOf(info, args, called.params.length);
		this.running.add(found.tokens);
		try {
			return this.valueWith(found.info, called.body, this.bind(found.info, called.params, values));
		} finally {
			this.running.delete(found.tokens);
		}
	}

	/** The value of a constant expression, or undefined when it is not one this reader understands. */
	value(info: ModuleInfo, tokens: readonly Token[]): Value | undefined {
		if (tokens.length === 0) return undefined;
		const cast = castAt(tokens);
		if (cast > 0) return this.value(info, tokens.slice(0, cast));
		let [current, at] = this.primary(info, tokens);
		while (at < tokens.length && current !== undefined) {
			const token = tokens[at]!;
			if (isPunct(token, ".")) {
				const name = tokens[at + 1];
				if (name?.kind !== "name") return undefined;
				current = member(current, name.text);
				at += 2;
			} else if (isPunct(token, "[")) {
				const end = closing(tokens, at);
				const key = this.value(info, tokens.slice(at + 1, end));
				current = typeof key === "string" || typeof key === "number" ? member(current, String(key)) : undefined;
				at = end + 1;
			} else return undefined;
		}
		return current;
	}

	private primary(info: ModuleInfo, tokens: readonly Token[]): [Value | undefined, number] {
		const head = tokens[0]!;
		if (head.kind === "string") return [head.text, 1];
		if (head.kind === "number") return [Number(head.text), 1];
		if (head.kind === "template") {
			const values = head.exprs!.map((expr) => this.value(info, expr));
			if (!values.every((value) => typeof value === "string" || typeof value === "number")) return [undefined, 1];
			return [head.quasis!.map((quasi, i) => quasi + (values[i] ?? "")).join(""), 1];
		}
		if (isPunct(head, "(")) {
			const end = closing(tokens, 0);
			return [this.value(info, tokens.slice(1, end)), end + 1];
		}
		if (isPunct(head, "[")) {
			const end = closing(tokens, 0);
			const items = splitTop(tokens.slice(1, end), ",").filter((item) => item.length > 0).map((item) => this.value(info, item));
			return [items.every((item) => item !== undefined) ? items as Value[] : undefined, end + 1];
		}
		if (head.text === "import" && isPunct(tokens[1], ".") && tokens[2]?.text === "meta" && isPunct(tokens[3], ".") && tokens[4]?.text === "dir") {
			return [dirname(info.path), 5];
		}
		if (head.kind !== "name") return [undefined, 1];
		let at = 1;
		let callee = head.text;
		while (isPunct(tokens[at], ".") && tokens[at + 1]?.kind === "name" && CALLS.has(`${callee}.${tokens[at + 1]!.text}`)) {
			callee = `${callee}.${tokens[at + 1]!.text}`;
			at += 2;
		}
		if (CALLS.has(callee) && isPunct(tokens[at], "(")) {
			const end = closing(tokens, at);
			const args = splitTop(tokens.slice(at + 1, end), ",").filter((arg) => arg.length > 0).map((arg) => this.value(info, arg));
			return [call(callee, args), end + 1];
		}
		if (isPunct(tokens[1], "(")) {
			const end = closing(tokens, 1);
			return [this.returned(info, head.text, tokens.slice(2, end)), end + 1];
		}
		return [this.binding(info, head.text), 1];
	}

	/**
	 * A file name that is a template with parts this reader cannot work out, as a pattern with `*` for those parts
	 * (`host/omo-check/patches/omo-${PIN}-x.patch` with PIN from a function call), or null.
	 */
	pattern(info: ModuleInfo, tokens: readonly Token[], seen = new Set<readonly Token[]>()): string | null {
		const cast = castAt(tokens);
		const [token, extra] = cast > 0 ? tokens.slice(0, cast) : tokens;
		if (token === undefined || extra !== undefined || seen.has(tokens)) return null;
		seen.add(tokens);
		if (token.kind === "name") {
			const found = this.declaration(info, token.text);
			return found ? this.pattern(found.info, found.tokens, seen) : null;
		}
		if (token.kind !== "template") return null;
		const parts = token.exprs!.map((expr) => this.value(info, expr));
		const text = (part: Value | undefined) => typeof part === "string" || typeof part === "number" ? String(part) : "*";
		return parts.some((part) => text(part) === "*") ? token.quasis!.map((quasi, i) => quasi + (i < parts.length ? text(parts[i]) : "")).join("") : null;
	}

	/** The module and tokens of the constant `name` in `info`, following named imports. */
	private declaration(info: ModuleInfo, name: string, seen = new Set<string>()): { info: ModuleInfo; tokens: readonly Token[] } | null {
		const local = info.consts.get(name);
		if (local) return { info, tokens: local };
		const imported = info.imports.get(name);
		const from = imported ? this.resolveImport(info.path, imported.from) : null;
		if (from === null || seen.has(from)) return null;
		seen.add(from);
		return this.declaration(this.module(from), imported!.name, seen);
	}

	private isLocal(info: ModuleInfo, name: string): boolean {
		return this.scope?.info === info && this.scope.locals.has(name);
	}

	private binding(info: ModuleInfo, name: string): Value | undefined {
		if (this.isLocal(info, name)) return this.scope!.locals.get(name);
		const key = `${info.path}#${name}`;
		const known = this.bindings.get(key);
		if (known !== undefined) return known === UNREADABLE ? undefined : known;
		this.bindings.set(key, UNREADABLE);
		const found = this.declaration(info, name);
		// A constant does not see the parameters of the function that names it.
		const value = found ? this.valueWith(found.info, found.tokens, new Map()) : undefined;
		if (value !== undefined) this.bindings.set(key, value);
		return value;
	}
}

function parseJson(text: string): Value | undefined {
	try {
		return JSON.parse(text) as Value;
	} catch {
		return undefined;
	}
}

/** The index of a top-level `as` cast (`"x" as const`), or -1. */
function castAt(tokens: readonly Token[]): number {
	return topLevelIndex(tokens, (token, i) => i > 0 && token.kind === "name" && token.text === "as");
}

function member(value: Value, key: string): Value | undefined {
	if (value === null || typeof value !== "object") return undefined;
	const found = (value as Record<string, Value>)[key];
	return Object.hasOwn(value, key) ? found : undefined;
}

function call(callee: string, args: readonly (Value | undefined)[]): Value | undefined {
	const name = callee.split(".").at(-1)!;
	if (callee === "JSON.parse") return typeof args[0] === "string" ? parseJson(args[0]) : undefined;
	if (!args.every((arg) => typeof arg === "string") || args.length === 0) return undefined;
	const strings = args as string[];
	if (name === "join") return join(...strings);
	if (name === "resolve") return resolve(...strings);
	return isAbsolute(strings[0]!) && existsSync(strings[0]!) && statSync(strings[0]!).isFile() ? readFileSync(strings[0]!, "utf8") : undefined;
}

export interface Anchor {
	readonly file: string;
	readonly anchor: string;
	/** The region object: repo path and line. */
	readonly at: string;
}

/** Lines of a repo file, counted from 1, both ends included. */
export interface Area {
	readonly file: string;
	readonly start: number;
	readonly end: number;
}

export interface MutationTargets {
	/** Repo paths of the mutation file and the test modules it imports itself, without the shared test/fixtures/. */
	readonly own: readonly string[];
	/** Repo paths the file mutates. */
	readonly targets: readonly string[];
	/** The lines of the regions this reader can place. */
	readonly areas: readonly Area[];
	/** Targets with a region it cannot place: any change of the file counts. */
	readonly whole: readonly string[];
	/** "region": read from region objects; "path": only from named repository files; "unknown": not readable. */
	readonly source: "region" | "path" | "unknown";
	readonly unknown: readonly string[];
	readonly anchors: readonly Anchor[];
	/** Region objects whose anchor this reader cannot work out. */
	readonly uncheckedAnchors: readonly string[];
}

function repoPath(root: string, value: string): string | null {
	const path = isAbsolute(value) ? relative(root, value) : normalize(value);
	if (path === "" || path === "." || path.startsWith("..") || isAbsolute(path)) return null;
	return path;
}

function isRepoFile(root: string, path: string): boolean {
	const full = join(root, path);
	return existsSync(full) && statSync(full).isFile();
}

type Evaluate = (tokens: readonly Token[]) => Value | undefined;

const globRegex = (pattern: string): RegExp => new RegExp(`^${pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`);

/** Whether a target (a repo path, or a pattern with `*`) names `path`. */
export function targetMatches(target: string, path: string): boolean {
	return target.includes("*") ? globRegex(target).test(path) : target === path;
}

/** The repository files a target names; null when a pattern has `*` in a folder name. */
function existing(root: string, target: string): string[] | null {
	if (!target.includes("*")) return isRepoFile(root, target) ? [target] : [];
	const folder = dirname(target);
	if (folder.includes("*")) return null;
	if (!existsSync(join(root, folder))) return [];
	return readdirSync(join(root, folder)).map((name) => join(folder, name)).filter((path) => targetMatches(target, path) && isRepoFile(root, path)).sort();
}

const isChain = (tokens: readonly Token[]): boolean =>
	tokens.length >= 3 && tokens.every((token, i) => i % 2 === 0 ? token.kind === "name" : isPunct(token, "."));

/**
 * The values a region's `file` expression can take. A `cond ? a : b` gives both branches. A member chain on something
 * that is not a constant (`target.file`) copies the file of another region object and adds nothing here.
 */
function fileValues(evaluate: Evaluate, pattern: (tokens: readonly Token[]) => string | null, tokens: readonly Token[]): string[] | null {
	const question = topLevelIndex(tokens, (token, i) => isPunct(token, "?") && !isPunct(tokens[i + 1], ".") && !isPunct(tokens[i + 1], "?") && !isPunct(tokens[i - 1], "?"));
	const colon = question < 0 ? -1 : question + 1 + topLevelIndex(tokens.slice(question + 1), (token) => isPunct(token, ":"));
	const branches = question > 0 && colon > question ? [tokens.slice(question + 1, colon), tokens.slice(colon + 1)] : [tokens];
	const values: string[] = [];
	for (const branch of branches) {
		const value = evaluate(branch);
		const wildcard = value === undefined ? pattern(branch) : null;
		if (typeof value === "string") values.push(value);
		else if (wildcard !== null) values.push(wildcard);
		else if (value !== undefined || !isChain(branch)) return null;
	}
	return values;
}

/**
 * The evaluators of an object: one per item of its `.map` list, one per call of the function that makes it, or one
 * plain evaluator.
 */
function evaluators(reader: SourceReader, info: ModuleInfo, object: RegionObject): Evaluate[] {
	const bound = (locals: Locals): Evaluate => (tokens) => reader.valueWith(info, tokens, locals);
	const items = object.each ? reader.value(info, object.each.list) : undefined;
	if (object.each && Array.isArray(items)) return items.map((item) => bound(new Map([[object.each!.name, item]])));
	const calls: Evaluate[] = [];
	if (object.maker) {
		const { name, params } = object.maker;
		for (const tokens of info.sequences) for (let i = 0; i < tokens.length; i++) {
			if (tokens[i]!.kind !== "name" || tokens[i]!.text !== name || !isPunct(tokens[i + 1], "(") || isPunct(tokens[i - 1], ".")) continue;
			calls.push(bound(reader.bind(info, params, reader.argumentsOf(info, tokens.slice(i + 2, closing(tokens, i + 1)), params.length))));
		}
	}
	return calls.length > 0 ? calls : [(tokens) => reader.value(info, tokens)];
}

/** Whether the mutation file makes its mutants with the shared enumerateMutants, which gives `anchor` and `lines` their meaning. */
function enumeratesRegions(reader: SourceReader, root: string, file: string): boolean {
	const imported = reader.module(file).imports.get("enumerateMutants");
	return imported !== undefined && reader.resolveImport(file, imported.from) === join(root, "test/fixtures/mutation.ts");
}

/** Whether the mutation file names texts of its own to the anchor check, also when it makes other mutants with enumerateMutants. */
function namesOwnTargets(reader: SourceReader, file: string): boolean {
	const { imports } = reader.module(file);
	return imports.has("requireTargets") || imports.has("answerAnchors");
}

/** The lines of a region, or null when its anchor is gone (the anchor check reports that) or its body does not close. */
function areaOf(reader: SourceReader, root: string, file: string, anchor: string, span: number | undefined): Area | null {
	try {
		const [start, end] = region(reader.lines(join(root, file)), anchor, span);
		return { file, start: start + 1, end: end + 1 };
	} catch {
		return null;
	}
}

function ownModules(reader: SourceReader, root: string, file: string): string[] {
	const imported = reader.module(file).specifiers.map((specifier) => reader.resolveImport(file, specifier)).filter((path) => path !== null);
	return [...new Set([file, ...imported])].map((path) => relative(root, path)).filter((path) => path.startsWith("test/") && !path.startsWith("test/fixtures/"));
}

/** What the mutation file at `file` (absolute) mutates, read from its source and the test modules it imports. */
export function mutationTargets(reader: SourceReader, root: string, file: string): MutationTargets {
	const modules = reader.closure(file, join(root, "test"));
	const targets = new Set<string>();
	const unknown: string[] = [];
	const anchors: Anchor[] = [];
	const uncheckedAnchors: string[] = [];
	const areas: Area[] = [];
	const whole = new Set<string>();
	const enumerates = enumeratesRegions(reader, root, file);
	const place = (target: string, object: RegionObject, evaluate: Evaluate): void => {
		const anchor = object.anchor && evaluate(object.anchor);
		const span = object.lines && evaluate(object.lines);
		const files = existing(root, target);
		let area: Area | null = null;
		// A patch is applied as one text (its hunk headers count its lines), so any change of it counts.
		if (enumerates && !target.endsWith(".patch") && object.plain && typeof anchor === "string" && files?.length === 1 && (object.lines === undefined || typeof span === "number")) {
			area = areaOf(reader, root, files[0]!, anchor, typeof span === "number" ? span : undefined);
		}
		if (area === null) whole.add(target);
		else areas.push(area);
	};
	let regions = 0;
	for (const path of modules) {
		const info = reader.module(path);
		// Files of objects that take their anchor from a list (`{ file: "src/x.ts", anchor: target.anchor }`); the list's
		// objects without a `file` of their own are checked against them.
		const defaults = new Set<string>();
		const loose: RegionObject[] = [];
		for (const object of info.objects) {
			const at = `${relative(root, path)}:${object.line}`;
			if (object.file === undefined) {
				loose.push(object);
				continue;
			}
			for (const evaluate of evaluators(reader, info, object)) {
				const values = fileValues(evaluate, (tokens) => reader.pattern(info, tokens), object.file);
				const paths = (values ?? []).map((value) => repoPath(root, value));
				if (object.anchor === undefined) {
					const files = paths.filter((path): path is string => path !== null && (existing(root, path) ?? []).length > 0);
					if (files.length > 0) regions++;
					for (const target of files) {
						targets.add(target);
						whole.add(target);
					}
					continue;
				}
				if (values === null || !paths.every((path) => path !== null)) {
					unknown.push(`${at} file`);
					continue;
				}
				if (paths.length > 0) regions++;
				const anchor = evaluate(object.anchor);
				for (const target of paths as string[]) {
					targets.add(target);
					place(target, object, evaluate);
					const files = existing(root, target);
					if (typeof anchor !== "string") {
						if (anchor === undefined && isChain(object.anchor)) defaults.add(target);
					} else if (!target.includes("*") || files?.length === 0) anchors.push({ file: target, anchor, at });
					else if (files?.length === 1) anchors.push({ file: files[0]!, anchor, at });
					else uncheckedAnchors.push(`${at} anchor: ${target} names ${files?.length ?? "unknown"} files`);
				}
				if (typeof anchor !== "string" && !(anchor === undefined && isChain(object.anchor))) uncheckedAnchors.push(`${at} anchor`);
			}
		}
		for (const object of loose) {
			const at = `${relative(root, path)}:${object.line}`;
			for (const evaluate of evaluators(reader, info, object)) {
				const anchor = evaluate(object.anchor!);
				if (typeof anchor !== "string") {
					if (!isChain(object.anchor!)) uncheckedAnchors.push(`${at} anchor`);
				} else if (defaults.size === 0) uncheckedAnchors.push(`${at} anchor without a file`);
				else for (const target of defaults) anchors.push({ file: target, anchor, at });
			}
		}
	}
	let source: MutationTargets["source"] = regions > 0 && unknown.length === 0 ? "region" : "unknown";
	if (regions === 0 && unknown.length === 0) {
		for (const path of modules) {
			const info = reader.module(path);
			for (const tokens of info.sequences) for (let i = 0; i < tokens.length; i++) {
				const token = tokens[i]!;
				let value: Value | undefined;
				if (token.kind === "string" || token.kind === "template") value = reader.value(info, [token]);
				else if (token.kind === "name" && isPunct(tokens[i + 1], "(")) {
					value = reader.value(info, tokens.slice(i, closing(tokens, i + 1) + 1));
				}
				if (typeof value !== "string" || value === "" || value.includes("\n")) continue;
				// A path may carry a location after a colon: "android/core/.../Chat.kt:ChatState.apply".
				const target = [value, value.split(":")[0]!].map((candidate) => repoPath(root, candidate)).find((candidate) => candidate !== null && isRepoFile(root, candidate));
				if (target) targets.add(target);
			}
		}
		if (targets.size > 0) {
			source = "path";
			for (const target of targets) whole.add(target);
		} else unknown.push("no region object and no repository path");
	}
	return { own: ownModules(reader, root, file), targets: [...targets].sort(), areas, whole: [...whole].sort(), source, unknown, anchors, uncheckedAnchors };
}

export interface Selection {
	readonly name: string;
	readonly reasons: readonly string[];
}

export type LineRange = readonly [from: number, to: number];
/** The changed lines of the working tree by repo path. */
export type Changes = ReadonlyMap<string, readonly LineRange[]>;

export interface SelectionResult {
	readonly selected: readonly Selection[];
	/** Files not selected although a file they watch changed, with the lines they watch in it. */
	readonly outside: readonly Selection[];
	/** Files selected because their targets are unknown, with why. */
	readonly unknown: readonly Selection[];
	/** Files whose targets came only from named repository files (rule 2). */
	readonly pathOnly: readonly string[];
}

const spans = (path: string, areas: readonly Area[]): string =>
	`${path}:${areas.map(({ start, end }) => start === end ? `${start}` : `${start}-${end}`).join(",")}`;

/** The mutation files (names in `dir`) that watch a changed line, each with its reasons. */
export function selectMutationFiles(root: string, dir: string, names: readonly string[], changed: Changes, reader = new SourceReader()): SelectionResult {
	const selected: Selection[] = [];
	const outside: Selection[] = [];
	const unknown: Selection[] = [];
	const pathOnly: string[] = [];
	for (const name of names) {
		const found = mutationTargets(reader, root, join(dir, name));
		const reasons: string[] = [];
		const unchanged: string[] = [];
		for (const [path, ranges] of changed) {
			if (found.whole.some((target) => targetMatches(target, path))) {
				reasons.push(`target ${path}`);
				continue;
			}
			const areas = found.areas.filter((area) => area.file === path);
			const touched = areas.filter(({ start, end }) => ranges.some(([from, to]) => from <= end && to >= start));
			if (touched.length > 0) reasons.push(`lines ${spans(path, touched)}`);
			else if (areas.length > 0) unchanged.push(`no change in ${spans(path, areas)}`);
		}
		reasons.push(...found.own.filter((module) => changed.has(module)).map((module) => `test code ${module}`));
		if (found.source === "path") pathOnly.push(name);
		if (found.source === "unknown") {
			unknown.push({ name, reasons: found.unknown });
			reasons.push(`targets unknown (${found.unknown.join(", ")})`);
		}
		if (reasons.length > 0) selected.push({ name, reasons });
		else if (unchanged.length > 0) outside.push({ name, reasons: unchanged });
	}
	return { selected, outside, unknown, pathOnly };
}

export interface AnchorMiss extends Anchor {
	/** The mutation files whose test code holds the region (a shared guards module counts for every file importing it). */
	readonly names: readonly string[];
	readonly reason: "file_missing" | "anchor_missing";
}

export interface AnchorCheck {
	readonly checked: number;
	readonly missing: readonly AnchorMiss[];
	/** Files with no readable anchor, with region objects whose anchor or file is not readable, or with a search of their own; askAnchors asks them. */
	readonly unchecked: readonly Selection[];
}

/** Checks, without making mutants, that every readable anchor of every mutation file is still in its file. */
export function checkAnchors(root: string, dir: string, names: readonly string[], reader = new SourceReader()): AnchorCheck {
	const texts = new Map<string, string | null>();
	const text = (path: string): string | null => {
		if (!texts.has(path)) texts.set(path, isRepoFile(root, path) ? readFileSync(join(root, path), "utf8") : null);
		return texts.get(path)!;
	};
	const checked = new Set<string>();
	const missing = new Map<string, AnchorMiss & { names: string[] }>();
	const unchecked: Selection[] = [];
	for (const name of names) {
		const found = mutationTargets(reader, root, join(dir, name));
		if (found.uncheckedAnchors.length > 0) unchecked.push({ name, reasons: found.uncheckedAnchors });
		else if (found.anchors.length === 0) unchecked.push({ name, reasons: ["no anchor"] });
		else if (found.unknown.length > 0) unchecked.push({ name, reasons: found.unknown });
		else if (!enumeratesRegions(reader, root, join(dir, name))) unchecked.push({ name, reasons: ["it makes its mutants itself"] });
		else if (namesOwnTargets(reader, join(dir, name))) unchecked.push({ name, reasons: ["it also looks for texts of its own"] });
		for (const anchor of found.anchors) {
			const key = JSON.stringify([anchor.at, anchor.file, anchor.anchor]);
			checked.add(key);
			const seen = missing.get(key);
			if (seen) {
				if (!seen.names.includes(name)) seen.names.push(name);
				continue;
			}
			const content = text(anchor.file);
			if (content === null) missing.set(key, { ...anchor, names: [name], reason: "file_missing" });
			else if (anchor.anchor.includes("\n") ? !content.includes(anchor.anchor) : !content.split("\n").some((line) => line.includes(anchor.anchor))) {
				missing.set(key, { ...anchor, names: [name], reason: "anchor_missing" });
			}
		}
	}
	return { checked: checked.size, missing: [...missing.values()], unchecked };
}

/** Bug 752: the files asked at the same time, and the seconds each may take (ZGW_MUTATION_ANCHOR_S). */
const ASKED_AT_ONCE = 6;
const ANCHOR_S = 60;

export interface AskedFile extends Selection {
	/** The candidates the file found with its own code. */
	readonly candidates: number;
	/** Why the file's targets are not proven, else null. */
	readonly failure: string | null;
}

/** Why a file that ended without an answer gave none: its first error line, without the repository and home paths. */
function unreadReason(root: string, output: string, code: number): string {
	const error = /^(?:\w*Error|error): .*$/m.exec(output)?.[0];
	return error === undefined ? `it ended with exit ${code} before it named its candidates` : tildeHome(error.replaceAll(`${root}/`, "")).slice(0, 300);
}

/** Runs one file in the anchors-only mode of test/fixtures/mutation.ts, in its own temp folder and process group like a mutation run. */
async function askFile(root: string, file: string): Promise<Omit<AskedFile, keyof Selection>> {
	const limitS = Number(process.env.ZGW_MUTATION_ANCHOR_S ?? ANCHOR_S);
	const temp = mkdtempSync(join(process.env.ZGW_MUTATION_TMP_BASE ?? "/tmp", "zgw-mutant-anchors-"));
	try {
		// A sample size meant for a run could fail a suite's own checks before its stop.
		const { ZGW_MUTATION_COUNT: _count, ...env } = withoutProductionInstall(process.env);
		const child = Bun.spawn(supervised([bunPath(), "test", file], [temp]),
			{ cwd: root, env: { ...env, [ANCHORS_ONLY]: "1", TMPDIR: temp, ZGW_MUTATION_TMP: temp }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
		const output = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
		let killing: Promise<void> | null = null;
		const timer = setTimeout(() => { killing = killTree(child.pid); }, limitS * 1000);
		const code = await child.exited;
		clearTimeout(timer);
		await killing;
		killGroup(child.pid);
		await reapTree(temp);
		const [stdout, stderr] = await output;
		const answer = stdout.split("\n").find((line) => line.startsWith(ANCHORS_FOUND));
		if (answer !== undefined) {
			const candidates = Number(answer.slice(ANCHORS_FOUND.length));
			return { candidates, failure: candidates > 0 ? null : "it found no candidate" };
		}
		return { candidates: 0, failure: killing === null ? unreadReason(root, `${stdout}\n${stderr}`, code) : `no answer in ${limitS} s` };
	} finally {
		removeTemp(temp);
	}
}

/** Bug 752: asks every file checkAnchors could not prove to find its targets itself. The answers keep the order of `files`. */
export async function askAnchors(root: string, dir: string, files: readonly Selection[]): Promise<AskedFile[]> {
	const answers: AskedFile[] = [];
	const queue = files.entries();
	const ask = async () => {
		for (const [index, file] of queue) answers[index] = { ...file, ...await askFile(root, join(dir, file.name)) };
	};
	await Promise.all(Array.from({ length: ASKED_AT_ONCE }, ask));
	return answers;
}

async function git(root: string, args: readonly string[]): Promise<string[]> {
	const child = Bun.spawn(["git", "-C", root, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
	const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(`git ${args.join(" ")} failed with exit ${code}: ${stderr.trim()}`);
	return stdout.split("\n").filter((line) => line !== "");
}

/** The commit `base` names, or by default the merge base of HEAD and origin/dev. */
export async function baseCommit(root: string, base: string | null): Promise<string> {
	if (base === null) return (await git(root, ["merge-base", "origin/dev", "HEAD"]))[0]!;
	return (await git(root, ["rev-parse", "--verify", "--end-of-options", `${base}^{commit}`]))[0]!;
}

/** The new-file lines of the hunks of a `git diff --unified=0` of one file. Removed text counts as the lines on both sides of it. */
export function hunkRanges(diff: readonly string[]): LineRange[] {
	return diff.flatMap((line): LineRange[] => {
		const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
		if (!hunk) return [];
		const from = Number(hunk[1]);
		const count = Number(hunk[2] ?? 1);
		return [[from, count === 0 ? from + 1 : from + count - 1]];
	});
}

const WHOLE_FILE: readonly LineRange[] = [[1, Number.MAX_SAFE_INTEGER]];

/** The lines that differ between `base` and the working tree (a rename counts as both paths), and every untracked file as a whole. */
export async function changedLines(root: string, base: string): Promise<Map<string, readonly LineRange[]>> {
	const tracked = await git(root, ["diff", "--name-only", "--no-renames", base, "--"]);
	const untracked = await git(root, ["ls-files", "--others", "--exclude-standard"]);
	const changes = new Map<string, readonly LineRange[]>();
	for (const path of [...new Set([...tracked, ...untracked])].sort()) {
		const ranges = hunkRanges(await git(root, ["diff", "--unified=0", "--no-renames", "--no-color", "--no-ext-diff", base, "--", path]));
		// An untracked file, a binary file and a mode change have no hunk.
		changes.set(path, ranges.length > 0 ? ranges : WHOLE_FILE);
	}
	return changes;
}

export function mutationFiles(dir: string): string[] {
	return readdirSync(dir).filter((name) => name.endsWith(".test.ts")).sort();
}

export const RUN_USAGE = "usage: bun run test:mutation [--base <commit>] [--list] | --all | <name>...";

export type RunArgs = { readonly mode: "changed" | "all" | "names"; readonly names: readonly string[]; readonly base: string | null; readonly list: boolean };

/** No argument: the files that watch changed lines. `--all`: every file. Names: the files whose name contains one. */
export function parseRunArgs(argv: readonly string[]): RunArgs | { readonly error: string } {
	let all = false;
	let list = false;
	let base: string | null = null;
	const names: string[] = [];
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]!;
		if (arg === "--all") all = true;
		else if (arg === "--list") list = true;
		else if (arg === "--base") {
			const value = argv[++i];
			if (value === undefined || value === "" || value.startsWith("-")) return { error: "--base needs a commit" };
			base = value;
		} else if (arg.startsWith("-")) return { error: `unknown option ${arg}` };
		else names.push(arg);
	}
	if ([all, base !== null, names.length > 0].filter(Boolean).length > 1) return { error: "use only one of --all, --base and names" };
	if (all && list) return { error: "--list shows a selection; --all selects every file" };
	return { mode: all ? "all" : names.length > 0 ? "names" : "changed", names, base, list };
}

export interface FileOutcome {
	readonly file: string;
	readonly outcome: "passed" | "failed" | "timeout" | "not_run";
	readonly seed: string;
}

export interface RunPlan {
	/** The code to exit with before any file runs (a list, a missing or unread anchor, nothing to run, a bad argument), else null. */
	readonly exit: number | null;
	readonly files: readonly string[];
	/** Adds the file outcomes to this run's selection evidence (no-op when the run wrote none). */
	finish(outcomes: readonly FileOutcome[]): void;
}

const stop = (exit: number): RunPlan => ({ exit, files: [], finish: () => {} });

/**
 * What `bun run test:mutation` runs. With no argument (or `--base`) it prints and records the selection and the anchor
 * check: every selected file with its reasons, the files left out and why, the files with unknown or path-only targets,
 * every missing anchor, and every file whose targets nobody could prove.
 */
export async function planRun(argv: readonly string[], options: { root: string; dir: string; evidenceDir: string; log?: (line: string) => void }): Promise<RunPlan> {
	const log = options.log ?? ((line: string) => console.log(line));
	const args = parseRunArgs(argv);
	if ("error" in args) {
		log(`MUTATION_RUN ${args.error}\n${RUN_USAGE}`);
		return stop(2);
	}
	const all = mutationFiles(options.dir);
	if (args.mode === "all") return { exit: null, files: all, finish: () => {} };
	if (args.mode === "names") {
		const files = all.filter((name) => args.names.some((filter) => name.includes(filter)));
		if (files.length === 0) {
			log(`MUTATION_RUN no test files in ${options.dir} match ${args.names.join(" ")}`);
			return stop(1);
		}
		if (args.list) for (const file of files) log(`MUTATION_SELECTED ${file} <- name`);
		return args.list ? stop(0) : { exit: null, files, finish: () => {} };
	}
	let base: string;
	let changed: Changes;
	try {
		base = await baseCommit(options.root, args.base);
		changed = await changedLines(options.root, base);
	} catch (error) {
		log(`MUTATION_SELECT ${error instanceof Error ? error.message : String(error)}\npass --base <commit>, --all or names`);
		return stop(2);
	}
	const reader = new SourceReader();
	const selection = selectMutationFiles(options.root, options.dir, all, changed, reader);
	const { unchecked, ...read } = checkAnchors(options.root, options.dir, all, reader);
	const asked = await askAnchors(options.root, options.dir, unchecked);
	const unread = asked.filter(({ failure }) => failure !== null);
	const anchors = { ...read, asked, unread };
	const unwatched = all.length - selection.selected.length - selection.outside.length;
	log(`MUTATION_SELECT base=${base} changed=${changed.size} files=${all.length} selected=${selection.selected.length} outside=${selection.outside.length} unwatched=${unwatched} unknown=${selection.unknown.length} pathOnly=${selection.pathOnly.length}`);
	for (const { name, reasons } of selection.selected) log(`MUTATION_SELECTED ${name} <- ${reasons.join("; ")}`);
	for (const { name, reasons } of selection.outside) log(`MUTATION_NOT_SELECTED ${name} <- ${reasons.join("; ")}`);
	log(`MUTATION_NOT_SELECTED_OTHER count=${unwatched} <- no file they watch changed`);
	log(`MUTATION_TARGETS_UNKNOWN count=${selection.unknown.length} files=${selection.unknown.map(({ name }) => name).join(",")}`);
	log(`MUTATION_TARGETS_BY_PATH count=${selection.pathOnly.length} files=${selection.pathOnly.join(",")}`);
	log(`MUTATION_ANCHORS checked=${anchors.checked} missing=${anchors.missing.length} asked=${asked.length} unread=${unread.length}`);
	for (const miss of anchors.missing) log(`MUTATION_ANCHOR_MISSING ${miss.reason} ${miss.file} at=${miss.at} anchor=${JSON.stringify(miss.anchor)} files=${miss.names.join(",")}`);
	log(`MUTATION_ANCHORS_ASKED ${asked.map(({ name, candidates }) => `${name}=${candidates}`).join(",")}`);
	for (const { name, failure, reasons } of unread) log(`MUTATION_ANCHORS_UNREAD ${name} <- ${failure} (${reasons[0]}${reasons.length > 1 ? ` and ${reasons.length - 1} more` : ""})`);
	mkdirSync(options.evidenceDir, { recursive: true });
	const evidence = join(options.evidenceDir, `${new Date().toISOString().replaceAll(":", "")}-mutation-select.json`);
	const record = { base, changed: Object.fromEntries(changed), files: all.length, selected: selection.selected, outside: selection.outside, unwatched, unknown: selection.unknown, pathOnly: selection.pathOnly, anchors };
	const write = (outcomes?: readonly FileOutcome[]) => writeFileSync(evidence, `${JSON.stringify(outcomes ? { ...record, outcomes } : record, null, 2)}\n`);
	write();
	log(`MUTATION_EVIDENCE ${evidence}`);
	if (anchors.missing.length > 0 || unread.length > 0) return stop(1);
	if (args.list) return stop(0);
	if (selection.selected.length === 0) {
		log("MUTATION_RUN no mutation file watches the changed lines");
		return stop(0);
	}
	return { exit: null, files: selection.selected.map(({ name }) => name), finish: write };
}
