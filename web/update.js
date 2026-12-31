// Plan Todo 22: the new version notice of the web UI (the header line and the settings update area). Only decisions live
// here, with no DOM, so test/unit/update-web.test.ts and the mutation run drive them directly; app.js paints the result.
import { onLanguageChange, registerStrings, t } from "./i18n.js";
import strings from "./i18n/update.js";

registerStrings(strings);

export const UPDATE_STATUS_PATH = "/api/update/status";
export const UPDATE_CHECK_PATH = "/api/update/check";
export const UPDATE_PATH = "/api/update";
export const UPDATE_CONSENT_PATH = "/api/update/consent";
export const UPDATE_STATE_PATH = "/api/update/state";
export let NOT_CHECKED_LINE = t("update.notChecked");
export let UP_TO_DATE_LINE = t("update.upToDate");
export let CHECKOUT_LINE = t("update.checkout");
export let RESTART_NOTICE = t("update.restartNotice");
onLanguageChange(() => {
	NOT_CHECKED_LINE = t("update.notChecked");
	UP_TO_DATE_LINE = t("update.upToDate");
	CHECKOUT_LINE = t("update.checkout");
	RESTART_NOTICE = t("update.restartNotice");
});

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
	return t("update.noticeLine", { latest: notice.latest, current: notice.current });
}

/** The settings update area for a GET /api/update/status body (null when the gateway did not answer). */
export function updateView(status) {
	if (status === null || typeof status !== "object" || typeof status.current !== "string") {
		return { current: t("update.currentUnknown"), latest: t("update.notChecked"), note: null, changelogUrl: null, error: null, warning: null };
	}
	const notice = parseNotice(status);
	const current = t("update.current", { version: status.current });
	const note = status.updatable === true ? null : t("update.checkout");
	const failure = typeof status.error === "string" && status.error !== "" ? status.error : null;
	const error = failure === null ? null : t("update.lastCheckFailed", { error: failure });
	if (notice !== null) {
		return { current, latest: t("update.latest", { version: notice.latest }), note, changelogUrl: notice.changelogUrl, error, warning: notice.updatable ? t("update.restartNotice") : null };
	}
	const checked = typeof status.checkedAt === "string" && typeof status.latest === "string";
	if (!checked && failure !== null) {
		return { current, latest: t("update.checkFailed", { error: failure }), note, changelogUrl: null, error: null, warning: null };
	}
	return { current, latest: checked ? t("update.upToDate") : t("update.notChecked"), note, changelogUrl: null, error, warning: null };
}

/** The line when POST /api/update/check itself failed (status 0: the gateway did not answer). */
export function checkFailedLine(status) {
	return t("update.checkFailed", { error: status === 0 ? t("update.gatewayNoResponse") : `HTTP ${status}` });
}

// Plan Todo 23: the update button, its questions (new permission notice, new engine license, shared schema, running turn) and its progress.

/**
 * 2026-10-18 user decision: the update waits while inbox questions wait for the user. `counters` are the inbox's server
 * counters (decision.updated keeps them current); the line, or null when the update may run.
 */
export function questionGate(counters) {
	const n = counters ? counters.pending + counters.needsReview : 0;
	return n > 0 ? t("update.questionsPending", { count: n }) : null;
}

export function canUpdate(status) {
	return parseNotice(status)?.updatable === true;
}

/** What the page does next with a POST /api/update answer. */
export function updateStep(status, body) {
	const b = body !== null && typeof body === "object" ? body : {};
	const message = typeof b.message === "string" ? b.message : t("update.requestFailed", { status });
	if (status === 202 && typeof b.id === "string") return { kind: "started", id: b.id, line: t("update.started", { from: b.from, to: b.to }) };
	const notice = b.notice;
	if (b.code === "consent_required" && notice !== null && typeof notice === "object" && Number.isInteger(notice.version) && typeof notice.text === "string") {
		return { kind: "consent", message, text: notice.text, accept: { noticeVersion: notice.version } };
	}
	const license = b.license;
	if (b.code === "license_required" && license !== null && typeof license === "object" && typeof license.sha256 === "string" && typeof license.text === "string") {
		return { kind: "consent", message, text: license.text, accept: { licenseSha256: license.sha256 } };
	}
	if (b.code === "schema_confirm" && Array.isArray(b.lines)) return { kind: "schema", message, lines: b.lines.filter((line) => typeof line === "string") };
	if (b.code === "busy") return { kind: "busy", message };
	if (b.code === "pending_questions") return { kind: "questions", message };
	return { kind: "error", message };
}

/**
 * Paints the update's line with [show], newest news last. Bug 961: a read of the state can be answered after a frame or a later
 * read, and the old step it carries then stood over the result for good.
 */
export function createUpdateNews(show) {
	let newest = 0;
	return {
		/** News of this moment: a frame of the gateway, or the answer to this page's own request. */
		tell(line) {
			newest++;
			show(line);
		},
		/** Shows the line [ask] resolves to, unless newer news came while it was on its way. */
		async read(ask) {
			const mine = ++newest;
			const line = await ask();
			if (mine === newest) show(line);
		},
	};
}

/** The line for an `update.result` payload. */
export function resultLine(result) {
	if (result === null || typeof result !== "object" || typeof result.ok !== "boolean") return null;
	if (result.ok) return t("update.completed", { from: result.from, to: result.to });
	return `${typeof result.message === "string" ? result.message : t("update.failed")}${typeof result.logPath === "string" && result.logPath !== "" ? ` ${t("update.logPath", { path: result.logPath })}` : ""}`;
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
	return t("update.progress", { from: data.from, to: data.to, label: data.label });
}
