export interface Follow {
	pinned: boolean;
	unread: boolean;
	readonly moveTo: (top: number) => void;
	readonly place: (top: number) => void;
	readonly toEnd: () => void;
	readonly shift: (height: number) => void;
}
export function createFollow(list: HTMLElement, slack: number): Follow;
