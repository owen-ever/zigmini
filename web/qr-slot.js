// Improvement 762: the place of a phone QR code in the settings, shared by the device enrollment (web/enroll.js) and the app
// download (web/app-download.js). Opening the settings makes no token. The user presses Create, the QR code stays for as long as
// the gateway takes its token (10 minutes), then it goes and the Create button is back. The clock, the timer and fetch come in
// through `deps`, so the tests move the clock instead of waiting.
import strings from "./i18n/qr-slot.js";
import { registerStrings } from "./i18n.js";

registerStrings(strings);

export const QR_MARGIN = 4;

/** Whole seconds until the expiry, never negative. */
export function secondsLeft(expiresAt, now) {
	return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

export function formatLeft(seconds) {
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The text as a scalable SVG from the vendored qrcode-generator: black modules on white with a quiet zone. */
export function qrSvg(qrcode, text) {
	const qr = qrcode(0, "M");
	qr.addData(text);
	qr.make();
	return qr.createSvgTag({ cellSize: 1, margin: QR_MARGIN, scalable: true });
}

/**
 * One QR code, or the reason there is none. `area.request()` names the POST that makes the token, `area.parse(body)` reads its
 * answer as `{ text, expiresAt, ... }` (null for any other shape) and `area.paint()` draws after every change.
 */
export function createQrSlot(area, deps) {
	const s = { status: "idle", error: "", made: null, svg: null, address: undefined, timer: null, turn: {} };

	/** Leaves no QR code and no token behind; an answer still on its way belongs to an earlier turn and is dropped. */
	function clear(status, error = "") {
		s.turn = {};
		s.status = status;
		s.error = error;
		s.made = null;
		s.svg = null;
	}

	function state() {
		const left = s.made === null ? 0 : secondsLeft(s.made.expiresAt, deps.now());
		if (s.made !== null && left === 0) clear("expired");
		return { status: s.status, error: s.error, made: s.made, svg: s.svg, left };
	}

	async function create() {
		if (s.status === "loading" || s.status === "unset") return;
		clear("loading");
		const { turn } = s;
		area.paint();
		let status = 0;
		let body = null;
		try {
			const { path, init } = area.request();
			const res = await deps.fetch(path, init);
			status = res.status;
			body = await res.json().catch(() => null);
		} catch {}
		if (turn !== s.turn) return;
		const made = status === 200 ? area.parse(body) : null;
		if (made === null) clear("error", status === 0 ? "network" : typeof body?.error === "string" ? `${body.error}${body.windows === true ? "_windows" : ""}` : `http_${status}`);
		else if (typeof deps.qrcode !== "function") clear("error", "qr_unavailable");
		else {
			s.status = "ready";
			s.made = made;
			s.svg = qrSvg(deps.qrcode, made.text);
		}
		area.paint();
	}

	/**
	 * Bug 761: the address the phone reaches the gateway at, null while nobody chose how it connects. A QR code carries the
	 * address it was made with, so another address drops it; without one there is nothing to create yet.
	 */
	function setAddress(address) {
		if (address === s.address) return;
		s.address = address;
		clear(address === null ? "unset" : "idle");
		area.paint();
	}

	function stop() {
		if (s.timer === null) return;
		deps.clearInterval(s.timer);
		s.timer = null;
	}

	/** While the settings are open the time left is drawn every second. */
	function start() {
		stop();
		s.timer = deps.setInterval(() => area.paint(), 1000);
		area.paint();
	}

	return { state, create, setAddress, drop: clear, start, stop };
}
