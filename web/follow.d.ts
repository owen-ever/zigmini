export interface Follow {
	pinned: boolean;
	unread: boolean;
	readonly moveTo: (top: number) => void;
	readonly shift: (height: number) => void;
}
export function createFollow(list: HTMLElement, slack: number): Follow;
