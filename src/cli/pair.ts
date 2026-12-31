import { localRequest } from "../local-request.ts";
import type { QRCodeFactory } from "../../web/vendor/qrcode.js";
import { RELEASE_PROBLEMS, type ReleaseProblem } from "../app-download.ts";
import type { OpenRequest } from "../enroll-approval.ts";
import { isWindows } from "../runtime/platform.ts";
import type { AccessChoice } from "./access.ts";
import { type FirewallDeps, firewallStep } from "./windows-firewall.ts";
import { type Language, message } from "./messages.ts";

/**
 * `zigmini pair` (plan Todo 15): the phone enrollment QR drawn in the terminal with
 * the same vendored qrcode-generator the web settings use. The token stays inside the QR; no text here carries it.
 * The vendored library is loaded on demand so that `src/` keeps importing without `web/` (the mutation runs copy only `src/`).
 */

export const PAIR_CREATED_BY = "cli";
export const QR_MARGIN = 4;
export const PAIR_ERRORS = {
	gateway_down: message("ko", "gatewayDown"),
	access_url_unknown: message("ko", "accessGuidance"),
	bad_response: message("ko", "badResponse"),
	apk_unavailable: message("ko", "apkUnavailable"),
} as const;
export const APK_INSTALL_HINT = message("ko", "apkPermission");
export type PairErrorReason = keyof typeof PAIR_ERRORS | ReleaseProblem | "encrypted_port_unavailable" | `http_${number}`;

export class PairError extends Error {
	/** `detail`: the gateway's own words, for a reason only it knows. */
	constructor(readonly reason: PairErrorReason, readonly detail?: string) {
		super(reason);
	}
}

export interface Enrollment {
	readonly payload: string;
	readonly expiresAt: number;
	readonly url: string;
	/** Finds the request of the phone that scans this QR code. */
	readonly enrollmentId: string;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<{ readonly status: number; json(): Promise<unknown> }>;

export interface PairDeps {
	readonly lang?: Language;
	readonly fetch: FetchLike;
	readonly webPort: number;
	readonly now: () => number;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
	/** Improvement 700: the Windows firewall in front of the app port. */
	readonly firewall?: FirewallDeps;
	/** Asks in this terminal; missing when nobody can answer here, and the web page is named instead. */
	readonly ask?: (question: string) => Promise<string | null>;
	readonly sleep?: (ms: number) => Promise<unknown>;
}

/** One token from the gateway's web port; the access address comes out of the payload for the caption. */
export async function mintEnrollment(fetchFn: FetchLike, webPort: number): Promise<Enrollment> {
	let res: Awaited<ReturnType<FetchLike>>;
	try {
		res = await localRequest(`http://127.0.0.1:${webPort}/api/enroll/tokens`, {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ createdBy: PAIR_CREATED_BY }),
		}, fetchFn);
	} catch {
		throw new PairError("gateway_down");
	}
	const body = (await res.json().catch(() => null)) as { payload?: unknown; expiresAt?: unknown; enrollmentId?: unknown; error?: unknown; message?: unknown } | null;
	if (res.status === 503 && body?.error === "access_url_unknown") throw new PairError("access_url_unknown");
	if (res.status === 503 && body?.error === "encrypted_port_unavailable") throw new PairError("encrypted_port_unavailable", String(body.message));
	if (res.status !== 200) throw new PairError(`http_${res.status}`);
	if (typeof body?.payload !== "string" || typeof body.expiresAt !== "string") throw new PairError("bad_response");
	const expiresAt = Date.parse(body.expiresAt);
	const url = payloadUrl(body.payload);
	if (!Number.isFinite(expiresAt) || url === null) throw new PairError("bad_response");
	return { payload: body.payload, expiresAt, url, enrollmentId: String(body.enrollmentId) };
}

export function payloadUrl(payload: string): string | null {
	if (!payload.startsWith("zigmini://enroll?")) return null;
	const url = new URL(payload).searchParams.get("u");
	return url !== null && /^https?:\/\//.test(url) ? url : null;
}

/** Black modules on a bright white band, two QR rows per text line, so the phone scans it on any terminal theme. */
export function qrAnsi(qrcode: QRCodeFactory, payload: string): string {
	const qr = qrcode(0, "M");
	qr.addData(payload);
	qr.make();
	return qr.createASCII(1, QR_MARGIN).split("\n").map((line) => `\x1b[30;107m${line}\x1b[0m`).join("\n") + "\n";
}

export function minutesLeft(expiresAt: number, now: number): number {
	return Math.max(0, Math.ceil((expiresAt - now) / 60_000));
}

/** The terminal text: caption, QR and the address. It never contains the token or the payload. An older app cannot read version 2. */
export function enrollmentText(qrcode: QRCodeFactory, enrollment: Enrollment, now: number, lang: Language = "ko"): string {
	const text = message(lang, "enrollmentText", { minutes: minutesLeft(enrollment.expiresAt, now), qr: qrAnsi(qrcode, enrollment.payload), url: enrollment.url });
	return needsApproval(enrollment) ? text + message(lang, "olderApp") : text;
}

/** Version 2 is the encrypted port, where a new phone is allowed on the computer. */
function needsApproval(enrollment: Enrollment): boolean {
	return new URL(enrollment.payload).searchParams.get("v") === "2";
}

function failureReason(error: unknown, lang: Language): string {
	if (error instanceof PairError && error.detail !== undefined) return error.detail;
	const reason = error instanceof PairError ? error.reason : error instanceof Error ? error.message : String(error);
	switch (reason) {
		case "gateway_down": return message(lang, "gatewayDown");
		case "access_url_unknown": return message(lang, "accessGuidance");
		case "bad_response": return message(lang, "badResponse");
		case "apk_unavailable": return message(lang, "apkUnavailable");
		case "apk_release_missing":
		case "apk_release_differs":
		case "apk_release_unreachable": return message(lang, RELEASE_PROBLEMS[reason]);
		default: return message(lang, "gatewayResponse", { reason });
	}
}

export function pairFailureLine(error: unknown, lang: Language = "ko"): string {
	return message(lang, "pairFailed", { reason: failureReason(error, lang) });
}

export function apkFailureLine(error: unknown, lang: Language = "ko"): string {
	return message(lang, "apkFailed", { reason: failureReason(error, lang) });
}

export interface ApkLink {
	readonly url: string;
	readonly expiresAt: number;
	readonly versionName: string;
}

/** One APK download link (plan Todo 20) from the web port; it carries the address the phone uses. */
export async function mintApkLink(fetchFn: FetchLike, webPort: number): Promise<ApkLink> {
	let res: Awaited<ReturnType<FetchLike>>;
	try {
		res = await localRequest(`http://127.0.0.1:${webPort}/api/app/download-link`, { method: "POST" }, fetchFn);
	} catch {
		throw new PairError("gateway_down");
	}
	const body = (await res.json().catch(() => null)) as { url?: unknown; expiresAt?: unknown; versionName?: unknown; error?: unknown } | null;
	if (res.status === 503 && body?.error === "access_url_unknown") throw new PairError("access_url_unknown");
	if (res.status === 503 && typeof body?.error === "string" && Object.hasOwn(RELEASE_PROBLEMS, body.error)) throw new PairError(body.error as ReleaseProblem);
	if (res.status === 404 && body?.error === "apk_unavailable") throw new PairError("apk_unavailable");
	if (res.status !== 200) throw new PairError(`http_${res.status}`);
	if (typeof body?.url !== "string" || !/^(?:https?:\/\/[^\s/]+\/app\/zigmini\.apk\?t=\S+|https:\/\/github\.com\/[^\s/]+\/[^\s/]+\/releases\/download\/[^\s/]+\/zigmini\.apk)$/.test(body.url)) throw new PairError("bad_response");
	if (typeof body.expiresAt !== "string" || typeof body.versionName !== "string") throw new PairError("bad_response");
	const expiresAt = Date.parse(body.expiresAt);
	if (!Number.isFinite(expiresAt)) throw new PairError("bad_response");
	return { url: body.url, expiresAt, versionName: body.versionName };
}

/** The terminal text for the APK QR: caption, QR, the address without the link token, and the install permission hint. */
export function apkLinkText(qrcode: QRCodeFactory, link: ApkLink, now: number, lang: Language = "ko"): string {
	return message(lang, "apkText", { version: link.versionName, minutes: minutesLeft(link.expiresAt, now), qr: qrAnsi(qrcode, link.url), url: new URL(link.url).origin, permission: message(lang, "apkPermission") });
}

export async function apkQr(fetchFn: FetchLike, webPort: number, now: () => number, lang: Language = "ko"): Promise<string> {
	const link = await mintApkLink(fetchFn, webPort);
	return apkLinkText(await loadQrcode(), link, now(), lang);
}

async function loadQrcode(): Promise<QRCodeFactory> {
	return (await import("../../web/vendor/qrcode.js")).default;
}

export const APPROVAL_POLL_MS = 1000;

/** A row of the device list: an open request, or a registered phone, which has no `enrollmentId`. */
type Row = Pick<OpenRequest, "id" | "name" | "model" | "code"> & { readonly status: string; readonly enrollmentId?: string };

/** The first row that fits: null when there is none, "unknown" while the gateway does not answer. */
async function findRow(deps: PairDeps, fits: (row: Row) => boolean): Promise<Row | null | "unknown"> {
	try {
		const res = await deps.fetch(`http://127.0.0.1:${deps.webPort}/api/devices`, {});
		if (res.status !== 200) return "unknown";
		return (await res.json() as Row[]).find(fits) ?? null;
	} catch {
		return "unknown";
	}
}

/** The phone chose these texts: without control characters they cannot move the cursor of this terminal. */
const printable = (text: string): string => text.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");

/** Waits for the phone that scanned the QR code, shows it with its number and asks. The web page may answer first; that is no error. */
async function allowPhone(deps: PairDeps, enrollment: Enrollment, lang: Language, ask: NonNullable<PairDeps["ask"]>): Promise<number> {
	const sleep = deps.sleep ?? Bun.sleep;
	const ended = () => {
		deps.err(message(lang, "requestEnded"));
		return 1;
	};
	const elsewhere = () => {
		deps.out(message(lang, "answeredElsewhere"));
		return 0;
	};
	const isRequest = (row: Row) => row.enrollmentId === enrollment.enrollmentId;
	deps.out(message(lang, "waitForPhone"));
	let found = await findRow(deps, isRequest);
	while (found === null || found === "unknown") {
		if (deps.now() >= enrollment.expiresAt) return ended();
		await sleep(APPROVAL_POLL_MS);
		found = await findRow(deps, isRequest);
	}
	const request = found;
	if (request.status !== "pending") return elsewhere();
	// Allowed on the web page and collected, the request is a registered phone with the same name and number.
	const isPhone = (row: Row) => isRequest(row) || (row.status === "approved" && row.code === request.code && row.name === request.name);
	let asking = true;
	const gone = (async () => {
		for (;;) {
			await sleep(APPROVAL_POLL_MS);
			if (!asking) return null;
			const current = await findRow(deps, isPhone);
			if (current === null || (current !== "unknown" && current.status !== "pending")) return current;
		}
	})();
	const answer = await Promise.race([gone.then((current) => ({ gone: true, current, text: null })),
		ask(message(lang, "allowQuestion", { name: printable(request.name), model: printable(request.model), code: request.code })).then((text) => ({ gone: false, current: null, text }))]);
	asking = false;
	/** Denied, cancelled on the phone and too late look the same from here: the request is gone. */
	const over = (current: Row | null | "unknown") => {
		deps.out("\n");
		return current === null || current === "unknown" ? ended() : elsewhere();
	};
	if (answer.gone) return over(answer.current);
	// The input ended without an answer: the request stays open for the web page.
	if (answer.text === null) {
		deps.out(`\n${message(lang, "allowOnPage", { port: deps.webPort })}`);
		return 0;
	}
	const allowed = /^y(es)?$/i.test(answer.text.trim());
	const res = await localRequest(`http://127.0.0.1:${deps.webPort}/api/devices/${request.id}/${allowed ? "approve" : "deny"}`, { method: "POST" }, deps.fetch);
	if (res.status === 409) return over(await findRow(deps, isPhone));
	if (res.status !== 200) throw new PairError(`http_${res.status}`);
	deps.out(message(lang, allowed ? "phoneAllowed" : "phoneDenied"));
	return 0;
}

/** `zigmini pair`: the QR code and, on the encrypted port, the question whether to allow the phone. */
async function enroll(deps: PairDeps, lang: Language): Promise<number> {
	const enrollment = await mintEnrollment(deps.fetch, deps.webPort);
	deps.out(enrollmentText(await loadQrcode(), enrollment, deps.now(), lang));
	if (!needsApproval(enrollment)) return 0;
	if (deps.ask !== undefined) return await allowPhone(deps, enrollment, lang, deps.ask);
	deps.out(message(lang, "allowOnPage", { port: deps.webPort }));
	return 0;
}

interface AccessAnswer { readonly access: { readonly choice: AccessChoice } | null; readonly appPort: number; readonly firewall?: { readonly ports: readonly number[]; readonly held: boolean } }

/** Null while the gateway does not answer, or restarts in the middle of an answer; the request for the QR code says why. */
async function askGateway(deps: PairDeps): Promise<AccessAnswer | null> {
	const answer = deps.fetch(`http://127.0.0.1:${deps.webPort}/api/access`, {}).then((response) => response.status === 200 ? response.json() as Promise<AccessAnswer> : null);
	return await answer.catch(() => null);
}

const APP_PORT_SECONDS = 60;

/**
 * Improvement 700: while the Windows firewall keeps phones out, asks for the approval and waits for the answer and for the port.
 * It comes before the QR code, whose token lives for minutes only. Only a phone on the home Wi-Fi needs it once the port is open:
 * Tailscale has a rule of its own, and a proxy reaches the port, not the phone. False when a phone cannot connect; the reason was printed.
 */
async function phoneMayConnect(deps: PairDeps, lang: Language): Promise<boolean> {
	const { firewall } = deps;
	if (firewall === undefined || !isWindows(firewall.platform)) return true;
	const answer = await askGateway(deps);
	// While the app port is off there is nothing to allow; the request for the QR code says so.
	if (!answer?.access || !(answer.appPort > 0) || answer.firewall === undefined || (answer.access.choice !== "lan" && !answer.firewall.held)) return true;
	if (!(await firewallStep(answer.firewall.ports, answer.access.choice, firewall, lang, deps))) return false;
	// The gateway looks at the firewall, and opens the port, when it is asked.
	const open = async () => {
		const now = await askGateway(deps);
		return now !== null && now.firewall?.held !== true;
	};
	let opened = await open();
	for (let second = 1; !opened && second <= APP_PORT_SECONDS; second++) {
		await firewall.sleep(1_000);
		opened = await open();
	}
	if (!opened) deps.err(`${message(lang, "firewallPortSlow", { seconds: APP_PORT_SECONDS })}\n`);
	return opened;
}

/** `zigmini pair` draws the enrollment QR; `zigmini pair --apk` draws the APK download QR instead. */
export async function pairCommand(deps: PairDeps, apk = false): Promise<number> {
	const lang = deps.lang ?? "ko";
	if (!(await phoneMayConnect(deps, lang))) return 1;
	try {
		if (!apk) return await enroll(deps, lang);
		deps.out(await apkQr(deps.fetch, deps.webPort, deps.now, lang));
		return 0;
	} catch (error) {
		deps.err(`${apk ? apkFailureLine(error, lang) : pairFailureLine(error, lang)}\n`);
		return 1;
	}
}
