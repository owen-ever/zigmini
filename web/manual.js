// The user manual view of 설정 "매뉴얼": decisions only, with no DOM, so test/unit/manual.test.ts and the mutation run
// drive them directly; app.js fetches GET /api/manual and renders the Markdown with the chat renderer.

export const MANUAL_PATH = "/api/manual";
export const MANUAL_MISSING_TEXT = "이 게이트웨이 버전에는 매뉴얼이 없습니다. 게이트웨이를 업데이트하면 볼 수 있습니다.";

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

/** The line for a failed load: [status] is the HTTP status, or 0 when the request itself failed. */
export function manualFailureText(status) {
	if (status === 404) return MANUAL_MISSING_TEXT;
	if (status === 0) return "매뉴얼을 불러오지 못했습니다. 게이트웨이 연결을 확인하세요.";
	return `매뉴얼을 불러오지 못했습니다 (HTTP ${status}).`;
}
