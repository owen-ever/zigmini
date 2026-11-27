import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type * as OwnedTemp from "../fixtures/owned-temp.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 450 guards for test/fixtures/owned-temp.ts. Every guard works in its own sandbox under the os temp folder with a
// fake Trash folder that must stay empty, so a guard also sees when something lands in a Trash.

export const REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/owned-temp.ts", anchor: "function realRoots(" },
	{ file: "test/fixtures/owned-temp.ts", anchor: "function unlockFolders(" },
	{ file: "test/fixtures/owned-temp.ts", anchor: "export function removeOwnedTemp(" },
];
export const COPY = ["test/fixtures/owned-temp.ts"] as const;

type Box = { readonly base: string; readonly temp: string; readonly trash: string; readonly folder: (name?: string) => string };

function restoreWrite(path: string): void {
	const stat = lstatSync(path);
	if (stat.isSymbolicLink()) return;
	if (stat.isDirectory()) {
		chmodSync(path, 0o700);
		for (const name of readdirSync(path)) restoreWrite(join(path, name));
	} else chmodSync(path, 0o600);
}

async function inBox(run: (box: Box) => void | Promise<void>): Promise<void> {
	const base = realpathSync(mkdtempSync(join(tmpdir(), "zgw-owned-temp-guard-")));
	try {
		const temp = join(base, "tmp");
		const trash = join(base, "home", "fake-trash");
		mkdirSync(temp);
		mkdirSync(trash, { recursive: true });
		await run({ base, temp, trash, folder: (name = "case-") => mkdtempSync(join(temp, name)) });
	} finally {
		restoreWrite(base);
		rmSync(base, { recursive: true });
	}
}

export const load = async (_src: string, root: string): Promise<typeof OwnedTemp> =>
	await import(join(root, "test/fixtures/owned-temp.ts")) as typeof OwnedTemp;

export const GUARDS: readonly Guard<typeof OwnedTemp>[] = [
	{
		name: "a folder holding a 0400 file and locked 0500 folders is removed where it is, nothing reaches a Trash, a sibling stays",
		run: (m) => inBox(({ temp, trash, folder }) => {
			const root = folder(), sibling = folder();
			mkdirSync(join(root, "locked", "deeper"), { recursive: true });
			writeFileSync(join(root, "locked", "deeper", "output.txt"), "made by the test\n");
			chmodSync(join(root, "locked", "deeper", "output.txt"), 0o400);
			chmodSync(join(root, "locked", "deeper"), 0o500);
			chmodSync(join(root, "locked"), 0o500);
			chmodSync(root, 0o500);
			m.removeOwnedTemp(root, { tempRoots: [temp] });
			strictEqual(existsSync(root), false);
			deepStrictEqual(readdirSync(temp), [basename(sibling)]);
			deepStrictEqual(readdirSync(trash), []);
		}),
	},
	{
		name: "a single file and a folder nested deeper in a temp root are removed",
		run: (m) => inBox(({ temp, folder }) => {
			const root = folder();
			const file = join(root, "one.txt");
			writeFileSync(file, "x");
			const nested = join(root, "a", "b");
			mkdirSync(nested, { recursive: true });
			writeFileSync(join(nested, "two.txt"), "y");
			m.removeOwnedTemp(file, { tempRoots: [temp] });
			strictEqual(existsSync(file), false);
			m.removeOwnedTemp(nested, { tempRoots: [temp] });
			strictEqual(existsSync(nested), false);
			deepStrictEqual(readdirSync(root), ["a"]);
		}),
	},
	{
		name: "a symlink inside the tree is removed and its target outside the tree stays",
		run: (m) => inBox(({ base, temp, folder }) => {
			const outside = join(base, "outside");
			mkdirSync(outside);
			writeFileSync(join(outside, "keep.txt"), "kept\n");
			const root = folder();
			symlinkSync(outside, join(root, "dir-link"));
			symlinkSync(join(outside, "keep.txt"), join(root, "file-link"));
			m.removeOwnedTemp(root, { tempRoots: [temp] });
			strictEqual(existsSync(root), false);
			strictEqual(readFileSync(join(outside, "keep.txt"), "utf8"), "kept\n");
		}),
	},
	{
		name: "a symlink root is refused and its target stays",
		run: (m) => inBox(({ temp, folder }) => {
			const real = folder();
			const link = join(temp, "link");
			symlinkSync(real, link);
			throws(() => m.removeOwnedTemp(link, { tempRoots: [temp] }), /^Error: owned_temp_symlink:/);
			ok(existsSync(real) && lstatSync(link).isSymbolicLink());
		}),
	},
	{
		name: "a path with .. and a relative path are refused",
		run: (m) => inBox(({ temp, folder }) => {
			const first = folder(), second = folder();
			throws(() => m.removeOwnedTemp(`${first}/../${basename(second)}`, { tempRoots: [temp] }), /^Error: owned_temp_dot_dot_path:/);
			throws(() => m.removeOwnedTemp(basename(second), { tempRoots: [temp] }), /^Error: owned_temp_relative_path:/);
			ok(existsSync(first) && existsSync(second));
		}),
	},
	{
		name: "a path outside the temp roots, the temp root itself and a path of another owner are refused",
		run: (m) => inBox(({ base, temp, folder }) => {
			const other = join(base, "elsewhere");
			mkdirSync(other);
			const outside = mkdtempSync(join(other, "case-"));
			throws(() => m.removeOwnedTemp(outside, { tempRoots: [temp] }), /^Error: owned_temp_outside_temp_roots:/);
			const lookalike = `${temp}-lookalike`;
			mkdirSync(lookalike);
			throws(() => m.removeOwnedTemp(lookalike, { tempRoots: [temp] }), /^Error: owned_temp_outside_temp_roots:/);
			throws(() => m.removeOwnedTemp(temp, { tempRoots: [temp] }), /^Error: owned_temp_outside_temp_roots:/);
			const owned = folder();
			throws(() => m.removeOwnedTemp(owned, { tempRoots: [temp], uid: process.getuid!() + 1 }), /^Error: owned_temp_not_owner:/);
			ok([outside, lookalike, temp, owned].every((path) => existsSync(path)));
		}),
	},
	{
		name: "by default a folder below /private/tmp or the os temp folder is removed (bug 296)",
		run: (m) => inBox(() => {
			const inTmp = realpathSync(mkdtempSync(join("/private/tmp", "zgw-owned-temp-296-")));
			try {
				m.removeOwnedTemp(inTmp);
				strictEqual(existsSync(inTmp), false);
			} finally {
				if (existsSync(inTmp)) rmSync(inTmp, { recursive: true });
			}
			const inOsTemp = mkdtempSync(join(tmpdir(), "zgw-owned-temp-os-"));
			try {
				m.removeOwnedTemp(inOsTemp);
				strictEqual(existsSync(inOsTemp), false);
			} finally {
				if (existsSync(inOsTemp)) rmSync(inOsTemp, { recursive: true });
			}
		}),
	},
];
