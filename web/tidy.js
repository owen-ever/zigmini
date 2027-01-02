// What came out of a tool, with its lines and indents in order (improvement 1115). JSON is laid out as prettier does it, everything else stays
// as it came. The JSON is never read into values and written again, which would change a long number, `1.0` or a key that comes twice: only the
// space between its signs changes, and inside a text `\n`, `\t` and `\"` stand as what they mean. The app does the same with
// core/src/main/kotlin/dev/zigmini/core/TidyOutput.kt, and both keep to android/core/src/test/resources/tidy-output.json.

/** One step further in. It counts as two signs of a row, as in prettier. */
const LEVEL = "\t", LEVEL_SIGNS = 2, ROW_SIGNS = 80;
const CLOSING = { "{": "}", "[": "]" };
/** A JSON text without its last quote. The end of the output can cut it anywhere, also behind a backslash. */
const STRING = /"(?:[^"\\\n]|\\[^\n])*\\?/y;
const PLAIN = /(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?=[ \t\r\n,\]}]|$)/y;
const CUT_PLAIN = /(?:-?[\d.]*(?:[eE][+-]?)?|t|tr|tru|f|fa|fal|fals|n|nu|nul)$/y;

/**
 * Reads the JSON at the start of a text. A text that ends in the middle of it gives what is there, with `whole` false. `keyed`: it has a key
 * with its colon. `tight`: no space between its signs, as a program writes it and hardly anybody who writes code. Null: it is no JSON.
 */
function readJson(text) {
	const open = [];
	let at = 0, want = "value", root, keyed = false, tight = true;
	const match = (pattern) => {
		pattern.lastIndex = at;
		return pattern.exec(text)?.[0];
	};
	while (true) {
		const space = match(/[ \t\r\n]*/y).length;
		at += space;
		if (at >= text.length) return { root, end: at, whole: false, keyed, tight };
		if (space > 0) tight = false;
		const sign = text[at], top = open.at(-1), item = top?.items.at(-1);
		if (sign === CLOSING[top?.sign] && (want === "after" || want === "first")) {
			top.closed = true;
			open.pop();
			at++;
			if (open.length === 0) return { root, end: at, whole: true, keyed, tight };
			want = "after";
		} else if (want === "after") {
			if (sign !== ",") return null;
			item.comma = true;
			at++;
			want = "item";
		} else if (want === "colon") {
			if (sign !== ":") return null;
			item.colon = keyed = true;
			at++;
			want = "value";
		} else if (top?.sign === "{" && want !== "value") {
			if (sign !== '"') return null;
			let key = match(STRING);
			at += key.length;
			if (at < text.length) {
				if (text[at++] !== '"') return null;
				key += '"';
			}
			top.items.push({ key });
			want = "colon";
		} else {
			let value;
			if (CLOSING[sign]) {
				value = { sign, items: [] };
				at++;
			} else if (sign === '"') {
				value = match(STRING);
				at += value.length;
				if (at < text.length) {
					if (text[at++] !== '"') return null;
					value += '"';
				}
			} else {
				value = match(PLAIN) ?? match(CUT_PLAIN);
				if (!value) return null;
				at += value.length;
			}
			if (top === undefined) root = value;
			else if (top.sign === "{") item.value = value;
			else top.items.push({ value });
			if (typeof value === "string") want = "after";
			else {
				open.push(value);
				want = "first";
			}
		}
	}
}

/** The lines of a text go on one step inside its key. A backslash that is itself meant (`\\n`) is no line break. */
function layText(raw, depth) {
	return raw.replace(/\\(?:r\\n|[^])/g, (sign) => ({ "\\n": "\n", "\\r\\n": "\n", "\\t": "\t", '\\"': '"' })[sign] ?? sign).replace(/\n(?!\n|$)/g, `\n${LEVEL.repeat(depth + 1)}`);
}

/** `taken`: how much of its row stands beside the value. */
function layValue(value, depth, taken) {
	if (typeof value === "string") return layText(value, depth);
	const { sign, items, closed } = value, end = closed ? CLOSING[sign] : "";
	if (items.length === 0) return sign + end;
	if (sign === "[" && items.every((item) => typeof item.value === "string")) {
		const row = sign + items.map((item) => layText(item.value, depth) + (item.comma ? "," : "")).join(" ") + end;
		if (!row.includes("\n") && taken + row.length <= ROW_SIGNS) return row;
	}
	const inside = depth + 1;
	const rows = items.map(({ key, colon, value: own, comma }) => {
		const head = key === undefined ? "" : layText(key, inside) + (colon ? ":" : "") + (own === undefined ? "" : " "), tail = comma ? "," : "";
		return `\n${LEVEL.repeat(inside)}${head}${own === undefined ? "" : layValue(own, inside, inside * LEVEL_SIGNS + head.length + tail.length)}${tail}`;
	});
	return sign + rows.join("") + (closed ? `\n${LEVEL.repeat(depth)}${end}` : "");
}

/**
 * The first JSON in a line of the output, or null. Most of what looks like it is none: `[INFO]`, the braces of code, a list in code. So JSON with
 * space between its signs counts only when it has its lines for itself and is no part of a list in code, where the line before says that more
 * comes. What a program wrote without space may also have words before or behind it. A line that was cut by itself, as `cut` and `head -c` do
 * it, ends its JSON where the line ends.
 */
function jsonIn(output, from, lineEnd) {
	const line = output.slice(from, lineEnd), lead = /^[ \t]*/.exec(line)[0];
	for (const { index } of line.matchAll(/(?<![^ \t:])[{[]/g)) {
		const first = index === lead.length, alone = first && (index === 0 || !/[,[({]\s*$/.test(output.slice(0, from)));
		let json = readJson(output.slice(from + index));
		if (json?.whole) {
			const last = /^[ \t\r]*(?:\n|$)/.test(output.slice(from + index + json.end));
			if (json.tight && json.keyed ? !first && !last : !alone || !last) continue;
		} else if (json) {
			if (json.keyed ? !json.tight && !alone : index > 0 || json.root.sign === "{") continue;
		} else {
			json = readJson(line.slice(index));
			if (!json?.keyed || json.whole || !json.tight) continue;
		}
		if (json.root.items.length === 0) continue;
		return { start: from + index, end: from + index + json.end, text: layValue(json.root, 0, 0).replace(/\n(?!\n|$)/g, `\n${lead}`) };
	}
	return null;
}

/** The output with its JSON laid out. Everything else is the same to the letter. */
export function tidyOutput(output) {
	let tidy = "", at = 0;
	while (at < output.length) {
		const stop = output.indexOf("\n", at), lineEnd = stop < 0 ? output.length : stop, json = jsonIn(output, at, lineEnd), next = json?.end ?? lineEnd + 1;
		tidy += json ? output.slice(at, json.start) + json.text : output.slice(at, next);
		at = next;
	}
	return tidy;
}

/** Puts the output into `el` as text, a box for each line, so that one that is too long goes on a little further in than it starts. Gives `el`. */
export function drawOutput(el, output) {
	const doc = el.ownerDocument, lines = tidyOutput(output).split("\n");
	// A line break at the very end starts no line.
	if (lines.length > 1 && lines.at(-1) === "") lines.pop();
	el.replaceChildren(...lines.map((words) => {
		const line = doc.createElement("div"), lead = /^[ \t]*/.exec(words)[0], tabs = lead.split("\t").length - 1;
		if (words === "") line.append(doc.createElement("br"));
		else line.textContent = words;
		// Only whole steps before a tab: its stops are counted from where the later rows of the line begin.
		if (lead !== "") line.style.setProperty("--lead", tabs > 0 ? `calc(${tabs} * var(--step))` : `${lead.length / 4}em`);
		return line;
	}));
	return el;
}
