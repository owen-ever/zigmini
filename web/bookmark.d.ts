export interface Bookmark {
	readonly offer: (row: HTMLElement, seq: number) => void;
	readonly receive: (seq: number | null) => void;
	readonly show: () => void;
}
export function createBookmark(page: {
	readonly list: HTMLElement;
	readonly jump: HTMLElement;
	readonly open: () => boolean;
	readonly save: (seq: number | null) => void;
	readonly seek: (seq: number) => void;
}): Bookmark;
