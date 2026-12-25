import { localRequest } from "../local-request.ts";
import type { QRCodeFactory } from "../../web/vendor/qrcode.js";
import { isWindows } from "../runtime/platform.ts";
import type { AccessChoice } from "./access.ts";
import { type FirewallDeps, firewallStep } from "./firewall.ts";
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
export type PairErrorReason = keyof typeof PAIR_ERRORS | `http_${number}`;

export class PairError extends Error {
	constructor(readonly reason: PairErrorReason) {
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
	/** Improvement 700: the Windows firewall in front of the app port. */
	readonly firewall?: FirewallDeps;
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
	const body = (await res.json().catch(() => null)) as { payload?: unknown; expiresAt?: unknown; error?: unknown } | null;
	if (res.status === 503 && body?.error === "access_url_unknown") throw new PairError("access_url_unknown");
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

/** The terminal text: caption, QR and the address. It never contains the token or the payload. */
export function enrollmentText(qrcode: QRCodeFactory, enrollment: Enrollment, now: number, lang: Language = "ko"): string {
	return message(lang, "enrollmentText", { minutes: minutesLeft(enrollment.expiresAt, now), qr: qrAnsi(qrcode, enrollment.payload), url: enrollment.url });
}

function failureReason(error: unknown, lang: Language): string {
	const reason = error instanceof PairError ? error.reason : error instanceof Error ? error.message : String(error);
	switch (reason) {
		case "gateway_down": return message(lang, "gatewayDown");
		case "access_url_unknown": return message(lang, "accessGuidance");
		case "bad_response": return message(lang, "badResponse");
		case "apk_unavailable": return message(lang, "apkUnavailable");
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
	if (res.status === 404 && body?.error === "apk_unavailable") throw new PairError("apk_unavailable");
	if (res.status !== 200) throw new PairError(`http_${res.status}`);
	if (typeof body?.url !== "string" || !/^https?:\/\/[^\s/]+\/app\/zigmini\.apk\?t=\S+$/.test(body.url)) throw new PairError("bad_response");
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

interface AccessAnswer { readonly access: { readonly choice: AccessChoice } | null; readonly appPort: number; readonly firewall?: { readonly port: number } }

/** Null while the gateway does not answer, or restarts in the middle of an answer; the request for the QR code says why. */
async function askGateway(deps: PairDeps): Promise<AccessAnswer | null> {
	const answer = deps.fetch(`http://127.0.0.1:${deps.webPort}/api/access`, {}).then((response) => response.status === 200 ? response.json() as Promise<AccessAnswer> : null);
	return await answer.catch(() => null);
}

const APP_PORT_SECONDS = 60;

/**
 * Improvement 700: while the Windows firewall keeps phones out, asks for the approval and waits for the answer and for the app port.
 * It comes before the QR code, whose token lives for minutes only. Only a phone on the home Wi-Fi needs it once the app port is on:
 * Tailscale has a rule of its own, and a proxy reaches the port, not the phone. False when a phone cannot connect; the reason was printed.
 */
async function phoneMayConnect(deps: PairDeps, lang: Language): Promise<boolean> {
	const { firewall } = deps;
	if (firewall === undefined || !isWindows(firewall.platform)) return true;
	const answer = await askGateway(deps);
	if (!answer?.access || answer.firewall === undefined || (answer.access.choice !== "lan" && answer.appPort > 0)) return true;
	if (!(await firewallStep(answer.firewall.port, answer.access.choice, firewall, lang, deps))) return false;
	const open = async () => ((await askGateway(deps))?.appPort ?? 0) > 0;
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
		deps.out(await (apk ? apkQr : enrollmentQr)(deps.fetch, deps.webPort, deps.now, lang));
		return 0;
	} catch (error) {
		deps.err(`${apk ? apkFailureLine(error, lang) : pairFailureLine(error, lang)}\n`);
		return 1;
	}
}
