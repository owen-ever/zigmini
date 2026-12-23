// Plan Todo 15 (improvement 89): the 기기 등록 area of the web 설정 panel. Only decisions live here, with no DOM, so
// test/unit/enroll-web.test.ts and the mutation run drive them directly; app.js paints the view it gets. The token
// exists only inside the QR payload: nothing here turns it into text for the screen or the console.
import strings from "./i18n/enroll.js";
import { onLanguageChange, registerStrings, t } from "./i18n.js";

registerStrings(strings);

export const ENROLL_TOKENS_PATH = "/api/enroll/tokens";
export const DEVICES_PATH = "/api/devices";
export const PAYLOAD_PREFIX = "zigmini://enroll?";
export const QR_MARGIN = 4;
export const REVOKE_ARM_MS = 5000;
export let RENEW_LABEL = t("enroll.button.renew");
export let REVOKE_LABEL = t("enroll.button.revoke");
export let REVOKE_ARMED_LABEL = t("enroll.button.revoke.armed");
export let HINT_LINE = t("enroll.hint");
export let LOADING_LINE = t("enroll.loading");
export let EXPIRED_LINE = t("enroll.expired");
export let NO_DEVICES_LINE = t("enroll.devices.empty");
export let NO_CONTACT_LINE = t("enroll.contact.none");
export const ERROR_LINES = Object.freeze({
	access_url_unknown: "enroll.error.access_url_unknown",
	access_url_unknown_windows: "enroll.error.access_url_unknown_windows",
	qr_unavailable: "enroll.error.qr_unavailable",
	network: "enroll.error.network",
});
export let DEVICE_STATUS = deviceStatus();

function deviceStatus() {
	return Object.freeze({ approved: t("enroll.device.approved"), pending: t("enroll.device.pending"), denied: t("enroll.device.denied") });
}

// The exported texts follow the UI language (app.js reads them at render time).
onLanguageChange(() => {
	RENEW_LABEL = t("enroll.button.renew");
	REVOKE_LABEL = t("enroll.button.revoke");
	REVOKE_ARMED_LABEL = t("enroll.button.revoke.armed");
	HINT_LINE = t("enroll.hint");
	LOADING_LINE = t("enroll.loading");
	EXPIRED_LINE = t("enroll.expired");
	NO_DEVICES_LINE = t("enroll.devices.empty");
	NO_CONTACT_LINE = t("enroll.contact.none");
	DEVICE_STATUS = deviceStatus();
});

/** A token response as the screen needs it: the payload and the expiry as a time number. Null for any other shape. */
export function parseEnrollment(body) {
	if (body === null || typeof body !== "object") return null;
	const { payload, expiresAt } = body;
	if (typeof payload !== "string" || !payload.startsWith(PAYLOAD_PREFIX)) return null;
	const at = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
	if (!Number.isFinite(at)) return null;
	return { payload, expiresAt: at };
}

/** Whole seconds until the expiry, never negative. */
export function secondsLeft(expiresAt, now) {
	return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

export function formatLeft(seconds) {
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function errorLine(error) {
	return t(ERROR_LINES[error] ?? "enroll.error.generic", { error });
}

/**
 * What the 기기 등록 area shows for one state: `qr` shows the drawing, `countdown` the remaining time, `renew` the
 * 새로 만들기 button. The QR and the button never show together, and an expired or failed token leaves only the button.
 */
export function enrollView(state, now) {
	if (state.status === "loading") return { qr: false, countdown: null, renew: false, expired: false, error: false, message: t("enroll.loading") };
	if (state.status === "error") return { qr: false, countdown: null, renew: true, expired: false, error: true, message: errorLine(state.error) };
	if (!state.enrollment) return { qr: false, countdown: null, renew: true, expired: false, error: false, message: t("enroll.hint") };
	const left = secondsLeft(state.enrollment.expiresAt, now);
	if (left === 0) return { qr: false, countdown: null, renew: true, expired: true, error: false, message: t("enroll.expired") };
	return { qr: true, countdown: t("enroll.countdown", { time: formatLeft(left) }), renew: false, expired: false, error: false, message: t("enroll.hint") };
}

/** The payload as a scalable SVG from the vendored qrcode-generator: black modules on white with a quiet zone. */
export function enrollQrSvg(qrcode, payload) {
	const qr = qrcode(0, "M");
	qr.addData(payload);
	qr.make();
	return qr.createSvgTag({ cellSize: 1, margin: QR_MARGIN, scalable: true });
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
		}));
}

/**
 * The 기기 등록 state machine behind the 설정 panel. `deps.render(view, svg, rows, armedId)` paints after every change;
 * `svg` is null whenever the view shows no QR. The clock, the timer and fetch come in through `deps` for the tests.
 */
export function createEnrollment(deps) {
	const s = { status: "idle", error: "", enrollment: null, svg: null, devices: [], timer: null, armed: null };

	function armedId(now) {
		if (s.armed !== null && now - s.armed.at > REVOKE_ARM_MS) s.armed = null;
		return s.armed === null ? null : s.armed.id;
	}

	function paint() {
		const now = deps.now();
		const view = enrollView(s, now);
		if (!view.qr) s.svg = null;
		deps.render(view, s.svg, deviceRows(s.devices, now), armedId(now));
	}

	function stopTimer() {
		if (s.timer === null) return;
		deps.clearInterval(s.timer);
		s.timer = null;
	}

	function startTimer() {
		stopTimer();
		s.timer = deps.setInterval(() => paint(), 1000);
	}

	async function renew() {
		if (s.status === "loading") return;
		s.status = "loading";
		s.svg = null;
		paint();
		let status = 0;
		let body = null;
		try {
			const { path, init } = tokenRequest();
			const res = await deps.fetch(path, init);
			status = res.status;
			body = await res.json().catch(() => null);
		} catch {}
		const enrollment = status === 200 ? parseEnrollment(body) : null;
		if (enrollment === null) {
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
		s.enrollment = enrollment;
		s.svg = enrollQrSvg(deps.qrcode, enrollment.payload);
		s.status = "ready";
		s.error = "";
		paint();
	}

	function setDevices(list) {
		s.devices = Array.isArray(list) ? list : [];
		paint();
	}

	async function loadDevices() {
		const res = await deps.fetch(DEVICES_PATH, { cache: "no-store" }).catch(() => null);
		if (res?.ok) setDevices(await res.json().catch(() => null));
	}

	/** Opening the panel: the first time mints a QR; later it shows what is there (an expired QR leaves only 새로 만들기). */
	async function start() {
		startTimer();
		await Promise.all([loadDevices(), s.status === "idle" ? renew() : Promise.resolve(paint())]);
	}

	function stop() {
		stopTimer();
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

	return { start, stop, renew, revoke, setDevices, paint, view: () => enrollView(s, deps.now()) };
}
