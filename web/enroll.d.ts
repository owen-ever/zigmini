import type { QRCodeFactory } from "./vendor/qrcode.js";

export const ENROLL_TOKENS_PATH: string;
export const DEVICES_PATH: string;
export const PAYLOAD_PREFIX: string;
export const QR_MARGIN: number;
export const REVOKE_ARM_MS: number;
export const RENEW_LABEL: string;
export const REVOKE_LABEL: string;
export const REVOKE_ARMED_LABEL: string;
export const HINT_LINE: string;
export const LOADING_LINE: string;
export const EXPIRED_LINE: string;
export const NO_DEVICES_LINE: string;
export const NO_CONTACT_LINE: string;
export const ERROR_LINES: Readonly<Record<string, string>>;
export const DEVICE_STATUS: Readonly<Record<string, string>>;

export interface Enrollment { readonly payload: string; readonly expiresAt: number }
export type EnrollStatus = "idle" | "loading" | "ready" | "error";
export interface EnrollState { readonly status: EnrollStatus; readonly error: string; readonly enrollment: Enrollment | null }
export interface EnrollViewModel {
	readonly qr: boolean;
	readonly countdown: string | null;
	readonly renew: boolean;
	readonly expired: boolean;
	readonly error: boolean;
	readonly message: string;
}
export interface PublicDeviceLike {
	readonly id: string;
	readonly name: string;
	readonly status: string;
	readonly createdAt: string;
	readonly lastSeen: string | null;
	readonly model: string | null;
}
export interface DeviceRow {
	readonly id: string;
	readonly name: string;
	readonly model: string;
	readonly lastSeen: string;
	readonly status: string;
	readonly approved: boolean;
}
export interface RequestSpec { readonly path: string; readonly init: { method: string; headers?: Record<string, string>; body?: string; cache?: string } }
export interface FetchResponseLike { readonly ok: boolean; readonly status: number; json(): Promise<unknown> }
export interface EnrollmentDeps {
	readonly fetch: (path: string, init: RequestSpec["init"]) => Promise<FetchResponseLike>;
	readonly now: () => number;
	readonly qrcode: QRCodeFactory | undefined;
	readonly setInterval: (fn: () => void, ms: number) => unknown;
	readonly clearInterval: (timer: unknown) => void;
	readonly render: (view: EnrollViewModel, svg: string | null, rows: readonly DeviceRow[], armedId: string | null) => void;
}
export interface EnrollmentController {
	start(): Promise<void>;
	stop(): void;
	renew(): Promise<void>;
	revoke(id: string): Promise<"armed" | "revoked">;
	setDevices(list: unknown): void;
	paint(): void;
	view(): EnrollViewModel;
}

export function parseEnrollment(body: unknown): Enrollment | null;
export function secondsLeft(expiresAt: number, now: number): number;
export function formatLeft(seconds: number): string;
export function errorLine(error: string): string;
export function enrollView(state: EnrollState, now: number): EnrollViewModel;
export function enrollQrSvg(qrcode: QRCodeFactory, payload: string): string;
export function tokenRequest(): RequestSpec;
export function revokeRequest(id: string): RequestSpec;
export function lastSeenLabel(iso: string | null | undefined, now: number): string;
export function deviceRows(devices: readonly PublicDeviceLike[], now: number): DeviceRow[];
export function createEnrollment(deps: EnrollmentDeps): EnrollmentController;
