import { t } from "./i18n.js";
import { mountWaves } from "./sendwaves.js";

// Ultra send and Swarm send (work 013ff0d3): two more ways to send a draft. The mode travels beside the unchanged text
// (input.text `mode`). The gateway stores it on the message and tells main to start a new work with it, and that work runs
// with the mode's skill of the engine. A skill command typed into the chat is something else: main runs it itself, and it
// has no mode here. The chat reads the tag from the stored field only.

const SKILLS = { ultra: "skill:ultrawork", swarm: "skill:mass-ulw" };
const SHORTCUTS = { ultra: ["⌘↵", "Ctrl ↵"], swarm: ["⌥↵", "Alt ↵"] };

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

const HEIGHT = 46, CORNER = 12, ICON = 18, GAP = 10, PADDING = 28, LABEL_GAP = 14, SLACK = 4;
const LENS_EDGE = 6;
/** The two rainbow rings of Ultra send: the custom property that carries the ring's picture, then the band's width, its softening and its strength. */
const RINGS = [["--ring-soft", 4, 4, 0.55], ["--ring-line", 2, 0.6, 0.95]];

/** The corner of a pill of this width: beside a folded side column it is a circle. */
function cornerOf(width) {
	return width === HEIGHT ? HEIGHT / 2 : CORNER;
}

/** The displacement map that bends what lies behind a pill of this width at its rim: red moves it sideways, blue up and down. */
export function lensMap(width) {
	const inner = `x="${LENS_EDGE}" y="${LENS_EDGE}" width="${width - LENS_EDGE * 2}" height="${HEIGHT - LENS_EDGE * 2}" rx="${cornerOf(width) - LENS_EDGE}"`;
	const pill = `width="${width}" height="${HEIGHT}" rx="${cornerOf(width)}"`;
	return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${HEIGHT}" width="${width}" height="${HEIGHT}"><defs><linearGradient id="r" x1="1" x2="0" y1="0" y2="0"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="red"/></linearGradient><linearGradient id="b" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="${width}" height="${HEIGHT}" fill="#000"/><rect ${pill} fill="url(#r)"/><rect ${pill} fill="url(#b)" style="mix-blend-mode:difference"/><rect ${inner} fill="rgb(128 128 128 / 0.92)" style="filter:blur(5px)"/></svg>`)}`;
}

/** Only Chromium runs an SVG filter on a backdrop; other browsers keep the blurred glass of the stylesheet. */
export function bendsBackdrop(nav) {
	return nav.userAgentData?.brands.some((brand) => brand.brand === "Chromium") ?? false;
}

/**
 * The picture that lets a ring of the turning rainbow through: a band of `thick` px along the rim of a pill of this width,
 * stretched with the pill while it opens. Its softening and its strength are painted into the picture, so the browser has no
 * blurred or faded layer to join on each frame (wave reuse study, 2026-12-23).
 */
export function ringMask(width, thick, soft, strength) {
	const band = `x="${thick / 2}" y="${thick / 2}" width="${width - thick}" height="${HEIGHT - thick}" rx="${cornerOf(width) - thick / 2}" fill="none" stroke="#000" stroke-width="${thick}"`;
	return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${HEIGHT}" width="${width}" height="${HEIGHT}" preserveAspectRatio="none"><filter id="f" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="${soft}"/></filter><rect ${band} opacity="${strength}" filter="url(#f)"/></svg>`)}`;
}

/** The width a button needs for its icon, its label and, where it is shown, its shortcut. */
function naturalWidth(button) {
	const [label, kbd] = button.querySelector(".txt").children;
	return ICON + GAP + PADDING + label.offsetWidth + (kbd.offsetWidth ? LABEL_GAP + kbd.offsetWidth : 0) + SLACK;
}

/**
 * Connects the two buttons of index.html to the composer. The page answers what they depend on: `conv`, `draft`,
 * `commands` (the slash menu's list), `blocked` (a menu, a session change or an upload owns the composer, or the conversation
 * starts no work), `round` (no room for the names: only the icons show); `load` asks for
 * the list, `emptied` hears that the draft is empty, `send` sends the draft with a mode. `random` draws where the water starts.
 */
export function mountSendModes(group, page, random = Math.random) {
	const buttons = [...group.querySelectorAll("[data-mode]")];
	const startWater = mountWaves(group, random);
	/** The conversations whose buttons Escape put away; each comes back once its draft has been empty. */
	const away = new Set();
	let width = 0;

	function render() {
		const conv = page.conv(), draft = page.draft();
		if (draft.trim() === "") {
			away.delete(conv);
			page.emptied();
		}
		const wanted = takesMode(draft) && !away.has(conv) && !page.blocked();
		if (wanted) page.load();
		const offered = wanted ? buttons.filter((button) => offersMode(page.commands(), button.dataset.mode)) : [];
		// A group that closes keeps its buttons, so they can move back behind the send button.
		if (offered.length > 0) {
			if (!group.classList.contains("open")) startWater();
			for (const button of buttons) button.hidden = !offered.includes(button);
			const round = page.round();
			group.classList.toggle("round", round);
			const needed = round ? HEIGHT : Math.max(...offered.map(naturalWidth));
			if (needed !== width) {
				width = needed;
				group.style.setProperty("--w", `${width}px`);
				page.lens?.setAttribute("href", lensMap(width));
				for (const [name, ...band] of RINGS) group.style.setProperty(name, `url("${ringMask(width, ...band)}")`);
			}
		}
		group.classList.toggle("open", offered.length > 0);
	}

	function dismiss() {
		away.add(page.conv());
		render();
	}

	/** The sent message's tag: the mode's icon and its name, which a language change redraws (data-i18n). */
	function tag(mode) {
		const el = document.createElement("span");
		el.className = `msg-tag tag-${mode}`;
		const name = document.createElement("b");
		name.dataset.i18n = `sendmode.tag.${mode}`;
		name.textContent = t(`sendmode.tag.${mode}`);
		el.append(buttons.find((button) => button.dataset.mode === mode).querySelector("svg").cloneNode(true), name);
		return el;
	}

	/** Moves the focus one step up or down: the send button at the bottom, then the buttons on show. */
	function step(ev, from) {
		if ((ev.key !== "ArrowUp" && ev.key !== "ArrowDown") || !group.classList.contains("open")) return;
		const order = [page.sendButton, ...buttons.filter((button) => !button.hidden).reverse()];
		const next = order[order.indexOf(from) + (ev.key === "ArrowUp" ? 1 : -1)];
		if (!next) return;
		ev.preventDefault();
		next.focus();
	}

	for (const button of buttons) {
		const { mode } = button.dataset;
		button.querySelector("kbd").textContent = SHORTCUTS[mode][page.mac ? 0 : 1];
		// The text field keeps the focus, and with it a phone keeps its keyboard as it is.
		button.addEventListener("pointerdown", (ev) => ev.preventDefault());
		button.addEventListener("click", () => {
			page.send(mode);
			if (button.matches(":focus")) page.input.focus();
		});
		button.addEventListener("keydown", (ev) => {
			if (ev.key === "Escape") {
				dismiss();
				page.input.focus();
			} else step(ev, button);
		});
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
	page.sendButton.addEventListener("keydown", (ev) => step(ev, page.sendButton));
	return { render, dismiss, tag };
}

/** A message just sent with a mode rises from the text field (`top`, its place on the screen) to its row. */
export function riseFrom(row, top) {
	if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
	const distance = Math.max(24, top - row.getBoundingClientRect().top);
	row.animate([{ transform: `translateY(${distance}px)`, opacity: 0.3 }, { transform: "none", opacity: 1 }], { duration: 420, easing: "cubic-bezier(0.2, 0.9, 0.25, 1)" });
}
