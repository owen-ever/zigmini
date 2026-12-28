import strings from "./i18n/autocopy.js";
import { registerStrings, t } from "./i18n.js";

registerStrings(strings);

const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

function elementOf(node) {
	return node && node.nodeType === 1 ? node : node?.parentElement ?? null;
}

/**
 * The text to copy for a finished selection, or null. Only a non-blank selection whose every range lies inside
 * [container] counts; a selection in an input, textarea or editable element (judged by the focused element and by the
 * range itself) never does.
 */
export function autoCopyText(selection, container, active) {
	if (!selection || !container || selection.isCollapsed || selection.rangeCount === 0) return null;
	if (elementOf(active)?.closest(EDITABLE)) return null;
	for (let i = 0; i < selection.rangeCount; i++) {
		const node = selection.getRangeAt(i).commonAncestorContainer;
		if (!container.contains(node) || elementOf(node)?.closest(EDITABLE)) return null;
	}
	const text = selection.toString();
	return text.trim() ? text : null;
}

/**
 * Writes [text] to the clipboard: the async Clipboard API first, then `execCommand("copy")` of the live selection,
 * which still works on a plain-http LAN address where `navigator.clipboard` is missing. Resolves true when one of them
 * copied.
 */
export async function copySelectionText(text, { clipboard, execCopy }) {
	if (clipboard?.writeText) {
		try {
			await clipboard.writeText(text);
			return true;
		} catch {
			// Denied or not focused: the selection is still live, so the legacy copy below gets its chance.
		}
	}
	try {
		return execCopy() === true;
	} catch {
		return false;
	}
}

/**
 * Copies every finished mouse selection in [messages] and shows a short toast saying whether it worked. Returns the function
 * that shows the toast, so the copy buttons of the messages (web/blockcopy.js) say it in the same words and place.
 */
export function setupAutoCopy(messages) {
	const toast = document.createElement("div");
	toast.className = "copy-toast";
	toast.setAttribute("role", "status");
	toast.hidden = true;
	document.body.append(toast);
	let hideTimer = 0;
	const show = (ok) => {
		toast.textContent = t(ok ? "autocopy.copied" : "autocopy.failed");
		toast.classList.toggle("error", !ok);
		toast.hidden = false;
		clearTimeout(hideTimer);
		hideTimer = setTimeout(() => { toast.hidden = true; }, 1500);
	};
	document.addEventListener("mouseup", async (ev) => {
		if (ev.button !== 0) return;
		const text = autoCopyText(window.getSelection(), messages, document.activeElement);
		if (text === null) return;
		show(await copySelectionText(text, { clipboard: navigator.clipboard, execCopy: () => document.execCommand("copy") }));
	});
	return show;
}
