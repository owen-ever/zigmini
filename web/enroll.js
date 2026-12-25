// Plan Todo 15 (improvement 89): the 기기 등록 area of the web 설정 panel. Only decisions live here, with no DOM, so
// test/unit/enroll-web.test.ts and the mutation run drive them directly; app.js paints the view it gets. The token
// exists only inside the QR payload: nothing here turns it into text for the screen or the console.
import strings from "./i18n/enroll.js";
import { onLanguageChange, registerStrings, t } from "./i18n.js";
import { createQrSlot, formatLeft } from "./qr-slot.js";

registerStrings(strings);

export const ENROLL_TOKENS_PATH = "/api/enroll/tokens";
export const DEVICES_PATH = "/api/devices";
export const PAYLOAD_PREFIX = "zigmini://enroll?";
export const REVOKE_ARM_MS = 5000;
export let REVOKE_LABEL = t("enroll.button.revoke");
export let REVOKE_ARMED_LABEL = t("enroll.button.revoke.armed");
export let NO_DEVICES_LINE = t("enroll.devices.empty");
export let NO_CONTACT_LINE = t("enroll.contact.none");
export const ERROR_LINES = Object.freeze({
	access_url_unknown: "enroll.error.access_url_unknown",
	encrypted_port_unavailable: "enroll.error.encrypted_port_unavailable",
	qr_unavailable: "enroll.error.qr_unavailable",
	network: "enroll.error.network",
});
export let DEVICE_STATUS = deviceStatus();

function deviceStatus() {
	return Object.freeze({ approved: t("enroll.device.approved"), pending: t("enroll.device.pending"), denied: t("enroll.device.denied") });
}

// The exported texts follow the UI language (app.js reads them at render time).
onLanguageChange(() => {
	REVOKE_LABEL = t("enroll.button.revoke");
	REVOKE_ARMED_LABEL = t("enroll.button.revoke.armed");
	NO_DEVICES_LINE = t("enroll.devices.empty");
	NO_CONTACT_LINE = t("enroll.contact.none");
	DEVICE_STATUS = deviceStatus();
});

/** A token response as the screen needs it: the text of the QR code and the expiry as a time number. Null for any other shape. */
export function parseEnrollment(body) {
	if (body === null || typeof body !== "object") return null;
	const { payload, expiresAt } = body;
	if (typeof payload !== "string" || !payload.startsWith(PAYLOAD_PREFIX)) return null;
	const at = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
	if (!Number.isFinite(at)) return null;
	return { text: payload, expiresAt: at };
}

export function errorLine(error) {
	return t(ERROR_LINES[error] ?? "enroll.error.generic", { error });
}

/** Contract 3 (work 56d17a48): a version 2 text is the one for the encrypted connection; an app from before it does not read that version. */
function secondVersion(text) {
	return new URLSearchParams(text.slice(PAYLOAD_PREFIX.length)).get("v") === "2";
}

/**
 * What the 기기 등록 area shows for one state of its QR slot: `qr` the drawing with the 등록 글 복사 button beside it, `countdown`
 * the remaining time, `renew` the 생성 button. The QR and the 생성 button never show together: without a QR only that button can
 * bring one. `copied` is how the last copy of the shown QR's text ended (null before one). `note` stands under a version 2 QR
 * code whatever the copy line says: the fixed sentence an older app answers it with, and what to do then.
 */
export function enrollView(state, copied) {
	const none = { qr: false, countdown: null, renew: false, error: false, note: null };
	if (state.status === "unset") return { ...none, message: t("qrSlot.unset") };
	if (state.status === "error") return { ...none, renew: true, error: true, message: errorLine(state.error) };
	if (state.status !== "ready") return { ...none, renew: state.status !== "loading", message: t(`enroll.${state.status}`) };
	const message = copied === null ? "enroll.hint" : copied ? "enroll.copied" : "enroll.copyFailed";
	const note = secondVersion(state.made.text) ? t("enroll.olderApp") : null;
	return { ...none, qr: true, countdown: t("enroll.countdown", { time: formatLeft(state.left) }), error: copied === false, message: t(message), note };
}

export function tokenRequest() {
	return { path: ENROLL_TOKENS_PATH, init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ createdBy: "web" }) } };
}

export function revokeRequest(id) {
	return { path: `${DEVICES_PATH}/${id}`, init: { method: "DELETE" } };
}

export function lastSeenLabel(iso, now) {
	const at = typeof iso === "string" ? Date.parse(iso) : NaN;
	if (!Number.isFinite(at)) return NO_CONTACT_LINE;
	const seconds = Math.floor((now - at) / 1000);
	if (seconds < 60) return t("enroll.contact.now");
	if (seconds < 3600) return t("enroll.contact.minutes", { count: Math.floor(seconds / 60) });
	if (seconds < 86400) return t("enroll.contact.hours", { count: Math.floor(seconds / 3600) });
	return t("enroll.contact.days", { count: Math.floor(seconds / 86400) });
}

function contactTime(device) {
	return Date.parse(device.lastSeen ?? device.createdAt);
}

function newestFirst(devices) {
	return [...devices].sort((a, b) => contactTime(b) - contactTime(a));
}

/** The device list rows: approved devices first, newest contact first inside a group; pending requests stay in the banner. */
export function deviceRows(devices, now) {
	const approved = devices.filter((device) => device.status === "approved");
	const others = devices.filter((device) => device.status !== "approved" && device.status !== "pending");
	return [...newestFirst(approved), ...newestFirst(others)]
		.map((device) => ({
			id: device.id,
			name: device.name,
			model: device.model ?? t("enroll.device.model.unknown"),
			lastSeen: lastSeenLabel(device.lastSeen, now),
			status: DEVICE_STATUS[device.status] ?? device.status,
			approved: device.status === "approved",
			// Contract 7: a phone enrolled before the encrypted connection keeps working for one more version.
			reenroll: device.reenroll === true ? t("enroll.reenroll.row") : null,
		}));
}

/** The line above the device list while a phone has to enroll again; null when none has. */
export function reenrollNotice(rows) {
	return rows.some((row) => row.reenroll !== null) ? t("enroll.reenroll.notice") : null;
}

/**
 * The 기기 등록 state machine behind the 설정 panel. `deps.render(view, svg, rows, armedId)` paints after every change;
 * `svg` is null whenever the view shows no QR. The clock, the timer and fetch come in through `deps` for the tests.
 */
export function createEnrollment(deps) {
	const s = { devices: [], approved: null, armed: null, copy: null };
	const slot = createQrSlot({ request: tokenRequest, parse: parseEnrollment, paint }, deps);

	function armedId(now) {
		if (s.armed !== null && now - s.armed.at > REVOKE_ARM_MS) s.armed = null;
		return s.armed === null ? null : s.armed.id;
	}

	/** A copy belongs to the QR it was taken from: with the next one the line starts over. */
	function view(state) {
		if (s.copy?.made !== state.made) s.copy = null;
		return enrollView(state, s.copy === null ? null : s.copy.ok);
	}

	function paint() {
		const now = deps.now();
		const state = slot.state();
		deps.render(view(state), state.svg, deviceRows(s.devices, now), armedId(now));
	}

	/** Bug 760: for a phone that cannot scan, the text of the shown QR goes to the clipboard, with the same token and time. */
	async function copy() {
		const { made } = slot.state();
		if (made === null) return;
		s.copy = { made, ok: await deps.copy(made.text) };
		paint();
	}

	/** The token of a QR works once, so a device the last list did not have as approved ends the shown QR. */
	function setDevices(list) {
		s.devices = Array.isArray(list) ? list : [];
		const approved = s.devices.filter((device) => device.status === "approved").map((device) => device.id);
		if (s.approved !== null && slot.state().status === "ready" && approved.some((id) => !s.approved.includes(id))) slot.drop("used");
		if (Array.isArray(list)) s.approved = approved;
		paint();
	}

	async function loadDevices() {
		const res = await deps.fetch(DEVICES_PATH, { cache: "no-store" }).catch(() => null);
		if (res?.ok) setDevices(await res.json().catch(() => null));
	}

	/** Opening the panel shows what is there: a QR made before with the time it has left, else the 생성 button. */
	async function start() {
		slot.start();
		await loadDevices();
	}

	/** The first press on a device arms it for REVOKE_ARM_MS; a second press within that time sends the DELETE. */
	async function revoke(id) {
		const now = deps.now();
		if (armedId(now) !== id) {
			s.armed = { id, at: now };
			paint();
			return "armed";
		}
		s.armed = null;
		const { path, init } = revokeRequest(id);
		const res = await deps.fetch(path, init);
		if (!res.ok) {
			paint();
			throw new Error(`http_${res.status}`);
		}
		s.devices = s.devices.filter((device) => device.id !== id);
		paint();
		return "revoked";
	}

	return { start, stop: slot.stop, renew: slot.create, copy, setAddress: slot.setAddress, revoke, setDevices, paint, view: () => view(slot.state()) };
}
