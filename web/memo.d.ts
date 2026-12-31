export function setupMemo(page: {
	uploadImage: (file: File) => Promise<string>;
	reportError: (message: string) => void;
	/** Puts the words on the clipboard; false when the browser refused. */
	copy: (text: string) => Promise<boolean>;
}): {
	/** The data of `memo.updated`: the whole memo as the gateway has it now, and who saved it. */
	receive(value: {
		readonly text: string;
		readonly width: number | null;
		readonly height: number | null;
		readonly images: readonly string[];
		readonly updatedAt: string | null;
		readonly clientId: string | null;
	}): void;
};
