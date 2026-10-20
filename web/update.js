// Plan Todo 22: the new version notice of the web UI (the header line and the 설정 "업데이트" area). Only decisions live
// here, with no DOM, so test/unit/update-web.test.ts and the mutation run drive them directly; app.js paints the result.
// A failed registry lookup is shown with a hint to press "지금 확인" (POST /api/update/check) again.

export const UPDATE_STATUS_PATH = "/api/update/status";
export const UPDATE_CHECK_PATH = "/api/update/check";
export const UPDATE_PATH = "/api/update";
export const UPDATE_CONSENT_PATH = "/api/update/consent";
export const UPDATE_STATE_PATH = "/api/update/state";
export const NOT_CHECKED_LINE = "아직 새 버전을 확인하지 않았습니다.";
export const UP_TO_DATE_LINE = "최신 버전을 쓰고 있습니다.";
export const CHECKOUT_LINE = "이 설치는 저장소에서 배포합니다. 앱 안 업데이트는 npm 설치에서만 씁니다.";
export const RESTART_NOTICE = "업데이트하면 게이트웨이와 브리지가 다시 시작됩니다. 그동안 연결과 진행 중인 대화·작업이 잠시 끊길 수 있습니다.";
const RETRY_HINT = "지금 확인을 눌러 다시 시도하세요.";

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
		return { current: "지금 버전: 알 수 없음", latest: NOT_CHECKED_LINE, note: null, changelogUrl: null, error: null, warning: null };
	}
	const notice = parseNotice(status);
	const current = `지금 버전: ${status.current}`;
	const note = status.updatable === true ? null : CHECKOUT_LINE;
	const failure = typeof status.error === "string" && status.error !== "" ? status.error : null;
	const error = failure === null ? null : `마지막 확인에 실패했습니다 (${failure}). ${RETRY_HINT}`;
	if (notice !== null) {
		return { current, latest: `새 버전: ${notice.latest}`, note, changelogUrl: notice.changelogUrl, error, warning: notice.updatable ? RESTART_NOTICE : null };
	}
	const checked = typeof status.checkedAt === "string" && typeof status.latest === "string";
	if (!checked && failure !== null) {
		return { current, latest: `새 버전을 확인하지 못했습니다 (${failure}). ${RETRY_HINT}`, note, changelogUrl: null, error: null, warning: null };
	}
	return { current, latest: checked ? UP_TO_DATE_LINE : NOT_CHECKED_LINE, note, changelogUrl: null, error, warning: null };
}

/** The line when POST /api/update/check itself failed (status 0: the gateway did not answer). */
export function checkFailedLine(status) {
	return `새 버전을 확인하지 못했습니다 (${status === 0 ? "게이트웨이 응답 없음" : `HTTP ${status}`}). ${RETRY_HINT}`;
}

// Plan Todo 23: the update button, its questions (new permission notice, shared schema, running turn) and its progress.

/**
 * 2026-10-18 user decision: the update waits while inbox questions wait for the user. `counters` are the inbox's server
 * counters (decision.updated keeps them current); the line, or null when the update may run.
 */
export function questionGate(counters) {
	const n = counters ? counters.pending + counters.needsReview : 0;
	return n > 0 ? `답을 기다리는 질문이 ${n}개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다.` : null;
}

export function canUpdate(status) {
	return parseNotice(status)?.updatable === true;
}

/** What the page does next with a POST /api/update answer. */
export function updateStep(status, body) {
	const b = body !== null && typeof body === "object" ? body : {};
	const message = typeof b.message === "string" ? b.message : `업데이트 요청 실패 (HTTP ${status})`;
	if (status === 202 && typeof b.id === "string") return { kind: "started", id: b.id, line: `업데이트를 시작했습니다: ${b.from} → ${b.to}` };
	const notice = b.notice;
	if (b.code === "consent_required" && notice !== null && typeof notice === "object" && Number.isInteger(notice.version) && typeof notice.text === "string") {
		return { kind: "consent", message, notice: { version: notice.version, text: notice.text } };
	}
	if (b.code === "schema_confirm" && Array.isArray(b.lines)) return { kind: "schema", message, lines: b.lines.filter((line) => typeof line === "string") };
	if (b.code === "busy") return { kind: "busy", message };
	if (b.code === "pending_questions") return { kind: "questions", message };
	return { kind: "error", message };
}

/** The line for an `update.result` payload. */
export function resultLine(result) {
	if (result === null || typeof result !== "object" || typeof result.ok !== "boolean") return null;
	if (result.ok) return `업데이트를 마쳤습니다: ${result.from} → ${result.to}. 페이지를 새로 고치세요.`;
	return `${typeof result.message === "string" ? result.message : "업데이트에 실패했습니다."}${typeof result.logPath === "string" && result.logPath !== "" ? ` (로그: ${result.logPath})` : ""}`;
}

/**
 * The line for an `update.progress` payload or a GET /api/update/state body; null shows nothing. The gateway keeps the last
 * result in state.json for good, so `loadedVersion` (the version the page first loaded on) hides an ok result that ended
 * at that version: the page was reloaded after the update and the "reload the page" line is stale.
 */
export function progressLine(data, loadedVersion = null) {
	if (data === null || typeof data !== "object") return null;
	if (data.result !== undefined && data.result !== null) {
		if (data.result.ok === true && loadedVersion !== null && data.result.to === loadedVersion) return null;
		return resultLine(data.result);
	}
	if (typeof data.label !== "string" || data.phase === "done") return null;
	return `업데이트 중 (${data.from} → ${data.to}): ${data.label}`;
}
