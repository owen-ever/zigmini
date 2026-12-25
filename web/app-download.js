import { registerStrings, t } from "./i18n.js";
import strings from "./i18n/app-download.js";
import { createQrSlot, formatLeft } from "./qr-slot.js";

registerStrings(strings);

export const DOWNLOAD_LINK_PATH = "/api/app/download-link";
export const APK_LINK = /^https?:\/\/[^\s/]+\/app\/zigmini\.apk\?t=[A-Za-z0-9_-]+$/;

export function parseDownloadLink(body) {
	if (body === null || typeof body !== "object") return null;
	const { url, expiresAt, versionName } = body;
	if (typeof url !== "string" || !APK_LINK.test(url)) return null;
	if (typeof versionName !== "string" || versionName === "") return null;
	const at = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
	if (!Number.isFinite(at)) return null;
	return { text: url, expiresAt: at, versionName };
}

export function errorLine(error) {
	return t(({ apk_unavailable: "appDownload.apkUnavailable", access_url_unknown: "appDownload.accessUrlUnknown", access_url_unknown_windows: "appDownload.accessUrlUnknownWindows", qr_unavailable: "appDownload.qrUnavailable", network: "appDownload.network" })[error] ?? "appDownload.error", { error });
}

/**
 * What the app download area shows for one state of its QR slot: `qr` the drawing, `version` the served version, `countdown`
 * the remaining time and `renew` the Create button. No APK on this install leaves only the message, with no button to press.
 */
export function downloadView(state) {
	const none = { qr: false, version: null, countdown: null, renew: false, error: false };
	if (state.status === "unset") return { ...none, message: t("qrSlot.unset") };
	if (state.status === "error") return { ...none, renew: state.error !== "apk_unavailable", error: true, message: errorLine(state.error) };
	if (state.status !== "ready") return { ...none, renew: state.status !== "loading", message: t(`appDownload.${state.status}`) };
	return { ...none, qr: true, version: t("appDownload.version", { version: state.made.versionName }), countdown: t("appDownload.countdown", { time: formatLeft(state.left) }), message: t("appDownload.installHint") };
}

export function linkRequest() {
	return { path: DOWNLOAD_LINK_PATH, init: { method: "POST" } };
}

/** The app download state machine; `deps.render(view, svg)` paints after every change, `svg` null whenever no QR shows. */
export function createAppDownload(deps) {
	const slot = createQrSlot({ request: linkRequest, parse: parseDownloadLink, paint }, deps);

	function paint() {
		const state = slot.state();
		deps.render(downloadView(state), state.svg);
	}

	return { start: slot.start, stop: slot.stop, renew: slot.create, setAddress: slot.setAddress, paint, view: () => downloadView(slot.state()) };
}
