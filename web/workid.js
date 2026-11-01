import dict from "./i18n/workid.js";
import { onLanguageChange, registerStrings, t } from "./i18n.js";

// Improvement 76: a right-click (or the ContextMenu key / Shift+F10) on a work card in the work status drawing copies the
// card's full gateway work id. Only work cards react; every other element keeps the browser's own menu.

registerStrings(dict);

/** Live bindings: they follow the UI language, so importers always read the current text. */
export let ID_COPIED = t("workid.copied");
export let ID_COPY_FAILED = t("workid.copyFailed");
onLanguageChange(() => {
	ID_COPIED = t("workid.copied");
	ID_COPY_FAILED = t("workid.copyFailed");
});
const WORK_PREFIX = "work:";

/** The full work id of the work card that holds [target] (`g.ws-node` with `data-key="work:<id>"`), or null. */
export function workIdOf(target) {
	const card = typeof target?.closest === "function" ? target.closest("g.ws-node") : null;
	const key = card?.getAttribute("data-key") ?? "";
	if (!key.startsWith(WORK_PREFIX)) return null;
	const id = key.slice(WORK_PREFIX.length);
	return id === "" ? null : id;
}

/**
 * Copies [text] without the async Clipboard API, which a plain-http LAN address does not have: a hidden textarea is
 * selected and `execCommand("copy")` copies it. The textarea is removed again and focus goes back to [doc]'s previous
 * element. True when the browser says it copied.
 */
export function legacyCopy(doc, text) {
	const area = doc.createElement("textarea");
	area.value = text;
	area.setAttribute("readonly", "");
	area.setAttribute("aria-hidden", "true");
	area.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
	const before = doc.activeElement;
	doc.body.append(area);
	try {
		area.select();
		return doc.execCommand("copy") === true;
	} catch {
		return false;
	} finally {
		area.remove();
		before?.focus?.({ preventScroll: true });
	}
}

/** Writes [text] with `clipboard.writeText` when it exists and works, else with [execCopy]. True when one copied. */
export async function copyWorkId(text, { clipboard, execCopy }) {
	if (clipboard?.writeText) {
		try {
			await clipboard.writeText(text);
			return true;
		} catch {
			// Denied or not focused: the legacy copy below gets its chance.
		}
	}
	try {
		return execCopy(text) === true;
	} catch {
		return false;
	}
}

/**
 * Handles a `contextmenu` [event] in the drawing: on a work card it blocks the browser menu and copies the card's work id
 * through [io]; resolves `{ id, ok }`. Anywhere else it leaves the event alone and resolves null.
 */
export async function onWorkCardMenu(event, io) {
	const id = workIdOf(event.target);
	if (id === null) return null;
	event.preventDefault();
	return { id, ok: await copyWorkId(id, io) };
}

/** The toast text for a copy result: a short confirmation, or the failure with the id so it can be selected by hand. */
export function copyNotice({ id, ok }) {
	return ok ? ID_COPIED : `${ID_COPY_FAILED}: ${id}`;
}

/** Wires the right-click copy to [graph] (the work status drawing) with one shared toast. */
export function setupWorkIdCopy(graph) {
	const toast = document.createElement("div");
	toast.className = "copy-toast ws-id-toast";
	toast.setAttribute("role", "status");
	toast.hidden = true;
	document.body.append(toast);
	let hideTimer = 0;
	const io = { clipboard: navigator.clipboard, execCopy: (text) => legacyCopy(document, text) };
	graph.addEventListener("contextmenu", async (event) => {
		const result = await onWorkCardMenu(event, io);
		if (result === null) return;
		toast.textContent = copyNotice(result);
		toast.classList.toggle("error", !result.ok);
		toast.hidden = false;
		clearTimeout(hideTimer);
		// A failure stays longer so the id can be selected and copied by hand.
		hideTimer = setTimeout(() => { toast.hidden = true; }, result.ok ? 1500 : 8000);
	});
}
