// For every "**", "*", "_" and "~~" Marked looks for the closing mark up to the end of the paragraph, and it forgets when there
// was none. So an answer with many open marks ("**kwargs", "**/*.ts") took four times as long when it was twice as long (bug 978).
// Here each paragraph is read once to find out which marks can close at all. Only those go to Marked, which pairs them as before.
// Looks change in one place only: bold words that touch Korean, Japanese or Chinese (bug 985, pairsAtCjk).

/**
 * Korean writes a particle right behind a word, and CommonMark takes "**" between a punctuation mark and a letter for one that opens:
 * **"제목"**은, **50%**로 and **`code`**를 kept their marks. In front of bold words, 이것은**(중요)**, it takes them for one that closes.
 * Japanese and Chinese have no spaces either. A bracket that opens is never the end of bold words, and a full stop or a bracket that
 * closes never their beginning.
 */
const CJK = "(?![\\p{P}\\p{S}])[\\p{scx=Hang}\\p{scx=Hani}\\p{scx=Hira}\\p{scx=Kana}]";
const ENDS_AT_CJK = new RegExp(`(?![~\\p{Ps}\\p{Pi}])[\\p{P}\\p{S}]\\*\\*(?=${CJK})`, "gu");
const STARTS_AT_CJK = new RegExp(`${CJK}\\*\\*(?![*~\\p{Pe}\\p{Pf}\\p{Terminal_Punctuation}])(?=[\\p{P}\\p{S}])`, "gu");

/** The runs of one mark in a paragraph, by their place. [rule] is Marked's: its groups 1 and 2 close, 3 and 4 open, 5 and 6 do both. */
function runsOf(masked, rule) {
	const runs = new Map();
	// The rule needs a character in front of a run, so a space lets it find the one at the beginning.
	for (const found of ` ${masked}`.matchAll(rule)) {
		const kind = found.findIndex((marks, group) => group > 0 && marks);
		if (kind === -1) continue;
		const size = found[kind].length;
		runs.set(found.index + found[0].length - size - 1, { size, opens: kind === 3 || kind === 4, both: kind > 4 });
	}
	return runs;
}

/**
 * Behind an opener Marked adds the marks that open and takes away those that close, and the opener closes when none of its own are
 * left. This is the lowest sum an opener can meet, for every place where one can end. Infinity: nothing can close it.
 */
function lowestSums(length, runs, weigh) {
	const lowest = new Array(length + 1).fill(Infinity);
	for (let at = length - 1; at >= 0; at--) {
		const run = runs.get(at);
		lowest[at] = run ? weigh(run) + Math.min(0, lowest[at + run.size]) : lowest[at + 1];
	}
	return lowest;
}

/**
 * The pairs of "**" that are one only because a letter of these scripts touches them, as [place of the first, place of the last]. The
 * most pairs win, so that no mark of a sentence is left over. Of two ways with as many, the one that needs less of this rule wins:
 * "**kwargs 예:**굵게**는" stays as CommonMark has it. Longer runs such as "***" count with the marks they pair with, but this rule never
 * makes one a pair.
 */
function pairsAtCjk(masked, runs) {
	const [ends, starts] = [ENDS_AT_CJK, STARTS_AT_CJK].map((rule) => new Set(Array.from(masked.matchAll(rule), (found) => found.index + found[0].length - 2)));
	// A pair counts more than all the points that the bent ends and starts of the text can lose.
	const pair = masked.length;
	// The best way up to here: with every pair closed, and with one still open.
	let closed = { score: 0 }, open;
	for (const [at, { size, opens, both }] of runs) {
		if (size < 2) continue;
		const long = size > 2, bentEnd = ends.has(at), bentStart = starts.has(at);
		const end = open && (bentEnd ? !open.long : !opens && !(long && open.bent))
			? { ...open, to: at, bent: open.bent || bentEnd, score: open.score + pair - Number(bentEnd) } : closed;
		const start = opens || both || bentStart ? { from: at, long, bent: bentStart, score: closed.score - Number(bentStart), before: closed } : open;
		if (end.score > closed.score) closed = end;
		if (!(open?.score > start?.score)) open = start;
	}
	const pairs = [];
	for (let way = closed; way.before; way = way.before) if (way.bent) pairs.push([way.from, way.to]);
	return pairs.reverse();
}

/** [masked] with "++" for the "**" at each of [places], as Marked writes escaped marks. */
function hidden(masked, places) {
	let text = "", from = 0;
	for (const at of places) {
		text += `${masked.slice(from, at)}++`;
		from = at + 2;
	}
	return text + masked.slice(from);
}

/** Rules for one text: a token, `false` hands a mark to Marked, and `undefined` leaves it as typed, which is what Marked says after its search. */
export function pairedMarks() {
	// Marked reads the inside of a pair as a paragraph of its own and then goes on in the outer one, so all of them stay here.
	const paragraphs = new Map();

	function paragraphOf(masked) {
		if (!paragraphs.has(masked)) paragraphs.set(masked, { masked, runs: {}, sums: {} });
		return paragraphs.get(masked);
	}

	function runsIn(paragraph, mark, rule) {
		rule.lastIndex = 0;
		return paragraph.runs[mark] ??= runsOf(paragraph.masked, rule);
	}

	/** The pairs of pairsAtCjk by the place where they open, and the paragraph without them, where Marked looks for all others. */
	function cjkIn(paragraph, rule) {
		if (!paragraph.cjk) {
			const pairs = pairsAtCjk(paragraph.masked, runsIn(paragraph, "*", rule));
			paragraph.cjk = { pairs: new Map(pairs), rest: pairs.length === 0 ? paragraph : paragraphOf(hidden(paragraph.masked, pairs.flat())) };
		}
		return paragraph.cjk;
	}

	function closes(src, paragraph, marks, rule, midRun) {
		const mark = marks[0], size = marks.length;
		const { masked, sums } = paragraph, runs = runsIn(paragraph, mark, rule);
		const weighTilde = (run) => run.size !== size ? 0 : run.opens ? size : -size;
		// CommonMark's rules 9 and 10 pass over a run that does both, and one that does both ends the search of an opener inside a run.
		const weigh = (run) => run.opens ? run.size : run.both && size % 3 && (size + run.size) % 3 === 0 ? 0 : run.both && midRun ? Infinity : -run.size;
		const lowest = sums[`${mark}${size % 3}${midRun}`] ??= lowestSums(masked.length, runs, mark === "~" ? weighTilde : weigh);
		const end = masked.length - src.length + size;
		// Right behind an opener Marked passes over the odd star of "__b *c__".
		const first = rule.exec(masked.slice(end));
		const odd = first?.[0].includes(mark) && !first.slice(1).some(Boolean);
		return lowest[odd ? end + first[0].length : end] <= -size;
	}

	return {
		emStrong(src, masked, before) {
			const marks = /^(?:\*+|_+)/.exec(src)?.[0];
			if (!marks) return undefined;
			const { emStrongRDelimAst, emStrongRDelimUnd } = this.rules.inline;
			const paragraph = paragraphOf(masked);
			if (marks[0] === "_") return closes(src, paragraph, marks, emStrongRDelimUnd, before === "_") ? false : undefined;
			const { pairs, rest } = cjkIn(paragraph, emStrongRDelimAst);
			const at = masked.length - src.length;
			if (pairs.has(at)) {
				const text = src.slice(2, pairs.get(at) - at);
				return { type: "strong", raw: `**${text}**`, text, tokens: this.lexer.inlineTokens(text) };
			}
			if (!closes(src, rest, marks, emStrongRDelimAst, before === "*")) return undefined;
			return this.constructor.prototype.emStrong.call(this, src, rest.masked, before);
		},
		// Single tildes stay inline text (bug 503).
		del(src, masked) {
			return src.startsWith("~~") && closes(src, paragraphOf(masked), "~~", this.rules.inline.delRDelim) ? false : undefined;
		},
	};
}
