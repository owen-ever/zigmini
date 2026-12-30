// Opening and closing, and the switches that slide (web/DESIGN.md 6). The stylesheets glide every part by themselves: a part's
// state changes at once and its picture follows. This module is for what a stylesheet cannot do. A part that closes and then
// shows something else, or nothing, keeps what it shows until its picture is gone. The mark of a choice switch and the mark of
// the menu start where they stood. A part that is drawn again keeps the elements that are on their way. A first value stands at once. It starts no
// timer; it hears the browser's own moves.

/**
 * Runs `after` when the picture of a part that has just closed is gone. Where nothing glides (the low-spec switch, reduced
 * motion, a browser without these moves) no picture is left, and `after` runs before this returns. A part that is opened
 * again on the way ends its way out early and `after` runs then, so it has to draw the state it finds.
 */
export function whenGone(part, after) {
	// A move that glides a part ends; an animation of the part's own could run for ever and is no part of its way out.
	const moves = (part.getAnimations?.() ?? []).filter((move) => move.transitionProperty !== undefined);
	if (moves.length === 0) return after();
	void Promise.allSettled(moves.map((move) => move.finished)).then(() => after());
}

/** The chosen part of a group, or null: a radio says so with aria-checked, a tab with aria-selected, the row of a menu with aria-current. */
function chosenOf(group) {
	return group.querySelector('[aria-checked="true"], [aria-selected="true"], [aria-current="page"]');
}

/**
 * Where the mark of the chosen `segment` stands on the screen now, also on its way: its four edges. Null where the page draws
 * no box for the segment, and in a page that cannot tell (an old browser, a test's own page).
 */
function markOf(segment) {
	const view = segment.ownerDocument.defaultView;
	if (!view?.getComputedStyle || segment.getClientRects().length === 0) return null;
	const box = segment.getBoundingClientRect(), mark = view.getComputedStyle(segment, "::before");
	return {
		left: box.left + parseFloat(mark.left), right: box.right - parseFloat(mark.right),
		top: box.top + parseFloat(mark.top), bottom: box.bottom - parseFloat(mark.bottom),
	};
}

/** A time as a stylesheet writes it ("240ms", "0s"), in milliseconds. */
function millis(time) {
	return parseFloat(time) * (time.trim().endsWith("ms") ? 1 : 1000);
}

/**
 * Gives the choice of a group to its part `to` with `choose`, and lets the mark slide there: to the segment of a choice switch
 * (`.segments`, web/style.css), or to the row of the menu whose screen shows (`.side-nav`). `group` holds the parts: their
 * parent, unless the caller names another, as the menu does, whose rows are no siblings. The mark is a picture of the chosen
 * part's own, so it stands right by the layout alone: a new language, font or width of the window moves it at once. Here it
 * only gets a way from where it stood, also when it was on its way, to its place: its four edges move. So it goes sideways in
 * a row and up or down in a column, it is as wide and as high as it has to be at every moment, and its corners and its edge
 * keep their shape. The pace is the page's (web/theme.css), so nothing slides with the low-spec switch or reduced motion.
 * Where the choice stays nothing is measured, and where the group does not show nothing slides. No script follows the move,
 * and nothing is left when it ends.
 */
export function slideMark(to, choose, group = to.parentElement) {
	const from = chosenOf(group), stood = from === null || from === to ? null : markOf(from);
	choose();
	if (stood === null) return;
	const pace = to.ownerDocument.defaultView.getComputedStyle(to);
	const duration = millis(pace.getPropertyValue("--move-open"));
	if (!(duration > 0)) return;
	// The place of the part after the choice: a chosen word is bolder, so the segments are as wide as they are only now.
	const box = to.getBoundingClientRect();
	to.animate({
		left: [`${stood.left - box.left}px`, "0px"], right: [`${box.right - stood.right}px`, "0px"],
		top: [`${stood.top - box.top}px`, "0px"], bottom: [`${box.bottom - stood.bottom}px`, "0px"],
	}, { pseudoElement: "::before", duration, easing: pace.getPropertyValue("--move-ease").trim() });
}

/**
 * Lets `part` stand at once where its moves lead. For the first value a part shows: until then it showed a placeholder, which
 * is no place to come from.
 */
export function arrive(part) {
	for (const move of part.getAnimations?.({ subtree: true }) ?? []) if (move.transitionProperty !== undefined) move.finish();
}

/**
 * Makes `parts` the children of `box`, in their order, and takes every other child out. A part that is there already is not
 * touched: an element that is taken out and put back in loses its move, its focus and its place. So what slides is drawn again
 * by changing it, and only what stands around it is built anew.
 */
export function keep(box, parts) {
	const stay = new Set(parts);
	for (const child of [...box.children]) if (!stay.has(child)) child.remove();
	// What is left stands in the order of `parts`, so a part that is not there goes in front of the one at its place.
	parts.forEach((part, at) => {
		if (box.children[at] !== part) box.insertBefore(part, box.children[at] ?? null);
	});
}
