import { isWindows } from "./platform.ts";

const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);

/**
 * Whether Windows refused a step because a program has a file of it open. The same codes on a Mac are missing rights.
 * It is not in move-folder.ts because of src/engine/install-folder.ts: a gateway of 4.0.1-beta or older loads that file late, through
 * src/cli/setup.ts, which can be after an update has replaced the package, and the move-folder.ts in its memory is without this name (bug 970).
 */
export function isBusy(error: unknown, platform: string = process.platform): boolean {
	return isWindows(platform) && BUSY.has((error as NodeJS.ErrnoException).code ?? "");
}
