// How the rows of the transcript belong together: the line with the date above the first row of each day, and the rows of one
// reply under one heading. The line is an element of its own between the rows (style.css .day-line): a row can be hidden, and a
// step is a box that the line has to stand outside of. It is no row, so whoever walks the rows of a box steps over it.

const DAY_LINE = "day-line";

/** The day in the time zone of this device, as a number that grows from day to day. */
function dayOf(date) {
	return date.getFullYear() * 10_000 + date.getMonth() * 100 + date.getDate();
}

/** Whether two times stand under the same line. */
export function sameDay(one, other) {
	return dayOf(new Date(one)) === dayOf(new Date(other));
}

/** "Today · December 29", "Yesterday · December 28", or the date with its weekday. */
export function dayLabel(at, now, locale, t) {
	const yesterday = new Date(now);
	yesterday.setDate(now.getDate() - 1);
	const near = dayOf(at) === dayOf(now) ? "chat.today" : dayOf(at) === dayOf(yesterday) ? "chat.yesterday" : null;
	const date = at.toLocaleDateString(locale, near ? { month: "long", day: "numeric" } : { year: at.getFullYear() === now.getFullYear() ? undefined : "numeric", month: "long", day: "numeric", weekday: "long" });
	return near ? `${t(near)} · ${date}` : date;
}

/**
 * Puts the line of each day above its first row, and takes away every other line in `list`. `rows` come in the order they stand
 * in, each with its time (data-at). A day begins only after the days above it: a row that stands lower than its time says, such
 * as a text that still waits to be sent, never brings an earlier day back. A line that is right is left alone.
 */
export function drawDays(list, rows, now, locale, t) {
	const spare = new Map();
	for (const line of list.querySelectorAll(`.${DAY_LINE}`)) spare.set(line.dataset.day, line);
	let last = 0;
	for (const row of rows) {
		const at = new Date(row.dataset.at);
		const day = dayOf(at);
		if (!(day > last)) continue;
		last = day;
		const line = spare.get(String(day)) ?? dayLine(list, day);
		spare.delete(String(day));
		const label = dayLabel(at, now, locale, t);
		if (line.textContent !== label) line.textContent = label;
		if (row.previousElementSibling !== line) row.parentElement.insertBefore(line, row);
	}
	for (const line of spare.values()) line.remove();
}

/** A heading, so that a screen reader reads the date and can go from day to day. */
function dayLine(list, day) {
	const line = list.ownerDocument.createElement("div");
	line.className = DAY_LINE;
	line.dataset.day = day;
	line.setAttribute("role", "heading");
	line.setAttribute("aria-level", "3");
	return line;
}

/** The line of the day that begins with this row, or null. */
export function lineAbove(row) {
	const above = row.previousElementSibling;
	return above?.classList.contains(DAY_LINE) ? above : null;
}

/** The rows of a box without the lines between them. */
export function rowsOf(box) {
	return [...box.children].filter((row) => !row.classList.contains(DAY_LINE));
}

/** Brings the rows of a box into the given order. A row that is in its place is not touched, and a line between two is no row. */
export function placeRows(box, rows) {
	let next = box.firstElementChild;
	for (const row of rows) {
		while (next?.classList.contains(DAY_LINE)) next = next.nextElementSibling;
		if (next === row) next = row.nextElementSibling;
		else box.insertBefore(row, next);
	}
}

/**
 * One reply, and its headings. The rows of an agent that follow each other (a notice, a step, the answer, a question) are one reply. A
 * reply starts with a heading, and inside it words have one again when the time they show is not the time in the heading above them
 * (improvement 936). The other rows hang under that heading; their own time shows on hover and focus. A step has no heading, and its time
 * counts for none. A new day begins a new reply. `answered` makes the mark that the first heading of a reply carries once the reply has
 * its answer (a row with data-answered). A row that shows only the thinking is hidden without the event panel, so it never carries the
 * heading of the others.
 *
 * Inside a reply the line at the left breaks behind every message that is one of its own: an answer that can be referred to (a row
 * with data-ref-seq) and a card (data-asks). A notice and a step belong to the message behind them. The row that shows first behind
 * the break stands apart, so a hidden row neither takes the gap away nor doubles it: without the event panel (`panel`) the thinking is
 * hidden and so is a step with another right behind it, and without `steps` every step is.
 */
export function groupReplies(rows, answered, { panel = true, steps = true } = {}) {
	const replies = [];
	let reply = null, shown, over = false;
	for (const row of rows) {
		if (lineAbove(row)) reply = null;
		const spoken = row.matches(".msg:not(.mine)"), step = row.classList.contains("progress");
		if (!spoken && !step) {
			reply = null;
			continue;
		}
		const goesOn = reply !== null, thinking = spoken && row.classList.contains("thinking-only");
		row.classList.toggle("apart", goesOn && over);
		if (step ? steps && (panel || !row.nextElementSibling?.classList.contains("progress")) : panel || !thinking) over = false;
		if (thinking) continue;
		if (row.dataset.refSeq !== undefined || row.dataset.asks !== undefined) over = true;
		const time = row.querySelector(".msg-time")?.textContent;
		row.classList.toggle("follow", goesOn && (step || time === shown));
		if (step) continue;
		shown = time;
		if (goesOn) row.querySelector(".msg-state")?.remove();
		else replies.push(reply = { head: row.querySelector(".msg-head"), answered: false });
		if (row.dataset.answered !== undefined) reply.answered = true;
	}
	for (const { head, answered: done } of replies) {
		const mark = head.querySelector(".msg-state");
		if (done && !mark) head.append(answered());
		else if (!done) mark?.remove();
	}
}
