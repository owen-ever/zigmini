export function copySelectionText(
	text: string,
	io: { clipboard?: Pick<Clipboard, "writeText"> | undefined; execCopy: () => boolean },
): Promise<boolean>;
export function setupAutoCopy(): (ok: boolean) => void;
