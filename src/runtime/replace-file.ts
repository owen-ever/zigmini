import { type FolderIo, moveFolder } from "./move-folder.ts";

/** Shorter than a folder move: the caller is synchronous, so nothing else in the process runs meanwhile. */
export const REPLACE_RETRY_MS = 2000;

/**
 * Renames a finished temporary file over `to`. Windows refuses that while another program (a virus scanner, the search index)
 * has either file open, so there a busy rename is tried again for a bounded time and then throws the last error. A Mac renames once.
 */
export function replaceFile(from: string, to: string, platform: string = process.platform, io?: FolderIo): void {
	moveFolder(from, to, io, platform, REPLACE_RETRY_MS);
}
