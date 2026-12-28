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

export interface EnrollMade extends QrMade {
	/** The id by which the gateway names this token in the request of the phone that scans it; null from a gateway without requests. */
	readonly enrollmentId: string | null;
}
/** Contract 6: a phone that scanned a QR code and waits to be allowed on this computer. */
export interface RequestView {
	readonly id: string;
	readonly name: string;
	readonly model: string;
	/** The number the phone shows too. */
	readonly code: string;
	readonly left: string;
	/** Allowed here; the phone has not collected its registration yet. */
	readonly allowed: boolean;
	/** An answer is on its way: both buttons are off. */
	readonly busy: boolean;
	/** The question, the wait after Allow, or why the last answer did not work. */
	readonly line: string;
	readonly error: boolean;
}
export interface EnrollViewModel {
	readonly qr: boolean;
	readonly countdown: string | null;
	readonly renew: boolean;
	readonly error: boolean;
	readonly message: string;
	/** Under a version 2 QR code: what an older app answers and what to do then. */
	readonly note: string | null;
	/** The phones that ask to connect; while there is one, the place shows them alone. */
	readonly requests: readonly RequestView[];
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
	/** A request (status "pending" or "accepted") also has its number, its end and the id of the token it was made with. */
	readonly code?: string;
	readonly expiresAt?: string;
	readonly enrollmentId?: string;
	readonly encrypted?: boolean;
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
	/** A fetch that carries the proof that this page runs on the computer itself; the gateway takes Allow and Deny from no other. */
	readonly ownerFetch: (path: string, init: RequestSpec["init"]) => Promise<FetchResponseLike>;
	/** Says a new request to a screen reader, once. */
	readonly announce: (text: string) => void;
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
	/** Allow or Deny. Resolves to the line of a request that was over already, else to null. */
	answer(id: string, action: "approve" | "deny"): Promise<string | null>;
	setDevices(list: unknown): void;
	paint(): void;
	view(): EnrollViewModel;
}

export function parseEnrollment(body: unknown): EnrollMade | null;
export function errorLine(error: string): string;
export function enrollView(state: QrState<QrMade>, copied: boolean | null, requests?: readonly RequestView[]): EnrollViewModel;
export function tokenRequest(): RequestSpec;
export function revokeRequest(id: string): RequestSpec;
export function answerRequest(id: string, action: "approve" | "deny"): RequestSpec;
export function openRequest(device: PublicDeviceLike): boolean;
export function requestView(device: PublicDeviceLike, now: number, busy?: boolean, refusal?: string | null): RequestView;
export function lastSeenLabel(iso: string | null | undefined, now: number): string;
export function deviceRows(devices: readonly PublicDeviceLike[], now: number): DeviceRow[];
export function reenrollNotice(rows: readonly DeviceRow[]): string | null;
export function createEnrollment(deps: EnrollmentDeps): EnrollmentController;
