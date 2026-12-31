import { renameSync } from "node:fs";
import { isWindows } from "./platform.ts";

const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);
export const MOVE_RETRY_MS = 10_000;
export interface FolderIo { readonly rename: (from: string, to: string) => void; readonly sleep: (ms: number) => void; readonly now: () => number }
export const FOLDER_IO: FolderIo = { rename: (from, to) => renameSync(from, to), sleep: Bun.sleepSync, now: Date.now };

/** Whether Windows refused a step because a program has a file of it open. The same codes on a Mac are missing rights. */
export function isBusy(error: unknown, platform: string = process.platform): boolean {
	return isWindows(platform) && BUSY.has((error as NodeJS.ErrnoException).code ?? "");
}

/** Runs a step on files. On Windows a step that another program's open file refuses is tried again for a bounded time; a Mac runs it once. */
export function whileBusy(step: () => void, io: Pick<FolderIo, "sleep" | "now">, platform: string, limitMs: number): void {
	if (!isWindows(platform)) return step();
	const deadline = io.now() + limitMs;
	for (let wait = 50; ; wait = Math.min(wait * 2, 1000)) {
		try {
			return step();
		} catch (error) {
			if (!isBusy(error, platform) || io.now() + wait > deadline) throw error;
			io.sleep(wait);
		}
	}
}

/** Renames a finished folder into place. On Windows a virus scanner can hold a file of a fresh folder for a moment. */
export function moveFolder(from: string, to: string, io: FolderIo = FOLDER_IO, platform: string = process.platform, limitMs = MOVE_RETRY_MS): void {
	whileBusy(() => { io.rename(from, to); }, io, platform, limitMs);
}
