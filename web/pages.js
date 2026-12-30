// The screens of the menu (chat, inbox, work, settings): one shows at a time. Every screen keeps its own open and close in
// app.js; those tell this module, which closes the screen before, marks the menu and lets style.css lay the page out through
// data-page. It also decides how much room the side column gets, and moves the one work status drawing and the usage panel to
// the screen that shows them, so neither exists twice.

import { slideMark } from "./motion.js";

export const FOLD_KEY = "zgw.insight.folded";
/** Below this width the side column starts folded, and opening it narrows the menu to its icons. */
const WIDE = 1280;
/** Below this width an open column would leave the chat too narrow to read, so it lies over the chat (style.css). */
const OVER = 1024;
/** Up to this width the menu is always narrow. */
const RAIL = 900;
/** Up to this width the page is a phone's: the menu is a bar at the bottom and there is no side column (style.css). */
export const PHONE = 640;

/** The user's choice of the side column in this browser, or null while there is none. */
export function readFold(storage) {
	const value = storage.getItem(FOLD_KEY);
	return value === null ? null : value === "1";
}

/**
 * `choice` is the user's for a page where the column has its own place. A page below OVER starts folded whatever it is, or a
 * zoomed-in page would open covered; `peek` says that the column was opened there. `detail` and `events`: the work's detail or the
 * event log stands in the column's place, and neither folds.
 */
export function layoutOf(width, { choice = null, peek = false, detail = false, events = false } = {}) {
	const phone = width <= PHONE;
	const over = !phone && width < OVER;
	const folded = width < OVER ? !peek : choice ?? width < WIDE;
	return { folded, over, rail: !phone && (width <= RAIL || (width < WIDE && (detail || (!over && (events || !folded))))), phone };
}

/**
 * `close`: how each screen but the chat is closed. `marks`: the menu's control of each screen, a function because the chat's is
 * drawn again with the conversations. `menu` holds those controls. `home` and `work` are where the drawing and the usage panel
 * stand. `events`: whether the event log is open.
 */
export function createPages({ app, win, storage, close, marks, menu, home, work, events, moved }) {
	let at = "chat";
	let choice = readFold(storage);
	let peek = false;
	let layout = measure();

	function measure() {
		return layoutOf(win.innerWidth, { choice, peek, detail: at === "work", events: at !== "settings" && events() });
	}

	/** Gives the mark of the menu to the control of the screen that shows, at once: for a new language and for a control that is drawn again. */
	function mark() {
		for (const [page, control] of Object.entries(marks)) {
			const el = control();
			if (page === at) el?.setAttribute("aria-current", "page");
			else el?.removeAttribute("aria-current");
		}
	}

	function place() {
		const onWork = at === "work";
		if (onWork) work.slot.append(home.status);
		else home.body.insertBefore(home.status, home.todo);
		if (onWork && layout.phone) work.body.prepend(home.usage);
		else home.body.prepend(home.usage);
		moved(at);
	}

	function render() {
		app.dataset.page = at;
		app.classList.toggle("insight-folded", layout.folded);
		app.classList.toggle("rail", layout.rail);
		// The control of another screen gets the mark on a way from the one it leaves (web/motion.js). The same control keeps it, so a
		// new layout moves nothing; the chat of an agent has no control, and then there is no place to go to.
		const to = marks[at]();
		if (to) slideMark(to, mark, menu);
		else mark();
		place();
	}

	/** On a phone the browser's Back leaves a screen for the chat: every screen but the chat is one history entry. */
	function remember(from) {
		if (!layout.phone) return;
		if (from === "chat") win.history.pushState({ page: at }, "");
		else if (at !== "chat") win.history.replaceState({ page: at }, "");
		else if (win.history.state?.page) win.history.back();
	}

	function show(page) {
		if (page === at) return;
		const from = at;
		at = page;
		peek = false;
		layout = measure();
		close[from]?.();
		render();
		remember(from);
	}

	function relayout() {
		if (win.innerWidth >= OVER) peek = false;
		const next = measure();
		if (Object.keys(next).every((key) => next[key] === layout[key])) return;
		layout = next;
		render();
	}

	win.addEventListener("popstate", () => {
		// The step back of remember() ends later: a screen opened meanwhile has its own entry, and landing on one leaves nothing.
		if (!win.history.state?.page) show("chat");
	});
	win.addEventListener("resize", relayout);
	render();
	return {
		show,
		/** A screen that closes itself goes back to the chat; one that was closed for another screen changes nothing. */
		left(page) {
			if (page === at) show("chat");
		},
		mark,
		get at() { return at; },
		/** Below OVER the column is only looked at, so the choice for a wider page stays as it was. */
		fold(folded) {
			if (layout.over) peek = !folded;
			else {
				choice = folded;
				storage.setItem(FOLD_KEY, folded ? "1" : "0");
			}
			relayout();
		},
		/** The event log opened or closed. */
		relayout,
	};
}
