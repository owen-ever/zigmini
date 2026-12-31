// Whether a chat follows its end, and the smooth moves of the two buttons over it.
//
// What comes new pulls a list that follows down to its end. The user takes it away from there and brings it back:
// - By hand, and the direction decides (bug 895). The first step up lets go, however small: read by the distance alone, a list that is
//   scrolled up slowly still stood within `slack` of its end, and the next piece of an answer pulled it back. A step down that comes
//   within `slack` of the end follows again, and so does one to the end that was on the screen when more has come since.
// - With a button, and the place where the move goes decides, once, when it starts (bug 894). No step of the move is read. The move is
//   over with the first step that leaves its goal again, when the user's own hand takes the list, or when the page sets the pin itself.
// A list also moves when nobody scrolls it: its text gets shorter, its window or the field under it changes its height, older rows come in
// above. None of that is a step of the user. The page puts the list somewhere through `place`, so the next step is measured from there.

/** The steps of one scroll come closer together than this. */
const ONE_SCROLL_MS = 400;
/** Less of a row than this at the upper edge of the list is no line that anybody reads. */
const LINE_PX = 30;

export function createFollow(list, slack) {
	let pinned = true;
	/** Where the last move goes, whether it goes up, and whether the list has been there; null when nothing is left of a move. */
	let move = null;
	/** `at`: when the user's step was, and nothing for what the page did. */
	const look = (at = -Infinity) => ({ at, top: list.scrollTop, height: list.scrollHeight, view: list.clientHeight });
	const left = ({ top, height, view }) => height - top - view;
	/** The list as its last step, or the page, left it. */
	let seen = look();

	/** A step of the list that is no button's: from `before` to what is seen now. */
	function read(before) {
		const off = left(seen);
		// A busy page hears of a step late, and more has come meanwhile. The user went to the end that the step before saw.
		const landed = seen.at - before.at < ONE_SCROLL_MS && Math.abs(before.height - before.view - seen.top) < 2;
		if (off < 1) pinned = true;
		else if (seen.top > before.top) pinned ||= landed || (off <= slack && off < left(before));
		// A list that got shorter, or whose height changed, may have been moved by that.
		else if (seen.top < before.top && seen.height >= before.height && seen.view === before.view) pinned = false;
	}

	function moveTo(top) {
		const end = list.scrollHeight - list.clientHeight;
		const goal = Math.min(Math.max(top, 0), end);
		const way = goal - list.scrollTop;
		pinned = way > -1 && end - goal <= slack;
		move = null;
		// Nothing would move, so nothing would say that the move is over.
		if (Math.abs(way) < 1) return;
		move = { goal, up: way < 0, there: false };
		list.scrollTo({ top: goal, behavior: "smooth" });
	}

	function place(top) {
		list.scrollTop = top;
		seen = look();
	}

	list.addEventListener("scroll", (event) => {
		const before = seen;
		seen = look(event.timeStamp);
		if (move !== null) {
			const off = seen.top - move.goal;
			if (Math.abs(off) < 1) {
				move.there = true;
				return;
			}
			// Past the goal is over too: a list that follows jumps to an end that has grown since.
			if (!move.there && (move.up ? off > 0 : off < 0)) return;
			move = null;
		}
		// Less than a pixel is how the browser rounds. Steps that small add up.
		if (Math.abs(seen.top - before.top) < 1) seen.top = before.top;
		read(before);
	});
	for (const hand of ["wheel", "touchstart", "pointerdown", "keydown"]) {
		list.addEventListener(hand, () => {
			// A move down that is stopped on its way has not reached the end. One up has let go already.
			if (move !== null && !move.there) pinned &&= left(look()) <= slack;
			move = null;
		}, { passive: true });
	}

	return {
		get pinned() { return pinned; },
		set pinned(value) {
			move = null;
			pinned = value;
		},
		/** Something new came while the list did not follow. */
		unread: false,
		moveTo,
		/** The page puts the list there. Whether it follows stays as it is. */
		place,
		/**
		 * The page takes the user there at once, as if a button's move had just ended: the list doesn't follow from there, even where that
		 * is its end, until the user goes on by hand.
		 */
		jumpTo(top) {
			place(top);
			pinned = false;
			move = { goal: seen.top, there: true };
		},
		toEnd() { place(list.scrollHeight); },
		/**
		 * The page hides rows of the list, or shows them again. A list that follows stays at its end. In any other the text that is read stays
		 * where it is: the first row that can be read and is still there afterwards holds the list, and without one the list ends above. The
		 * row holds by its lower edge, because one that loses the row before it can get a heading of its own.
		 */
		keep(rows, change) {
			move = null;
			const edge = list.getBoundingClientRect().top;
			const below = rows.map((row) => ({ row, box: row.getBoundingClientRect() })).filter(({ box }) => box.height > 0 && box.bottom > edge + LINE_PX);
			change();
			if (pinned) {
				place(list.scrollHeight);
				return;
			}
			const held = below.find(({ row }) => row.getBoundingClientRect().height > 0);
			if (held) place(list.scrollTop + held.row.getBoundingClientRect().bottom - held.box.bottom);
		},
		/** Older rows of this height came in above, and the page has put the list back by it: a move goes on to the same row. */
		shift(height) {
			if (move === null) return;
			if (move.there) move.goal += height;
			else moveTo(move.goal + height);
		},
	};
}
