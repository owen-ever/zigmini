// The look the user chose in this browser: the colours (light, dark, or as the device says), how much the look may ask of the
// computer, and whether a chat shows the lines of its steps. All of it belongs to the device, not
// to the gateway, so it stays in localStorage. For the colours and the buttons web/theme.css holds every value, and this module only
// marks the page's root element: web/look-boot.js before the first paint, the settings at once.

export const THEME_KEY = "zgw.theme";
export const SPEC_KEY = "zgw.lite";
export const THEMES = Object.freeze(["light", "dark", "system"]);
/**
 * Low swaps the liquid buttons for plain ones and stops the logo; high changes the logo alone. The words in the storage: "1" and "0"
 * are those of the switch that was there before, so its choice holds, and a page of an older version still reads them.
 */
export const SPECS = Object.freeze({ low: "1", basic: "0", high: "high" });
/** The chats whose steps can be hidden: the main chat, and the conversation of a work. */
export const STEPS_KEYS = Object.freeze({ main: "zgw.steps.main", work: "zgw.steps.work" });

/** The stored choice. A browser without one, or with a word this version does not know, follows the device. */
export function readLook(storage) {
	const theme = storage.getItem(THEME_KEY), kept = storage.getItem(SPEC_KEY);
	return { theme: THEMES.includes(theme) ? theme : "system", spec: Object.keys(SPECS).find((spec) => SPECS[spec] === kept) ?? "basic" };
}

export function writeTheme(storage, theme) {
	storage.setItem(THEME_KEY, theme);
}

export function writeSpec(storage, spec) {
	storage.setItem(SPEC_KEY, SPECS[spec]);
}

/**
 * Whether a chat shows the lines that say what its agent just did. It hides them until the user turns them on. 4.0.0-beta showed them
 * from the start and wrote "1" for on. The word for on is another one now, so every browser of that version starts with them off as well
 * (improvement 954), and nothing has to remember that this was done.
 */
export function readSteps(storage, chat) {
	return storage.getItem(STEPS_KEYS[chat]) === "on";
}

export function writeSteps(storage, chat, shown) {
	storage.setItem(STEPS_KEYS[chat], shown ? "on" : "0");
}

/** Marks the page. Following the device needs no mark: theme.css does that by itself. */
export function applyLook(root, look) {
	if (look.theme === "system") root.removeAttribute("data-theme");
	else root.setAttribute("data-theme", look.theme);
	root.toggleAttribute("data-lite", look.spec === "low");
	root.toggleAttribute("data-high", look.spec === "high");
}
