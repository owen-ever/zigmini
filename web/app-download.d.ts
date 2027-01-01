import type { QrDeps, QrMade, QrState, RequestSpec } from "./qr-slot.js";

export const DOWNLOAD_LINK_PATH: string;
export const PAGE_LINK: RegExp;
export const RELEASE_LINK: RegExp;

export interface DownloadLink extends QrMade { readonly versionName: string }
export interface DownloadViewModel {
	readonly qr: boolean;
	readonly version: string | null;
	readonly countdown: string | null;
	readonly renew: boolean;
	readonly error: boolean;
	/** Whether the steps of the installation stand under the QR code (web/install-steps.js). */
	readonly steps: boolean;
	readonly message: string;
}
export interface AppDownloadDeps extends QrDeps {
	readonly render: (view: DownloadViewModel, svg: string | null) => void;
}
export interface AppDownloadController {
	/** The settings were opened: draws what is there and makes nothing. */
	start(): void;
	stop(): void;
	/** The Create button. */
	renew(): Promise<void>;
	setAddress(address: string | null | undefined): void;
	paint(): void;
	view(): DownloadViewModel;
}

export function parseDownloadLink(body: unknown): DownloadLink | null;
export function errorLine(error: string): string;
export function stepsShown(before: boolean, state: Pick<QrState<DownloadLink>, "status" | "error">): boolean;
export function downloadView(state: QrState<DownloadLink>, steps?: boolean): DownloadViewModel;
export function linkRequest(): RequestSpec;
export function createAppDownload(deps: AppDownloadDeps): AppDownloadController;
