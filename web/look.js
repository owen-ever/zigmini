// The look the user chose in this browser: the colours (light, dark, or as the device says), the low-spec switch, which
// swaps the liquid buttons for plain ones, and whether a chat shows the lines of its steps. All of it belongs to the device, not
// to the gateway, so it stays in localStorage. For the colours and the buttons web/theme.css holds every value, and this module only
// marks the page's root element: web/look-boot.js before the first paint, the settings at once.

export const THEME_KEY = "zgw.theme";
export const LITE_KEY = "zgw.lite";
export const THEMES = Object.freeze(["light", "dark", "system"]);
/** The chats whose steps can be hidden: the main chat, and the conversation of a work. */
export const STEPS_KEYS = Object.freeze({ main: "zgw.steps.main", work: "zgw.steps.work" });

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

/** Whether a chat shows the lines that say what its agent just did. It does until the user turns them off. */
export function readSteps(storage, chat) {
	return storage.getItem(STEPS_KEYS[chat]) !== "0";
}

export function writeSteps(storage, chat, shown) {
	storage.setItem(STEPS_KEYS[chat], shown ? "1" : "0");
}

/** Marks the page. Following the device needs no mark: theme.css does that by itself. */
export function applyLook(root, look) {
	if (look.theme === "system") root.removeAttribute("data-theme");
	else root.setAttribute("data-theme", look.theme);
	root.toggleAttribute("data-lite", look.lite);
}
