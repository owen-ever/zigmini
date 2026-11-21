import { chmodSync, existsSync, lstatSync, realpathSync, renameSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, dirname, isAbsolute, join, sep } from "node:path";

/**
 * Bug 384: moves a temp folder that a test made to the macOS Trash with one rename(2). It never asks Finder.
 * Finder AppleScript ("tell application Finder to delete") waited while Finder emptied the Trash, ran the queued move
 * minutes later after the test had given up, and then showed the operator a password prompt
 * (right com.apple.desktopservices.scripted). A rename shows nothing on the screen and finishes at once.
 *
 * The folder must be a real directory (not a symlink) owned by this user, with a name that starts with "zgw-", right
 * below one of the temp roots (the os temp folder or /private/tmp). The path must be absolute and have no "..". The
 * Trash name is "<name>-<suffix>" and must not exist yet. Renaming a directory into another folder needs write
 * permission on that directory itself, so only the folder itself gets u+w back; nothing inside it changes.
 */
export interface OwnedTrashOptions {
	/** Where the folder goes. Default ~/.Trash. Tests pass a folder inside an isolated fake home. */
	readonly trashDir?: string;
	/** Parents a folder may sit in. Default the os temp folder and /private/tmp (bug 296). */
	readonly tempRoots?: readonly string[];
	/** Name suffix in the Trash. Default a random UUID. */
	readonly suffix?: string;
	/** Owner uid the folder must have. Default the uid of this process. */
	readonly uid?: number;
}

function refusal(reason: string, path: string): Error {
	return new Error(`owned_trash_${reason}:${path}`);
}

function realRoots(roots: readonly string[]): string[] {
	return roots.filter((root) => existsSync(root)).map((root) => realpathSync(root));
}

function nameTaken(path: string): boolean {
	try {
		lstatSync(path);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}

export function moveOwnedTempToTrash(root: string, options: OwnedTrashOptions = {}): string {
	if (!isAbsolute(root)) throw refusal("relative_path", root);
	if (root.split(sep).includes("..")) throw refusal("dot_dot_path", root);
	const stat = lstatSync(root);
	if (stat.isSymbolicLink()) throw refusal("symlink", root);
	if (!stat.isDirectory()) throw refusal("not_directory", root);
	if (stat.uid !== (options.uid ?? userInfo().uid)) throw refusal("not_owner", root);
	const real = realpathSync(root);
	if (!basename(real).startsWith("zgw-")) throw refusal("not_test_name", root);
	if (!realRoots(options.tempRoots ?? [tmpdir(), "/private/tmp"]).includes(dirname(real))) throw refusal("outside_temp_roots", root);
	const trashDir = options.trashDir ?? join(homedir(), ".Trash");
	const trash = lstatSync(trashDir);
	if (trash.isSymbolicLink() || !trash.isDirectory()) throw refusal("trash_not_directory", trashDir);
	const target = join(trashDir, `${basename(real)}-${options.suffix ?? crypto.randomUUID()}`);
	if (nameTaken(target)) throw refusal("name_taken", target);
	if ((stat.mode & 0o200) === 0) chmodSync(real, (stat.mode & 0o7777) | 0o200);
	renameSync(real, target);
	return target;
}
