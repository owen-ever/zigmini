// Plain Ctrl only: Cmd/Alt/Shift combinations (Ctrl+Shift+I opens developer tools) and IME composition stay
// with the browser. The physical key (`code`) decides, so a Korean keyboard layout still matches.
const PANEL_KEYS = Object.freeze({ KeyE: "events", KeyI: "inbox" });

export function panelShortcut(ev) {
	if (!ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || ev.isComposing) return null;
	return PANEL_KEYS[ev.code] ?? null;
}
