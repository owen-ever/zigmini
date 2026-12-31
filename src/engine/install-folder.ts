/**
 * The folders an install of the engine works in, next to the engines in omo/: `.<engine>-install-<pid>-<random>`, and the same name with
 * `-replaced` for a damaged engine that a repair has put aside. The install removes both. What a killed install leaves, and what Windows
 * did not let go, goes at the next start of the gateway or the next install (bug 998).
 */
import { closeSync, existsSync, mkdtempSync, openSync, readdirSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { isBusy } from "../runtime/file-busy.ts";
import { FOLDER_IO, MOVE_RETRY_MS, whileBusy } from "../runtime/move-folder.ts";
import { isWindows } from "../runtime/platform.ts";
import { pidAlive } from "../runtime/pid-alive.ts";

export const REPLACED = "-replaced";
/** Up to 4.1.0-beta the name had no pid. */
const LEFTOVER = /^\..+-install-(?:(\d+)-)?[^-]+(?:-replaced)?$/;

export function installFolder(omoDir: string, id: string): string {
	return mkdtempSync(join(omoDir, `.${id}-install-${process.pid}-`));
}

/**
 * Whether a program still runs from the folder. Windows lets nobody write to a program or library that runs, and would remove the files
 * around it. On a Mac a program keeps the files it runs, so there nothing holds a folder.
 */
export function programRuns(folder: string, platform: string = process.platform): boolean {
	if (!isWindows(platform)) return false;
	try {
		for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
			if (entry.isFile() && /\.(?:exe|dll|node)$/i.test(entry.name)) closeSync(openSync(join(entry.parentPath, entry.name), "r+"));
		}
		return false;
	} catch {
		// Or another install is removing the folder right now. Either way this one leaves it alone.
		return true;
	}
}

/** For a folder of this install that has done its work. */
export function removeInstallFolder(folder: string, platform: string = process.platform, limitMs = MOVE_RETRY_MS): void {
	try {
		whileBusy(() => rmSync(folder, { recursive: true }), FOLDER_IO, platform, limitMs);
	} catch {
		// The result of the install stands. removeLeftovers comes back for the folder, and the gateway writes the cause into its log.
	}
}

/** For the folders that ended installs left. The folder of an install that still runs stays, and so does one a program runs from. */
export async function removeLeftovers(omoDir: string, alive: (pid: number) => boolean = pidAlive, platform: string = process.platform): Promise<void> {
	if (!existsSync(omoDir)) return;
	for (const name of readdirSync(omoDir)) {
		const found = LEFTOVER.exec(name);
		if (found === null || (found[1] !== undefined && alive(Number(found[1])))) continue;
		const folder = join(omoDir, name);
		if (programRuns(folder, platform)) continue;
		await rm(folder, { recursive: true, force: true }).catch((error: unknown) => {
			// Windows says "not empty" when a file that was removed is still open somewhere. That and a file in use end by themselves.
			if (!isBusy(error, platform) && !(isWindows(platform) && (error as NodeJS.ErrnoException).code === "ENOTEMPTY")) throw error;
		});
	}
}
