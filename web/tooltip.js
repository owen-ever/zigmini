// Bug 90: the page draws its own tooltip. Some browsers (the user's, likely Aside) never show the native `title`
// tooltip, so a `title` moves to `data-tip` and one shared element shows it on hover and keyboard focus, linked with
// aria-describedby. Bug 161: only elements marked `data-tip-keep` keep a visible tip; every other `title` moves to
// `aria-description`, so neither the page nor the browser shows a tip for it. The allowed set: 새 세션, the voice buttons,
// 확인함, 이벤트, and (improvement af188563) the `.info-tip` icons of the settings switches (message check, output check,
// formal verification and its per-tool rows), whose tip is the item's full description (`data-i18n-tip` in index.html,
// `data-tip` set by app.js for the tool rows), the radial skill buttons (web/sendmode.js), whose tip says what each does, and
// (improvement 904) the marks on the usage bars (web/usage.js). A mark is there for its tip alone, so it carries `data-tip-press`:
// a press shows the tip and hides it, which is the only way to it on a screen without a mouse.

export const TIP_GAP = 6;
export const TIP_MARGIN = 8;
export const TIP_ID = "zgw-tip";
// F3 V2: the mark the first-run tour (web/tour.js) writes on the body while it runs.
export const TIP_QUIET_ATTR = "data-tip-quiet";
const HOVER_DELAY_MS = 250;
const SELECTOR = "[data-tip]";

/**
 * `first`: the side to take where it fits, for an element whose neighbours must stay visible: "left" (the mark `data-tip-beside`) or
 * "above" (the mark `data-tip-above`). Any other tip takes the place below first.
 */
export function placeTip(anchor, tip, view, first = "below") {
	const side = anchor.left - TIP_GAP - tip.width;
	if (first === "left" && side >= TIP_MARGIN) {
		const middle = (anchor.top + anchor.bottom) / 2 - tip.height / 2;
		return { left: side, top: Math.max(TIP_MARGIN, Math.min(middle, view.height - tip.height - TIP_MARGIN)), side: "left" };
	}
	const left = Math.max(TIP_MARGIN, Math.min((anchor.left + anchor.right) / 2 - tip.width / 2, view.width - tip.width - TIP_MARGIN));
	const below = anchor.bottom + TIP_GAP;
	const above = anchor.top - TIP_GAP - tip.height;
	const fitsBelow = first !== "above" && below + tip.height <= view.height - TIP_MARGIN;
	if (!fitsBelow && above >= TIP_MARGIN) return { left, top: above, side: "above" };
	const top = Math.max(TIP_MARGIN, Math.min(below, view.height - tip.height - TIP_MARGIN));
	return { left, top, side: "below" };
}

export function adoptTitle(el) {
	if (!el.hasAttribute("title")) return;
	const text = el.getAttribute("title");
	el.removeAttribute("title");
	const attr = el.hasAttribute("data-tip-keep") ? "data-tip" : "aria-description";
	if (text) el.setAttribute(attr, text);
	else el.removeAttribute(attr);
}

export function tipText(el) {
	return el.hasAttribute("data-tip-keep") ? el.getAttribute("data-tip") || "" : "";
}

/**
 * F3 V2: while the page runs its own overlay - the first-run tour, which marks the body - no hover or focus tip is drawn,
 * so the tip of the element the tour highlights (확인함 at step 4) never covers the tour's bubble. The tour removes the
 * mark when it finishes or is skipped, and tips work again.
 */
export function tipQuiet(body) {
	return body.hasAttribute(TIP_QUIET_ATTR);
}

export function addId(list, id) {
	const ids = (list ?? "").split(/\s+/).filter(Boolean);
	return ids.includes(id) ? ids.join(" ") : [...ids, id].join(" ");
}

export function removeId(list, id) {
	return (list ?? "").split(/\s+/).filter((part) => part && part !== id).join(" ");
}

export function installTooltips(doc, win) {
	const tip = doc.createElement("div");
	tip.id = TIP_ID;
	tip.className = "zgw-tip";
	tip.setAttribute("role", "tooltip");
	tip.hidden = true;
	doc.body.append(tip);
	let owner = null;
	/** Whose tip the last press closed on its way down: the click that ends the press does not open that one again. */
	let closed = null;
	let timer = 0;

	const adoptAll = (root) => {
		if (root.nodeType !== 1) return;
		adoptTitle(root);
		for (const el of root.querySelectorAll("[title]")) adoptTitle(el);
	};
	adoptAll(doc.body);
	/**
	 * A panel that draws itself again (web/insight.js keepFocus) takes the element of an open tip away and puts a new one with the same
	 * `data-focus` in its place: the tip goes on with that one, and goes away when there is none.
	 */
	const follow = () => {
		if (!owner || owner.isConnected) return;
		const name = owner.dataset.focus;
		const next = name && [...doc.querySelectorAll(SELECTOR)].find((el) => el.dataset.focus === name);
		if (next) show(next);
		else hide();
	};
	new win.MutationObserver((records) => {
		for (const record of records) {
			if (record.type === "attributes") adoptTitle(record.target);
			else for (const node of record.addedNodes) adoptAll(node);
		}
		follow();
	}).observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });

	const hide = () => {
		win.clearTimeout(timer);
		if (owner) {
			const rest = removeId(owner.getAttribute("aria-describedby"), TIP_ID);
			if (rest) owner.setAttribute("aria-describedby", rest);
			else owner.removeAttribute("aria-describedby");
		}
		owner = null;
		tip.hidden = true;
	};
	const show = (el) => {
		if (tipQuiet(doc.body)) return hide();
		const text = tipText(el);
		if (!text || !el.isConnected) return hide();
		if (owner !== el) hide();
		owner = el;
		tip.textContent = text;
		tip.style.left = "0px";
		tip.style.top = "0px";
		tip.hidden = false;
		// A name that already says the tip needs no description: a screen reader would say it twice.
		if (!el.getAttribute("aria-label")?.includes(text)) el.setAttribute("aria-describedby", addId(el.getAttribute("aria-describedby"), TIP_ID));
		const first = el.hasAttribute("data-tip-beside") ? "left" : el.hasAttribute("data-tip-above") ? "above" : "below";
		const place = placeTip(el.getBoundingClientRect(), tip.getBoundingClientRect(), { width: win.innerWidth, height: win.innerHeight }, first);
		tip.style.left = `${Math.round(place.left)}px`;
		tip.style.top = `${Math.round(place.top)}px`;
		tip.dataset.side = place.side;
	};
	const target = (event) => event.target instanceof win.Element ? event.target.closest(SELECTOR) : null;

	doc.addEventListener("pointerover", (event) => {
		if (event.pointerType === "touch") return;
		const el = target(event);
		if (el === owner) return;
		hide();
		if (el) timer = win.setTimeout(() => show(el), HOVER_DELAY_MS);
	});
	doc.addEventListener("pointerout", (event) => {
		const el = target(event);
		if (el && !(event.relatedTarget instanceof win.Node && el.contains(event.relatedTarget))) hide();
	});
	doc.addEventListener("focusin", (event) => {
		const el = target(event);
		if (el && event.target.matches(":focus-visible")) show(el);
	});
	doc.addEventListener("focusout", hide);
	doc.addEventListener("pointerdown", () => {
		closed = owner;
		hide();
	}, true);
	doc.addEventListener("click", (event) => {
		const el = target(event);
		if (!el?.hasAttribute("data-tip-press")) return;
		// A click of the keyboard (detail 0) has no way down, so its tip is still open.
		if (el === (event.detail === 0 ? owner : closed)) hide();
		else show(el);
	});
	doc.addEventListener("keydown", (event) => { if (event.key === "Escape" && owner) hide(); });
	win.addEventListener("scroll", hide, true);
	win.addEventListener("resize", hide);
}
