import { localRequest } from "../local-request.ts";
import type { QRCodeFactory } from "../../web/vendor/qrcode.js";
import { RELEASE_PROBLEMS, type ReleaseProblem } from "../app-download.ts";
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
}

export type FetchLike = (url: string, init: RequestInit) => Promise<{ readonly status: number; json(): Promise<unknown> }>;

export interface PairDeps {
	readonly lang?: Language;
	readonly fetch: FetchLike;
	readonly webPort: number;
	readonly now: () => number;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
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
	const body = (await res.json().catch(() => null)) as { payload?: unknown; expiresAt?: unknown; error?: unknown; message?: unknown } | null;
	if (res.status === 503 && body?.error === "access_url_unknown") throw new PairError("access_url_unknown");
	if (res.status === 503 && body?.error === "encrypted_port_unavailable") throw new PairError("encrypted_port_unavailable", String(body.message));
	if (res.status !== 200) throw new PairError(`http_${res.status}`);
	if (typeof body?.payload !== "string" || typeof body.expiresAt !== "string") throw new PairError("bad_response");
	const expiresAt = Date.parse(body.expiresAt);
	const url = payloadUrl(body.payload);
	if (!Number.isFinite(expiresAt) || url === null) throw new PairError("bad_response");
	return { payload: body.payload, expiresAt, url };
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
	return new URL(enrollment.payload).searchParams.get("v") === "2" ? text + message(lang, "olderApp") : text;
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

/** The QR text for `zigmini pair`; throws PairError when the gateway cannot give a token. */
export async function enrollmentQr(fetchFn: FetchLike, webPort: number, now: () => number, lang: Language = "ko"): Promise<string> {
	const enrollment = await mintEnrollment(fetchFn, webPort);
	return enrollmentText(await loadQrcode(), enrollment, now(), lang);
}

/** `zigmini pair` draws the enrollment QR; `zigmini pair --apk` draws the APK download QR instead. */
export async function pairCommand(deps: PairDeps, apk = false): Promise<number> {
	const lang = deps.lang ?? "ko";
	try {
		deps.out(apk ? await apkQr(deps.fetch, deps.webPort, deps.now, lang) : await enrollmentQr(deps.fetch, deps.webPort, deps.now, lang));
		return 0;
	} catch (error) {
		deps.err(`${apk ? apkFailureLine(error, lang) : pairFailureLine(error, lang)}\n`);
		return 1;
	}
}
