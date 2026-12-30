import { t } from "./i18n.js";
import { mountWaves } from "./sendwaves.js";

// The radial skill buttons (work 8f3d9769). A press on the send button turns it into Plain and opens Swarm and Ultra on a ring
// around it; the keyboard sends as before, without the ring. Ultra send and Swarm send (work 013ff0d3) are two more ways to send a
// draft. The mode travels beside the unchanged text (input.text `mode`). The gateway stores it on the message and tells main to
// start a new work with it, and that work runs with the mode's skill of the engine. A skill command typed into the chat is
// something else: main runs it itself, and it has no mode here. The chat reads the tag from the stored field only.

const SKILLS = { ultra: "skill:ultrawork", swarm: "skill:mass-ulw" };
const SHORTCUTS = { plain: ["↵", "↵"], ultra: ["⌘↵", "Ctrl ↵"], swarm: ["⌥↵", "Alt ↵"] };

/** The data of an input.text frame with its mode; a plain send (null) has no such key. */
export function withMode(mode, data) {
	return mode ? { ...data, mode } : data;
}

/** The mode of a stored user message, or null: a plain message, or a mode this page does not know. */
export function knownMode(value) {
	return Object.hasOwn(SKILLS, value) ? value : null;
}

/** Whether a draft can take a mode: it holds words and is not a command itself. */
export function takesMode(draft) {
	const text = draft.trim();
	return text !== "" && !text.startsWith("/");
}

/** Whether a work can run in the mode: the conversation's commands (GET /api/commands, null while unknown) list the skill. */
export function offersMode(commands, mode) {
	return commands?.some((command) => command.source === "skill" && command.name === SKILLS[mode]) ?? false;
}

/** The mode of an Enter press, or null for the plain send. */
export function enterMode(ev) {
	if (ev.metaKey || ev.ctrlKey) return "ultra";
	return ev.altKey ? "swarm" : null;
}

/** The ring of the stylesheet: its radius, the width and the corner of a button on it, and the angle of the upper button (90 is straight above). */
const RADIUS = 124, SIZE = 60, CORNER = 14, UPPER = 102;
/** How far the ring may lean, until the lower button stands level with the send button, and what stays free above the upper one. */
const MOST_LEAN = 42, MARGIN = 8;

/** The degrees both buttons go down the ring so that the upper one is whole on the screen; `room` is the height above the middle of the send button. */
export function leanFor(room) {
	const height = Math.max(0, Math.min(1, (room - SIZE / 2 - MARGIN) / RADIUS));
	return Math.max(0, Math.min(MOST_LEAN, 180 - Math.asin(height) * 180 / Math.PI - UPPER));
}

/** Between the upper button and the scroll buttons that step up from it. */
const NAV_GAP = 6;

const LENS_EDGE = 6;

/** The displacement map that bends what lies behind a button at its rim: red moves it sideways, blue up and down. */
export function lensMap() {
	const inner = `x="${LENS_EDGE}" y="${LENS_EDGE}" width="${SIZE - LENS_EDGE * 2}" height="${SIZE - LENS_EDGE * 2}" rx="${CORNER - LENS_EDGE}"`;
	const face = `width="${SIZE}" height="${SIZE}" rx="${CORNER}"`;
	return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}"><defs><linearGradient id="r" x1="1" x2="0" y1="0" y2="0"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="red"/></linearGradient><linearGradient id="b" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="${SIZE}" height="${SIZE}" fill="#000"/><rect ${face} fill="url(#r)"/><rect ${face} fill="url(#b)" style="mix-blend-mode:difference"/><rect ${inner} fill="rgb(128 128 128 / 0.92)" style="filter:blur(5px)"/></svg>`)}`;
}

/** Only Chromium runs an SVG filter on a backdrop; other browsers keep the blurred glass of the stylesheet. */
export function bendsBackdrop(nav) {
	return nav.userAgentData?.brands.some((brand) => brand.brand === "Chromium") ?? false;
}

/** The arrow keys walk along the ring: up and to the left away from the send button, down and to the right back to it. */
const STEPS = { ArrowUp: 1, ArrowLeft: 1, ArrowDown: -1, ArrowRight: -1 };

/**
 * Connects the send button and the ring of index.html to the composer. The page answers what they depend on: `conv`, `draft`,
 * `commands` (the slash menu's list), `works` (whether the conversation starts works), `blocked` (it does not, a menu, a session
 * change or an upload owns the composer, or a voice command goes out by itself); `load` asks for the list, `emptied` hears that the
 * draft is empty, `send` sends the draft with a mode, null for a plain send. `random` draws where the water starts.
 */
export function mountSendModes(group, page, random = Math.random) {
	const doc = group.ownerDocument, screen = doc.defaultView.visualViewport;
	const { input, sendButton, stopButton, nav } = page;
	const plain = group.querySelector(".plain"), skills = [...group.querySelectorAll("[data-mode]")];
	const startWater = mountWaves(group, random);
	/** The buttons on show, Plain first; null while the ring is closed. */
	let shown = null;
	let openedIn = null;
	/** The tour shows the ring: no press on it sends. */
	let showing = false;
	page.lens?.setAttribute("href", lensMap());

	/** The skills a press on the send button offers now. */
	function offered() {
		return takesMode(page.draft()) && !page.blocked() ? skills.filter((button) => offersMode(page.commands(), button.dataset.mode)) : [];
	}

	function render() {
		const draft = page.draft();
		if (draft.trim() === "") page.emptied();
		if (takesMode(draft) && !page.blocked()) page.load();
		const opens = offered().length > 0;
		if (opens) sendButton.setAttribute("aria-haspopup", "menu");
		else sendButton.removeAttribute("aria-haspopup");
		if (!shown || showing) return;
		if (!opens || page.conv() !== openedIn) close();
		else place();
	}

	/**
	 * Leans the ring under a low window, or over the keyboard of a phone. Where the scroll buttons stand in the way of the upper button
	 * they step up above it; without the room for that they show again when the ring is closed.
	 */
	function place() {
		const box = sendButton.getBoundingClientRect();
		group.style.setProperty("--lean", `${leanFor((box.top + box.bottom) / 2 - screen.offsetTop)}deg`);
		const upper = shown[1].getBoundingClientRect(), side = nav.getBoundingClientRect();
		// Their own place, without the step they may have made already.
		const bottom = nav.offsetParent.getBoundingClientRect().top + nav.offsetTop + nav.offsetHeight;
		const step = side.left < upper.right && side.right > upper.left ? Math.max(0, bottom + NAV_GAP - upper.top) : 0;
		nav.style.setProperty("--step", `${step}px`);
		nav.classList.toggle("no-room", step > Math.max(0, nav.offsetTop));
	}

	/** The name with its shortcut, and what the button does. */
	function tipOf(button) {
		const name = button.dataset.mode ?? "plain";
		return `${t(`sendmode.${name}`)}  ${SHORTCUTS[name][page.mac ? 0 : 1]}\n${t(`sendmode.${name}.tip`)}`;
	}

	function open(offers) {
		for (const button of skills) button.hidden = !offers.includes(button);
		shown = [plain, ...offers];
		for (const button of shown) {
			button.classList.remove("picked");
			button.setAttribute("data-tip", tipOf(button));
		}
		openedIn = page.conv();
		startWater();
		// Measuring also settles the closed look, which the buttons set out from.
		place();
		group.classList.add("open");
		sendButton.setAttribute("aria-expanded", "true");
		screen.addEventListener("resize", place);
		if (!showing) doc.addEventListener("keydown", key, true);
	}

	function close(picked = null) {
		if (!shown) return;
		for (const button of shown) button.classList.toggle("picked", button === picked);
		const held = group.contains(doc.activeElement) || doc.activeElement === stopButton;
		shown = null;
		group.classList.remove("open");
		sendButton.setAttribute("aria-expanded", "false");
		screen.removeEventListener("resize", place);
		doc.removeEventListener("keydown", key, true);
		if (held) (picked ? input : sendButton).focus();
	}

	function pick(button) {
		if (!shown || showing) return;
		close(button);
		page.send(button.dataset.mode ?? null);
	}

	/** While the ring is open Escape closes it and does nothing else, the arrows walk along it, and Tab goes round it and the stop button. */
	function key(ev) {
		const at = shown.indexOf(doc.activeElement);
		if (ev.key === "Escape") close();
		else if (ev.key === "Tab") {
			const round = stopButton.hidden ? shown : [...shown, stopButton];
			const here = round.indexOf(doc.activeElement), step = ev.shiftKey ? -1 : 1;
			round[here < 0 && ev.shiftKey ? round.length - 1 : (here + step + round.length) % round.length].focus();
		} else if (at >= 0 && STEPS[ev.key]) shown[Math.max(0, Math.min(shown.length - 1, at + STEPS[ev.key]))].focus();
		// The Enter that opened the ring may still be held down: its repeats press nothing.
		else if (at < 0 || ev.key !== "Enter" || !ev.repeat) return;
		ev.preventDefault();
		ev.stopPropagation();
	}

	/**
	 * A press on the send button. True: it opened the ring. False: the draft goes the plain way, because nothing else is offered or
	 * because the ring is open already. A press of the keyboard takes the focus along.
	 */
	function press() {
		const offers = offered();
		if (shown || offers.length === 0) return false;
		open(offers);
		if (doc.activeElement === sendButton) plain.focus();
		return true;
	}

	/** The tour's step about the ring holds it open, with a draft or without one, where the conversation starts works. */
	function show(on) {
		close();
		showing = on && page.works();
		if (showing) open(skills);
	}

	/** The sent message's tag: the mode's icon and its name, which a language change redraws (data-i18n). */
	function tag(mode) {
		const el = document.createElement("span");
		el.className = `msg-tag tag-${mode}`;
		const name = document.createElement("b");
		name.dataset.i18n = `sendmode.tag.${mode}`;
		name.textContent = t(`sendmode.tag.${mode}`);
		el.append(skills.find((button) => button.dataset.mode === mode).querySelector("svg").cloneNode(true), name);
		return el;
	}

	// The text field keeps the focus and the cursor, and with it a phone keeps its keyboard, so the send button stays in its place.
	sendButton.addEventListener("pointerdown", (ev) => { if (offered().length > 0) ev.preventDefault(); });
	stopButton.addEventListener("pointerdown", (ev) => { if (shown) ev.preventDefault(); });
	group.addEventListener("pointerdown", (ev) => ev.preventDefault());
	page.outside.addEventListener("click", () => { if (!showing) close(); });
	for (const button of [plain, ...skills]) button.addEventListener("click", () => pick(button));
	for (const button of skills) {
		// The highlight on the glass follows the pointer.
		button.addEventListener("pointermove", (ev) => {
			const box = button.getBoundingClientRect();
			button.style.setProperty("--mx", `${ev.clientX - box.left}px`);
			button.style.setProperty("--my", `${ev.clientY - box.top}px`);
		});
		button.addEventListener("pointerleave", () => {
			button.style.removeProperty("--mx");
			button.style.removeProperty("--my");
		});
	}
	return { render, press, close, show, tag };
}

/** A message just sent with a mode rises from the text field (`top`, its place on the screen) to its row. */
export function riseFrom(row, top) {
	if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
	const distance = Math.max(24, top - row.getBoundingClientRect().top);
	row.animate([{ transform: `translateY(${distance}px)`, opacity: 0.3 }, { transform: "none", opacity: 1 }], { duration: 420, easing: "cubic-bezier(0.2, 0.9, 0.25, 1)" });
}
