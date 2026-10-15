export const UPDATE_STATUS_PATH: string;
export const NOT_CHECKED_LINE: string;
export const UP_TO_DATE_LINE: string;
export const CHECKOUT_LINE: string;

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
}

export function parseNotice(data: unknown): VersionNotice | null;
export function noticeLine(notice: VersionNotice | null): string | null;
export function updateView(status: unknown): UpdateView;
