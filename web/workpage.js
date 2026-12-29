// The Work screen around the drawing: the problem counts in its head, the notes under the drawing and the detail of one work
// beside it. The rows are the board's (workStatusView in web/workstatus.js). What the board does not carry of a work, its start,
// its last activity, its whole reason and its newest reports, is the answer of GET /api/works/<id> (src/work-detail.ts).
// The conversation of a work has no entry here: the operator decided it stays hidden.
import { onLanguageChange, t } from "./i18n.js";
import { button, clockTime, daysAgo, el, focusOn, heading, icon, keepFocus, mute, record, stamp } from "./insight.js";
import { whenGone } from "./motion.js";
import { PHONE } from "./pages.js";
import { relativeTime } from "./workstatus.js";

/** The states by their urgency: while no work is picked, the first work in this order shows. */
export const URGENCY = ["broken", "failed", "unresponsive", "waiting_input", "running", "waiting", "unknown", "completed", "cancelled"];
/** The states that are a problem, in the order of their counts in the screen's head. */
export const TROUBLE = ["failed", "broken", "unresponsive"];
const TONES = { failed: "danger", broken: "danger", unresponsive: "warn", waiting_input: "warn", running: "ok" };
/** The legend under the drawing: the states that share one dot colour on the cards, by the first of them. */
const LEGEND = [["running"], ["waiting_input", "unresponsive"], ["waiting"], ["failed", "broken"], ["completed"]];
/** The dot of a report by its kind; an observation is the watcher saying that something is wrong. */
const REPORT_TONES = { failed: "danger", observation: "warn", question: "warn", waiting: "warn", completed: "ok" };
const SVG = "http://www.w3.org/2000/svg";
/** The owner the board names for a work of the default agent's conversation. */
const MAIN = "main";
const HOUR_MS = 3_600_000;

function toneOf(state) {
	return TONES[state] ?? "plain";
}

/**
 * The dot of a card in the drawing for [state], made of the drawing's own classes (web/workstatus.js, web/style.css), so the
 * legend and the list of problems can never show another colour than the cards do.
 */
function stateDot(doc, state) {
	const circle = doc.createElementNS(SVG, "circle");
	circle.setAttribute("class", "ws-node-dot");
	for (const name of ["cx", "cy", "r"]) circle.setAttribute(name, "4");
	const dot = mute(doc.createElementNS(SVG, "svg"));
	dot.setAttribute("class", `state-dot ws-node ws-${state}`);
	dot.setAttribute("viewBox", "0 0 8 8");
	dot.append(circle);
	return dot;
}

function rank(row) {
	const at = URGENCY.indexOf(row.state);
	return at < 0 ? URGENCY.length : at;
}

/** The most urgent work, and among works of one state the one that changed last; null on an empty board. */
export function mostUrgent(rows) {
	let best = null;
	for (const row of rows) {
		if (best === null || rank(row) < rank(best) || (rank(row) === rank(best) && row.updatedAt > best.updatedAt)) best = row;
	}
	return best;
}

export function troubleCounts(rows) {
	return TROUBLE.map((state) => ({ state, count: rows.filter((row) => row.state === state).length })).filter(({ count }) => count > 0);
}

export function otherProblems(rows, shownId) {
	return rows.filter((row) => row.id !== shownId && TROUBLE.includes(row.state));
}

/** Protocol boundary: a malformed answer is no answer; a malformed report is left out. The reports come out newest first. */
function parseDetail(body) {
	if (!record(body) || typeof body.createdAt !== "string") return null;
	const reports = Array.isArray(body.activity) ? body.activity.filter((report) => record(report) && typeof report.at === "string" && typeof report.summary === "string") : [];
	return {
		createdAt: body.createdAt,
		lastActivityAt: typeof body.lastActivityAt === "string" ? body.lastActivityAt : null,
		reason: typeof body.reason === "string" && body.reason.trim() ? body.reason.trim() : null,
		activity: reports.map(({ at, kind, summary }) => ({ at, kind, summary })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
	};
}

function dayTime(at, now) {
	const ago = daysAgo(at, now);
	if (ago === 0) return t("workpage.today", { time: clockTime(at) });
	if (ago === 1) return t("workpage.yesterday", { time: clockTime(at) });
	return stamp(at, now);
}

/** Whether the page is a phone's: there the detail is a layer over the screen (web/insight.css). */
function phoneLayout() {
	return globalThis.matchMedia?.(`(max-width: ${PHONE}px)`).matches === true;
}

export function createWorkPage({ counts, notes, detail, fetchDetail, copyId, openInbox, reconnect, now, agentName, layered = phoneLayout }) {
	const doc = detail.ownerDocument;
	let shown = { view: { mode: "unavailable", slots: [] }, online: true, lastAt: null, decisions: [] };
	/** The work the user picked; null shows the most urgent one. */
	let picked = null;
	/** The answer about the work on screen: its id, the mark of the row it was asked for, "reading", "ready" or "failed", and its body. */
	let more = null;
	let onScreen = null;
	let copied = null;
	/** As a layer over the screen: the control that had the focus before the layer opened. */
	let returnTo = null;
	/** As a layer that closed: true while its picture still leaves, so nothing is drawn over what it shows. */
	let leaving = false;

	const works = () => shown.view.slots.filter((row) => row !== null);
	/** What tells that a work moved on, so its detail is asked again. */
	const markOf = (row) => `${row.state}|${row.updatedAt}|${row.reported}`;
	/** Under an hour "12 min ago" as the cards of the drawing say it, then the clock time, and the date on another day. */
	const ago = (iso) => (now() - Date.parse(iso) < HOUR_MS ? relativeTime(iso, now()) : stamp(iso, now()));
	const redraw = () => {
		if (!leaving) keepFocus(detail, drawDetail);
	};

	function ask(row) {
		const mine = { id: row.id, mark: markOf(row), state: "reading", body: more?.id === row.id ? more.body : null };
		more = mine;
		fetchDetail(row.id).then(async (answer) => (answer.status === 200 ? parseDetail(await answer.json()) : null)).catch(() => null).then((body) => {
			// An answer for a work that is no longer on screen, or one that a newer request replaced, is dropped.
			if (more !== mine) return;
			more = { ...mine, state: body === null ? "failed" : "ready", body: body ?? mine.body };
			redraw();
		});
	}

	/** Asks about the work on screen when it is another work or moved on since the last answer; never for a detail nobody sees. */
	function sync(row) {
		if (row === null) more = null;
		if (row === null || detail.hidden || (picked === null && layered())) return;
		if (more?.id !== row.id || more.mark !== markOf(row)) ask(row);
	}

	async function copy(id) {
		const ok = await copyId(id);
		if (typeof ok !== "boolean") return;
		copied = { id, ok };
		// The line that says it is already on screen: a screen reader hears a text that changes there, not an element that is new.
		const said = onScreen === id ? detail.querySelector(".work-copied") : null;
		if (said) said.textContent = t(ok ? "workpage.copied" : "workpage.copyFailed");
	}

	function select(id) {
		const before = doc.activeElement;
		const was = picked;
		picked = id !== null && works().some((row) => row.id === id) ? id : null;
		copied = null;
		// A layer that closes is closed at once and keeps what it shows while its picture leaves: the work it would show next, and
		// an answer or a change of the board that comes meanwhile, are drawn after that.
		leaving = layered() && was !== null && picked === null;
		if (leaving) {
			detail.removeAttribute("data-picked");
			whenGone(detail, () => {
				leaving = false;
				redraw();
			});
		} else keepFocus(detail, drawDetail, picked === null ? undefined : "close");
		if (!layered() || (was === null) === (picked === null)) return;
		// As a layer over the screen the detail takes the focus when it opens and gives it back when it closes.
		if (picked === null) returnTo?.focus?.();
		else focusOn(detail, "close");
		returnTo = picked === null ? null : before;
	}

	function tag(tone, text, picture) {
		const node = el(doc, "span", "work-tag");
		node.dataset.tone = tone;
		if (picture) node.append(icon(doc, picture, 13), el(doc, "span", "", text));
		else node.textContent = text;
		return node;
	}

	function dot(tone) {
		const node = mute(el(doc, "i", "work-dot"));
		node.dataset.tone = tone;
		return node;
	}

	function drawCounts() {
		const tags = shown.online
			? troubleCounts(works()).map(({ state, count }) => tag(toneOf(state), t("workpage.count", { state: t(`workstatus.state.${state}`), count })))
			: [tag("danger", t("workpage.offline"), "circle-alert")];
		counts.replaceChildren(...tags);
	}

	function drawNotes() {
		if (!shown.online) {
			const lost = el(doc, "p", "work-lost");
			lost.setAttribute("role", "status");
			lost.append(icon(doc, "circle-alert", 16), el(doc, "strong", "", t("workpage.lost")), el(doc, "span", "work-lost-note", t("workpage.lost.note")));
			const again = button(doc, "glass main work-reconnect", "reconnect", reconnect);
			again.append(icon(doc, "refresh-cw", 14), el(doc, "span", "", t("workpage.reconnect")));
			notes.replaceChildren(lost, again);
			return;
		}
		const legend = el(doc, "ul", "work-legend");
		legend.setAttribute("aria-label", t("workpage.legend"));
		for (const states of LEGEND) {
			const item = el(doc, "li");
			item.append(stateDot(doc, states[0]), el(doc, "span", "", states.map((state) => t(`workstatus.state.${state}`)).join(" · ")));
			legend.append(item);
		}
		notes.replaceChildren(legend, el(doc, "p", "work-note", t("workpage.note")));
	}

	/** The head of the column. The button is there for a picked work only: it gives the column back to the most urgent one. */
	function head() {
		const row = el(doc, "div", "work-detail-head");
		if (picked !== null) {
			const close = button(doc, "icon-btn work-detail-close", "close", () => select(null));
			close.setAttribute("aria-label", t("workpage.close"));
			close.setAttribute("title", t("workpage.close"));
			const wide = icon(doc, "x", 18);
			wide.classList.add("wide");
			const phone = icon(doc, "chevron-left", 20);
			phone.classList.add("phone");
			close.append(wide, phone);
			row.append(close);
		}
		row.append(heading(doc, "h2", "work-detail-title", t("workpage.title")));
		return row;
	}

	function blank(picture, title, text) {
		const box = el(doc, "div", "work-blank");
		const frame = mute(el(doc, "span", "work-blank-icon"));
		frame.append(icon(doc, picture, 22));
		box.append(frame, el(doc, "h3", "work-blank-title", title));
		if (text) box.append(el(doc, "p", "work-blank-text", text));
		return box;
	}

	function offlineView() {
		const last = shown.lastAt === null ? "" : ` ${t("workpage.offline.last", { when: relativeTime(new Date(shown.lastAt).toISOString(), now()) })}`;
		const list = el(doc, "ul", "work-while-list");
		for (const [picture, key] of [["inbox", "inbox"], ["message-circle", "draft"], ["refresh-cw", "retry"]]) {
			const item = el(doc, "li");
			item.append(icon(doc, picture, 16), el(doc, "span", "", t(`workpage.offline.${key}`)));
			list.append(item);
		}
		const during = el(doc, "div", "work-while");
		during.append(el(doc, "h3", "work-section", t("workpage.offline.while")), list);
		return [blank("wifi-off", t("workpage.offline.title"), `${t("workpage.offline.text")}${last}`), during];
	}

	function fact(label, ...values) {
		const value = el(doc, "dd");
		value.append(...values);
		const row = el(doc, "div", "work-fact");
		row.append(el(doc, "dt", "", label), value);
		return row;
	}

	function facts(row, about) {
		const words = (text, className = "") => el(doc, "span", className, text);
		/** A fact that only the answer about the work has: its value, or that it is being read, or that it could not be read. */
		const asked = (value) => words(about?.body ? value(about.body) : t(about?.state === "failed" ? "workpage.unknown" : "workpage.reading"));
		const list = el(doc, "dl", "work-facts");
		list.append(
			fact(t("workpage.owner"), words(row.owner === MAIN ? agentName() : row.owner)),
			fact(t("workpage.model"), words(row.modelText), ...(row.modelExtra ? [words(row.modelExtra, "work-fact-more")] : [])),
			fact(t("workpage.started"), asked((body) => dayTime(body.createdAt, now()))),
			fact(t("workpage.active"), asked((body) => (body.lastActivityAt === null ? t("workpage.none") : ago(body.lastActivityAt)))),
		);
		if (row.heavyLines.length > 0) list.append(fact(t("workpage.heavy"), ...row.heavyLines.map((line) => words(line))));
		const copier = button(doc, "icon-btn work-copy", "copy", () => copy(row.id));
		copier.setAttribute("aria-label", t("workpage.copy"));
		copier.setAttribute("title", t("workpage.copy"));
		copier.append(icon(doc, "copy", 14));
		const id = el(doc, "span", "work-id");
		id.append(words(row.id), copier);
		const said = words(copied?.id === row.id ? t(copied.ok ? "workpage.copied" : "workpage.copyFailed") : "", "work-copied");
		said.setAttribute("role", "status");
		list.append(fact(t("workpage.id"), id, said));
		return list;
	}

	function activity(row, about) {
		const box = el(doc, "div", "work-activity");
		box.append(el(doc, "h4", "work-section", t("workpage.activity")));
		if (about?.state === "failed") {
			const missing = el(doc, "p", "work-missing");
			missing.setAttribute("role", "status");
			const again = button(doc, "glass work-retry", "retry", () => {
				ask(row);
				redraw();
			});
			again.textContent = t("workpage.retry");
			missing.append(el(doc, "span", "", t("workpage.activity.failed")), again);
			box.append(missing);
		}
		if (!about?.body) {
			if (about?.state !== "failed") box.append(el(doc, "p", "work-quiet", t("workpage.reading")));
			return box;
		}
		if (about.body.activity.length === 0) {
			box.append(el(doc, "p", "work-quiet", t("workpage.activity.empty")));
			return box;
		}
		const list = el(doc, "ol", "work-reports");
		for (const report of about.body.activity) {
			const text = el(doc, "div", "work-report-body");
			text.append(el(doc, "span", "work-report-text", report.summary), el(doc, "span", "work-report-when", ago(report.at)));
			const item = el(doc, "li", "work-report");
			item.append(dot(Object.hasOwn(REPORT_TONES, report.kind) ? REPORT_TONES[report.kind] : "rest"), text);
			list.append(item);
		}
		box.append(list);
		return box;
	}

	function problems(others) {
		const list = el(doc, "ul", "work-problem-list");
		for (const other of others) {
			const tone = toneOf(other.state);
			const state = el(doc, "span", "work-problem-state", `${other.stateLabel} · ${other.when}`);
			state.dataset.tone = tone;
			const line = el(doc, "span", "work-problem-line");
			line.append(stateDot(doc, other.state), el(doc, "span", "work-problem-title", other.title), state);
			const go = button(doc, "work-problem", `problem:${other.id}`, () => select(other.id));
			go.append(line);
			if (other.note) go.append(el(doc, "span", "work-problem-note", other.note));
			const item = el(doc, "li");
			item.append(go);
			list.append(item);
		}
		const box = el(doc, "div", "work-problems");
		box.append(el(doc, "h3", "work-section", others.length === 1 ? t("workpage.problems.one") : t("workpage.problems", { count: others.length })), list);
		return box;
	}

	function workView(row, rows) {
		const about = more?.id === row.id ? more : null;
		const tone = toneOf(row.state);
		const state = el(doc, "div", "work-state");
		state.append(tag(tone, row.stateLabel), el(doc, "span", "work-when", row.when));
		const chosen = el(doc, "div", "work-chosen");
		chosen.append(state, el(doc, "h3", "work-title", row.title));
		const reason = about?.body?.reason ?? row.note;
		if (reason) {
			const line = el(doc, "p", "work-reason", reason);
			line.dataset.tone = tone;
			chosen.append(line);
		}
		const box = el(doc, "div", "work-detail-body");
		box.append(chosen);
		const waiting = shown.decisions.find((decision) => decision.workId === row.id);
		if (waiting) {
			const handle = button(doc, "glass main work-inbox", "inbox", () => openInbox(waiting.id));
			handle.append(icon(doc, "inbox", 14), el(doc, "span", "", t("workpage.inbox")));
			box.append(handle);
		}
		box.append(facts(row, about), activity(row, about));
		const others = otherProblems(rows, row.id);
		if (others.length > 0) box.append(problems(others));
		return box;
	}

	function idle() {
		if (shown.view.mode === "unavailable") return blank("activity", t("workstatus.caption.unavailable"), "");
		return blank("activity", t("workpage.empty.title"), t("workpage.empty.text"));
	}

	function drawDetail() {
		const rows = works();
		const row = shown.online ? rows.find((entry) => entry.id === picked) ?? mostUrgent(rows) : null;
		sync(row);
		onScreen = row?.id ?? null;
		if (picked === null) detail.removeAttribute("data-picked");
		else detail.setAttribute("data-picked", "");
		detail.replaceChildren(head(), ...(shown.online ? [row === null ? idle() : workView(row, rows)] : offlineView()));
	}

	function drawAround() {
		drawCounts();
		keepFocus(notes, drawNotes);
	}

	// Escape gives a picked work's column back and does nothing else: it must not also leave the Work screen.
	detail.addEventListener("keydown", (ev) => {
		if (ev.key !== "Escape" || picked === null) return;
		ev.preventDefault();
		ev.stopPropagation();
		select(null);
	});
	onLanguageChange(() => {
		drawAround();
		redraw();
	});
	return {
		update(next) {
			shown = next;
			drawAround();
			// A picked work that left the board gives the column back, as the close button does.
			if (picked !== null && !works().some((row) => row.id === picked)) select(null);
			else redraw();
		},
		select,
	};
}
