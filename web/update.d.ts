export const UPDATE_STATUS_PATH: string;
export const UPDATE_CHECK_PATH: string;
export const UPDATE_PATH: string;
export const UPDATE_CONSENT_PATH: string;
export const UPDATE_STATE_PATH: string;
export const NOT_CHECKED_LINE: string;
export const UP_TO_DATE_LINE: string;
export const CHECKOUT_LINE: string;
export const RESTART_NOTICE: string;

export interface VersionNotice {
	readonly current: string;
	readonly latest: string;
	readonly updatable: boolean;
	readonly changelogUrl: string | null;
}
export interface UpdateView {
	readonly current: string;
	readonly latest: string;
	readonly note: string | null;
	readonly changelogUrl: string | null;
	/** The last lookup's failure under a known version line; null when it worked or the latest line already says so. */
	readonly error: string | null;
	/** The restart notice, shown only with the update button. */
	readonly warning: string | null;
}

export function parseNotice(data: unknown): VersionNotice | null;
export function noticeLine(notice: VersionNotice | null): string | null;
export function updateView(status: unknown): UpdateView;
export function checkFailedLine(status: number): string;

export type UpdateStep =
	| { readonly kind: "started"; readonly id: string; readonly line: string }
	| { readonly kind: "consent"; readonly message: string; readonly text: string; readonly accept: { readonly noticeVersion: number } | { readonly licenseSha256: string } }
	| { readonly kind: "schema"; readonly message: string; readonly lines: readonly string[] }
	| { readonly kind: "busy"; readonly message: string }
	| { readonly kind: "questions"; readonly message: string }
	| { readonly kind: "error"; readonly message: string };

export function questionGate(counters: { readonly pending: number; readonly needsReview: number } | null | undefined): string | null;
export function canUpdate(status: unknown): boolean;
export function updateStep(status: number, body: unknown): UpdateStep;
export function createUpdateNews(show: (line: string | null) => void): {
	tell(line: string | null): void;
	read(ask: () => Promise<string | null>): Promise<void>;
};
export function resultLine(result: unknown): string | null;
export function progressLine(data: unknown, loadedVersion?: string | null): string | null;
