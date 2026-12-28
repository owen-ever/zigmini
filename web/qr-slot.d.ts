import type { QRCodeFactory } from "./vendor/qrcode.js";

export const QR_MARGIN: number;

/** What the token request answered: `text` is what the QR code carries. */
export interface QrMade { readonly text: string; readonly expiresAt: number }
/**
 * "unset": nobody chose how the phone connects yet (its line is `qrSlot.unset`). "used": a phone has enrolled with the QR code.
 * "denied" and "ended": how the request of a phone ended on this computer (web/enroll.js).
 */
export type QrStatus = "unset" | "idle" | "loading" | "ready" | "expired" | "used" | "denied" | "ended" | "error";
export interface QrState<M extends QrMade> {
	readonly status: QrStatus;
	readonly error: string;
	/** The token of the shown QR code; null whenever no QR code shows. */
	readonly made: M | null;
	readonly svg: string | null;
	readonly left: number;
}
export interface RequestSpec { readonly path: string; readonly init: { method: string; headers?: Record<string, string>; body?: string; cache?: string } }
export interface FetchResponseLike { readonly status: number; json(): Promise<unknown> }
export interface QrDeps {
	readonly fetch: (path: string, init: RequestSpec["init"]) => Promise<FetchResponseLike>;
	readonly now: () => number;
	readonly qrcode: QRCodeFactory | undefined;
	readonly setInterval: (fn: () => void, ms: number) => unknown;
	readonly clearInterval: (timer: unknown) => void;
}
export interface QrArea<M extends QrMade> {
	readonly request: () => RequestSpec;
	readonly parse: (body: unknown) => M | null;
	readonly paint: () => void;
}
export interface QrSlot<M extends QrMade> {
	state(): QrState<M>;
	create(): Promise<void>;
	/** Null while no way to connect is chosen, undefined while the address is not known. */
	setAddress(address: string | null | undefined): void;
	/** Takes the QR code away and says why. */
	drop(status: QrStatus): void;
	start(): void;
	stop(): void;
}

export function secondsLeft(expiresAt: number, now: number): number;
export function formatLeft(seconds: number): string;
export function qrSvg(qrcode: QRCodeFactory, text: string): string;
export function createQrSlot<M extends QrMade>(area: QrArea<M>, deps: QrDeps): QrSlot<M>;
