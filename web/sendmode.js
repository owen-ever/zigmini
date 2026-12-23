import { t } from "./i18n.js";

// Ultra send and Swarm send (work 013ff0d3): two more ways to send a draft, each with one skill of the engine. They send
// the skill command a user could type into the same input.text frame, so the gateway stores and forwards it like any
// message. The chat reads the mode back from the stored text (splitMode): a reload, another client and older messages show
// the same tag, and nobody reads "/skill:" in a bubble.

const SKILLS = { ultra: "skill:ultrawork", swarm: "skill:mass-ulw" };
const SHORTCUTS = { ultra: ["⌘↵", "Ctrl ↵"], swarm: ["⌥↵", "Alt ↵"] };

/** What a send with `mode` puts on the wire; without a mode the text as it is. */
export function withMode(mode, text) {
	return mode ? `/${SKILLS[mode]} ${text}` : text;
}

const SENT = /^\/skill:(ultrawork|mass-ulw)\s+(\S[\s\S]*)$/;

/** A user text as the chat shows it: the mode it was sent with (null: a plain send) and the user's own words. */
export function splitMode(text) {
	const sent = SENT.exec(text);
	if (!sent) return { mode: null, text };
	return { mode: sent[1] === "ultrawork" ? "ultra" : "swarm", text: sent[2] };
}

/** Whether a draft can take a mode: it holds words and is not a command itself. */
export function takesMode(draft) {
	const text = draft.trim();
	return text !== "" && !text.startsWith("/");
}

/** Whether the conversation can run the mode: its commands (GET /api/commands, null while unknown) list the skill. */
export function offersMode(commands, mode) {
	return commands?.some((command) => command.source === "skill" && command.name === SKILLS[mode]) ?? false;
}

/** The mode of an Enter press, or null for the plain send. */
export function enterMode(ev) {
	if (ev.metaKey || ev.ctrlKey) return "ultra";
	return ev.altKey ? "swarm" : null;
}

const HEIGHT = 44, ICON = 18, GAP = 10, PADDING = 26, LABEL_GAP = 14, SLACK = 4;
const LENS_EDGE = 6;

/** The displacement map that bends what lies behind a pill of this width at its rim: red moves it sideways, blue up and down. */
export function lensMap(width) {
	const inner = `x="${LENS_EDGE}" y="${LENS_EDGE}" width="${width - LENS_EDGE * 2}" height="${HEIGHT - LENS_EDGE * 2}" rx="${HEIGHT / 2 - LENS_EDGE}"`;
	const pill = `width="${width}" height="${HEIGHT}" rx="${HEIGHT / 2}"`;
	return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${HEIGHT}" width="${width}" height="${HEIGHT}"><defs><linearGradient id="r" x1="1" x2="0" y1="0" y2="0"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="red"/></linearGradient><linearGradient id="b" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="${width}" height="${HEIGHT}" fill="#000"/><rect ${pill} fill="url(#r)"/><rect ${pill} fill="url(#b)" style="mix-blend-mode:difference"/><rect ${inner} fill="rgb(128 128 128 / 0.92)" style="filter:blur(5px)"/></svg>`)}`;
}

/** Only Chromium runs an SVG filter on a backdrop; other browsers keep the blurred glass of the stylesheet. */
export function bendsBackdrop(nav) {
	return nav.userAgentData?.brands.some((brand) => brand.brand === "Chromium") ?? false;
}

/** The width a button needs for its icon, its label and, where it is shown, its shortcut. */
function naturalWidth(button) {
	const [label, kbd] = button.querySelector(".txt").children;
	return ICON + GAP + PADDING + label.offsetWidth + (kbd.offsetWidth ? LABEL_GAP + kbd.offsetWidth : 0) + SLACK;
}

/**
 * Connects the two buttons of index.html to the composer. The page answers what they depend on: `conv`, `draft`,
 * `commands` (the slash menu's list), `blocked` (a menu, a session change or an upload owns the composer); `load` asks for
 * the list, `emptied` hears that the draft is empty, `send` sends the draft with a mode.
 */
export function mountSendModes(group, page) {
	const buttons = [...group.querySelectorAll("[data-mode]")];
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
			for (const button of buttons) button.hidden = !offered.includes(button);
			const needed = Math.max(...offered.map(naturalWidth));
			if (needed !== width) {
				width = needed;
				group.style.setProperty("--w", `${width}px`);
				page.lens?.setAttribute("href", lensMap(width));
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
