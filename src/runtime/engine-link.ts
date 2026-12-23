import { existsSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { basename, join, win32 } from "node:path";
import { isWindows } from "./platform.ts";

/**
 * Improvement 700: `omo/current`, the one engine folder the gateway runs. On a Mac it is a relative symbolic link, switched
 * by a rename so it is never missing. A symbolic link on Windows needs administrator rights or developer mode, so there it
 * is a junction: its target is an absolute folder, and a junction cannot be renamed over another one, so it is removed and
 * made again.
 */

/** The link's value as callers compare it: raw on a Mac; on Windows the last part of the junction's absolute target (which may carry a \\?\ prefix). */
export function engineLinkName(raw: string, platform: string = process.platform): string {
	return isWindows(platform) ? win32.basename(raw) : raw;
}

/** What omo/current points to, or null when it is missing or not a link. */
export function readEngineLink(current: string, platform: string = process.platform): string | null {
	try {
		return engineLinkName(readlinkSync(current), platform);
	} catch {
		return null;
	}
}

/** The engine folder a slot bridge pins, or null without an engine. A Mac follows the link to its real folder. */
export function engineFolderName(current: string, platform: string = process.platform): string | null {
	if (isWindows(platform)) return readEngineLink(current, platform);
	return existsSync(current) ? basename(realpathSync(current)) : null;
}

export interface JunctionIo {
	readonly read: (path: string) => string;
	readonly link: (target: string, path: string) => void;
	/** Removes the junction itself, never the folder it points to. */
	readonly unlink: (path: string) => void;
}

const JUNCTION_IO: JunctionIo = { read: readlinkSync, link: (target, path) => symlinkSync(target, path, "junction"), unlink: unlinkSync };

/**
 * Windows: points the junction `current` at the folder `target` (a name in its folder). The link is missing between the
 * removal and the new junction, so a failed creation puts the old one back. A `current` that is no link is left alone.
 */
export function switchJunction(current: string, target: string, io: JunctionIo = JUNCTION_IO): void {
	const folder = win32.dirname(current);
	let previous: string | null = null;
	try {
		previous = win32.basename(io.read(current));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	if (previous !== null) io.unlink(current);
	try {
		io.link(win32.resolve(folder, target), current);
	} catch (error) {
		if (previous !== null) io.link(win32.join(folder, previous), current);
		throw error;
	}
}

/** Points omo/current at `target`. On a Mac a temp link and a rename, so the link is never missing. */
export function setEngineLink(current: string, target: string, platform: string = process.platform): void {
	if (isWindows(platform)) return switchJunction(current, target);
	const temp = join(current, "..", `.current-${crypto.randomUUID()}`);
	try {
		symlinkSync(target, temp);
		renameSync(temp, current);
	} finally {
		rmSync(temp, { force: true });
	}
}
