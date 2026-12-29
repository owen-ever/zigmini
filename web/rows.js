// How the rows of the transcript belong together: the day above the first message of each day, and the rows of one reply under
// one heading. Both are marks on the rows (data-day, the class "follow"), which style.css draws, so no element is added between
// the rows that the history is placed by.

function dayOf(date) {
	return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** "Today · December 29", "Yesterday · December 28", or the date with its weekday. */
export function dayLabel(at, now, locale, t) {
	const yesterday = new Date(now);
	yesterday.setDate(now.getDate() - 1);
	const near = dayOf(at) === dayOf(now) ? "chat.today" : dayOf(at) === dayOf(yesterday) ? "chat.yesterday" : null;
	const date = at.toLocaleDateString(locale, near ? { month: "long", day: "numeric" } : { year: at.getFullYear() === now.getFullYear() ? undefined : "numeric", month: "long", day: "numeric", weekday: "long" });
	return near ? `${t(near)} · ${date}` : date;
}

/** Marks the first row of each day and takes the mark from every other; a row whose mark is right is left alone. */
export function markDays(rows, now, locale, t) {
	let last = null;
	for (const row of rows) {
		const at = new Date(row.dataset.at);
		const day = dayOf(at);
		const label = day === last ? undefined : dayLabel(at, now, locale, t);
		last = day;
		if (row.dataset.day === label) continue;
		if (label === undefined) delete row.dataset.day;
		else row.dataset.day = label;
	}
}

/**
 * One reply, one heading. The rows of an agent that follow each other (a notice, a step, the answer, a question) hang under
 * the name and time of the first; the own time of a later row shows on hover and focus. `answered` makes the mark that the
 * first row's heading carries once the reply has its answer (a row with data-answered). A row that shows only the thinking is
 * hidden without the event panel, so it never carries the heading of the others.
 */
export function groupReplies(rows, answered) {
	const replies = [];
	let reply = null;
	for (const row of rows) {
		const spoken = row.matches(".msg:not(.mine)");
		if (spoken && row.classList.contains("thinking-only")) continue;
		if (!spoken && !row.classList.contains("progress")) {
			reply = null;
			continue;
		}
		const follows = reply !== null && row.dataset.day === undefined;
		row.classList.toggle("follow", follows);
		if (spoken && !follows) replies.push(reply = { head: row.querySelector(".msg-head"), answered: false });
		if (reply && row.dataset.answered !== undefined) reply.answered = true;
		if (follows) row.querySelector(".msg-state")?.remove();
	}
	for (const { head, answered: done } of replies) {
		const mark = head.querySelector(".msg-state");
		if (done && !mark) head.append(answered());
		else if (!done) mark?.remove();
	}
}
