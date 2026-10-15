import type { QRCodeFactory } from "./vendor/qrcode.js";

export const DOWNLOAD_LINK_PATH: string;
export const APK_LINK: RegExp;
export const QR_MARGIN: number;
export const INSTALL_HINT: string;
export const LOADING_LINE: string;
export const EXPIRED_LINE: string;
export const ERROR_LINES: Readonly<Record<string, string>>;

export interface DownloadLink { readonly url: string; readonly expiresAt: number; readonly versionName: string }
export type DownloadStatus = "idle" | "loading" | "ready" | "error";
export interface DownloadState { readonly status: DownloadStatus; readonly error: string; readonly link: DownloadLink | null }
export interface DownloadViewModel {
	readonly qr: boolean;
	readonly version: string | null;
	readonly countdown: string | null;
	readonly renew: boolean;
	readonly expired: boolean;
	readonly error: boolean;
	readonly message: string;
}
export interface RequestSpec { readonly path: string; readonly init: { method: string } }
export interface FetchResponseLike { readonly status: number; json(): Promise<unknown> }
export interface AppDownloadDeps {
	readonly fetch: (path: string, init: RequestSpec["init"]) => Promise<FetchResponseLike>;
	readonly now: () => number;
	readonly qrcode: QRCodeFactory | undefined;
	readonly setInterval: (fn: () => void, ms: number) => unknown;
	readonly clearInterval: (timer: unknown) => void;
	readonly render: (view: DownloadViewModel, svg: string | null) => void;
}
export interface AppDownloadController {
	start(): Promise<void>;
	stop(): void;
	renew(): Promise<void>;
	paint(): void;
	view(): DownloadViewModel;
}

export function parseDownloadLink(body: unknown): DownloadLink | null;
export function secondsLeft(expiresAt: number, now: number): number;
export function formatLeft(seconds: number): string;
export function errorLine(error: string): string;
export function downloadView(state: DownloadState, now: number): DownloadViewModel;
export function downloadQrSvg(qrcode: QRCodeFactory, url: string): string;
export function linkRequest(): RequestSpec;
export function createAppDownload(deps: AppDownloadDeps): AppDownloadController;
