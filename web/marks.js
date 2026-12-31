// For every "**", "*", "_" and "~~" Marked looks for the closing mark up to the end of the paragraph, and it forgets when there
// was none. So an answer with many open marks ("**kwargs", "**/*.ts") took four times as long when it was twice as long (bug 978).
// Here each paragraph is read once to find out which marks can close at all. Only those go to Marked, which pairs them as before:
// this decides about time and never about looks.

/** The runs of one mark in a paragraph, by their place. [rule] is Marked's: its groups 1 and 2 close, 3 and 4 open, 5 and 6 do both. */
function runsOf(masked, rule) {
	const runs = new Map();
	for (const found of masked.matchAll(rule)) {
		const kind = found.findIndex((marks, group) => group > 0 && marks);
		if (kind === -1) continue;
		const size = found[kind].length;
		runs.set(found.index + found[0].length - size, { size, opens: kind === 3 || kind === 4, both: kind > 4 });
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

/** Rules for one text: `false` hands a mark to Marked, `undefined` leaves it as typed, which is what Marked says after its search. */
export function pairedMarks() {
	// Marked reads the inside of a pair as a paragraph of its own and then goes on in the outer one, so all of them stay here.
	const paragraphs = new Map();

	function closes(src, masked, marks, rule, midRun) {
		const mark = marks[0], size = marks.length;
		if (!paragraphs.has(masked)) paragraphs.set(masked, { runs: {}, sums: {} });
		const { runs, sums } = paragraphs.get(masked);
		rule.lastIndex = 0;
		runs[mark] ??= runsOf(masked, rule);
		const weighTilde = (run) => run.size !== size ? 0 : run.opens ? size : -size;
		// CommonMark's rules 9 and 10 pass over a run that does both, and one that does both ends the search of an opener inside a run.
		const weigh = (run) => run.opens ? run.size : run.both && size % 3 && (size + run.size) % 3 === 0 ? 0 : run.both && midRun ? Infinity : -run.size;
		const lowest = sums[`${mark}${size % 3}${midRun}`] ??= lowestSums(masked.length, runs[mark], mark === "~" ? weighTilde : weigh);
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
			return closes(src, masked, marks, marks[0] === "*" ? emStrongRDelimAst : emStrongRDelimUnd, before === marks[0]) ? false : undefined;
		},
		// Single tildes stay inline text (bug 503).
		del(src, masked) {
			return src.startsWith("~~") && closes(src, masked, "~~", this.rules.inline.delRDelim) ? false : undefined;
		},
	};
}
