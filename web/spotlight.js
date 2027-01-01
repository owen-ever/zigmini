// The spotlight: a dimmed page with one bright hole, a ring on the hole and a bubble beside it. The first-run tour (web/tour.js)
// and the guide of the first setup (web/setup-guide.js) draw it with these functions, so the effect exists once. Nothing here
// knows a page, a language or a step, and the file imports nothing: the installer page serves it too (src/cli/onboarding-server.ts).
// The decisions are pure functions; drawHole and watchPage bind them to the page.

export const HOLE_PAD = 6;
export const BUBBLE_GAP = 12;
export const BUBBLE_MARGIN = 8;
/** A hole that ends before a bubble at the edge of the view keeps at least this height, enough for one line of text. */
export const HOLE_MIN = 32;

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

function overlaps(a, b) {
	return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * A bubble that never covers what the hole shows, and stays off the boxes in `clear` (the controls, the answers of a step) where it can.
 * In order: below the hole, above it, further down under each box that stands below the hole, further up over each box that stands
 * above it (the nearest first), at the hole's right, at its left. Where none has room the bubble takes the lower edge of the view,
 * else the upper one, and the hole ends before it. Where every place covers some of the boxes, the one that covers the fewest stands,
 * and the boxes of `read` come first: words that have to be read before the press, which `clear` holds, too.
 * The answer holds the hole to draw.
 */
export function placeBeside(hole, size, view, clear = [], read = []) {
	const across = Math.max(BUBBLE_MARGIN, Math.min((hole.left + hole.right) / 2 - size.width / 2, view.width - size.width - BUBBLE_MARGIN));
	const down = Math.max(BUBBLE_MARGIN, Math.min((hole.top + hole.bottom) / 2 - size.height / 2, view.height - size.height - BUBBLE_MARGIN));
	const low = view.height - BUBBLE_MARGIN - size.height;
	const under = clear.filter((other) => other.top >= hole.bottom).sort((a, b) => a.bottom - b.bottom);
	const over = clear.filter((other) => other.bottom <= hole.top).sort((a, b) => b.top - a.top);
	const atEdge = { left: across, top: low, side: "low", hole: { ...hole, bottom: Math.max(hole.top, Math.min(hole.bottom, low - BUBBLE_GAP)) } };
	const places = [
		{ left: across, top: hole.bottom + BUBBLE_GAP, side: "below", hole },
		{ left: across, top: hole.top - BUBBLE_GAP - size.height, side: "above", hole },
		...under.map((other) => ({ left: across, top: other.bottom + BUBBLE_GAP, side: "below", hole })),
		...over.map((other) => ({ left: across, top: other.top - BUBBLE_GAP - size.height, side: "above", hole })),
		{ left: hole.right + BUBBLE_GAP, top: down, side: "right", hole },
		{ left: hole.left - BUBBLE_GAP - size.width, top: down, side: "left", hole },
		atEdge,
		{ left: across, top: BUBBLE_MARGIN, side: "high", hole: { ...hole, top: Math.min(hole.bottom, Math.max(hole.top, BUBBLE_MARGIN + size.height + BUBBLE_GAP)) } },
	];
	const box = (place) => ({ left: place.left, top: place.top, right: place.left + size.width, bottom: place.top + size.height });
	const fits = (place) => place.left >= BUBBLE_MARGIN && place.top >= BUBBLE_MARGIN && place.left + size.width <= view.width - BUBBLE_MARGIN
		&& place.top + size.height <= view.height - BUBBLE_MARGIN && place.hole.bottom - place.hole.top >= Math.min(HOLE_MIN, hole.bottom - hole.top);
	const covered = (place, boxes) => boxes.filter((other) => overlaps(box(place), other)).length;
	return places.filter(fits).sort((a, b) => covered(a, read) - covered(b, read) || covered(a, clear) - covered(b, clear))[0] ?? atEdge;
}

export function setBox(el, box) {
	el.style.left = `${Math.round(box.left)}px`;
	el.style.top = `${Math.round(box.top)}px`;
	el.style.width = `${Math.max(0, Math.round(box.right - box.left))}px`;
	el.style.height = `${Math.max(0, Math.round(box.bottom - box.top))}px`;
}

export function visibleBoxes(doc, selector) {
	return [...doc.querySelectorAll(selector)].map((el) => el.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0);
}

/** Draws the hole: the four panels around it and the ring on it. */
export function drawHole(shades, ring, hole, view) {
	const panels = shadeRects(hole, view);
	for (const side of Object.keys(panels)) setBox(shades[side], panels[side]);
	setBox(ring, hole);
}

/** Calls `repaint` when the window is resized or turned, when anything scrolls, and when the page changes outside `root`. */
export function watchPage(doc, win, root, repaint) {
	win.addEventListener("resize", repaint);
	win.addEventListener("scroll", repaint, true);
	new win.MutationObserver((records) => {
		if (records.some((record) => !root.contains(record.target))) repaint();
	}).observe(doc.body, { subtree: true, childList: true, attributes: true });
}
