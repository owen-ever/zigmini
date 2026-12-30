import { getLanguage, onLanguageChange, onWindows, registerStrings, subjectName, t } from "./i18n.js";
import strings from "./i18n/tour.js";
import { TIP_QUIET_ATTR } from "./tooltip.js";

registerStrings(strings);

// Plan agent-ux todo 23: the first-run tour of the whole app, an interactive walkthrough for a person who has just
// installed zigmini. Each step frames one real element in a hole of a dimmed overlay and the user acts on that element to
// go on: typing in the composer (nothing is sent), a click on a sidebar row, a header button or "+ 에이전트". The
// composer and sidebar steps also show 다음, so a user who does not see that the element is the way on can still go on.
// A step whose real click would do something ends with 다음 only and shields the element: 새 세션 would start a new engine
// session, 울트라 전송 and 스웜 전송 a new work, 로그인 a sign-in, a settings switch another setting. The profile step
// frames the user's own name and leaves it usable: a double-click edits the nickname through the page (the tour saves
// nothing itself) and 다음 goes on. The tour stays short: a step with more to say links to its manual section. The
// manual cannot be read under the tour's shade, so that button ends the tour and the page opens the manual there (app.js).
// The last step shows where the manual opens and ends with 다음, which leaves the settings screen open with the focus on
// its title. Esc skips the rest.
// A target on another screen of the menu or under a layer is revealed first: the layer closes and app.js opens the screen
// that the step names. The step about the radial skill buttons holds them open without a press, and they send nothing then.
// A step whose target the page shows only at times names a stand-in, and a target that does not exist is skipped. The steps about
// registered agents are left out, and not counted, while the gateway keeps agents locked (improvement 592). While the tour
// runs it marks the body (F3 V2), so the page draws no hover or focus tip over the bubble (web/tooltip.js).
// The tour starts once per browser (localStorage zgw.tour.done=1, no server record) and again from the settings
// button 안내 투어 다시 보기.
// The decisions (progress, done flag, hole and bubble geometry, advance mode) are pure functions below; installTour
// binds them to the page.

export const TOUR_DONE_KEY = "zgw.tour.done";
export const TOUR_ID = "zgw-tour";
export const HOLE_PAD = 6;
export const BUBBLE_GAP = 12;
export const BUBBLE_MARGIN = 8;

/** app.js puts this attribute on the Agents button while the gateway keeps agents locked (improvement 592). */
export const TOUR_TEXT_ATTR = "data-tour-text";
const AGENTS_OPEN = `#toggle-agents:not([${TOUR_TEXT_ATTR}])`;

/**
 * The steps. `target`: the selector the hole frames (comma-separated selectors frame their union); `or`: what it frames
 * while the page shows none of the target; `needs`: the step is part of the tour only while the page holds this selector;
 * `macOnly`: the step is left out when the gateway runs on Windows (the Aside browser runs on Macs only);
 * `advance`: how the step ends - "input" (the user types in the target), "click" (a click on `hit`, by default the target,
 * after the page handled it), "edit" (the target stays usable and only 다음 goes on) or "next" (the 다음 button, the real
 * element shielded). `next`: the step also shows 다음 beside its own way on. `screen`: the screen of the menu that holds the
 * target, with the settings' `pane`; `elsewhere`: the screen that holds it where the first shows none (a phone has the
 * profiles under the settings). `opens`: the layer, or the radial skill buttons, that the step needs open. `within`: where app.js draws a target
 * that index.html does not hold. `text`: the dictionary keys of the step's lines when it shows more than its own sentence
 * `tour.step.<id>`: the first is the sentence, the others stand under it. `also`: one more line under them, only while the
 * page holds its `needs`. `site`: a web page the step links to, with the
 * dictionary key of the link. `link`: the manual section the step links to, as the anchor of that section in the English
 * and in the Korean manual.
 */
export const TOUR_STEPS = Object.freeze([
	Object.freeze({ id: "input", screen: "chat", target: "#input", advance: "input", next: true }),
	Object.freeze({ id: "aside", macOnly: true, screen: "chat", target: "#composer", advance: "next", text: Object.freeze(["tour.step.aside", "tour.step.aside.why", "tour.step.aside.optional"]), site: Object.freeze({ href: "https://aside.com/download", text: "tour.link.aside" }), link: Object.freeze({ en: "55-aside-browser-recommended", ko: "55-aside-브라우저-추천" }) }),
	Object.freeze({ id: "sendModes", screen: "chat", opens: "sendModes", target: ".send-modes.open .send-mode", or: "#send", advance: "next", text: Object.freeze(["tour.step.sendModes", "tour.step.sendModes.plain", "tour.step.sendModes.swarm", "tour.step.sendModes.ultra"]), link: Object.freeze({ en: "ultra-send-and-swarm-send", ko: "울트라-전송과-스웜-전송" }) }),
	Object.freeze({ id: "workStatus", screen: "chat", target: "#work-status", or: "#toggle-status", advance: "next", also: Object.freeze({ text: "tour.step.workStatus.talk", needs: "#work-status[data-talk]" }) }),
	Object.freeze({ id: "sidebar", target: "#conv-list, #agent-group", hit: "#conv-list .nav-item, #agent-list li[data-conv]", advance: "click", next: true, needs: AGENTS_OPEN }),
	Object.freeze({ id: "profile", screen: "chat", elsewhere: "settings", target: "#owner-profile", advance: "edit" }),
	Object.freeze({ id: "newSession", screen: "chat", target: "#rotate-session", advance: "next" }),
	Object.freeze({ id: "inbox", target: "#toggle-inbox", advance: "click" }),
	Object.freeze({ id: "agents", screen: "chat", target: "#agent-manage", or: "#head-more", advance: "click", needs: AGENTS_OPEN }),
	Object.freeze({ id: "agentCreate", target: "#pe-new", within: "#agents-body", advance: "click", opens: "agents", needs: AGENTS_OPEN }),
	Object.freeze({ id: "settings", target: "#toggle-settings", advance: "click" }),
	Object.freeze({ id: "accounts", screen: "settings", pane: "accounts", target: "#accounts", advance: "next", text: Object.freeze(["tour.step.accounts", "tour.step.accounts.claude", "tour.step.accounts.chatgpt", "tour.step.accounts.other"]), link: Object.freeze({ en: "model-accounts", ko: "모델-계정" }) }),
	Object.freeze({ id: "heavySlots", screen: "settings", pane: "auto", target: "#heavy-slots-settings", advance: "next", text: Object.freeze(["settings.heavySlots.explain"]), link: Object.freeze({ en: "heavy-slots", ko: "헤비슬롯" }) }),
	Object.freeze({ id: "scheduledRuns", screen: "settings", pane: "auto", target: "#scheduled-runs-settings", advance: "next" }),
	Object.freeze({ id: "manual", screen: "settings", target: "#manual-open", advance: "next", text: Object.freeze(["tour.step.manual", "tour.step.manual.app"]), link: Object.freeze({ en: "11-getting-started", ko: "11-처음-시작하기" }) }),
]);

/** The layers the tour closes to uncover a target, outermost first, each with the control that closes it. */
export const COVERS = Object.freeze([
	Object.freeze({ id: "manual", open: "#manual:not([hidden])", close: "#manual-close" }),
	Object.freeze({ id: "agents", open: "#agents:not([hidden])", close: "#agents-close" }),
]);

export function readTourDone(storage) {
	return storage.getItem(TOUR_DONE_KEY) === "1";
}

export function writeTourDone(storage) {
	storage.setItem(TOUR_DONE_KEY, "1");
}

/** The tour starts by itself only while this browser has never finished or skipped it. */
export function autoStartWanted(storage) {
	return !readTourDone(storage);
}

export function startState() {
	return { at: 0, done: false, reason: "running" };
}

/** "advance" moves to the next step and finishes after the last one; "skip" ends the tour where it is. */
export function tourTransition(state, action, count = TOUR_STEPS.length) {
	if (state.done) return state;
	if (action === "skip") return { at: state.at, done: true, reason: "skipped" };
	const next = state.at + 1;
	if (next >= count) return { at: count, done: true, reason: "finished" };
	return { at: next, done: false, reason: "running" };
}

export function stepLabel(at, count) {
	return t("tour.count", { n: at + 1, total: count });
}

/** A click, input or edit step whose element is missing or disabled (an empty list, an offline composer) falls back to 다음. */
export function advanceMode(step, hasHit) {
	return step.advance !== "next" && !hasHit ? "next" : step.advance;
}

/** 다음 shows on a 다음 step, on an edit step (nothing else goes on there) and on a step marked `next`. */
export function nextShown(mode, step) {
	return mode === "next" || mode === "edit" || step.next === true;
}

/** The step id while the tour runs; the stylesheet draws the composer's focus outline only while its step is shown. */
export const TOUR_STEP_ATTR = "data-tour-step";

/** The bubble's manual button carries this attribute: the anchor of the manual section it opens. app.js acts on the click. */
export const MANUAL_ANCHOR_ATTR = "data-manual-anchor";

/** The dictionary keys of a step's lines: the keys it lists, or else its own sentence alone. */
export function lineKeys(step) {
	return step.text ?? [`tour.step.${step.id}`];
}

/** The anchor of the manual section a step links to, in the manual of [lang]; null for a step without a link. */
export function linkAnchor(step, lang) {
	return step.link?.[lang] ?? null;
}

/** The hint line names every way the step goes on; `next` tells whether 다음 is shown beside a click. */
export function hintKey(mode, next = false) {
	if (mode === "click") return next ? "tour.hint.clickNext" : "tour.hint.click";
	return mode === "input" ? "tour.hint.input" : mode === "edit" ? "tour.hint.edit" : "tour.hint.next";
}

/**
 * What a key does while the tour runs. `place` is where the key landed: "shielded" (on the 다음 step's real element),
 * "input" (in the composer step's textarea or in the profile step's element), "row" (on an element the tour made
 * focusable for its click) or "other". "skip" (Esc, except in the profile step's open nickname field, where Esc keeps the
 * old name), "tab" (move inside the focus cycle), "block" (an activation the step must not let through), "activate"
 * (Enter or Space does the row's click), null (left to the page).
 */
export function keyAction(mode, key, place, shift = false) {
	if (key === "Escape") return mode === "edit" && place === "input" ? null : "skip";
	if (key === "Tab") return "tab";
	const activation = key === "Enter" || key === " " || key === "Spacebar";
	if (!activation) return null;
	if (mode === "next" && place === "shielded") return "block";
	if (mode === "input" && key === "Enter" && !shift && place === "input") return "block";
	if (mode === "click" && place === "row") return "activate";
	return null;
}

/** The next position in the focus cycle: Tab moves forward, Shift+Tab backward, a focus outside the cycle enters at an end. */
export function cycleIndex(length, at, shift) {
	if (at < 0) return shift ? length - 1 : 0;
	return (at + (shift ? length - 1 : 1)) % length;
}

/** The padded union of the target boxes, clamped to the view; null when no target has a size. */
export function holeBox(rects, view, pad = HOLE_PAD) {
	const boxes = rects.filter((box) => box.right > box.left && box.bottom > box.top);
	if (boxes.length === 0) return null;
	return {
		left: Math.max(0, Math.min(...boxes.map((box) => box.left)) - pad),
		top: Math.max(0, Math.min(...boxes.map((box) => box.top)) - pad),
		right: Math.min(view.width, Math.max(...boxes.map((box) => box.right)) + pad),
		bottom: Math.min(view.height, Math.max(...boxes.map((box) => box.bottom)) + pad),
	};
}

/** The four shade panels around the hole; clicks land only inside the hole. */
export function shadeRects(hole, view) {
	return {
		top: { left: 0, top: 0, right: view.width, bottom: hole.top },
		bottom: { left: 0, top: hole.bottom, right: view.width, bottom: view.height },
		left: { left: 0, top: hole.top, right: hole.left, bottom: hole.bottom },
		right: { left: hole.right, top: hole.top, right: view.width, bottom: hole.bottom },
	};
}

/** The bubble sits below the hole, centred and clamped to the view; above when below does not fit. */
export function placeBubble(hole, size, view) {
	const left = Math.max(BUBBLE_MARGIN, Math.min((hole.left + hole.right) / 2 - size.width / 2, view.width - size.width - BUBBLE_MARGIN));
	const below = hole.bottom + BUBBLE_GAP;
	const above = hole.top - BUBBLE_GAP - size.height;
	if (below + size.height <= view.height - BUBBLE_MARGIN) return { left, top: below, side: "below" };
	if (above >= BUBBLE_MARGIN) return { left, top: above, side: "above" };
	return { left, top: Math.max(BUBBLE_MARGIN, Math.min(below, view.height - size.height - BUBBLE_MARGIN)), side: "below" };
}

function setBox(el, box) {
	el.style.left = `${Math.round(box.left)}px`;
	el.style.top = `${Math.round(box.top)}px`;
	el.style.width = `${Math.max(0, Math.round(box.right - box.left))}px`;
	el.style.height = `${Math.max(0, Math.round(box.bottom - box.top))}px`;
}

function firstSelector(selector) {
	return selector.split(",")[0].trim();
}

function visibleBoxes(doc, selector) {
	return [...doc.querySelectorAll(selector)].map((el) => el.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0);
}

const FOCUSABLE = "button, textarea, input, select, a[href], [tabindex]";

/** `open(screen, pane)` shows a screen of the menu, on that pane of the settings. `showModes(on)` holds the radial skill buttons open. */
export function installTour(doc, win, storage, open, showModes) {
	const root = doc.createElement("div");
	root.id = TOUR_ID;
	root.className = "tour";
	root.setAttribute("role", "dialog");
	root.setAttribute("aria-modal", "true");
	root.hidden = true;
	const shades = {};
	for (const side of ["top", "right", "bottom", "left"]) {
		const shade = doc.createElement("div");
		shade.className = "tour-shade";
		shade.dataset.side = side;
		shades[side] = shade;
		root.append(shade);
	}
	const shield = doc.createElement("div");
	shield.className = "tour-shield";
	const ring = doc.createElement("div");
	ring.className = "tour-ring";
	const bubble = doc.createElement("div");
	bubble.className = "tour-bubble";
	bubble.tabIndex = -1;
	const text = doc.createElement("p");
	text.className = "tour-text";
	text.id = `${TOUR_ID}-text`;
	const more = doc.createElement("div");
	more.className = "tour-more";
	more.hidden = true;
	const site = doc.createElement("a");
	site.className = "text-btn tour-link";
	site.setAttribute("target", "_blank");
	site.setAttribute("rel", "noopener noreferrer");
	const link = doc.createElement("button");
	link.type = "button";
	link.className = "text-btn tour-link";
	const hint = doc.createElement("p");
	hint.className = "tour-hint";
	const foot = doc.createElement("div");
	foot.className = "tour-foot";
	const count = doc.createElement("span");
	count.className = "tour-count";
	const next = doc.createElement("button");
	next.type = "button";
	next.className = "text-btn tour-next";
	const skip = doc.createElement("button");
	skip.type = "button";
	skip.className = "text-btn tour-skip";
	foot.append(count, next, skip);
	bubble.append(text, more, hint, foot);
	root.setAttribute("aria-labelledby", text.id);
	root.append(shield, ring, bubble);
	doc.body.append(root);

	let state = null;
	let mode = "click";
	let step = null;
	let returnFocus = null;
	let frame = 0;

	const view = () => ({ width: win.innerWidth, height: win.innerHeight });
	const agentName = () => doc.querySelector(".agent-name")?.textContent?.trim() || "Zig";

	const covered = (selector) => {
		const el = doc.querySelector(selector);
		if (!el) return true;
		const box = el.getBoundingClientRect();
		if (box.width === 0 || box.height === 0) return true;
		const hit = doc.elementFromPoint(Math.min(win.innerWidth - 1, box.left + box.width / 2), Math.min(win.innerHeight - 1, box.top + box.height / 2));
		return !(hit && (hit === el || el.contains(hit)));
	};

	const closeCovers = (keep, selector) => {
		for (const cover of COVERS) {
			if (cover.id === keep || !covered(selector) || !doc.querySelector(cover.open)) continue;
			doc.querySelector(cover.close)?.click();
		}
	};

	/** The steps this page offers: one whose `needs` the page does not hold, or a `macOnly` one on Windows, is left out and not counted. */
	const offered = () => TOUR_STEPS.filter((each) => !(each.macOnly && onWindows()) && (!each.needs || doc.querySelector(each.needs)));
	/** What the step frames now: its target, or its stand-in while the page shows none of the target. */
	const framed = () => (step.or && visibleBoxes(doc, step.target).length === 0 ? step.or : step.target);

	/** Brings the step's target (or its stand-in) on screen: opens the layer it needs, closes the ones over it, goes to its screen. */
	const reveal = (current) => {
		root.hidden = true;
		// The ring is measured from the send button, so the chat has to be on the screen before it opens.
		if (current.opens === "sendModes" && visibleBoxes(doc, current.or).length === 0) open(current.screen);
		showModes(current.opens === "sendModes");
		if (current.opens === "agents") {
			if (!doc.querySelector("#agents:not([hidden])")) doc.querySelector("#toggle-agents")?.click();
			if (!doc.querySelector(current.target)) doc.querySelector("#agents-nav-list")?.click();
		}
		doc.body.setAttribute(TOUR_STEP_ATTR, current.id);
		const shows = (selector) => {
			const first = firstSelector(selector);
			closeCovers(current.opens, first);
			for (const screen of [current.screen, current.elsewhere]) if (screen && covered(first)) open(screen, current.pane);
			doc.querySelector(first)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
			return !covered(first);
		};
		return shows(current.target) || (current.or !== undefined && shows(current.or));
	};

	const hits = () => (step ? [...doc.querySelectorAll(step.hit ?? framed())] : []);
	const shown = (el) => {
		const box = el.getBoundingClientRect();
		return box.width > 0 && box.height > 0;
	};

	/**
	 * A click step's rows get a tab stop for the tour's keyboard path; a 다음 step's real element is made inert and kept in
	 * view: the user cannot scroll under the shield, and the element may grow after the step is drawn (a section that was
	 * still loading).
	 */
	const prepareHits = () => {
		if (mode === "click") {
			for (const el of hits()) {
				if (el.disabled || el.matches(FOCUSABLE)) continue;
				el.setAttribute("tabindex", "0");
				el.setAttribute("data-tour-focus", "");
			}
		}
		if (mode === "next") {
			doc.querySelector(firstSelector(framed()))?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
			for (const el of doc.querySelectorAll(framed())) {
				if (el.hasAttribute("data-tour-inert")) continue;
				el.setAttribute("inert", "");
				el.setAttribute("data-tour-inert", "");
			}
		}
	};
	const releaseHits = () => {
		for (const el of doc.querySelectorAll("[data-tour-focus]")) {
			el.removeAttribute("tabindex");
			el.removeAttribute("data-tour-focus");
		}
		for (const el of doc.querySelectorAll("[data-tour-inert]")) {
			el.removeAttribute("inert");
			el.removeAttribute("data-tour-inert");
		}
	};

	/**
	 * The step's real elements the keyboard can act on (on the profile step the fields the page opened inside it), then
	 * 다음 (when shown), then 건너뛰기; a shielded element is never in it. A step's web page link and its manual button come
	 * last, so the step still starts on its own element or on 다음, and Tab reaches them after 건너뛰기.
	 */
	const focusCycle = () => {
		const real = mode === "next" ? [] : mode === "edit" ? hits().flatMap((el) => [...el.querySelectorAll(FOCUSABLE)]) : hits();
		const list = real.filter((el) => !el.disabled && el.matches(FOCUSABLE) && shown(el));
		if (!next.hidden) list.push(next);
		list.push(skip);
		if (step.site) list.push(site);
		if (step.link) list.push(link);
		return list;
	};
	const placeOf = (el) => {
		if (!el) return "other";
		return mode === "next" && el.closest(framed()) ? "shielded"
			: mode === "input" && el.matches(step.target) ? "input"
			: mode === "edit" && el.closest(step.target) ? "input"
			: mode === "click" && el.closest("[data-tour-focus]") ? "row"
			: "other";
	};

	const hitMode = () => advanceMode(step, hits().some((el) => !el.disabled));
	const sentence = () => t(lineKeys(step)[0], { name: subjectName(agentName()) });
	const label = () => stepLabel(offered().indexOf(step), offered().length);

	/** A step whose element became usable or unusable changes mode: every mark of the old mode goes before the new one is drawn. */
	const switchMode = (wanted) => {
		releaseHits();
		mode = wanted;
		render();
		const cycle = focusCycle();
		if (!cycle.includes(doc.activeElement) || (doc.activeElement === next && wanted !== "next")) cycle[0].focus({ preventScroll: true });
	};

	const paint = () => {
		frame = 0;
		const wanted = hitMode();
		if (wanted !== mode) return switchMode(wanted);
		if (text.textContent !== sentence()) text.textContent = sentence();
		if (count.textContent !== label()) count.textContent = label();
		prepareHits();
		const hole = holeBox(visibleBoxes(doc, framed()), view());
		if (!hole) return;
		const panels = shadeRects(hole, view());
		for (const side of Object.keys(panels)) setBox(shades[side], panels[side]);
		setBox(ring, hole);
		setBox(shield, hole);
		shield.hidden = mode !== "next";
		const place = placeBubble(hole, bubble.getBoundingClientRect(), view());
		bubble.style.left = `${Math.round(place.left)}px`;
		bubble.style.top = `${Math.round(place.top)}px`;
		bubble.dataset.side = place.side;
	};
	const schedulePaint = () => {
		if (!step || frame) return;
		frame = win.requestAnimationFrame(paint);
	};

	/** The lines under the sentence, the web page link and the manual button of a step that has them; the block is hidden on any other step. */
	const drawMore = () => {
		const also = step.also && doc.querySelector(step.also.needs) ? [step.also.text] : [];
		const lines = [...lineKeys(step).slice(1), ...also].map((key) => {
			const line = doc.createElement("p");
			line.textContent = t(key);
			return line;
		});
		const anchor = linkAnchor(step, getLanguage());
		if (anchor === null) link.removeAttribute(MANUAL_ANCHOR_ATTR);
		else link.setAttribute(MANUAL_ANCHOR_ATTR, anchor);
		link.textContent = t("tour.link.manual");
		if (step.site) {
			site.setAttribute("href", step.site.href);
			site.textContent = t(step.site.text);
		}
		more.replaceChildren(...lines, ...(step.site ? [site] : []), ...(anchor === null ? [] : [link]));
		more.hidden = more.children.length === 0;
	};

	const render = () => {
		if (!step) return;
		text.textContent = sentence();
		drawMore();
		hint.textContent = t(hintKey(mode, nextShown(mode, step)));
		next.textContent = t("tour.next");
		skip.textContent = t("tour.skip");
		root.setAttribute("aria-label", t("tour.label"));
		next.hidden = !nextShown(mode, step);
		paint();
	};

	const finish = () => {
		if (!state) return;
		writeTourDone(storage);
		root.hidden = true;
		doc.body.removeAttribute(TIP_QUIET_ATTR);
		doc.body.removeAttribute(TOUR_STEP_ATTR);
		showModes(false);
		step = null;
		state = null;
		if (frame) win.cancelAnimationFrame(frame);
		frame = 0;
		const back = returnFocus;
		returnFocus = null;
		// The layer or the screen the last step left open keeps the keyboard: its title takes the focus, not an element of another.
		const place = doc.querySelector(".layer:not([hidden])") ?? doc.querySelector(".page:not([hidden])");
		if (place?.contains(doc.activeElement)) return;
		if (place) place.querySelector(".page-title, .settings-title").focus({ preventScroll: true });
		else if (back && back !== doc.body && doc.contains(back)) back.focus({ preventScroll: true });
	};

	const show = () => {
		for (;;) {
			if (state.done) return finish();
			step = TOUR_STEPS[state.at];
			if (offered().includes(step) && reveal(step)) break;
			releaseHits();
			state = tourTransition(state, "advance");
		}
		mode = hitMode();
		root.hidden = false;
		render();
		focusCycle()[0].focus({ preventScroll: true });
	};

	const advance = () => {
		if (!state || state.done) return;
		releaseHits();
		state = tourTransition(state, "advance");
		show();
	};

	const start = () => {
		if (!state) returnFocus = doc.activeElement;
		releaseHits();
		state = startState();
		doc.body.setAttribute(TIP_QUIET_ATTR, "");
		show();
	};

	const skipTour = () => {
		if (!state) return;
		state = tourTransition(state, "skip");
		releaseHits();
		finish();
	};

	next.addEventListener("click", () => {
		if (step && nextShown(mode, step)) advance();
	});
	skip.addEventListener("click", skipTour);
	// The manual opens over the page and cannot be used under the shade, so its button ends the tour first. The click
	// then reaches the page, which opens the manual at the section the button names (app.js).
	link.addEventListener("click", skipTour);

	doc.addEventListener("click", (event) => {
		if (!state || mode !== "click" || !(event.target instanceof win.Element)) return;
		if (!event.target.closest(step.hit ?? framed())) return;
		win.setTimeout(advance, 0);
	}, true);
	doc.addEventListener("input", (event) => {
		if (!state || mode !== "input" || !(event.target instanceof win.Element) || !event.target.matches(step.target)) return;
		if (String(event.target.value ?? "").length === 0) return;
		win.setTimeout(advance, 0);
	}, true);
	doc.addEventListener("keydown", (event) => {
		if (!state) return;
		const el = event.target instanceof win.Element ? event.target : null;
		const action = keyAction(mode, event.key, placeOf(el), event.shiftKey);
		if (action === null) return;
		event.preventDefault();
		event.stopPropagation();
		if (action === "skip") skipTour();
		else if (action === "activate") el.closest("[data-tour-focus]").click();
		else if (action === "tab") {
			const cycle = focusCycle();
			cycle[cycleIndex(cycle.length, cycle.indexOf(doc.activeElement), event.shiftKey)].focus({ preventScroll: true });
		}
	}, true);
	doc.addEventListener("keyup", (event) => {
		if (!state || mode !== "next" || !(event.target instanceof win.Element) || !event.target.closest(framed())) return;
		if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
			event.preventDefault();
			event.stopPropagation();
		}
	}, true);
	doc.addEventListener("focusin", (event) => {
		if (!state || mode !== "next" || !(event.target instanceof win.Element) || !event.target.closest(framed())) return;
		next.focus({ preventScroll: true });
	}, true);
	win.addEventListener("resize", schedulePaint);
	win.addEventListener("scroll", schedulePaint, true);
	new win.MutationObserver((records) => {
		if (records.some((record) => !root.contains(record.target))) schedulePaint();
	}).observe(doc.body, { subtree: true, childList: true, attributes: true });
	onLanguageChange(render);

	return { start, skip: skipTour, active: () => state !== null, step: () => (state ? state.at : -1) };
}
