// Whether the chat follows its end, and the smooth moves of the two buttons over it.
//
// A list that stands within `slack` of its end is pinned: what comes new pulls it down. Bug 894: a move that a button starts at the end is
// still within the slack in its first steps. Read there, the list counted as pinned, and the next piece of an answer pulled it back. So
// the place where a move goes decides, once, when it starts, and no step of the move is read. The move is over with the first step
// that leaves its goal again, when the user's own hand takes the list, or when the page sets the pin itself.
export function createFollow(list, slack) {
	let pinned = true;
	/** Where the last move goes, whether it goes up, and whether the list has been there; null when nothing is left of a move. */
	let move = null;
	const fromEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight;
	const read = () => { pinned = fromEnd() <= slack; };

	function moveTo(top) {
		const end = list.scrollHeight - list.clientHeight;
		const goal = Math.min(Math.max(top, 0), end);
		move = null;
		// Nothing would move, so nothing would say that the move is over.
		if (Math.abs(goal - list.scrollTop) < 1) return read();
		move = { goal, up: goal < list.scrollTop, there: false };
		pinned = !move.up && end - goal <= slack;
		list.scrollTo({ top: goal, behavior: "smooth" });
	}

	list.addEventListener("scroll", () => {
		if (move !== null) {
			const off = list.scrollTop - move.goal;
			if (Math.abs(off) < 1) {
				move.there = true;
				return;
			}
			// Past the goal is over too: a pinned list jumps to an end that has grown since.
			if (!move.there && (move.up ? off > 0 : off < 0)) return;
			move = null;
		}
		read();
	});
	for (const hand of ["wheel", "touchstart", "pointerdown", "keydown"]) {
		list.addEventListener(hand, () => {
			if (move !== null && !move.there) read();
			move = null;
		}, { passive: true });
	}

	return {
		get pinned() { return pinned; },
		set pinned(value) {
			move = null;
			pinned = value;
		},
		/** Something new came while the list was not pinned. */
		unread: false,
		moveTo,
		/** Older rows of this height came in above, and the page has put the list back by it: a move goes on to the same row. */
		shift(height) {
			if (move === null) return;
			if (move.there) move.goal += height;
			else moveTo(move.goal + height);
		},
	};
}
