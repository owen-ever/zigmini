// The Markdown of my own message. An agent writes Markdown on purpose; I type by hand, so "2*3*4", "__init__", "<div>" and a
// blank line mean themselves. Only the marks below apply, and every other character stays as typed. The app follows the same
// table of cases (android/core/src/test/resources/typed-message.json).

const FENCE = /^ {0,3}(`{3,})[ \t]*([\w+#.-]*)[ \t]*\n(?:([\s\S]*?)\n)?? {0,3}\1`*[ \t]*(?:\n|$)/;
const FENCE_LINE = /^ {0,3}(`{3,})[^`\n]*(?:\n|$)/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(\S[^\n]*)(?:\n|$)/;
// "- -" and "- - -" are lines of a log: a bullet has a word.
const BULLET = /^( {0,3})- (?=[^\n]*[^\s-])/;
const QUOTE = /^> [^\n]*(?:\n>[^\n]*)*(?:\n|$)/;
const TABLE = /^[^\n]*\|[^\n]*\n(?=[^\n]*\|)[ \t|:-]+(?:\n[^\n]*\|[^\n]*)*(?:\n|$)/;
const BLANK = /^(?:[ \t]*\n)+|^[ \t]+$/;
// "x**2 + y**2" and "f(**a) and g(**b)" are code. BEFORE_POWER is what stands in front of the marks there.
const BOLD = /^\*\*(?!\s)([^*\n]*[^*\s([{])\*\*(?!\w)/;
const BEFORE_POWER = /[\w)\]]$/;
const CODE = /^(`+)([^`\n]|[^`\n][^\n]*?[^`\n])\1(?!`)/;
const WEB = /^https?:\/\//i;
const PICTURE = /^(?:https?:\/\/|\/)/i;
const WEB_OR_MAIL = /^(?:https?:\/\/|mailto:)/i;

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const encode = (text) => text.replace(/[&<>"']/g, (letter) => ENTITIES[letter]);

/** Where the line that holds [from] ends, with its line break. */
function lineEnd(src, from) {
	const at = src.indexOf("\n", from);
	return at < 0 ? src.length : at + 1;
}

/** The words of a quote without its marks, or undefined when [src] begins with none. */
function quoteAt(src) {
	const raw = QUOTE.exec(src)?.[0];
	const text = raw?.replace(/\n$/, "").replace(/^> ?/gm, "");
	return text?.trim() ? { raw, text } : undefined;
}

/** The cells of a line. A pipe behind a backslash is no border, and the backslash stays. */
function cellsOf(line) {
	const cells = [""];
	for (const [part] of line.matchAll(/\\.|[^\\|]+|[\\|]/g)) {
		if (part === "|") cells.push("");
		else cells[cells.length - 1] += part;
	}
	if (cells[0].trim() === "") cells.shift();
	if (cells.at(-1)?.trim() === "") cells.pop();
	return cells.map((cell) => cell.trim());
}

/** The cells of a table, or undefined. [long]: a row has more cells than the head and would lose words. */
function tableAt(src) {
	const raw = TABLE.exec(src)?.[0];
	if (raw === undefined) return undefined;
	const [head, marks, ...rows] = raw.replace(/\n$/, "").split("\n").map(cellsOf);
	if (marks.length !== head.length || !marks.every((mark) => /^:?-+:?$/.test(mark))) return undefined;
	return head.length === 0 ? undefined : { raw, head, marks, rows, long: rows.some((row) => row.length > head.length) };
}

/** A code block that is not closed or has words behind its marks, or a table that is too long: all of it stays as typed, with the marks in it. */
function literalAt(src) {
	const fence = FENCE_LINE.exec(src)?.[1];
	if (fence && !FENCE.test(src)) {
		const close = new RegExp(`\\n {0,3}${fence}\`*[ \\t]*(?:\\n|$)`).exec(src);
		return close ? src.slice(0, close.index + close[0].length) : src;
	}
	const table = tableAt(src);
	return table?.long ? table.raw : undefined;
}

const beginsBlock = (src) => BLANK.test(src) || FENCE_LINE.test(src) || HEADING.test(src) || BULLET.test(src)
	|| quoteAt(src) !== undefined || tableAt(src) !== undefined;

const none = () => undefined;

// Each rule returns a token of Marked, or undefined for "not here". A token of a block holds its line break, so what is left
// between two blocks is a blank line that was typed. Marked's own renderer draws all of them.
// this.constructor.prototype holds the original rule, where the answer has to be looked at first.
const tokenizer = {
	code: none, hr: none, html: none, def: none, lheading: none, tag: none, del: none,
	fences(src) {
		const found = FENCE.exec(src);
		return found ? { type: "code", raw: found[0], lang: found[2], text: found[3] ?? "" } : undefined;
	},
	heading(src) {
		const found = HEADING.exec(src);
		return found ? { type: "heading", raw: found[0], depth: found[1].length, tokens: this.lexer.inline(found[2]) } : undefined;
	},
	blockquote(src) {
		const quote = quoteAt(src);
		return quote && { type: "blockquote", ...quote, tokens: this.lexer.blockTokens(quote.text, []) };
	},
	list(src) {
		const items = [];
		let at = 0;
		for (let mark; (mark = BULLET.exec(src.slice(at))); ) {
			const indent = ` {${mark[1].length + 2}}|\\t`;
			const inside = new RegExp(`^(?:${indent})`);
			let end = lineEnd(src, at);
			for (;;) {
				// A blank line belongs to the item only when an indented line follows. Any other ends the list and shows as typed.
				const next = end + /^(?:[ \t]*\n)*/.exec(src.slice(end))[0].length;
				if (!inside.test(src.slice(next))) break;
				end = lineEnd(src, next);
			}
			const raw = src.slice(at, end);
			const text = raw.slice(mark[0].length).replace(new RegExp(`\\n(?:${indent})`, "g"), "\n");
			items.push({ type: "list_item", raw, tokens: this.lexer.blockTokens(text, []) });
			at = end;
		}
		return items.length > 0 ? { type: "list", raw: src.slice(0, at), ordered: false, items } : undefined;
	},
	table(src) {
		const table = tableAt(src);
		if (!table || table.long) return undefined;
		const align = table.marks.map((mark) => mark.endsWith(":") ? (mark.startsWith(":") ? "center" : "right") : mark.startsWith(":") ? "left" : null);
		const row = (cells, header) => align.map((side, index) => {
			const text = cells[index] ?? "";
			return { text, tokens: this.lexer.inline(text), header, align: side };
		});
		return { type: "table", raw: table.raw, align, header: row(table.head, true), rows: table.rows.map((cells) => row(cells, false)) };
	},
	paragraph(src) {
		const literal = literalAt(src);
		if (literal !== undefined) return { type: "paragraph", raw: literal, tokens: [{ type: "text", raw: literal.replace(/\n$/, "") }] };
		let end = lineEnd(src, 0);
		while (end < src.length && !beginsBlock(src.slice(end))) end = lineEnd(src, end);
		const raw = src.slice(0, end);
		const text = raw.replace(/\n$/, "");
		return { type: "paragraph", raw, text, tokens: this.lexer.inline(text) };
	},
	link(src) {
		const token = this.constructor.prototype.link.call(this, src);
		// A title or a picture that does not load would hide words, so such a mark stays as typed.
		if (!token || token.title) return undefined;
		if (token.type === "image") return PICTURE.test(token.href) ? token : undefined;
		return WEB.test(token.href) && token.text.trim() ? token : undefined;
	},
	emStrong(src, _masked, before) {
		const found = BEFORE_POWER.test(before) ? null : BOLD.exec(src);
		return found ? { type: "strong", raw: found[0], text: found[1], tokens: this.lexer.inlineTokens(found[1]) } : undefined;
	},
	codespan(src) {
		const found = CODE.exec(src);
		return found?.[2].trim() ? { type: "codespan", raw: found[0], text: found[2] } : undefined;
	},
	br: (src) => src.startsWith("\n") ? { type: "br", raw: "\n" } : undefined,
	autolink(src) {
		const token = this.constructor.prototype.autolink.call(this, src);
		return token && WEB_OR_MAIL.test(token.href) ? { ...token, angled: true } : undefined;
	},
	url(src) {
		const token = this.constructor.prototype.url.call(this, src);
		return token && WEB_OR_MAIL.test(token.href) ? token : undefined;
	},
};

// Marked adds a blank line of one line break to the block before it, where nothing draws it, so the blank lines have a rule of
// their own that comes before all others.
const space = {
	name: "space",
	level: "block",
	tokenizer(src) {
		const raw = BLANK.exec(src)?.[0];
		return raw === undefined ? undefined : { type: "space", raw };
	},
	renderer: ({ raw }) => `<p>${raw.replace(/\n$/, "").replaceAll("\n", "<br>")}<br></p>\n`,
};

/** [markdown] (the vendored Marked) with the rules of a typed message, for copyableMarkdown (web/blockcopy.js). */
export function typedMarkdown(markdown) {
	const { link } = markdown.Renderer.prototype;
	class Marked extends markdown.Marked {
		constructor(options) {
			super(options);
			this.use({
				extensions: [space],
				tokenizer,
				renderer: {
					// The raw text keeps the backslashes, and Marked's own rule would let "&lt;" through as an entity.
					text: (token) => encode(token.raw),
					link(token) { return token.angled ? `&lt;${link.call(this, token)}&gt;` : false; },
				},
			});
		}
	}
	class Renderer extends markdown.Renderer {
		// Marked drops the last line break of a code block, which would hide a blank line at its end.
		code(token) { return super.code({ ...token, text: `${token.text}\n` }); }
	}
	return { Marked, Renderer };
}
