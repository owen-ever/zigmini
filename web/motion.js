// Opening and closing (web/DESIGN.md 6). The stylesheets glide every part by themselves: a part's state changes at once and
// its picture follows. This module is for the one thing a stylesheet cannot do: a part that closes and then shows something
// else, or nothing, keeps what it shows until its picture is gone. It starts no timer; it hears the browser's own moves.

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
