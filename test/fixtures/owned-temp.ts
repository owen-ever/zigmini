import { chmodSync, existsSync, lstatSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { insideFolder, isWindows, platformPath } from "../../src/runtime/platform.ts";

/**
 * Bug 450: removes a temp file or folder that a test made, inside the temp root where the test made it. Test copies
 * never go to the macOS Trash: one test:all run moved about 7.4 GiB and 320,000 files of engine clones and gateway homes
 * into the operator's Trash. Bug 384: Finder is never asked either.
 *
 * The path must be absolute, have no "..", not be a symlink, be owned by this user, and resolve strictly inside one of
 * the temp roots (the os temp folder or /private/tmp). A test may lock folders (0500); each folder in the tree gets u+rwx
 * back first so that its entries can be removed. Symlinks inside the tree are removed, never followed.
 * Improvement 700: on Windows the owner is not checked (every file has uid 0 and the user uid -1) and the only temp root is
 * the os temp folder; a path there may use either separator and ignores letter case.
 */
export interface OwnedTempOptions {
	/** Folders the path must sit in. Default the os temp folder and /private/tmp (bug 296); on Windows the os temp folder. */
	readonly tempRoots?: readonly string[];
	/** Owner uid the path must have. Default the uid of this process. Not checked on Windows. */
	readonly uid?: number;
}

function refusal(reason: string, path: string): Error {
	return new Error(`owned_temp_${reason}:${path}`);
}

function realRoots(roots: readonly string[]): string[] {
	return roots.filter((root) => existsSync(root)).map((root) => realpathSync(root));
}

function defaultRoots(platform: string): string[] {
	return isWindows(platform) ? [tmpdir()] : [tmpdir(), "/private/tmp"];
}

function strictlyInside(root: string, real: string, platform: string): boolean {
	if (!isWindows(platform)) return real.startsWith(`${root}/`);
	return insideFolder(root, real, platform) && platformPath(platform).relative(root, real) !== "";
}

function unlockFolders(dir: string): void {
	const mode = lstatSync(dir).mode;
	if ((mode & 0o700) !== 0o700) chmodSync(dir, (mode & 0o7777) | 0o700);
	for (const entry of readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory()) unlockFolders(join(dir, entry.name));
}

/**
 * Bug 450: environment for a test gateway child whose product cleanup must work. Its ZGW_TRASH_BIN moves each path into
 * `dir`, which must be inside the test's own temp root so that removing the root removes what the gateway trashed.
 */
export function testTrashEnv(dir: string): { readonly ZGW_TRASH_BIN: string; readonly ZGW_TEST_TRASH_DIR: string } {
	return { ZGW_TRASH_BIN: join(import.meta.dir, "test-trash.sh"), ZGW_TEST_TRASH_DIR: dir };
}

export function removeOwnedTemp(path: string, options: OwnedTempOptions = {}, platform: string = process.platform): void {
	if (!platformPath(platform).isAbsolute(path)) throw refusal("relative_path", path);
	if (path.split(isWindows(platform) ? /[\\/]/ : "/").includes("..")) throw refusal("dot_dot_path", path);
	const stat = lstatSync(path);
	if (stat.isSymbolicLink()) throw refusal("symlink", path);
	if (!isWindows(platform) && stat.uid !== (options.uid ?? userInfo().uid)) throw refusal("not_owner", path);
	const real = realpathSync(path);
	if (!realRoots(options.tempRoots ?? defaultRoots(platform)).some((root) => strictlyInside(root, real, platform))) throw refusal("outside_temp_roots", path);
	if (stat.isDirectory()) unlockFolders(real);
	rmSync(real, { recursive: true });
}

const atExit = new Map<string, OwnedTempOptions>();

/**
 * Todo 30: removes a temp folder whose modules this process imported (an engine clone) when the process exits, never earlier.
 * Bun keeps every loaded module for the life of the process and answers a later import of the same package (another engine
 * folder's `@earendil-works/pi-ai`) with the module already loaded, so that module's lazy imports still read this folder: T12's
 * generate_image failed with ENOENT in t05's removed clone. removeOwnedTemp's checks apply at exit; a folder gone by then (an
 * outer temp root removed first) is skipped.
 */
export function removeOwnedTempAtExit(path: string, options: OwnedTempOptions = {}): void {
	if (atExit.size === 0) {
		process.on("exit", () => {
			for (const [dir, own] of atExit) if (existsSync(dir)) removeOwnedTemp(dir, own);
		});
	}
	atExit.set(path, options);
}
