import { onLanguageChange, registerStrings, t } from "./i18n.js";
import strings from "./i18n/app-download.js";

registerStrings(strings);

export const DOWNLOAD_LINK_PATH = "/api/app/download-link";
export const APK_LINK = /^https?:\/\/[^\s/]+\/app\/zigmini\.apk\?t=[A-Za-z0-9_-]+$/;
export const QR_MARGIN = 4;
export let INSTALL_HINT = t("appDownload.installHint");
export let LOADING_LINE = t("appDownload.loading");
export let EXPIRED_LINE = t("appDownload.expired");
export let ERROR_LINES = Object.freeze({
	apk_unavailable: t("appDownload.apkUnavailable"),
	access_url_unknown: t("appDownload.accessUrlUnknown"),
	qr_unavailable: t("appDownload.qrUnavailable"),
	network: t("appDownload.network"),
});
function refreshStrings() {
	INSTALL_HINT = t("appDownload.installHint");
	LOADING_LINE = t("appDownload.loading");
	EXPIRED_LINE = t("appDownload.expired");
	ERROR_LINES = Object.freeze({
		apk_unavailable: t("appDownload.apkUnavailable"),
		access_url_unknown: t("appDownload.accessUrlUnknown"),
		qr_unavailable: t("appDownload.qrUnavailable"),
		network: t("appDownload.network"),
	});
}
onLanguageChange(refreshStrings);

export function parseDownloadLink(body) {
	if (body === null || typeof body !== "object") return null;
	const { url, expiresAt, versionName } = body;
	if (typeof url !== "string" || !APK_LINK.test(url)) return null;
	if (typeof versionName !== "string" || versionName === "") return null;
	const at = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
	if (!Number.isFinite(at)) return null;
	return { url, expiresAt: at, versionName };
}

export function secondsLeft(expiresAt, now) {
	return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

export function formatLeft(seconds) {
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function errorLine(error) {
	return t(({ apk_unavailable: "appDownload.apkUnavailable", access_url_unknown: "appDownload.accessUrlUnknown", access_url_unknown_windows: "appDownload.accessUrlUnknownWindows", qr_unavailable: "appDownload.qrUnavailable", network: "appDownload.network" })[error] ?? "appDownload.error", { error });
}

/**
 * What the app download area shows: `qr` the drawing, `version` the served version, `countdown` the remaining time and
 * `renew` the create-new button. No APK on this install leaves only the message, with no button to press.
 */
export function downloadView(state, now) {
	const none = { qr: false, version: null, countdown: null, renew: false, expired: false, error: false };
	if (state.status === "loading") return { ...none, message: t("appDownload.loading") };
	if (state.status === "error") return { ...none, renew: state.error !== "apk_unavailable", error: true, message: errorLine(state.error) };
	if (!state.link) return { ...none, renew: true, message: t("appDownload.installHint") };
	const left = secondsLeft(state.link.expiresAt, now);
	if (left === 0) return { ...none, renew: true, expired: true, message: t("appDownload.expired") };
	return { ...none, qr: true, version: t("appDownload.version", { version: state.link.versionName }), countdown: t("appDownload.countdown", { time: formatLeft(left) }), message: t("appDownload.installHint") };
}

export function downloadQrSvg(qrcode, url) {
	const qr = qrcode(0, "M");
	qr.addData(url);
	qr.make();
	return qr.createSvgTag({ cellSize: 1, margin: QR_MARGIN, scalable: true });
}

export function linkRequest() {
	return { path: DOWNLOAD_LINK_PATH, init: { method: "POST" } };
}

/** The app download state machine; `deps.render(view, svg)` paints after every change, `svg` null whenever no QR shows. */
export function createAppDownload(deps) {
	const s = { status: "idle", error: "", link: null, svg: null, timer: null };

	function paint() {
		const view = downloadView(s, deps.now());
		if (!view.qr) s.svg = null;
		deps.render(view, s.svg);
	}

	function stopTimer() {
		if (s.timer === null) return;
		deps.clearInterval(s.timer);
		s.timer = null;
	}

	async function renew() {
		if (s.status === "loading") return;
		s.status = "loading";
		s.svg = null;
		paint();
		let status = 0;
		let body = null;
		try {
			const { path, init } = linkRequest();
			const res = await deps.fetch(path, init);
			status = res.status;
			body = await res.json().catch(() => null);
		} catch {}
		const link = status === 200 ? parseDownloadLink(body) : null;
		if (link === null) {
			s.status = "error";
			s.error = status === 0 ? "network" : typeof body?.error === "string" ? `${body.error}${body.windows === true ? "_windows" : ""}` : `http_${status}`;
			paint();
			return;
		}
		if (typeof deps.qrcode !== "function") {
			s.status = "error";
			s.error = "qr_unavailable";
			paint();
			return;
		}
		s.link = link;
		s.svg = downloadQrSvg(deps.qrcode, link.url);
		s.status = "ready";
		s.error = "";
		paint();
	}

	async function start() {
		stopTimer();
		s.timer = deps.setInterval(() => paint(), 1000);
		if (s.status === "idle") await renew();
		else paint();
	}

	return { start, stop: stopTimer, renew, paint, view: () => downloadView(s, deps.now()) };
}
