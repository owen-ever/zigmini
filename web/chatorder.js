// Bug 82: the chat list follows the gateway's seq order, even when live frames arrive before the "missed events"
// history page after a reconnect. Each top-level row carries its place:
// - a row from a stored event sits at that event's seq (data-order);
// - a seq-less row (for example a live notice without seq) sits after the newest seq known when it arrived;
// - a streaming answer that has no seq yet (data-live) stays last until its message.final gives it a seq.

/** The place of a top-level row, or null for a streaming row (always at the tail) or an unplaced node. */
export function rowOrder(el) {
	if (el.dataset?.live !== undefined || el.dataset?.order === undefined) return null;
	return Number(el.dataset.order);
}

/** Puts `row` (new or already in `list`) at `order` in seq order; `order === null` keeps it last as a streaming row. */
export function placeRow(list, row, order) {
	if (row.parentNode === list) list.removeChild(row);
	if (order === null) {
		row.dataset.live = "";
		delete row.dataset.order;
		list.appendChild(row);
		return;
	}
	delete row.dataset.live;
	row.dataset.order = String(order);
	// Rows stay sorted and a new event usually goes near the end, so the scan starts at the tail.
	let before = null;
	for (let el = list.lastElementChild; el; el = el.previousElementSibling) {
		const placed = rowOrder(el);
		if (placed !== null && placed <= order) break;
		before = el;
	}
	list.insertBefore(row, before);
}

/** Events of a history page that are not on screen yet (by seq), so a replayed or live-delivered event never shows twice. */
export function unseenEvents(events, seen) {
	return events.filter((e) => typeof e.seq === "number" && !seen.has(e.seq));
}
