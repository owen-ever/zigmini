import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { FOLDER_IO, type FolderIo, moveFolder, whileBusy } from "./move-folder.ts";

/** Shorter than a folder move: the caller is synchronous, so nothing else in the process runs meanwhile. */
export const REPLACE_RETRY_MS = 2000;

/**
 * Renames a finished temporary file over `to`. Windows refuses that while another program (a virus scanner, the search index)
 * has either file open, so there a busy rename is tried again for a bounded time and then throws the last error. A Mac renames once.
 */
export function replaceFile(from: string, to: string, platform: string = process.platform, io?: FolderIo): void {
	moveFolder(from, to, io, platform, REPLACE_RETRY_MS);
}

/** Shortens a file of lines that is over `maxBytes` to the lines `keep` returns, by way of `temp`. A line added meanwhile may be lost. */
export function capLines(file: string, temp: string, maxBytes: number, keep: (lines: readonly string[]) => readonly string[]): void {
	if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) <= maxBytes) return;
	const lines = readFileSync(file, "utf8").trimEnd().split("\n");
	writeFileSync(temp, keep(lines).map((text) => `${text}\n`).join(""));
	replaceFile(temp, file);
}

/** Removes a file, or nothing when it is gone, with the same patience as replaceFile. */
export function removeFile(file: string, platform: string = process.platform, io: Pick<FolderIo, "sleep" | "now"> = FOLDER_IO, remove = (path: string) => { rmSync(path, { force: true }); }): void {
	whileBusy(() => { remove(file); }, io, platform, REPLACE_RETRY_MS);
}
