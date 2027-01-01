import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Env } from "../runtime/paths.ts";
import { isWindows, platformPath } from "../runtime/platform.ts";
import { powershellCommand } from "../runtime/windows-process.ts";
import type { LaunchdContext, LaunchdDeps } from "./launchd.ts";
import { message, resolveLanguage } from "./messages.ts";

/**
 * Improvement 1029: "Zigmini" on the desktop opens the web page, because a person who is no developer does not keep an address in mind.
 * Only the setup page makes it, once: an update or a later start never puts a file on anybody's desktop, and a shortcut that the person has
 * deleted does not come back. <home>/desktop-shortcut holds its path, by which `zigmini stop --uninstall` takes it away again.
 */
const RECORD = "desktop-shortcut";
/** Another folder in the place of the desktop. Windows gives the real one whatever USERPROFILE says, so a test install has to name its own. */
export const DESKTOP_VARIABLE = "ZIGMINI_DESKTOP_DIR";

export interface ShortcutIo {
	readonly exists: (path: string) => boolean;
	readonly readText: (path: string) => string | null;
	readonly writeText: (path: string, text: string) => void;
	readonly remove: (path: string) => void;
}

const SYSTEM: ShortcutIo = {
	exists: existsSync,
	readText: (path) => existsSync(path) ? readFileSync(path, "utf8") : null,
	writeText: (path, text) => writeFileSync(path, text),
	remove: (path) => rmSync(path, { force: true }),
};

/** An Internet shortcut of the system: a click starts the browser and nothing of ours. */
export function shortcutFile(url: string, platform: string = process.platform): { readonly name: string; readonly text: string } {
	if (isWindows(platform)) return { name: "Zigmini.url", text: `[InternetShortcut]\r\nURL=${url}\r\n` };
	return { name: "Zigmini.webloc", text: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>URL</key><string>${url}</string></dict></plist>
` };
}

/** As Base64, because the output of PowerShell would garble a folder name in Korean letters. OneDrive can have moved the folder. */
const DESKTOP_SCRIPT = "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Environment]::GetFolderPath('DesktopDirectory')))";

export async function desktopFolder(env: Env, userHome: string, run: (command: readonly string[]) => Promise<{ readonly stdout: string }>, platform: string = process.platform): Promise<string> {
	if (env[DESKTOP_VARIABLE]) return env[DESKTOP_VARIABLE];
	return isWindows(platform) ? Buffer.from((await run(powershellCommand(DESKTOP_SCRIPT))).stdout.trim(), "base64").toString("utf8") : join(userHome, "Desktop");
}

/** The path of the new shortcut, or null when none is made: an earlier setup has made one, there is no desktop, or the name is taken. */
export async function addShortcut(home: string, url: string, desktop: () => Promise<string>, platform: string = process.platform, io: ShortcutIo = SYSTEM): Promise<string | null> {
	const record = join(home, RECORD);
	if (io.exists(record)) return null;
	const folder = await desktop();
	if (folder === "" || !io.exists(folder)) return null;
	const { name, text } = shortcutFile(url, platform);
	const file = platformPath(platform).join(folder, name);
	if (io.exists(file)) return null;
	io.writeText(file, text);
	io.writeText(record, `${file}\n`);
	return file;
}

/** Whether there was one to remove. Its content is not read: on a Mac that could make the system ask for access to the desktop. */
export function removeShortcut(home: string, io: Pick<ShortcutIo, "readText" | "remove"> = SYSTEM): boolean {
	const record = join(home, RECORD);
	const file = io.readText(record)?.trim();
	if (file === undefined) return false;
	if (file !== "") io.remove(file);
	io.remove(record);
	return file !== "";
}

/**
 * For `zigmini stop --uninstall` on both systems. What the desktop does not let go stays, and is told. It stands here and not in launchd.ts:
 * an older version that is being updated still has its launchd.ts in memory, and src/supervisor/commands.ts would not load on top of that one.
 */
export function shortcutAway(deps: Pick<LaunchdDeps, "readText" | "remove" | "out" | "err">, ctx: LaunchdContext): void {
	const lang = resolveLanguage(ctx.paths.home, ctx.env, deps.readText);
	try {
		if (removeShortcut(ctx.paths.home, deps)) deps.out(message(lang, "shortcutRemoved"));
	} catch (error) {
		deps.err(`${error instanceof Error ? error.message : String(error)}\n`);
	}
}
