export function setupMemo(page: {
	uploadImage: (file: File) => Promise<string>;
	reportError: (message: string) => void;
	/** Puts the words on the clipboard; false when the browser refused. */
	copy: (text: string) => Promise<boolean>;
}): { receive(value: { readonly text?: string; readonly images?: readonly string[]; readonly width?: number; readonly height?: number; readonly clientId?: string | null }): void };
