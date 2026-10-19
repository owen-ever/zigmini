// Bug 90: the page draws its own tooltip. Some browsers (the user's, likely Aside) never show the native `title`
// tooltip, so every `title` in the page moves to `data-tip` and one shared element shows it on hover and keyboard focus,
// linked with aria-describedby. Improvement 143: `data-tip-overflow` shows the tip only while the text is cut off.

export const TIP_GAP = 6;
export const TIP_MARGIN = 8;
export const TIP_ID = "zgw-tip";
const HOVER_DELAY_MS = 250;
const SELECTOR = "[data-tip], [data-tip-overflow]";

export function placeTip(anchor, tip, view) {
	const left = Math.max(TIP_MARGIN, Math.min((anchor.left + anchor.right) / 2 - tip.width / 2, view.width - tip.width - TIP_MARGIN));
	const below = anchor.bottom + TIP_GAP;
	const above = anchor.top - TIP_GAP - tip.height;
	const fitsBelow = below + tip.height <= view.height - TIP_MARGIN;
	if (!fitsBelow && above >= TIP_MARGIN) return { left, top: above, side: "above" };
	const top = Math.max(TIP_MARGIN, Math.min(below, view.height - tip.height - TIP_MARGIN));
	return { left, top, side: "below" };
}

export function isTruncated(el) {
	return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
}

export function adoptTitle(el) {
	if (!el.hasAttribute("title")) return;
	const text = el.getAttribute("title");
	el.removeAttribute("title");
	if (text) el.setAttribute("data-tip", text);
	else el.removeAttribute("data-tip");
}

export function tipText(el) {
	if (el.hasAttribute("data-tip-overflow") && !isTruncated(el)) return "";
	return el.getAttribute("data-tip") || (el.hasAttribute("data-tip-overflow") ? el.textContent : "") || "";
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
	let timer = 0;

	const adoptAll = (root) => {
		if (root.nodeType !== 1) return;
		adoptTitle(root);
		for (const el of root.querySelectorAll("[title]")) adoptTitle(el);
	};
	adoptAll(doc.body);
	new win.MutationObserver((records) => {
		for (const record of records) {
			if (record.type === "attributes") adoptTitle(record.target);
			else for (const node of record.addedNodes) adoptAll(node);
		}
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
		const text = tipText(el);
		if (!text || !el.isConnected) return hide();
		if (owner !== el) hide();
		owner = el;
		tip.textContent = text;
		tip.style.left = "0px";
		tip.style.top = "0px";
		tip.hidden = false;
		el.setAttribute("aria-describedby", addId(el.getAttribute("aria-describedby"), TIP_ID));
		const place = placeTip(el.getBoundingClientRect(), tip.getBoundingClientRect(), { width: win.innerWidth, height: win.innerHeight });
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
	doc.addEventListener("pointerdown", hide, true);
	doc.addEventListener("keydown", (event) => { if (event.key === "Escape" && owner) hide(); });
	win.addEventListener("scroll", hide, true);
	win.addEventListener("resize", hide);
}
