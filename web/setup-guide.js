import { drawHole, holeBox, placeBeside, visibleBoxes, watchPage } from "./spotlight.js";

// The guide of the first setup (work 47ca2c5d): at every moment of the installation it says whether the person has to press
// something, has to wait, or is done, and shines on the place that belongs to it. People who are no developers could not tell
// the three apart, pressed something while they had to wait and got stuck.
// It draws the spotlight of the first-run tour (web/spotlight.js) and differs from the tour in what it must never do: it takes
// no press and no key from the page. The shade lets every press through, the keyboard goes where it went, and a visible button
// and Escape close it until the next thing to do. A page names its state and GUIDE says the rest, so a step has no code here.
// The texts are web/i18n/setup-guide.js. The module takes them through `say`, because the installer page has no web/i18n.js.

export const GUIDE_ID = "zgw-guide";
/** The page writes the name of its state into this attribute of its root element; followGuide draws the guide of that state. */
export const GUIDE_STATE_ATTR = "data-guide";
export const GUIDE_CLOSED_KEY = "zgw.guide.closed";
export const GUIDE_KINDS = Object.freeze(["press", "choose", "wait", "done", "read", "none"]);

const MINUTE = 60_000;
/** The parts of /setup that more than one state names. */
const SIGN_IN = '[data-action="sign-in"]';
const LOGIN_LINE = '[data-part="login"] [data-part="login-line"]';
const NEXT = "#setup-next";
const signIn = (stage) => `[data-step="accounts"] [data-part="login"][data-stage="${stage}"]`;
const access = (state) => `[data-step="phone"] #access-settings[data-access="${state}"]`;
/** Where the installation shows its work: the phases, the bar under them and the line that counts the seconds. */
const WORK = "#phases, #install-progress, #install-wait";

/**
 * The list: every state of every page, by the name the page gives it.
 * `kind`: "press" (one control, which `target` must name alone; where the page repeats it for several accounts, the first is lit), "choose" (several ways that are all right; the sentence says which one
 * fits most people and why), "wait" (no button: the place that shows the work), "done",
 * "read" (a text to read first; nothing urges and nothing is chosen for the person) or "none" (no guide, with the reason in `why`).
 * `target`: the selector the guide shines on. `clear`: what the bubble must not cover besides the controls (the title of a step to read and the words around its field and answers, the sentence of a failure).
 * `slow`: after this many milliseconds a wait says that it takes longer than usual, and what to do (`<key>.slow`).
 * `ended`: something ended well just before, and the button is the way on from there: the bubble looks like the end, not like a press.
 * `label` and `hint`: dictionary keys for a state that says something else than its kind does; `hint: null` has no second line.
 * `when`: on a page that does not name its state itself, the selector that holds in this state. The first entry that holds is the
 * state (stateOf), so what needs the person most comes first and the last entry of a step is the rest of it.
 * The sentence of a state is `guide.<page>.<id>`. The time limits are the operator's, several times what each step was measured to take.
 */
export const GUIDE = Object.freeze({
	installer: Object.freeze([
		Object.freeze({ id: "language", kind: "none", why: "Two buttons, each in its own language, are the whole step, and before the choice the guide has no language to speak in." }),
		Object.freeze({ id: "consent", kind: "read", target: "#notice", clear: "#step-consent .head, #step-consent .field, #step-consent .foot" }),
		Object.freeze({ id: "license", kind: "read", target: "#step-license .license", clear: "#step-license .head, #step-license .foot" }),
		Object.freeze({ id: "install.begin", kind: "wait", target: WORK }),
		Object.freeze({ id: "install.git", kind: "wait", target: WORK, slow: 2 * MINUTE }),
		Object.freeze({ id: "install.download", kind: "wait", target: WORK, slow: 4 * MINUTE }),
		Object.freeze({ id: "install.license", kind: "wait", target: WORK }),
		Object.freeze({ id: "install.check", kind: "wait", target: WORK, slow: 3 * MINUTE }),
		Object.freeze({ id: "install.ready", kind: "wait", target: WORK }),
		Object.freeze({ id: "install.failed.offline", kind: "press", target: "#install-go", clear: "#install-error" }),
		Object.freeze({ id: "install.failed.disk", kind: "press", target: "#install-go", clear: "#install-error" }),
		Object.freeze({ id: "install.failed.blocked", kind: "press", target: "#install-go", clear: "#install-error" }),
		Object.freeze({ id: "install.failed.other", kind: "press", target: "#install-go", clear: "#install-error" }),
		Object.freeze({ id: "start.wait", kind: "wait", target: "#start-wait", slow: 2 * MINUTE }),
		Object.freeze({ id: "start.failed", kind: "press", target: "#start-go", clear: "#start-error" }),
		Object.freeze({ id: "done", kind: "done", target: "#start-wait" }),
		Object.freeze({ id: "end.declined", kind: "none", why: "The person said no. The page says in two lines that nothing happens, and a guide there would urge." }),
		Object.freeze({ id: "end.license", kind: "none", why: "The person said no. The page says in two lines how to go on later, and a guide there would urge." }),
		Object.freeze({ id: "end.stopped", kind: "read", target: "#end-body", label: "guide.installer.end.stopped.label", hint: null }),
	]),
	// The steps of /setup (web/onboarding.js). Their parts are ordinary settings sections that draw themselves, so the page's own marks
	// say the state: the step and whether an account is usable on #settings, the stage of a sign-in (web/accounts.js), the state of the
	// access method on #access-settings (web/app.js), and which QR code stands.
	setup: Object.freeze([
		Object.freeze({ id: "accounts.starting", when: signIn("starting"), kind: "wait", target: LOGIN_LINE, slow: MINUTE }),
		Object.freeze({ id: "accounts.method", when: `${signIn("choose")} [data-recommended]`, kind: "press", target: `${signIn("choose")} [data-recommended]` }),
		Object.freeze({ id: "accounts.methods", when: signIn("choose"), kind: "choose", target: '[data-part="login"] [data-part="methods"]' }),
		Object.freeze({ id: "accounts.open", when: signIn("open"), kind: "press", target: '[data-part="login-link"]', clear: '[data-part="login-steps"]' }),
		Object.freeze({ id: "accounts.waiting", when: signIn("waiting"), kind: "wait", target: `${LOGIN_LINE}, [data-part="login-wait"]`, slow: 3 * MINUTE }),
		Object.freeze({ id: "accounts.ask", when: signIn("ask"), kind: "choose", target: '[data-part="login"] [data-part="prompt-form"]', label: "guide.setup.accounts.ask.label" }),
		Object.freeze({ id: "accounts.other", when: signIn("other"), kind: "press", target: '[data-action="cancel-login"]' }),
		// Improvement 1061: before the end, because GPT does not answer yet, and before a failure, which has no button of its own for this account.
		Object.freeze({ id: "accounts.oneMore", when: '[data-step="accounts"] [data-action="one-more"]', kind: "press", target: '[data-action="one-more"]', clear: '[data-part="one-more"] p, [data-part="login-end-line"]' }),
		Object.freeze({ id: "accounts.failed", when: '[data-step="accounts"] [data-part="login-end"][data-stage="failed"]', kind: "press", target: '[data-action="sign-in-again"]', clear: '[data-part="login-end-line"]' }),
		Object.freeze({ id: "accounts.ready", when: '[data-step="accounts"][data-ready="true"]', kind: "press", target: NEXT, label: "guide.setup.accounts.ready.label", ended: true }),
		Object.freeze({ id: "accounts.unread", when: '[data-step="accounts"] [data-action="retry"]', kind: "press", target: '#accounts-body [data-action="retry"]', clear: '#accounts-body [data-part="failure"]' }),
		Object.freeze({ id: "accounts.provider", when: `[data-step="accounts"] ${SIGN_IN}`, kind: "choose", target: `[data-provider="anthropic-subscription"] ${SIGN_IN}, [data-provider="chatgpt-subscription"] ${SIGN_IN}` }),
		Object.freeze({ id: "accounts.reading", when: '[data-step="accounts"] [data-part="loading"]', kind: "wait", target: '#accounts-body [data-part="loading"]', slow: MINUTE }),
		Object.freeze({ id: "accounts.away", when: '[data-step="accounts"]', kind: "none", why: "Nothing is drawn yet, or no one can sign in on this page (another computer, an old engine) and the page itself says what to do instead." }),
		Object.freeze({ id: "phone.request", when: '[data-step="phone"] #enroll-requests .update-buttons:not([hidden])', kind: "choose", target: "#enroll-requests", label: "guide.setup.phone.request.label" }),
		Object.freeze({ id: "phone.allowed", when: '[data-step="phone"] #enroll-requests .enroll-request', kind: "wait", target: "#enroll-requests" }),
		Object.freeze({ id: "phone.ready", when: '[data-step="phone"] #device-list .device-row', kind: "press", target: NEXT, label: "guide.setup.phone.ready.label", ended: true }),
		Object.freeze({ id: "phone.enroll", when: '[data-step="phone"] #enroll-qr:not([hidden])', kind: "wait", target: "#enroll-qr", label: "guide.setup.phone.enroll.label", hint: "guide.setup.phone.enroll.hint" }),
		Object.freeze({ id: "phone.saving", when: access("saving"), kind: "wait", target: "#access-message", slow: 1.5 * MINUTE }),
		Object.freeze({ id: "phone.approval", when: access("approval"), kind: "wait", target: "#access-message", label: "guide.setup.phone.approval.label", hint: "guide.setup.phone.approval.hint" }),
		Object.freeze({ id: "phone.denied", when: access("denied"), kind: "press", target: "#access-ask", clear: "#access-message" }),
		Object.freeze({ id: "phone.problem", when: access("problem"), kind: "press", target: "#access-save", clear: "#access-message, #access-problem" }),
		Object.freeze({ id: "phone.unread", when: access("unread"), kind: "read", target: "#access-current", label: "guide.setup.phone.unread.label", hint: null }),
		Object.freeze({ id: "phone.reading", when: '[data-step="phone"] #access-settings:not([data-access])', kind: "wait", target: "#access-title", slow: MINUTE }),
		Object.freeze({ id: "phone.access", when: access("unset"), kind: "choose", target: "#access-form", hint: "guide.setup.phone.later" }),
		Object.freeze({ id: "phone.scan", when: '[data-step="phone"] #apk-qr:not([hidden])', kind: "wait", target: "#apk-qr", label: "guide.setup.phone.scan.label", hint: "guide.setup.phone.scan.hint" }),
		Object.freeze({ id: "phone.app", when: '[data-step="phone"] #apk-renew:not([hidden])', kind: "press", target: "#apk-renew", hint: "guide.setup.phone.app.hint" }),
		Object.freeze({ id: "phone.code", when: '[data-step="phone"] #enroll-renew:not([hidden])', kind: "press", target: "#enroll-renew" }),
		Object.freeze({ id: "phone.making", when: '[data-step="phone"]', kind: "none", why: "The page makes a QR code, which takes a moment and ends by itself." }),
		Object.freeze({ id: "done.ready", when: '[data-step="done"][data-ready="true"]', kind: "press", target: NEXT, label: "guide.label.done", ended: true }),
		Object.freeze({ id: "done.skipped", when: '[data-step="done"]', kind: "read", target: "#setup-intro", label: "guide.setup.done.skipped.label", hint: null }),
	]),
});

/** What a person can press or fill in now. The bubble keeps off all of it where it can, so the guide hides no way out of a step. */
const CONTROLS = "button:not([disabled]):not(.guide-close), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary";
const HINTS = Object.freeze({ wait: "guide.hint.wait", read: "guide.hint.read" });

/** The entry of a state; null for a state the list does not hold, which then has no guide. */
export function guideEntry(page, id) {
	return GUIDE[page]?.find((entry) => entry.id === id) ?? null;
}

/** The state of a page whose entries say `when`: the first that holds now, or null. */
export function stateOf(doc, page) {
	return GUIDE[page].find((entry) => doc.querySelector(entry.when) !== null)?.id ?? null;
}

/** What a closed guide stays away from: the step (the first part of the state's name) while it asks for the same kind of thing. */
export function closeKey(page, entry) {
	return `${page}:${entry.id.split(".")[0]}:${entry.kind}`;
}

export function isSlow(entry, elapsed) {
	return entry.slow !== undefined && elapsed >= entry.slow;
}

/** The dictionary keys of the bubble's lines in reading order: what kind of moment it is, what the state says, and what goes with it. */
export function guideLines(page, entry, slow = false) {
	const own = `guide.${page}.${entry.id}`;
	if (slow) return { label: "guide.label.slow", text: own, hint: `${own}.slow` };
	return { label: entry.label ?? `guide.label.${entry.kind}`, text: own, hint: entry.hint === undefined ? HINTS[entry.kind] ?? null : entry.hint };
}

/** `say(key)` is the text of a key in the page's language. `storage` keeps what was closed, for this tab. `now()` is the clock. */
export function installGuide(doc, win, { page, say, storage, now }) {
	const make = (tag, className) => {
		const el = doc.createElement(tag);
		el.className = className;
		return el;
	};
	const root = make("div", "guide");
	root.id = GUIDE_ID;
	root.hidden = true;
	const shades = {};
	for (const side of ["top", "right", "bottom", "left"]) {
		shades[side] = make("div", "guide-shade");
		shades[side].dataset.side = side;
		root.append(shades[side]);
	}
	const ring = make("div", "guide-ring");
	const bubble = make("div", "guide-bubble");
	const mark = make("i", "i guide-mark");
	mark.setAttribute("aria-hidden", "true");
	const label = make("p", "guide-label");
	const close = make("button", "guide-close");
	close.type = "button";
	const cross = make("i", "i");
	cross.setAttribute("aria-hidden", "true");
	close.append(cross);
	const text = make("p", "guide-text");
	const hint = make("p", "guide-hint");
	bubble.append(mark, label, close, text, hint);
	root.append(ring, bubble);
	// A screen reader hears the lines in the order the bubble shows them. The line stands outside the guide, which is hidden at times.
	const live = make("p", "guide-live");
	live.setAttribute("aria-live", "polite");
	live.setAttribute("aria-atomic", "true");
	doc.body.append(root, live);

	let entry = null;
	let since = 0;
	let timer = null;
	let frame = 0;
	let lastOutside = null;

	const write = (el, value) => {
		if (el.textContent !== value) el.textContent = value;
	};
	const flag = (name, on) => {
		if (on) root.setAttribute(name, "");
		else root.removeAttribute(name);
	};
	const open = () => entry !== null && entry.kind !== "none" && storage.getItem(GUIDE_CLOSED_KEY) === null;

	const paint = () => {
		frame = 0;
		if (!open()) return;
		const view = { width: win.innerWidth, height: win.innerHeight };
		const lit = visibleBoxes(doc, entry.target);
		const hole = holeBox(entry.kind === "press" ? lit.slice(0, 1) : lit, view);
		// A place that is not on the page has no guide; the page's next change draws it.
		root.hidden = hole === null;
		if (hole === null) return;
		const read = entry.clear ? visibleBoxes(doc, entry.clear) : [];
		const place = placeBeside(hole, bubble.getBoundingClientRect(), view, [...visibleBoxes(doc, CONTROLS), ...read], read);
		drawHole(shades, ring, place.hole, view);
		bubble.style.left = `${Math.round(place.left)}px`;
		bubble.style.top = `${Math.round(place.top)}px`;
		bubble.dataset.side = place.side;
	};
	const schedulePaint = () => {
		if (frame === 0) frame = win.requestAnimationFrame(paint);
	};

	const render = () => {
		if (!open()) {
			root.hidden = true;
			write(live, "");
			return;
		}
		const slow = isSlow(entry, now() - since);
		const lines = guideLines(page, entry, slow);
		const said = [lines.label, lines.text, ...(lines.hint === null ? [] : [lines.hint])].map(say);
		root.dataset.kind = entry.kind;
		flag("data-slow", slow);
		flag("data-ended", entry.ended ?? entry.kind === "done");
		mark.className = entry.kind === "wait" ? "i guide-mark guide-turning" : "i guide-mark";
		write(label, said[0]);
		write(text, said[1]);
		hint.hidden = lines.hint === null;
		write(hint, said[2] ?? "");
		close.setAttribute("aria-label", say("guide.close"));
		write(live, said.join(" "));
		paint();
	};

	/** The limit of a wait has passed, unless the clock says otherwise: then the rest is waited for. Another state ends this timer first. */
	const late = () => {
		const left = entry.slow - (now() - since);
		if (left > 0) timer = win.setTimeout(late, left);
		else render();
	};

	/** The page's state. The same state again only draws again, so a page may name its state as often as it likes. */
	const show = (id) => {
		const next = guideEntry(page, id);
		const arrived = next !== entry;
		if (arrived) {
			entry = next;
			since = now();
			win.clearTimeout(timer);
			timer = entry?.slow === undefined ? null : win.setTimeout(late, entry.slow);
			// A closed guide comes back with the next thing to do, and not before.
			if (entry !== null && storage.getItem(GUIDE_CLOSED_KEY) !== closeKey(page, entry)) storage.removeItem(GUIDE_CLOSED_KEY);
		}
		render();
		if (arrived && !root.hidden) {
			doc.querySelector(entry.target.split(",")[0].trim())?.scrollIntoView({ block: "nearest", inline: "nearest" });
			paint();
		}
	};

	const shut = () => {
		if (!open()) return;
		storage.setItem(GUIDE_CLOSED_KEY, closeKey(page, entry));
		const inside = bubble.contains(doc.activeElement);
		render();
		// The keyboard goes back to where it was before it came to the close button.
		if (inside && lastOutside !== null && doc.contains(lastOutside)) lastOutside.focus({ preventScroll: true });
	};

	close.addEventListener("click", shut);
	doc.addEventListener("keydown", (event) => {
		// Escape that ends the composition of a Korean word is the writer's, not the guide's.
		if (root.hidden || event.key !== "Escape" || event.isComposing) return;
		// It closes the guide alone. The page would take it too, and the settings that close at /setup leave the setup.
		event.preventDefault();
		event.stopPropagation();
		shut();
	}, true);
	doc.addEventListener("focusin", (event) => {
		if (!root.contains(event.target)) lastOutside = event.target;
	}, true);
	watchPage(doc, win, root, schedulePaint);
	// The page's font arrives after the first paint and moves what the guide shines on.
	doc.fonts.ready.then(schedulePaint);

	return { show, close: shut, shown: () => !root.hidden };
}

/** Draws the guide of the state that the page names on its root element, now and whenever the page names another or changes its language. */
export function followGuide(doc, win, options) {
	const guide = installGuide(doc, win, options);
	const page = doc.documentElement;
	const show = () => guide.show(page.getAttribute(GUIDE_STATE_ATTR));
	new win.MutationObserver(show).observe(page, { attributes: true, attributeFilter: [GUIDE_STATE_ATTR, "lang"] });
	show();
	return guide;
}

/** followGuide for a page that does not name its state: the page is looked at after each change, and the state it is in is named for it. */
export function watchGuide(doc, win, options) {
	const name = () => {
		const state = stateOf(doc, options.page) ?? "";
		if (doc.documentElement.getAttribute(GUIDE_STATE_ATTR) !== state) doc.documentElement.setAttribute(GUIDE_STATE_ATTR, state);
	};
	name();
	new win.MutationObserver(name).observe(doc.body, { subtree: true, childList: true, attributes: true });
	return followGuide(doc, win, options);
}
