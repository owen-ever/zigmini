import strings from "./i18n/autocopy.js";

// Text that the mouse selects is copied when the button is let go, on every screen: the listeners stand on the document, so a
// new screen, a window over the page or a text field needs nothing of its own. What a key selects (Cmd+A, Shift with an arrow)
// is not copied. The words of the notice come from the page's language and not from web/i18n.js, because the page of the first
// installation (web/onboarding-bootstrap) loads this file too and has no other part of the app.

const FIELD = "input, textarea";

/**
 * What is selected, as parts to compare: first the text, then where it lies. A text field has a range of its own. Of a number
 * or an address field only the browser's selection tells the text.
 */
function selectionNow(field) {
	const page = window.getSelection();
	const from = field?.selectionStart ?? null;
	const to = field?.selectionEnd ?? null;
	return [from === null ? String(page) : field.value.slice(from, to), from, to, page.anchorNode, page.anchorOffset, page.focusNode, page.focusOffset];
}

const differs = (now, then) => now.some((part, i) => part !== then[i]);

/**
 * The text that a press selected, or null. A press on a button leaves an older selection as it was, so only a selection that
 * changed counts: since the press began, or since its first move, which finds the same words dragged over again. In a field only
 * a drag counts: a double click there picks a word to type over, and its copy would replace what is about to be pasted.
 */
function pressedText({ field, down, moved }) {
	if (field?.type === "password") return null;
	const now = selectionNow(field);
	const dragged = moved !== null && differs(now, moved);
	if (!dragged && (field !== null || !differs(now, down))) return null;
	return now[0].trim() ? now[0] : null;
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
 * Copies every finished mouse selection of the page and shows a short toast saying whether it worked. Returns the function
 * that shows the toast, so the copy buttons of the messages (web/blockcopy.js) say it in the same words and place.
 */
export function setupAutoCopy() {
	const toast = document.createElement("div");
	toast.className = "copy-toast";
	toast.setAttribute("role", "status");
	toast.popover = "manual";
	document.body.append(toast);
	let hideTimer = 0;
	const show = (ok) => {
		const words = strings[document.documentElement.lang] ?? strings.en;
		toast.textContent = words[ok ? "autocopy.copied" : "autocopy.failed"];
		toast.classList.toggle("error", !ok);
		// The top layer is the only place over an open <dialog>, and what enters it last lies on top.
		toast.togglePopover(false);
		toast.togglePopover(true);
		clearTimeout(hideTimer);
		hideTimer = setTimeout(() => toast.togglePopover(false), 1500);
	};
	// Pointer events, because a disabled field (the answer of a settled question) gets no mouse events. A finger is left out: its
	// long press opens the phone's own menu.
	let press = null;
	document.addEventListener("pointerdown", (ev) => {
		press = null;
		if (ev.button !== 0 || ev.pointerType === "touch") return;
		const field = ev.target.closest(FIELD);
		press = { field, down: selectionNow(field), moved: null };
	}, true);
	document.addEventListener("pointermove", () => {
		// The first move finds the caret or the word that the press set, before the selection grows with the drag.
		if (press?.moved === null) press.moved = selectionNow(press.field);
	}, true);
	document.addEventListener("pointerup", async () => {
		const text = press && pressedText(press);
		press = null;
		if (text === null) return;
		show(await copySelectionText(text, { clipboard: navigator.clipboard, execCopy: () => document.execCommand("copy") }));
	}, true);
	return show;
}
