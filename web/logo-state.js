// Which state the logo shows: the open menu and what happens in it. No drawing and no socket here: web/app.js tells the news,
// web/logo.js draws the state. The states are the ones of web/zig.js.

/** Quiet for this long, and Zig rests. */
export const REST_MS = 5 * 60_000;
/** A state stays at least this long, so quick changes do not flicker. A question that waits for the user shows at once. */
export const HOLD_MS = 800;
/** Words or an answer that went to a work begin no turn of Zig's. After this long without one Zig is quiet again. */
export const UNHEARD_MS = 10_000;

/**
 * page: the open menu. turn: Zig's turn runs. heard: the user sent words that Zig has not taken up yet. doing: the last thing Zig did
 * since then ("work" | "talk" | null). asks: questions that wait for the user. answered: the user answered one, and what follows is not
 * over. running, ended: works that run, and works that are done and still have their slot. quiet: ms since anyone spoke or worked.
 */
export function logoState({ page, turn, heard, doing, asks, answered, running, ended, quiet }) {
	if (page === "inbox") {
		if (answered) return "work";
		if (asks > 0) return "call";
		if (turn) return "work";
	}
	if (page === "work") {
		if (running > 0) return "hand";
		if (ended > 0) return "done";
	}
	// The chat, and every screen that has nothing of its own to tell. A turn nobody spoke for, or one the page opened in, is work.
	if (turn || heard) return doing ?? (heard ? "listen" : "work");
	return quiet >= REST_MS ? "rest" : "wait";
}

/** The news of the work status: `slots` as web/workstatus.js shows them. A work between its turns that waits for its sub-tasks runs. */
export function boardNews(slots) {
	const count = (is) => slots.filter((slot) => slot !== null && is(slot)).length;
	return { running: count((slot) => slot.state === "running" || slot.waitingFor === "children"), ended: count((slot) => slot.state === "completed") };
}

/** Collects the news and calls `show` with every new state. The answer takes the news: any of the fields of logoState but `quiet`. */
export function followLogoState({ show, now = () => performance.now(), later = setTimeout, drop = clearTimeout }) {
	const known = { page: "chat", turn: false, heard: false, doing: null, asks: 0, answered: false, running: 0, ended: 0 };
	let shown = null, shownAt = 0, spokeAt = now(), saidAt = 0, timer = 0;

	function render() {
		drop(timer);
		const at = now(), said = known.heard || known.answered;
		if (said && !known.turn && at - saidAt >= UNHEARD_MS) Object.assign(known, { heard: false, answered: false, doing: null });
		const quiet = at - spokeAt, next = logoState({ ...known, quiet });
		const held = shown === null || next === "call" ? 0 : HOLD_MS - (at - shownAt);
		if (next !== shown && held <= 0) {
			shown = next;
			shownAt = at;
			show(next);
		}
		const waits = [];
		if (next !== shown) waits.push(held);
		if (!known.turn && (known.heard || known.answered)) waits.push(UNHEARD_MS - (at - saidAt));
		if (!known.turn && quiet < REST_MS) waits.push(REST_MS - quiet);
		if (waits.length > 0) timer = later(render, Math.min(...waits));
	}

	render();
	return (news) => {
		if (news.heard) known.doing = null;
		const over = news.turn === false && known.turn;
		if (over) Object.assign(known, { heard: false, answered: false, doing: null });
		if (news.heard || news.answered) saidAt = now();
		if (news.heard || news.doing || over) spokeAt = now();
		Object.assign(known, news);
		render();
	};
}
