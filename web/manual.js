// The user manual view of 설정 "매뉴얼": decisions only, with no DOM, so test/unit/manual.test.ts and the mutation run
// drive them directly; app.js fetches GET /api/manual and renders the Markdown with the chat renderer. The texts follow
// the UI language (web/i18n.js) from web/i18n/manual.js.

import { registerStrings, t } from "./i18n.js";
import manualStrings from "./i18n/manual.js";

registerStrings(manualStrings);

export const MANUAL_PATH = "/api/manual";
export const MANUAL_MISSING_KEY = "manual.missing";

export function manualUrl(lang) {
	return `${MANUAL_PATH}?lang=${lang === "en" ? "en" : "ko"}`;
}

export function otherLang(lang) {
	return lang === "en" ? "ko" : "en";
}

/** The language a rendered link switches to: the manuals' first line links manual.md (English) and manual.ko.md (Korean). */
export function manualLinkLang(href) {
	if (typeof href !== "string") return null;
	const file = href.split(/[?#]/)[0].split("/").pop();
	if (file === "manual.md") return "en";
	if (file === "manual.ko.md") return "ko";
	return null;
}

/** The section a link inside the manual names (`#heavy-slots`), as app.js manualSection looks it up; null for every other link. */
export function manualLinkAnchor(href) {
	return href?.startsWith("#") ? decodeURIComponent(href.slice(1)) : null;
}

/** The line for a failed load: [status] is the HTTP status, or 0 when the request itself failed. */
export function manualFailureText(status) {
	if (status === 404) return t(MANUAL_MISSING_KEY);
	if (status === 0) return t("manual.loadFailedOffline");
	return t("manual.loadFailedHttp", { status });
}
