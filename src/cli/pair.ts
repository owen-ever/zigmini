import type { QRCodeFactory } from "../../web/vendor/qrcode.js";

/**
 * `zigmini pair` and the last step of `zigmini setup` (plan Todo 15): the phone enrollment QR drawn in the terminal with
 * the same vendored qrcode-generator the web settings use. The token stays inside the QR; no text here carries it.
 * The vendored library is loaded on demand so that `src/` keeps importing without `web/` (the mutation runs copy only `src/`).
 */

export const PAIR_CREATED_BY = "cli";
export const QR_MARGIN = 4;
export const PAIR_ERRORS = {
	gateway_down: "게이트웨이에 연결하지 못했습니다. `zigmini start`로 시작한 뒤 다시 하세요.",
	access_url_unknown: "접속 주소를 알 수 없습니다. 맥이 Wi-Fi에 연결되어 있는지 확인하세요.",
	bad_response: "게이트웨이가 알 수 없는 응답을 보냈습니다.",
	apk_unavailable: "이 설치에는 내려받을 앱(APK)이 없습니다.",
} as const;
export const APK_INSTALL_HINT = "출처를 알 수 없는 앱 설치 허가가 필요합니다";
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
		res = await fetchFn(`http://127.0.0.1:${webPort}/api/enroll/tokens`, {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ createdBy: PAIR_CREATED_BY }),
		});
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
export function enrollmentText(qrcode: QRCodeFactory, enrollment: Enrollment, now: number): string {
	return `폰 등록 QR (${minutesLeft(enrollment.expiresAt, now)}분 안에 한 번만 쓸 수 있음)\n${qrAnsi(qrcode, enrollment.payload)}`
		+ `접속 주소: ${enrollment.url}\n폰의 지그미니 앱에서 QR을 찍으세요. 만료되면 \`zigmini pair\`로 새 QR을 만듭니다.\n`;
}

function failureReason(error: unknown): string {
	const reason = error instanceof PairError ? error.reason : error instanceof Error ? error.message : String(error);
	return (PAIR_ERRORS as Record<string, string>)[reason] ?? `게이트웨이 응답 ${reason}`;
}

export function pairFailureLine(error: unknown): string {
	return `폰 등록 QR을 만들지 못했습니다: ${failureReason(error)}`;
}

export function apkFailureLine(error: unknown): string {
	return `앱 내려받기 QR을 만들지 못했습니다: ${failureReason(error)}`;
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
		res = await fetchFn(`http://127.0.0.1:${webPort}/api/app/download-link`, { method: "POST" });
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
export function apkLinkText(qrcode: QRCodeFactory, link: ApkLink, now: number): string {
	return `앱 내려받기 QR (지그미니 ${link.versionName}, ${minutesLeft(link.expiresAt, now)}분 동안 쓸 수 있음)\n${qrAnsi(qrcode, link.url)}`
		+ `접속 주소: ${new URL(link.url).origin}\n폰 카메라로 QR을 찍어 APK를 받으세요. ${APK_INSTALL_HINT}. 만료되면 \`zigmini pair --apk\`로 새 QR을 만듭니다.\n`;
}

export async function apkQr(fetchFn: FetchLike, webPort: number, now: () => number): Promise<string> {
	const link = await mintApkLink(fetchFn, webPort);
	return apkLinkText(await loadQrcode(), link, now());
}

async function loadQrcode(): Promise<QRCodeFactory> {
	return (await import("../../web/vendor/qrcode.js")).default;
}

/** The QR text for setup's last step and `zigmini pair`; throws PairError when the gateway cannot give a token. */
export async function enrollmentQr(fetchFn: FetchLike, webPort: number, now: () => number): Promise<string> {
	const enrollment = await mintEnrollment(fetchFn, webPort);
	return enrollmentText(await loadQrcode(), enrollment, now());
}

/** `zigmini pair` draws the enrollment QR; `zigmini pair --apk` draws the APK download QR instead. */
export async function pairCommand(deps: PairDeps, apk = false): Promise<number> {
	try {
		deps.out(apk ? await apkQr(deps.fetch, deps.webPort, deps.now) : await enrollmentQr(deps.fetch, deps.webPort, deps.now));
		return 0;
	} catch (error) {
		deps.err(`${apk ? apkFailureLine(error) : pairFailureLine(error)}\n`);
		return 1;
	}
}
