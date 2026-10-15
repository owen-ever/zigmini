import type { QRCodeFactory } from "../../web/vendor/qrcode.js";

/**
 * `zigmini pair` and the last step of `zigmini setup` (plan Todo 15): the phone enrollment QR drawn in the terminal with
 * the same vendored qrcode-generator the web settings use. The token stays inside the QR; no text here carries it.
 * The vendored library is loaded on demand so that `src/` keeps importing without `web/` (the mutation runs copy only `src/`).
 */

export const PAIR_CREATED_BY = "cli";
export const QR_MARGIN = 2;
export const PAIR_ERRORS = {
	gateway_down: "게이트웨이에 연결하지 못했습니다. `zigmini start`로 시작한 뒤 다시 하세요.",
	access_url_unknown: "접속 주소를 알 수 없습니다. 맥이 Wi-Fi에 연결되어 있는지 확인하세요.",
	bad_response: "게이트웨이가 알 수 없는 응답을 보냈습니다.",
} as const;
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

export function pairFailureLine(error: unknown): string {
	const reason = error instanceof PairError ? error.reason : error instanceof Error ? error.message : String(error);
	const known = (PAIR_ERRORS as Record<string, string>)[reason];
	return `폰 등록 QR을 만들지 못했습니다: ${known ?? `게이트웨이 응답 ${reason}`}`;
}

async function loadQrcode(): Promise<QRCodeFactory> {
	return (await import("../../web/vendor/qrcode.js")).default;
}

/** The QR text for setup's last step and `zigmini pair`; throws PairError when the gateway cannot give a token. */
export async function enrollmentQr(fetchFn: FetchLike, webPort: number, now: () => number): Promise<string> {
	const enrollment = await mintEnrollment(fetchFn, webPort);
	return enrollmentText(await loadQrcode(), enrollment, now());
}

export async function pairCommand(deps: PairDeps): Promise<number> {
	try {
		deps.out(await enrollmentQr(deps.fetch, deps.webPort, deps.now));
		return 0;
	} catch (error) {
		deps.err(`${pairFailureLine(error)}\n`);
		return 1;
	}
}
