import { isUiLanguage, setLanguage, setWindows } from "./i18n.js";

/** The gateway may not answer at this moment (it restarts during an update); the browser language is the fallback. */
async function pickLanguage() {
	try {
		const res = await fetch("/api/settings/language", { cache: "no-store" });
		const body = res.ok ? await res.json() : null;
		if (isUiLanguage(body?.language)) {
			setWindows(body.windows === true);
			return setLanguage(body.language);
		}
	} catch {
		// Fall through to the browser language.
	}
	setLanguage(String(navigator.language).toLowerCase().startsWith("ko") ? "ko" : "en");
}

// The gateway serves this page on the computer itself only, so the app starts at once. The screen on which a browser asked to
// be registered went with the browser's own registration (work 56d17a48, contract 6): a new phone enrolls with the app.
await pickLanguage();
await import("./app.js");
