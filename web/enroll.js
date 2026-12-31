// Plan Todo 15 (improvement 89): the 기기 등록 area of the web 설정 panel. Only decisions live here, with no DOM, so
// test/unit/enroll-web.test.ts and the mutation run drive them directly; app.js paints the view it gets. The token
// exists only inside the QR payload: nothing here turns it into text for the screen or the console.
import strings from "./i18n/enroll.js";
import { onLanguageChange, registerStrings, t } from "./i18n.js";
import { createQrSlot, formatLeft, secondsLeft } from "./qr-slot.js";

registerStrings(strings);

export const ENROLL_TOKENS_PATH = "/api/enroll/tokens";
export const DEVICES_PATH = "/api/devices";
export const PAYLOAD_PREFIX = "zigmini://enroll?";
export const REVOKE_ARM_MS = 5000;
/** The states of the QR slot that a request leaving the list does not touch: no way to connect chosen, a QR code on its way, a QR code on the screen. */
const KEPT = Object.freeze(["unset", "loading", "ready"]);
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

/**
 * A token response as the screen needs it: the text of the QR code, the expiry as a time number, and the id by which the gateway
 * names this token again in the request of the phone that scans it (null from a gateway without requests). Null for any other shape.
 */
export function parseEnrollment(body) {
	if (body === null || typeof body !== "object") return null;
	const { payload, expiresAt } = body;
	if (typeof payload !== "string" || !payload.startsWith(PAYLOAD_PREFIX)) return null;
	const at = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
	if (!Number.isFinite(at)) return null;
	return { text: payload, expiresAt: at, enrollmentId: typeof body.enrollmentId === "string" ? body.enrollmentId : null };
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
 * code whatever the copy line says: the fixed sentence an older app answers it with, and what to do then. `requests` are the
 * phones that ask to connect (contract 6): while there is one, the place shows the requests alone.
 */
export function enrollView(state, copied, requests = []) {
	const none = { qr: false, countdown: null, renew: false, error: false, note: null, requests };
	if (requests.length > 0) return { ...none, message: "" };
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

/** The answer to a request: `action` is "approve" (Allow) or "deny". The gateway takes it only from the computer itself. */
export function answerRequest(id, action) {
	return { path: `${DEVICES_PATH}/${id}/${action}`, init: { method: "POST" } };
}

/** Contract 6: an entry of the device list that is a request. It waits for an answer, or it was allowed and waits for the phone. */
export function openRequest(device) {
	return device.status === "pending" || device.status === "accepted";
}

/**
 * What one request shows, in the settings and in the row above the chat: the phone, the number to compare and the time it
 * has left. `busy`: an answer is on its way, so both buttons are off. `refusal`: why the last answer did not work. The line is
 * the question, that reason, or the wait once the phone is allowed.
 */
export function requestView(device, now, busy = false, refusal = null) {
	const allowed = device.status === "accepted";
	return {
		id: device.id, name: device.name, model: device.model ?? t("enroll.device.model.unknown"), code: device.code,
		left: t("enroll.countdown", { time: formatLeft(secondsLeft(Date.parse(device.expiresAt), now)) }),
		allowed, busy, line: allowed ? t("enroll.request.allowed") : refusal ?? t("enroll.request.question"), error: !allowed && refusal !== null,
	};
}

/** What a screen reader hears of a new request; the number is read digit by digit. */
function announcement(device) {
	return t("enroll.request.announce", { name: device.name, model: device.model ?? t("enroll.device.model.unknown"), code: [...device.code].join(" ") });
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

/** The device list rows: approved devices first, newest contact first inside a group; requests have their own place. */
export function deviceRows(devices, now) {
	const approved = devices.filter((device) => device.status === "approved");
	const others = devices.filter((device) => device.status !== "approved" && !openRequest(device));
	return [...newestFirst(approved), ...newestFirst(others)]
		.map((device) => ({
			id: device.id,
			name: device.name,
			model: device.model ?? t("enroll.device.model.unknown"),
			lastSeen: lastSeenLabel(device.lastSeen, now),
			status: DEVICE_STATUS[device.status] ?? device.status,
			approved: device.status === "approved",
			// With home Wi-Fi the port this phone was enrolled on is closed: it is registered, but it cannot connect.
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
 * Contract 6 (work 56d17a48): on the encrypted connection a scanned QR code only opens a request, which comes with the device
 * list. `answer` allows or denies it through `deps.ownerFetch`, which carries the proof that this page runs on the computer
 * itself, and `deps.announce` says a new request once. `s.open` are the requests of the last list, `s.sent` the answers on
 * their way or taken, `s.refused` why the last answer of a request did not work.
 */
export function createEnrollment(deps) {
	const s = { devices: [], approved: null, armed: null, copy: null, open: new Set(), sent: new Map(), refused: new Map() };
	const slot = createQrSlot({ request: tokenRequest, parse: parseEnrollment, paint }, deps);

	function armedId(now) {
		if (s.armed !== null && now - s.armed.at > REVOKE_ARM_MS) s.armed = null;
		return s.armed === null ? null : s.armed.id;
	}

	/** A copy belongs to the QR it was taken from: with the next one the line starts over. */
	function view(state, now) {
		if (s.copy?.made !== state.made) s.copy = null;
		const requests = s.devices.filter(openRequest).map((device) => requestView(device, now, s.sent.has(device.id), s.refused.get(device.id) ?? null));
		return enrollView(state, s.copy === null ? null : s.copy.ok, requests);
	}

	function paint() {
		const now = deps.now();
		const state = slot.state();
		const shown = view(state, now);
		deps.render(shown, shown.qr ? state.svg : null, deviceRows(s.devices, now), armedId(now));
	}

	/** Bug 760: for a phone that cannot scan, the text of the shown QR goes to the clipboard, with the same token and time. */
	async function copy() {
		const { made } = slot.state();
		if (made === null) return;
		s.copy = { made, ok: await deps.copy(made.text) };
		paint();
	}

	/** What the place of the QR code says once the last request is gone; the states in KEPT stay as they are. */
	function settle(status) {
		if (!KEPT.includes(slot.state().status)) slot.drop(status);
	}

	/** What a list of the gateway means for the shown QR code and for the requests this page knows. */
	function follow(list) {
		const approved = list.filter((device) => device.status === "approved").map((device) => device.id);
		const enrolled = s.approved !== null && approved.some((id) => !s.approved.includes(id));
		s.approved = approved;
		const requests = list.filter(openRequest);
		const made = slot.state().made;
		// The token of a QR works once: a request made with it, or a device the last list did not have as approved, ends the shown QR.
		if (made !== null && (enrolled || requests.some((request) => request.enrollmentId === made.enrollmentId))) slot.drop("used");
		const fresh = requests.filter((request) => !s.open.has(request.id));
		if (fresh.length > 0) deps.announce(fresh.map(announcement).join(" "));
		const gone = [...s.open].filter((id) => !requests.some((request) => request.id === id));
		// A request that left without this page's Deny was cancelled on the phone, ran out, or went with a restart of the gateway:
		// the page cannot tell which, so one line ("ended") stands for all of them.
		if (gone.length > 0) settle(enrolled ? "used" : gone.some((id) => s.sent.get(id) === "deny") ? "denied" : "ended");
		for (const id of gone) {
			s.sent.delete(id);
			s.refused.delete(id);
		}
		s.open = new Set(requests.map((request) => request.id));
	}

	/** A push that is no list empties what is drawn and changes nothing that is known. */
	function setDevices(list) {
		s.devices = Array.isArray(list) ? list : [];
		if (Array.isArray(list)) follow(list);
		paint();
	}

	/**
	 * Allow ("approve") or Deny ("deny"). Resolves to null, or for a request that was over already to the line that says so
	 * to a user who does not see this place (it names the way to a new QR code).
	 */
	async function answer(id, action) {
		if (s.sent.has(id)) return null;
		s.sent.set(id, action);
		s.refused.delete(id);
		paint();
		const { path, init } = answerRequest(id, action);
		const res = await deps.ownerFetch(path, init).catch(() => null);
		const body = res === null ? null : await res.json().catch(() => null);
		if (res?.ok) {
			// The gateway pushes its list too; until then the page shows what it was just told.
			setDevices(action === "deny" ? s.devices.filter((device) => device.id !== id) : s.devices.map((device) => device.id === id ? { ...device, status: "accepted" } : device));
			return null;
		}
		s.sent.delete(id);
		if (body?.error === "request_ended") {
			s.devices = s.devices.filter((device) => device.id !== id);
			s.open.delete(id);
			settle("ended");
			paint();
			return t("enroll.request.over");
		}
		const error = res === null ? "network" : typeof body?.error === "string" ? body.error : `http_${res.status}`;
		s.refused.set(id, body?.code === "mac_only" ? t("enroll.request.macOnly") : t("enroll.request.failed", { error }));
		paint();
		return null;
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

	return { start, stop: slot.stop, renew: slot.create, copy, answer, setAddress: slot.setAddress, revoke, setDevices, paint, view: () => view(slot.state(), deps.now()) };
}
