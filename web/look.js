// The look the user chose in this browser: the colours (light, dark, or as the device says) and the low-spec switch, which
// swaps the liquid buttons for plain ones. Both belong to the device, not to the gateway, so they stay in localStorage.
// web/theme.css holds every value; this module only marks the page's root element. web/look-boot.js marks it before the first
// paint, and the settings change it at once.

export const THEME_KEY = "zgw.theme";
export const LITE_KEY = "zgw.lite";
export const THEMES = Object.freeze(["light", "dark", "system"]);

/** The stored choice. A browser without one, or with a word this version does not know, follows the device. */
export function readLook(storage) {
	const theme = storage.getItem(THEME_KEY);
	return { theme: THEMES.includes(theme) ? theme : "system", lite: storage.getItem(LITE_KEY) === "1" };
}

export function writeTheme(storage, theme) {
	storage.setItem(THEME_KEY, theme);
}

export function writeLite(storage, lite) {
	storage.setItem(LITE_KEY, lite ? "1" : "0");
}

/** Marks the page. Following the device needs no mark: theme.css does that by itself. */
export function applyLook(root, look) {
	if (look.theme === "system") root.removeAttribute("data-theme");
	else root.setAttribute("data-theme", look.theme);
	root.toggleAttribute("data-lite", look.lite);
}
