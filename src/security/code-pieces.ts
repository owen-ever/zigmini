// Where the strings and comments of code are. The git guard reads an eval cell with cellPieces (bug 397), and the repository
// check asks codeReader whether a server name stands in code or in a text (bug 832).

export type CellLanguage = "js" | "py";
/** A comment or a string literal of code. A string's text has its escapes decoded and each interpolation (a hole) replaced by PLACEHOLDER. `closed`: the code holds its end. */
export interface CellPiece { readonly comment: boolean; readonly closed: boolean; readonly start: number; readonly end: number; readonly text: string; readonly holes: readonly (readonly [number, number])[] }

export const PLACEHOLDER = "\u0000";
const ESCAPES: Readonly<Record<string, string>> = { n: "\n", r: "\r", t: "\t", "\n": "" };
export function unescaped(raw: string): string {
	return raw.replace(/\\(?:x([0-9a-fA-F]{2})|u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|([\s\S]))/g, (_all, x?: string, braced?: string, u?: string, ch?: string) => {
		if (ch !== undefined) return ESCAPES[ch] ?? ch;
		const point = Number.parseInt(x ?? braced ?? u ?? "", 16);
		return point <= 0x10ffff ? String.fromCodePoint(point) : PLACEHOLDER;
	});
}

/** The comments and string literals of JavaScript or Python code, each with its place in the code. */
export function cellPieces(code: string, language: CellLanguage): CellPiece[] {
	const pieces: CellPiece[] = [];
	const py = language === "py";
	/** The end of the line after `from`, always further on: a reader that goes on from there comes to an end. */
	const lineEnd = (from: number): number => { const end = code.indexOf("\n", from + 1); return end < 0 ? code.length : end; };
	const comment = (start: number, end: number): number => { pieces.push({ comment: true, closed: true, start, end, text: "", holes: [] }); return end - 1; };
	/** The index of the slash that closes the regular expression opened at `open`. */
	const regexEnd = (open: number): number => {
		const stop = lineEnd(open);
		let klass = false;
		for (let i = open + 1; i < stop; i++) {
			if (code[i] === "\\") i++;
			else if (code[i] === "[") klass = true;
			else if (code[i] === "]") klass = false;
			else if (code[i] === "/" && !klass) return i;
		}
		return stop - 1;
	};
	/** The Python f-string hole that starts at `open`: the index of its closing brace. A brace in a string of its expression closes nothing; after the colon stands a format, in which a quote is a plain character. */
	const braceEnd = (open: number): number => {
		let depth = 0, format = false;
		for (let i = open; i < code.length; i++) {
			const ch = code[i]!;
			if (format) {
				if (ch === "{") i = braceEnd(i);
				else if (ch === "}") return i;
			} else if (ch === "'" || ch === "\"") {
				const quote = code.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
				for (i += quote.length; i < code.length; i++) {
					if (code.startsWith(quote, i)) break;
					if (code[i] === "\\") i++;
				}
				i += quote.length - 1;
			} else if (ch === "#") i = lineEnd(i);
			else if (ch === ":" && depth === 1) format = true;
			else if ("{[(".includes(ch)) depth++;
			else if ("}])".includes(ch) && --depth === 0) return i;
		}
		return code.length;
	};
	/** The string that starts at `start` and whose body starts at `from`; returns the index of its last character. */
	const string = (start: number, from: number, quote: string, raw: boolean, interpolated: boolean): number => {
		const holes: [number, number][] = [];
		let text = "", chunk = "", i = from;
		const flush = (): void => { text += raw ? chunk : unescaped(chunk); chunk = ""; };
		for (; i < code.length; i++) {
			if (code.startsWith(quote, i)) break;
			const ch = code[i]!;
			if (ch === "\n" && quote.length === 1 && quote !== "`") break;
			if (ch === "\\") { chunk += code.slice(i, i + 2); i++; continue; }
			if (interpolated && py && code.startsWith("{{", i)) { chunk += "{"; i++; continue; }
			const close = !interpolated ? -1 : py ? ch === "{" ? braceEnd(i) : -1 : code.startsWith("${", i) ? lex(i + 2, true) : -1;
			if (close < 0) { chunk += ch; continue; }
			flush();
			text += PLACEHOLDER;
			holes.push([py ? i + 1 : i + 2, close]);
			i = close;
		}
		flush();
		const closed = code.startsWith(quote, i), end = closed ? i + quote.length : i;
		pieces.push({ comment: false, closed, start, end, text, holes });
		return end - 1;
	};
	/** Code from `from`; in a template hole, returns the index of the brace that closes it. */
	const lex = (from: number, hole: boolean): number => {
		let depth = 0, operand = false;
		for (let i = from; i < code.length; i++) {
			const ch = code[i]!;
			if (py ? ch === "#" : code.startsWith("//", i)) { i = comment(i, lineEnd(i)); continue; }
			if (!py && code.startsWith("/*", i)) { const close = code.indexOf("*/", i + 2); i = comment(i, close < 0 ? code.length : close + 2); continue; }
			if (!py && ch === "/" && !operand) { i = regexEnd(i); operand = true; continue; }
			if (ch === "'" || ch === "\"" || ch === "`") {
				const prefix = py ? /[rRbBfFtTuU]{0,2}$/.exec(code.slice(Math.max(0, i - 2), i))![0] : "";
				const quote = py && code.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
				i = string(i - prefix.length, i + quote.length, quote, /r/i.test(prefix), py ? /[ft]/i.test(prefix) : ch === "`");
				operand = true;
				continue;
			}
			if (ch === "{") depth++;
			if (ch === "}" && depth-- === 0 && hole) return i;
			if (!/\s/.test(ch)) operand = /[\w$)\]]/.test(ch);
		}
		return code.length;
	};
	lex(0, false);
	return pieces;
}

/** The files codeReader can read, by extension: with a loader of Bun's parser (the one for .js reads JSX too), or Python. */
const LANGUAGES: ReadonlyMap<string, "jsx" | "ts" | "tsx" | "py"> = new Map([
	["js", "jsx"], ["mjs", "jsx"], ["cjs", "jsx"], ["jsx", "jsx"], ["ts", "ts"], ["mts", "ts"], ["cts", "ts"], ["tsx", "tsx"], ["py", "py"], ["pyi", "py"],
]);
/** A character that no code can hold and that a string, a comment, a regular expression and JSX text can. */
const MARK = "\u0001";
/**
 * The characters codeReader parses for one file: Bun parses about 100 MB a second, and the git guard ends a check that shows no
 * progress for 60 seconds.
 */
const PARSE_LIMIT = 2 ** 30;

/**
 * Bug 832: a function that tells whether the range from `start` to `end` of a file is code (a property, a module, a type) and not
 * text (a string, a comment, a regular expression, JSX text). A server name stands only in text.
 * JavaScript and TypeScript: Bun's own parser decides. A file that it reads fails with MARK in place of a range in code, and still
 * reads with MARK in text. `scanImports` only parses; `scan` and `transformSync` would run a macro that the checked file imports.
 * Python: the range is code when no string or comment holds it. The holes of an f-string count as its text.
 * No range of another file is code, nor of one that does not read to its end or takes more than `limit`: its whole text counts.
 */
export function codeReader(file: string, text: string, limit = PARSE_LIMIT): (start: number, end: number) => boolean {
	const language = LANGUAGES.get(/\.(\w+)$/.exec(file)?.[1]!.toLowerCase() ?? "");
	if (language === undefined) return () => false;
	if (language === "py") {
		let pieces: readonly CellPiece[] | undefined;
		return (start) => (pieces ??= cellPieces(text, "py")).every((piece) => piece.closed && (start < piece.start || piece.end <= start));
	}
	const parser = new Bun.Transpiler({ loader: language });
	const reads = (code: string): boolean => {
		try { parser.scanImports(code); return true; }
		catch { return false; }
	};
	const code = text.replace(/^#!/, "//");
	let parsed = 0, readable: boolean | undefined;
	return (start, end) => {
		parsed += code.length;
		if (parsed > limit) return false;
		readable ??= reads(code);
		return readable && !reads(code.slice(0, start) + MARK + code.slice(end));
	};
}
