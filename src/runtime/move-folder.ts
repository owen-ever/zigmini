import { renameSync } from "node:fs";
import { isWindows } from "./platform.ts";

const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);
export const MOVE_RETRY_MS = 10_000;
export interface FolderIo { readonly rename: (from: string, to: string) => void; readonly sleep: (ms: number) => void; readonly now: () => number }
const FOLDER_IO: FolderIo = { rename: (from, to) => renameSync(from, to), sleep: Bun.sleepSync, now: Date.now };

/** Renames a finished folder into place. On Windows a virus scanner can hold a file of a fresh folder for a moment, so a busy rename is tried again for a bounded time. */
export function moveFolder(from: string, to: string, io: FolderIo = FOLDER_IO, platform: string = process.platform, limitMs = MOVE_RETRY_MS): void {
	if (!isWindows(platform)) return io.rename(from, to);
	const deadline = io.now() + limitMs;
	for (let wait = 50; ; wait = Math.min(wait * 2, 1000)) {
		try {
			return io.rename(from, to);
		} catch (error) {
			if (!BUSY.has((error as NodeJS.ErrnoException).code ?? "") || io.now() + wait > deadline) throw error;
			io.sleep(wait);
		}
	}
}
