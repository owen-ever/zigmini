// The side column's own parts: the tickets of the items to check and the folded strip. The drawing helpers that web/usage.js
// and web/workpage.js share are here as well, so the three parts build their elements and keep the keyboard focus through a
// redraw in one way. A text is always set as text: nothing that comes from the gateway is ever read as HTML.
import strings from "./i18n/insight.js";
import { getLanguage, onLanguageChange, registerStrings, t } from "./i18n.js";
import { relativeTime } from "./workstatus.js";

registerStrings(strings);

/** The providers of GET /api/usage under their own names, which no language changes. */
export const PROVIDER_NAMES = { claude: "Claude", chatgpt: "ChatGPT" };

export function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function el(doc, tag, className = "", text = "") {
	const node = doc.createElement(tag);
	if (className) node.className = className;
	if (text) node.textContent = text;
	return node;
}

/** Marks [node] as a picture of what its neighbours already say in words, so a screen reader passes it. */
export function mute(node) {
	node.setAttribute("aria-hidden", "true");
	return node;
}

export function icon(doc, name, size) {
	const node = mute(el(doc, "i", "i"));
	node.setAttribute("style", size ? `--i: var(--i-${name}); --i-size: ${size}px` : `--i: var(--i-${name})`);
	return node;
}

/** A button. [focus] names it among the controls of its part, so a redraw can give the keyboard focus back to it. */
export function button(doc, className, focus, onPress) {
	const node = el(doc, "button", className);
	node.type = "button";
	node.dataset.focus = focus;
	node.addEventListener("click", () => onPress());
	return node;
}

/** A part's title, which takes the keyboard focus when the control that had it is gone after a redraw. */
export function heading(doc, tag, className, text) {
	const node = el(doc, tag, className, text);
	node.tabIndex = -1;
	node.dataset.focus = "title";
	return node;
}

/** Puts the keyboard focus on the control of [root] named [focus]; false when there is none. A name is compared, never made a selector. */
export function focusOn(root, focus) {
	for (const control of root.querySelectorAll("[data-focus]")) {
		if (control.dataset.focus !== focus) continue;
		control.focus();
		return true;
	}
	return false;
}

/**
 * Draws [root] again and keeps the keyboard focus inside it: on the control with the same name, on the one named [to] when
 * the draw replaces the control that was pressed, and on the part's title when that control is gone.
 */
export function keepFocus(root, draw, to) {
	const active = root.ownerDocument.activeElement;
	const held = root.contains(active) ? to ?? active.dataset.focus : undefined;
	draw();
	if (held !== undefined && !focusOn(root, held)) focusOn(root, "title");
}

export function locale() {
	return getLanguage() === "ko" ? "ko-KR" : "en-US";
}

/** Every time of the page is in the 24-hour form, in both languages (web/app.js timeLabel). */
const CLOCK = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };

export function clockTime(at) {
	return new Date(at).toLocaleTimeString(locale(), CLOCK);
}

/** How many days before the day of [now] the day of [at] is, in the viewer's zone: 0 today, 1 yesterday. */
export function daysAgo(at, now) {
	// The date as the viewer's calendar has it, counted on a clock without daylight saving: two dates are whole days apart.
	const day = (time) => {
		const date = new Date(time);
		return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
	};
	return (day(now) - day(at)) / 86_400_000;
}

/** When something was read or will reset: the clock time on the day of [now], the date with it on any other day. */
export function stamp(at, now) {
	if (daysAgo(at, now) === 0) return clockTime(at);
	return new Date(at).toLocaleString(locale(), { month: "short", day: "numeric", ...CLOCK });
}

/** How many tickets the side column shows; the inbox has them all. */
export const TICKETS_SHOWN = 3;

/** The ones that wait come before the done ones, so a newer done item never hides one that still waits; in each the newest first. */
export function ticketsOf(items) {
	return [...items].sort((a, b) => Number(a.done) - Number(b.done) || Date.parse(b.at) - Date.parse(a.at)).slice(0, TICKETS_SHOWN);
}

export function createTodo({ section, open, openAll, now = Date.now }) {
	const doc = section.ownerDocument;
	let items = [];

	function ticket(item, place) {
		const row = el(doc, "li", item.done ? "ticket done" : "ticket");
		const body = el(doc, "div", "ticket-body");
		const number = mute(el(doc, "span", "ticket-no", t("todo.number", { number: String(place).padStart(2, "0") })));
		const meta = [item.from, relativeTime(item.at, now())].filter(Boolean).join(" · ");
		body.append(number, el(doc, "span", "ticket-title", item.title), el(doc, "span", "ticket-meta", meta));
		const stub = el(doc, "div", "ticket-stub");
		if (item.done) {
			body.append(el(doc, "span", "ticket-stamp", t("todo.done")));
			mute(stub).append(icon(doc, "circle-check", 18), el(doc, "span", "", t("todo.used")));
		} else {
			const check = button(doc, "glass ticket-open", `open:${item.id}`, () => open(item.id));
			check.textContent = t("todo.check");
			check.setAttribute("aria-label", t("todo.check.label", { title: item.title }));
			stub.append(check);
		}
		row.append(body, mute(el(doc, "span", "ticket-tear")), stub);
		return row;
	}

	function draw() {
		const head = el(doc, "div", "todo-head");
		const title = heading(doc, "h2", "todo-title", t("todo.title"));
		title.id = "todo-title";
		const all = button(doc, "insight-link", "all", openAll);
		all.append(el(doc, "span", "", t("todo.all")), icon(doc, "arrow-up-right", 12));
		head.append(title, all);
		const shown = ticketsOf(items);
		const list = el(doc, "ol", "tickets");
		list.append(...shown.map((item, index) => ticket(item, index + 1)));
		section.replaceChildren(head, shown.length > 0 ? list : el(doc, "p", "todo-empty", t("todo.empty")));
	}

	onLanguageChange(() => keepFocus(section, draw));
	return {
		render(next) {
			items = next;
			keepFocus(section, draw);
		},
	};
}

export function createStrip({ el: root, unfold, now = Date.now }) {
	const doc = root.ownerDocument;
	let shown = { usage: null, reached: [], works: 0, decisions: 0 };

	function tile(name, picture, label, value, said) {
		const node = button(doc, "strip-tile", name, () => unfold(name));
		node.setAttribute("aria-label", said);
		node.append(icon(doc, picture, 18), el(doc, "span", "strip-label", label), el(doc, "span", "strip-value", value));
		return node;
	}

	/**
	 * The number alone does not say whose it is, so this tile keeps its tip (web/tooltip.js), which names the account. The number is about the week
	 * alone: while an account is at its five-hour limit ([reached], web/usage.js usageReached) a warning stands in the tile's corner, one for any
	 * number of them, and the tip and the name say after their own words which accounts they are, as a screen reader has no tip to read. The
	 * stylesheet takes the mark out of the tile's flow, so nothing in the tile moves when it comes and goes, and without such an account the tile
	 * is what it was before the mark (improvement 1062).
	 */
	function usageTile(usage, reached) {
		const value = usage === null ? null : t(`usage.value.${usage.side}`, { percent: usage.percent });
		const limits = reached.map(reachedSaid).join(" ");
		// The words that the tile has without a mark end without a full stop.
		const said = (words) => (limits ? `${words}. ${limits}` : words);
		const node = tile("usage", "usage", t("strip.usage"), usage === null ? "-" : `${usage.percent}%`, said(value === null ? t("strip.usage") : `${t("strip.usage")}: ${value}`));
		node.setAttribute("data-tip-keep", "");
		node.setAttribute("data-tip-beside", "");
		node.setAttribute("title", said(usageSaid(usage)));
		if (limits) {
			const mark = icon(doc, "triangle-alert", 14);
			mark.classList.add("strip-reached");
			node.append(mark);
		}
		return node;
	}

	/** The usage tile in words: the value, and which account's weekly limit it is. */
	function usageSaid(usage) {
		if (usage === null) return t("strip.usage.none");
		const basis = usage.basis === "average" && usage.accounts === 1 ? "single" : usage.basis;
		return t(`strip.usage.${basis}`, { value: t(`usage.value.${usage.side}`, { percent: usage.percent }), provider: PROVIDER_NAMES[usage.provider], number: usage.number, count: usage.accounts });
	}

	/**
	 * One account at its five-hour limit in words. The time is the clock time of the reset, with the date on another day, and not the time that is
	 * left: the words stay right while nothing is drawn again. A limit that names no reset has the sentence without one.
	 */
	function reachedSaid({ provider, number, resetsAt }) {
		const whose = { provider: PROVIDER_NAMES[provider], number };
		return resetsAt === null ? t("strip.usage.reached.open", whose) : t("strip.usage.reached", { ...whose, time: stamp(resetsAt, now()) });
	}

	function draw() {
		const { usage, reached, works, decisions } = shown;
		const open = button(doc, "glass strip-unfold", "unfold", unfold);
		open.setAttribute("aria-label", t("strip.unfold"));
		open.append(icon(doc, "panel-right-open", 18));
		const box = el(doc, "div", "strip");
		box.append(
			open,
			usageTile(usage, reached),
			tile("work", "activity", t("strip.works"), String(works), t("strip.works.label", { count: works })),
			tile("todo", "inbox", t("strip.todo"), String(decisions), t("strip.todo.label", { count: decisions })),
		);
		root.replaceChildren(box);
	}

	onLanguageChange(() => keepFocus(root, draw));
	return {
		render(next) {
			shown = next;
			keepFocus(root, draw);
		},
	};
}
