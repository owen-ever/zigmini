import { existsSync, rmSync } from "node:fs";
import { isAbsolute, sep } from "node:path";
import { unsupportedFeature } from "../runtime/platform.ts";
import { say } from "../server-text.ts";

/**
 * Housekeeping removes files and folders by moving them to the macOS Trash (installation rule "삭제는 휴지통").
 * Order: test-only `ZGW_TRASH_BIN` (never set in production) -> `/usr/bin/trash` -> Finder through osascript. The path is
 * always one argv entry, never part of a shell or AppleScript string. With neither command (the checkout container) only a
 * `db-backup` is deleted for good, reported as method "deleted", why "no_macos_trash"; anything else fails and stays.
 */

export const TRASH_BIN = "/usr/bin/trash";
export const OSASCRIPT_BIN = "/usr/bin/osascript";
const FINDER_DELETE = ["on run argv", "tell application \"Finder\" to delete (POSIX file (item 1 of argv))", "end run"];

export interface TrashResult { readonly ok: boolean; readonly method: "trash" | "deleted"; readonly error?: string; readonly why?: string }
export type Trash = (path: string, collector: string) => Promise<TrashResult>;

export interface TrashTools {
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly exists: (bin: string) => boolean;
	readonly run: (argv: readonly string[]) => Promise<{ code: number; stderr: string }>;
}

export function systemTrashTools(): TrashTools {
	return {
		env: process.env,
		exists: existsSync,
		run: async (argv) => {
			const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "ignore", stderr: "pipe" });
			const stderr = await new Response(child.stderr).text();
			return { code: await child.exited, stderr: stderr.trim() };
		},
	};
}

function command(path: string, tools: TrashTools): string[] | null {
	const fake = tools.env.ZGW_TRASH_BIN;
	if (fake !== undefined && fake !== "") return [fake, path];
	if (tools.exists(TRASH_BIN)) return [TRASH_BIN, path];
	if (tools.exists(OSASCRIPT_BIN)) return [OSASCRIPT_BIN, ...FINDER_DELETE.flatMap((line) => ["-e", line]), path];
	return null;
}

export async function moveToTrash(path: string, collector = "", tools: TrashTools = systemTrashTools(), platform: string = process.platform): Promise<TrashResult> {
	// Improvement 700: no Recycle Bin mover yet. Before the db-backup fallback below, which would delete for good.
	const unsupported = unsupportedFeature("trash", platform);
	if (unsupported !== null) return { ok: false, method: "trash", error: say(unsupported) };
	if (!isAbsolute(path) || path.split(sep).includes("..")) return { ok: false, method: "trash", error: "path_rejected" };
	const argv = command(path, tools);
	if (argv === null) {
		if (collector !== "db-backup") return { ok: false, method: "trash", error: "no_macos_trash" };
		rmSync(path, { recursive: true });
		return { ok: true, method: "deleted", why: "no_macos_trash" };
	}
	try {
		const run = await tools.run(argv);
		if (run.code !== 0) return { ok: false, method: "trash", error: `trash_exit_${run.code}${run.stderr === "" ? "" : `: ${run.stderr}`}` };
	} catch (error) {
		return { ok: false, method: "trash", error: error instanceof Error ? error.message : String(error) };
	}
	return { ok: true, method: "trash" };
}
