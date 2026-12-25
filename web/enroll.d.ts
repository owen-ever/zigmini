import type { QrDeps, QrMade, QrState, RequestSpec } from "./qr-slot.js";

export const ENROLL_TOKENS_PATH: string;
export const DEVICES_PATH: string;
export const PAYLOAD_PREFIX: string;
export const REVOKE_ARM_MS: number;
export const REVOKE_LABEL: string;
export const REVOKE_ARMED_LABEL: string;
export const NO_DEVICES_LINE: string;
export const NO_CONTACT_LINE: string;
export const ERROR_LINES: Readonly<Record<string, string>>;
export const DEVICE_STATUS: Readonly<Record<string, string>>;

export interface EnrollViewModel {
	readonly qr: boolean;
	readonly countdown: string | null;
	readonly renew: boolean;
	readonly error: boolean;
	readonly message: string;
	/** Under a version 2 QR code: what an older app answers and what to do then. */
	readonly note: string | null;
}
export interface PublicDeviceLike {
	readonly id: string;
	readonly name: string;
	readonly status: string;
	readonly createdAt: string;
	readonly lastSeen: string | null;
	readonly model: string | null;
	/** True for a phone enrolled before the encrypted connection, while Home Wi-Fi only is the method. */
	readonly reenroll?: boolean;
}
export interface DeviceRow {
	readonly id: string;
	readonly name: string;
	readonly model: string;
	readonly lastSeen: string;
	readonly status: string;
	readonly approved: boolean;
	/** The line that says the phone has to enroll again and why; null for every other phone. */
	readonly reenroll: string | null;
}
export interface FetchResponseLike { readonly ok: boolean; readonly status: number; json(): Promise<unknown> }
export interface EnrollmentDeps extends QrDeps {
	/** Writes to the clipboard; false when the browser refused. */
	readonly copy: (text: string) => Promise<boolean>;
	readonly fetch: (path: string, init: RequestSpec["init"]) => Promise<FetchResponseLike>;
	readonly render: (view: EnrollViewModel, svg: string | null, rows: readonly DeviceRow[], armedId: string | null) => void;
}
export interface EnrollmentController {
	/** The settings were opened: draws what is there, makes no token and reads the devices. */
	start(): Promise<void>;
	stop(): void;
	/** The Create button. */
	renew(): Promise<void>;
	/** The 등록 글 복사 button; nothing happens without a QR. */
	copy(): Promise<void>;
	setAddress(address: string | null | undefined): void;
	revoke(id: string): Promise<"armed" | "revoked">;
	setDevices(list: unknown): void;
	paint(): void;
	view(): EnrollViewModel;
}

export function parseEnrollment(body: unknown): QrMade | null;
export function errorLine(error: string): string;
export function enrollView(state: QrState<QrMade>, copied: boolean | null): EnrollViewModel;
export function tokenRequest(): RequestSpec;
export function revokeRequest(id: string): RequestSpec;
export function lastSeenLabel(iso: string | null | undefined, now: number): string;
export function deviceRows(devices: readonly PublicDeviceLike[], now: number): DeviceRow[];
export function reenrollNotice(rows: readonly DeviceRow[]): string | null;
export function createEnrollment(deps: EnrollmentDeps): EnrollmentController;
