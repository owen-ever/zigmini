type SelectionLike = Pick<Selection, "isCollapsed" | "rangeCount" | "toString"> & {
	getRangeAt(index: number): { readonly commonAncestorContainer: Node };
};

export function autoCopyText(selection: SelectionLike | null, container: Pick<Node, "contains"> | null, active: Element | null): string | null;
export function copySelectionText(
	text: string,
	io: { clipboard?: Pick<Clipboard, "writeText"> | undefined; execCopy: () => boolean },
): Promise<boolean>;
export function setupAutoCopy(messages: HTMLElement): (ok: boolean) => void;
