import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type * as OwnedTrash from "../fixtures/owned-trash.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 384 guards for test/fixtures/owned-trash.ts. Every guard works in its own sandbox under the os temp folder with a
// fake home, so the real ~/.Trash is never touched and Finder is never called.

export const REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/owned-trash.ts", anchor: "function realRoots(" },
	{ file: "test/fixtures/owned-trash.ts", anchor: "function nameTaken(" },
	{ file: "test/fixtures/owned-trash.ts", anchor: "export function moveOwnedTempToTrash(" },
];
export const COPY = ["test/fixtures/owned-trash.ts"] as const;

type Box = { readonly temp: string; readonly trash: string; readonly folder: (name?: string) => string };

function restoreWrite(path: string): void {
	const stat = lstatSync(path);
	if (stat.isSymbolicLink()) return;
	if (stat.isDirectory()) {
		chmodSync(path, 0o700);
		for (const name of readdirSync(path)) restoreWrite(join(path, name));
	} else chmodSync(path, 0o600);
}

async function inBox(run: (box: Box) => void | Promise<void>): Promise<void> {
	const base = realpathSync(mkdtempSync(join(tmpdir(), "zgw-owned-trash-guard-")));
	try {
		const temp = join(base, "tmp");
		const trash = join(base, "home", ".Trash");
		mkdirSync(temp);
		mkdirSync(trash, { recursive: true });
		await run({ temp, trash, folder: (name = "zgw-case-") => mkdtempSync(join(temp, name)) });
	} finally {
		restoreWrite(base);
		rmSync(base, { recursive: true });
	}
}

export const load = async (_src: string, root: string): Promise<typeof OwnedTrash> =>
	await import(join(root, "test/fixtures/owned-trash.ts")) as typeof OwnedTrash;

export const GUARDS: readonly Guard<typeof OwnedTrash>[] = [
	{
		name: "a folder holding a 0400 file and a 0500 folder moves into the fake Trash without Finder, contents unchanged",
		run: (m) => inBox(({ temp, trash, folder }) => {
			const root = folder();
			mkdirSync(join(root, "locked"));
			writeFileSync(join(root, "locked", "output.txt"), "kept\n");
			chmodSync(join(root, "locked", "output.txt"), 0o400);
			chmodSync(join(root, "locked"), 0o500);
			const target = m.moveOwnedTempToTrash(root, { trashDir: trash, tempRoots: [temp] });
			strictEqual(existsSync(root), false);
			strictEqual(dirname(target), trash);
			ok(basename(target).startsWith(`${basename(root)}-`), target);
			strictEqual(lstatSync(join(target, "locked")).mode & 0o777, 0o500);
			strictEqual(lstatSync(join(target, "locked", "output.txt")).mode & 0o777, 0o400);
			strictEqual(readFileSync(join(target, "locked", "output.txt"), "utf8"), "kept\n");
		}),
	},
	{
		name: "a 0500 root gets u+w back on itself only and then moves",
		run: (m) => inBox(({ temp, trash, folder }) => {
			const root = folder();
			mkdirSync(join(root, "inner"));
			chmodSync(join(root, "inner"), 0o500);
			chmodSync(root, 0o500);
			const target = m.moveOwnedTempToTrash(root, { trashDir: trash, tempRoots: [temp], suffix: "fixed" });
			strictEqual(target, join(trash, `${basename(root)}-fixed`));
			strictEqual(existsSync(root), false);
			strictEqual(lstatSync(target).mode & 0o777, 0o700);
			strictEqual(lstatSync(join(target, "inner")).mode & 0o777, 0o500);
		}),
	},
	{
		name: "a symlink root is refused and its target stays",
		run: (m) => inBox(({ temp, trash, folder }) => {
			const real = folder();
			const link = join(temp, "zgw-link");
			symlinkSync(real, link);
			throws(() => m.moveOwnedTempToTrash(link, { trashDir: trash, tempRoots: [temp] }), /^Error: owned_trash_symlink:/);
			ok(existsSync(real) && lstatSync(link).isSymbolicLink());
			deepStrictEqual(readdirSync(trash), []);
		}),
	},
	{
		name: "a path with .. and a relative path are refused",
		run: (m) => inBox(({ temp, trash, folder }) => {
			const first = folder(), second = folder();
			throws(() => m.moveOwnedTempToTrash(`${first}/../${basename(second)}`, { trashDir: trash, tempRoots: [temp] }),
				/^Error: owned_trash_dot_dot_path:/);
			throws(() => m.moveOwnedTempToTrash(basename(second), { trashDir: trash, tempRoots: [temp] }), /^Error: owned_trash_relative_path:/);
			ok(existsSync(first) && existsSync(second));
			deepStrictEqual(readdirSync(trash), []);
		}),
	},
	{
		name: "a taken Trash name is refused, also when it is a dangling symlink",
		run: (m) => inBox(({ temp, trash, folder }) => {
			const root = folder();
			mkdirSync(join(trash, `${basename(root)}-taken`));
			throws(() => m.moveOwnedTempToTrash(root, { trashDir: trash, tempRoots: [temp], suffix: "taken" }), /^Error: owned_trash_name_taken:/);
			deepStrictEqual(readdirSync(join(trash, `${basename(root)}-taken`)), []);
			symlinkSync(join(temp, "missing"), join(trash, `${basename(root)}-dangling`));
			throws(() => m.moveOwnedTempToTrash(root, { trashDir: trash, tempRoots: [temp], suffix: "dangling" }), /^Error: owned_trash_name_taken:/);
			ok(existsSync(root));
		}),
	},
	{
		name: "folders outside the temp roots, without the zgw- name, of another owner or not a folder are refused",
		run: (m) => inBox(({ temp, trash, folder }) => {
			const other = join(dirname(temp), "elsewhere");
			mkdirSync(other);
			const outside = mkdtempSync(join(other, "zgw-case-"));
			throws(() => m.moveOwnedTempToTrash(outside, { trashDir: trash, tempRoots: [temp] }), /^Error: owned_trash_outside_temp_roots:/);
			const named = folder("plain-");
			throws(() => m.moveOwnedTempToTrash(named, { trashDir: trash, tempRoots: [temp] }), /^Error: owned_trash_not_test_name:/);
			const owned = folder();
			throws(() => m.moveOwnedTempToTrash(owned, { trashDir: trash, tempRoots: [temp], uid: process.getuid!() + 1 }), /^Error: owned_trash_not_owner:/);
			const file = join(temp, "zgw-file");
			writeFileSync(file, "x");
			throws(() => m.moveOwnedTempToTrash(file, { trashDir: trash, tempRoots: [temp] }), /^Error: owned_trash_not_directory:/);
			ok([outside, named, owned, file].every((path) => existsSync(path)));
			deepStrictEqual(readdirSync(trash), []);
		}),
	},
	{
		name: "a Trash that is a symlink or a file is refused",
		run: (m) => inBox(({ temp, trash, folder }) => {
			const root = folder();
			const linked = join(temp, "trash-link");
			symlinkSync(trash, linked);
			throws(() => m.moveOwnedTempToTrash(root, { trashDir: linked, tempRoots: [temp] }), /^Error: owned_trash_trash_not_directory:/);
			const file = join(temp, "trash-file");
			writeFileSync(file, "x");
			throws(() => m.moveOwnedTempToTrash(root, { trashDir: file, tempRoots: [temp] }), /^Error: owned_trash_trash_not_directory:/);
			ok(existsSync(root));
			deepStrictEqual(readdirSync(trash), []);
		}),
	},
	{
		name: "by default a folder right below /private/tmp or the os temp folder is accepted (bug 296)",
		run: (m) => inBox(({ trash }) => {
			const inTmp = realpathSync(mkdtempSync(join("/private/tmp", "zgw-owned-trash-296-")));
			try {
				const target = m.moveOwnedTempToTrash(inTmp, { trashDir: trash });
				strictEqual(existsSync(inTmp), false);
				strictEqual(dirname(target), trash);
			} finally {
				if (existsSync(inTmp)) rmSync(inTmp, { recursive: true });
			}
			const inOsTemp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-owned-trash-os-")));
			try {
				strictEqual(dirname(m.moveOwnedTempToTrash(inOsTemp, { trashDir: trash })), trash);
			} finally {
				if (existsSync(inOsTemp)) rmSync(inOsTemp, { recursive: true });
			}
		}),
	},
];
