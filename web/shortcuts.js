// Plain Ctrl only: Cmd/Alt/Shift combinations (Ctrl+Shift+I opens developer tools) and IME composition stay
// with the browser. The physical key (`code`) decides, so a Korean keyboard layout still matches.
const PANEL_KEYS = Object.freeze({ KeyE: "events", KeyC: "inbox" });

// Ctrl+C toggles 확인함 only when no text is selected; with a selection the browser copies as usual.
export function panelShortcut(ev, textSelected = false) {
	if (!ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || ev.isComposing) return null;
	const panel = PANEL_KEYS[ev.code] ?? null;
	if (panel === "inbox" && textSelected) return null;
	return panel;
}

// Selected text in the page, or inside the focused input/textarea (whose selection the page Selection may not show).
export function hasTextSelection(selection, active) {
	if (active && typeof active.selectionStart === "number" && active.selectionStart !== active.selectionEnd) return true;
	return !!selection && selection.rangeCount > 0 && !selection.isCollapsed;
}
