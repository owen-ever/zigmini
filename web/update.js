// Plan Todo 22: the new version notice of the web UI (the header line and the 설정 "업데이트" area). Only decisions live
// here, with no DOM, so test/unit/update-web.test.ts and the mutation run drive them directly; app.js paints the result.
// A failed registry lookup is never shown here: it belongs to `zigmini doctor`.

export const UPDATE_STATUS_PATH = "/api/update/status";
export const NOT_CHECKED_LINE = "아직 새 버전을 확인하지 않았습니다.";
export const UP_TO_DATE_LINE = "최신 버전을 쓰고 있습니다.";
export const CHECKOUT_LINE = "이 설치는 저장소에서 배포합니다. 앱 안 업데이트는 npm 설치에서만 씁니다.";

/** A `version.available` payload or a GET /api/update/status body with a newer version; null for anything else. */
export function parseNotice(data) {
	if (data === null || typeof data !== "object") return null;
	const { current, latest, updatable, changelogUrl, available } = data;
	if (available === false) return null;
	if (typeof current !== "string" || typeof latest !== "string" || current === "" || latest === "") return null;
	return { current, latest, updatable: updatable === true, changelogUrl: typeof changelogUrl === "string" ? changelogUrl : null };
}

export function noticeLine(notice) {
	if (notice === null) return null;
	return `새 버전 ${notice.latest}이 나왔습니다 (지금 ${notice.current}).`;
}

/** The 설정 "업데이트" area for a GET /api/update/status body (null when the gateway did not answer). */
export function updateView(status) {
	if (status === null || typeof status !== "object" || typeof status.current !== "string") {
		return { current: "지금 버전: 알 수 없음", latest: NOT_CHECKED_LINE, note: null, changelogUrl: null };
	}
	const notice = parseNotice(status);
	const current = `지금 버전: ${status.current}`;
	const note = status.updatable === true ? null : CHECKOUT_LINE;
	if (notice !== null) return { current, latest: `새 버전: ${notice.latest}`, note, changelogUrl: notice.changelogUrl };
	const checked = typeof status.checkedAt === "string" && typeof status.latest === "string";
	return { current, latest: checked ? UP_TO_DATE_LINE : NOT_CHECKED_LINE, note, changelogUrl: null };
}
