import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FolderIo } from "../../src/runtime/move-folder.ts";
import type * as ReplaceFile from "../../src/runtime/replace-file.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700: replacing a file another program holds open for a moment, driven on a Mac by passing the platform.

type Modules = typeof ReplaceFile;
const BUSY = ["EPERM", "EACCES", "EBUSY"];

/** A rename that fails with each of `codes` in turn and then works. Only sleeping moves the clock, unless `frozen`. */
function fakeIo(codes: readonly string[], start: readonly number[] = [], frozen = false) {
	const renames: string[] = [], sleeps: number[] = [], errors: Error[] = [], reads = [...start];
	let now = 0;
	const io: FolderIo = {
		rename: (from, to) => {
			const code = codes[renames.length];
			renames.push(`${from}>${to}`);
			if (code === undefined) return;
			errors.push(Object.assign(new Error(code), { code }));
			throw errors.at(-1);
		},
		sleep: (ms) => { sleeps.push(ms); if (!frozen) now += ms; },
		now: () => reads.shift() ?? now,
	};
	return { io, renames, sleeps, errors };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "windows-tries-a-held-file-again-after-short-waits", run: ({ replaceFile }) => {
		const { io, renames, sleeps } = fakeIo(BUSY);
		replaceFile("a", "b", "win32", io);
		deepStrictEqual(renames, ["a>b", "a>b", "a>b", "a>b"]);
		deepStrictEqual(sleeps, [50, 100, 200]);
	} },
	{ name: "windows-gives-up-within-two-seconds-with-the-last-error-unchanged", run: ({ replaceFile }) => {
		const held = fakeIo(Array(50).fill("EPERM"));
		throws(() => replaceFile("a", "b", "win32", held.io), (error) => error === held.errors.at(-1));
		deepStrictEqual(held.sleeps, [50, 100, 200, 400, 800]);
		strictEqual(held.renames.length, 6);
	} },
	{ name: "windows-counts-the-time-of-the-rename-itself-up-to-the-limit", run: ({ replaceFile }) => {
		// The clock reads 0 at the start and then the given time after the first failed rename; the first wait is 50 ms.
		const last = fakeIo(["EBUSY"], [0, 1950]);
		replaceFile("a", "b", "win32", last.io);
		deepStrictEqual(last.sleeps, [50]);
		const late = fakeIo(["EBUSY"], [0, 1951]);
		throws(() => replaceFile("a", "b", "win32", late.io), { code: "EBUSY" });
		deepStrictEqual(late.sleeps, []);
	} },
	{ name: "windows-never-waits-longer-than-a-second-at-once", run: ({ replaceFile }) => {
		const { io, sleeps } = fakeIo(Array(7).fill("EACCES"), [], true);
		replaceFile("a", "b", "win32", io);
		deepStrictEqual(sleeps, [50, 100, 200, 400, 800, 1000, 1000]);
	} },
	{ name: "windows-throws-any-other-error-at-once", run: ({ replaceFile }) => {
		for (const code of ["ENOENT", "EXDEV", ""]) {
			const { io, renames, sleeps, errors } = fakeIo([code]);
			throws(() => replaceFile("a", "b", "win32", io), (error) => error === errors[0]);
			deepStrictEqual([renames.length, sleeps.length], [1, 0]);
		}
	} },
	{ name: "a-mac-renames-once-and-neither-waits-nor-reads-the-clock", run: ({ replaceFile }) => {
		const io = (codes: readonly string[]) => {
			const fake = fakeIo(codes);
			return { ...fake, io: { ...fake.io, now: () => { throw new Error("clock"); } } };
		};
		const works = io([]);
		replaceFile("a", "b", "darwin", works.io);
		deepStrictEqual(works.renames, ["a>b"]);
		for (const code of [...BUSY, "ENOENT"]) {
			const { io: fails, renames, sleeps, errors } = io([code]);
			throws(() => replaceFile("a", "b", "darwin", fails), (error) => error === errors[0]);
			deepStrictEqual([renames.length, sleeps.length], [1, 0]);
		}
	} },
	{ name: "the-real-rename-replaces-an-existing-file", run: ({ replaceFile }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-replace-"));
		try {
			for (const platform of ["darwin", "win32"]) {
				writeFileSync(join(dir, "file"), "old");
				writeFileSync(join(dir, "file.tmp"), platform);
				replaceFile(join(dir, "file.tmp"), join(dir, "file"), platform);
				strictEqual(readFileSync(join(dir, "file"), "utf8"), platform);
				deepStrictEqual(readdirSync(dir), ["file"]);
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/runtime/replace-file.ts", anchor: "export const REPLACE_RETRY_MS", lines: 1 },
	{ file: "src/runtime/move-folder.ts", anchor: "export function moveFolder(" },
];

export const load = async (src: string): Promise<Modules> => await import(join(src, "runtime/replace-file.ts"));
